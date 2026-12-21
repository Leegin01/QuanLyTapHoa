import { useMemo, useState } from 'react';
import { Banknote, Download, Lock, LogIn, Plus, Search, Trash2, X } from 'lucide-react';
import { SHIFT_PRESETS, getSuggestedShiftLabel } from '../data/seed';
import {
  ActiveShift,
  CashbookEntry,
  DebtTransaction,
  Invoice,
  ShiftClosingRecord,
  StaffMember,
  StoreSettings,
} from '../types/store';
import {
  downloadCsv,
  formatDateOnly,
  formatDateTime,
  formatTimeOnly,
  formatVND,
} from '../utils/format';
import {
  VND_DENOMINATIONS,
  computeCashFromDenominations,
  computeNetCashflow,
} from '../utils/storeOperations';

interface CashbookViewProps {
  invoices: Invoice[];
  debtTransactions: DebtTransaction[];
  cashbookEntries: CashbookEntry[];
  shiftClosings: ShiftClosingRecord[];
  activeShift: ActiveShift | null;
  currentStaff: StaffMember;
  settings: StoreSettings;
  onAddEntry: (entry: Omit<CashbookEntry, 'id' | 'createdAt'>) => void;
  onDeleteEntry: (id: string) => void;
  onCheckInShift: (params: {
    staffId?: string;
    shiftLabel?: string;
    openingCash: number;
    note: string;
  }) => { ok: true; shift: ActiveShift } | { ok: false; message: string };
  onCloseShift: (params: {
    openingCash: number;
    cashSales: number;
    cashDebtCollected: number;
    cashOtherIncome: number;
    cashExpenses: number;
    expectedCash: number;
    actualCash: number;
    note: string;
    transferSales?: number;
    creditSales?: number;
  }) => void;
  onUpdateOpeningCash: (amount: number) => void;
}

const EXPENSE_CATEGORIES = [
  'Bao bì / Đá lạnh',
  'Điện / Nước / Mặt bằng',
  'Nhập hàng tiền mặt',
  'Vận chuyển / Giao hàng',
  'Chi phí vặt khác',
];

const INCOME_CATEGORIES = ['Thu ngoài bán hàng', 'Hoàn tiền nhà cung cấp', 'Thu khác'];

export function CashbookView({
  invoices,
  debtTransactions,
  cashbookEntries,
  shiftClosings,
  activeShift,
  currentStaff,
  settings,
  onAddEntry,
  onDeleteEntry,
  onCheckInShift,
  onCloseShift,
  onUpdateOpeningCash,
}: CashbookViewProps) {
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | '7days' | 'month'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryType, setEntryType] = useState<'income' | 'expense'>('expense');
  const [entryCategory, setEntryCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryMethod, setEntryMethod] = useState<'cash' | 'transfer'>('cash');
  const [entryNote, setEntryNote] = useState('');
  const [entryError, setEntryError] = useState('');

  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [actualCashInput, setActualCashInput] = useState('');
  const [showDenomCounter, setShowDenomCounter] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Partial<Record<number, number>>>({});
  const [shiftNote, setShiftNote] = useState('');
  const [shiftError, setShiftError] = useState('');
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInShiftLabel, setCheckInShiftLabel] = useState(() => getSuggestedShiftLabel());
  const [checkInCashInput, setCheckInCashInput] = useState(String(settings.openingCash));
  const [checkInNoteInput, setCheckInNoteInput] = useState('');
  const [checkInErr, setCheckInErr] = useState('');
  const [editingOpening, setEditingOpening] = useState(false);
  const [openingInput, setOpeningInput] = useState(String(settings.openingCash));
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const lastShiftTime = useMemo(() => {
    const lastClosed = shiftClosings.reduce(
      (latest, s) => (s.closedAt && s.closedAt > latest ? s.closedAt : latest),
      ''
    );
    if (activeShift?.checkInAt && (!lastClosed || activeShift.checkInAt > lastClosed)) {
      return activeShift.checkInAt;
    }
    return lastClosed;
  }, [shiftClosings, activeShift]);

  const effectiveOpeningCash = activeShift ? activeShift.openingCash : settings.openingCash;

  const shiftTotals = useMemo(() => {
    const afterLastShift = (iso: string) => !lastShiftTime || iso >= lastShiftTime;

    const cashSales = invoices
      .filter(
        (i) =>
          i.status !== 'voided' &&
          i.paymentMethod === 'cash' &&
          afterLastShift(i.createdAt)
      )
      .reduce((s, i) => s + i.totalAmount, 0);

    const transferSales = invoices
      .filter(
        (i) =>
          i.status !== 'voided' &&
          i.paymentMethod === 'transfer' &&
          afterLastShift(i.createdAt)
      )
      .reduce((s, i) => s + i.totalAmount, 0);

    const creditSales = invoices
      .filter(
        (i) =>
          i.status !== 'voided' &&
          i.paymentMethod === 'credit' &&
          afterLastShift(i.createdAt)
      )
      .reduce((s, i) => s + i.totalAmount, 0);

    const cashDebtCollected = debtTransactions
      .filter(
        (tx) =>
          tx.type === 'payment' &&
          (tx.paymentMethod ?? 'cash') === 'cash' &&
          !tx.note.startsWith('Hoàn trả') &&
          afterLastShift(tx.createdAt)
      )
      .reduce((s, tx) => s + tx.amount, 0);

    const cashOtherIncome = cashbookEntries
      .filter(
        (e) =>
          e.type === 'income' &&
          e.paymentMethod === 'cash' &&
          afterLastShift(e.createdAt)
      )
      .reduce((s, e) => s + e.amount, 0);

    const cashExpenses = cashbookEntries
      .filter(
        (e) =>
          e.type === 'expense' &&
          e.paymentMethod === 'cash' &&
          afterLastShift(e.createdAt)
      )
      .reduce((s, e) => s + e.amount, 0);

    const expectedCash =
      effectiveOpeningCash +
      cashSales +
      cashDebtCollected +
      cashOtherIncome -
      cashExpenses;

    const totalExpensesAll = cashbookEntries
      .filter((e) => e.type === 'expense')
      .reduce((s, e) => s + e.amount, 0);

    return {
      cashSales,
      transferSales,
      creditSales,
      cashDebtCollected,
      cashOtherIncome,
      cashExpenses,
      expectedCash,
      totalExpensesAll,
    };
  }, [invoices, debtTransactions, cashbookEntries, effectiveOpeningCash, lastShiftTime]);

  const allCategories = useMemo(() => {
    const set = new Set<string>([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]);
    for (const entry of cashbookEntries) {
      if (entry.category?.trim()) set.add(entry.category.trim());
    }
    return Array.from(set);
  }, [cashbookEntries]);

  const filteredEntries = useMemo(() => {
    const now = new Date();
    const todayStr = now.toDateString();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const q = searchQuery.trim().toLowerCase();

    return cashbookEntries.filter((e) => {
      if (filterType !== 'all' && e.type !== filterType) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (periodFilter !== 'all') {
        const d = new Date(e.createdAt);
        if (periodFilter === 'today' && d.toDateString() !== todayStr) return false;
        if (periodFilter === '7days' && d < sevenDaysAgo) return false;
        if (periodFilter === 'month' && d < monthStart) return false;
      }
      if (q) {
        const matchNote = (e.note || '').toLowerCase().includes(q);
        const matchCat = (e.category || '').toLowerCase().includes(q);
        if (!matchNote && !matchCat) return false;
      }
      return true;
    });
  }, [cashbookEntries, filterType, categoryFilter, periodFilter, searchQuery]);

  const filteredSummary = useMemo(
    () => computeNetCashflow(filteredEntries),
    [filteredEntries]
  );

  const countedDenomTotal = useMemo(
    () => computeCashFromDenominations(denomCounts),
    [denomCounts]
  );

  const handleDenomChange = (denom: number, raw: string) => {
    const digits = raw.replace(/[^\d]/g, '');
    const qty = digits === '' ? 0 : Math.max(0, Math.floor(Number(digits)));
    setDenomCounts((prev) => {
      const next = { ...prev };
      if (qty > 0) next[denom] = qty;
      else delete next[denom];
      setActualCashInput(String(computeCashFromDenominations(next)));
      return next;
    });
  };

  const handleResetDenoms = () => {
    setDenomCounts({});
    setActualCashInput('0');
  };

  const openNewEntry = (type: 'income' | 'expense') => {
    setEntryType(type);
    setEntryCategory(type === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0]);
    setEntryAmount('');
    setEntryMethod('cash');
    setEntryNote('');
    setEntryError('');
    setEntryModalOpen(true);
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(entryAmount.replace(/[^\d]/g, ''));
    if (!Number.isFinite(amount) || amount <= 0) {
      setEntryError('Vui lòng nhập số tiền hợp lệ lớn hơn 0 đ.');
      return;
    }
    onAddEntry({
      type: entryType,
      category: entryCategory,
      amount: Math.round(amount),
      paymentMethod: entryMethod,
      note: entryNote.trim(),
    });
    setEntryError('');
    setEntryModalOpen(false);
  };

  const handleConfirmCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (actualCashInput.trim() === '') {
      setShiftError('Vui lòng nhập số tiền mặt thực tế kiểm đếm trong két.');
      return;
    }
    const parsedCash = Number(actualCashInput);
    if (!Number.isFinite(parsedCash) || parsedCash < 0) {
      setShiftError('Số tiền mặt thực tế phải lớn hơn hoặc bằng 0 đ.');
      return;
    }
    const actualCash = Math.max(0, Math.round(parsedCash));
    onCloseShift({
      openingCash: effectiveOpeningCash,
      cashSales: shiftTotals.cashSales,
      cashDebtCollected: shiftTotals.cashDebtCollected,
      cashOtherIncome: shiftTotals.cashOtherIncome,
      cashExpenses: shiftTotals.cashExpenses,
      expectedCash: shiftTotals.expectedCash,
      actualCash,
      note: shiftNote,
      transferSales: shiftTotals.transferSales,
      creditSales: shiftTotals.creditSales,
    });
    setShiftError('');
    setShowDenomCounter(false);
    setDenomCounts({});
    setCloseShiftOpen(false);
    setShiftNote('');
  };

  const handleConfirmCheckIn = (e: React.FormEvent) => {
    e.preventDefault();
    const cash = Number(checkInCashInput);
    if (!Number.isFinite(cash) || cash < 0) {
      setCheckInErr('Tiền đầu ca không được nhỏ hơn 0 đ.');
      return;
    }
    const res = onCheckInShift({
      staffId: currentStaff.id,
      shiftLabel: checkInShiftLabel,
      openingCash: Math.round(cash),
      note: checkInNoteInput,
    });
    if (!res.ok) {
      setCheckInErr(res.message);
      return;
    }
    setCheckInErr('');
    setCheckInOpen(false);
    setCheckInNoteInput('');
  };

  const handleExportCsv = () => {
    const headers = [
      'STT',
      'Ngày',
      'Giờ',
      'Loại phiếu',
      'Hạng mục',
      'Nguồn tiền',
      'Nội dung / Ghi chú',
      'Tiền thu (đ)',
      'Tiền chi (đ)',
    ];
    const rows = filteredEntries.map((e, idx) => [
      idx + 1,
      formatDateOnly(e.createdAt),
      formatTimeOnly(e.createdAt),
      e.type === 'income' ? 'Phiếu thu' : 'Phiếu chi',
      e.category,
      e.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản',
      e.note || '',
      e.type === 'income' ? e.amount : 0,
      e.type === 'expense' ? e.amount : 0,
    ]);
    const netCashflow = filteredSummary.net;
    downloadCsv(`so-quy-thu-chi-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, {
      summaryRows: [
        [
          '',
          'TỔNG CỘNG',
          `${filteredEntries.length} phiếu`,
          '',
          '',
          '',
          '',
          filteredSummary.income,
          filteredSummary.expense,
        ],
        [
          '',
          'CHÊNH LỆCH THU - CHI',
          '',
          '',
          '',
          '',
          netCashflow >= 0 ? 'Thặng dư quỹ' : 'Chi vượt thu',
          netCashflow >= 0 ? netCashflow : '',
          netCashflow < 0 ? Math.abs(netCashflow) : '',
        ],
      ],
    });
  };

  const handleExportShiftClosingsCsv = () => {
    if (shiftClosings.length === 0) return;
    const headers = [
      'STT',
      'Mã chốt ca',
      'Ca làm việc',
      'Nhân viên',
      'Ngày chốt',
      'Giờ chốt',
      'Tiền đầu ca (đ)',
      'Bán hàng TM (đ)',
      'Thu nợ TM (đ)',
      'Thu khác TM (đ)',
      'Chi TM (đ)',
      'Dự kiến tại két (đ)',
      'Thực tế kiểm đếm (đ)',
      'Chênh lệch (đ)',
      'Ghi chú',
    ];
    const rows = shiftClosings.map((sc, idx) => [
      idx + 1,
      sc.id,
      sc.shiftLabel || '',
      sc.staffName || '',
      formatDateOnly(sc.closedAt),
      formatTimeOnly(sc.closedAt),
      sc.openingCash,
      sc.cashSales,
      sc.cashDebtCollected,
      sc.cashOtherIncome,
      sc.cashExpenses,
      sc.expectedCash,
      sc.actualCash,
      sc.difference,
      sc.note || '',
    ]);
    const totalExpected = shiftClosings.reduce((s, sc) => s + sc.expectedCash, 0);
    const totalActual = shiftClosings.reduce((s, sc) => s + sc.actualCash, 0);
    const totalDiff = shiftClosings.reduce((s, sc) => s + sc.difference, 0);
    downloadCsv(`lich-su-chot-ca-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, {
      summaryRows: [
        [
          '',
          'TỔNG CỘNG',
          `${shiftClosings.length} biên bản`,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          totalExpected,
          totalActual,
          totalDiff,
          '',
        ],
      ],
    });
  };

  const parsedActualInput = Number(actualCashInput);
  const actualCashVal =
    actualCashInput.trim() === ''
      ? shiftTotals.expectedCash
      : Number.isFinite(parsedActualInput)
        ? Math.round(parsedActualInput)
        : 0;
  const shiftDiff = actualCashVal - shiftTotals.expectedCash;

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">Tiền mặt đầu ca</p>
            {!editingOpening ? (
              <button
                type="button"
                onClick={() => {
                  setOpeningInput(String(settings.openingCash));
                  setEditingOpening(true);
                }}
                className="text-[11px] font-medium text-teal-700 hover:underline"
              >
                Sửa
              </button>
            ) : null}
          </div>
          {editingOpening ? (
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                className="w-full px-2 py-1 text-sm font-mono-tabular border border-slate-200 rounded"
              />
              <button
                type="button"
                onClick={() => {
                  onUpdateOpeningCash(Math.max(0, Math.round(Number(openingInput) || 0)));
                  setEditingOpening(false);
                }}
                className="px-2 py-1 text-xs font-semibold text-white bg-teal-700 rounded"
              >
                Lưu
              </button>
            </div>
          ) : (
            <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
              {formatVND(settings.openingCash)}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Tiền mặt tại két (dự kiến)</p>
          <p className="font-mono-tabular text-xl font-bold text-teal-700 mt-1">
            {formatVND(shiftTotals.expectedCash)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            Thu TM +{formatVND(shiftTotals.cashSales + shiftTotals.cashDebtCollected + shiftTotals.cashOtherIncome)} · Chi -
            {formatVND(shiftTotals.cashExpenses)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Chuyển khoản nhận trong ca</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {formatVND(shiftTotals.transferSales)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500">
              {activeShift
                ? `${activeShift.shiftLabel} (${activeShift.id})`
                : 'Tổng chi phí đã ghi'}
            </p>
            <p className="font-mono-tabular text-xl font-bold text-amber-700 mt-1">
              {formatVND(shiftTotals.totalExpensesAll)}
            </p>
            {activeShift && (
              <p className="text-[11px] text-emerald-700 mt-0.5 font-medium truncate">
                {activeShift.staffName} · Check-in {formatTimeOnly(activeShift.checkInAt)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {!activeShift && (
              <button
                type="button"
                onClick={() => {
                  setCheckInCashInput(String(settings.openingCash));
                  setCheckInNoteInput('');
                  setCheckInErr('');
                  setCheckInOpen(true);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Check-in ca
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActualCashInput(String(Math.max(0, shiftTotals.expectedCash)));
                setShowDenomCounter(false);
                setDenomCounts({});
                setShiftNote('');
                setShiftError('');
                setCloseShiftOpen(true);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              {activeShift ? 'Check-out & Chốt ca' : 'Kiểm két'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Cashbook Entries */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
                  {(
                    [
                      { id: 'all', label: 'Tất cả phiếu' },
                      { id: 'expense', label: 'Phiếu chi' },
                      { id: 'income', label: 'Phiếu thu' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterType(tab.id)}
                      className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                        filterType === tab.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <select
                  value={periodFilter}
                  onChange={(e) =>
                    setPeriodFilter(e.target.value as 'all' | 'today' | '7days' | 'month')
                  }
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="all">Mọi thời gian</option>
                  <option value="today">Hôm nay</option>
                  <option value="7days">7 ngày gần nhất</option>
                  <option value="month">Tháng này</option>
                </select>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 max-w-[190px]"
                  aria-label="Lọc theo hạng mục"
                >
                  <option value="all">Mọi hạng mục</option>
                  {allCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Xuất CSV
                </button>
                <button
                  type="button"
                  onClick={() => openNewEntry('income')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Lập phiếu thu
                </button>
                <button
                  type="button"
                  onClick={() => openNewEntry('expense')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Lập phiếu chi
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm nội dung, hạng mục..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Xoá từ khoá"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3 flex-wrap text-xs text-slate-600 font-mono-tabular">
                <span>{filteredEntries.length} phiếu</span>
                <span aria-hidden="true">·</span>
                <span>
                  Thu: <strong className="text-emerald-700">+{formatVND(filteredSummary.income)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Chi: <strong className="text-amber-700">-{formatVND(filteredSummary.expense)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Ròng:{' '}
                  <strong className={filteredSummary.net >= 0 ? 'text-emerald-700' : 'text-red-600'}>
                    {filteredSummary.net >= 0 ? '+' : ''}
                    {formatVND(filteredSummary.net)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Thời gian</th>
                  <th className="py-2.5 px-4">Hạng mục</th>
                  <th className="py-2.5 px-4">Nguồn tiền</th>
                  <th className="py-2.5 px-4">Ghi chú</th>
                  <th className="py-2.5 px-4 text-right">Số tiền</th>
                  <th className="py-2.5 px-4 text-right">Xoá</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-sm">
                      Chưa có phiếu thu / chi nào. Ghi lại các chi phí như tiền điện, túi nilon, đá lạnh để tính lãi ròng chính xác.
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(entry.createdAt)}
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-900">{entry.category}</p>
                        <p className="text-xs text-slate-500">
                          {entry.type === 'income' ? 'Phiếu thu' : 'Phiếu chi'}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {entry.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {entry.note || '—'}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                          entry.type === 'income' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {entry.type === 'income' ? '+' : '-'}
                        {formatVND(entry.amount)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === entry.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteEntry(entry.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700"
                            >
                              Xoá
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] text-slate-600 bg-slate-100 rounded hover:bg-slate-200"
                            >
                              Huỷ
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(entry.id)}
                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                            aria-label="Xoá phiếu"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Shift Closings History */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Lịch sử chốt ca</h2>
            <button
              type="button"
              onClick={handleExportShiftClosingsCsv}
              disabled={shiftClosings.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              Xuất CSV
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {shiftClosings.length === 0 ? (
              <p className="py-10 px-4 text-center text-xs text-slate-500">
                Chưa có biên bản chốt ca nào. Cuối ngày bạn bấm &ldquo;Kiểm két&rdquo; để đối soát tiền mặt thực tế.
              </p>
            ) : (
              shiftClosings.map((sc) => (
                <div key={sc.id} className="p-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular font-semibold text-slate-900">
                      {sc.id}
                      {sc.shiftLabel ? ` · ${sc.shiftLabel}` : ''}
                      {sc.staffName ? ` (${sc.staffName})` : ''}
                    </span>
                    <span className="font-mono-tabular text-slate-500">
                      {formatDateTime(sc.closedAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Dự kiến: {formatVND(sc.expectedCash)}</span>
                    <span className="font-mono-tabular font-semibold text-slate-900">
                      Thực tế: {formatVND(sc.actualCash)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">{sc.note || 'Bàn giao két'}</span>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        sc.difference === 0
                          ? 'text-emerald-700'
                          : sc.difference > 0
                            ? 'text-teal-700'
                            : 'text-red-600'
                      }`}
                    >
                      {sc.difference === 0
                        ? 'Khớp quỹ'
                        : sc.difference > 0
                          ? `Thừa +${formatVND(sc.difference)}`
                          : `Thiếu ${formatVND(sc.difference)}`}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Add Cashbook Entry Modal */}
      {entryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                {entryType === 'income' ? 'Lập phiếu thu mới' : 'Lập phiếu chi mới'}
              </h3>
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEntry} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Hạng mục</label>
                  <select
                    value={entryCategory}
                    onChange={(e) => setEntryCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {(entryType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map(
                      (cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nguồn tiền
                  </label>
                  <select
                    value={entryMethod}
                    onChange={(e) => setEntryMethod(e.target.value as 'cash' | 'transfer')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="cash">Tiền mặt tại két</option>
                    <option value="transfer">Chuyển khoản</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Số tiền (đ)</label>
                <input
                  type="number"
                  min={1000}
                  step={500}
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  placeholder="50000"
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nội dung</label>
                <input
                  type="text"
                  value={entryNote}
                  onChange={(e) => setEntryNote(e.target.value)}
                  placeholder="Ví dụ: Trả tiền đá viên, mua bao bì..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {entryError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {entryError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEntryModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Lưu phiếu
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Close Shift Modal */}
      {closeShiftOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
              <h3 className="text-sm font-semibold text-slate-900">Kiểm két bán hàng</h3>
              <button
                type="button"
                onClick={() => {
                  setShowDenomCounter(false);
                  setDenomCounts({});
                  setCloseShiftOpen(false);
                }}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmCloseShift} className="p-5 space-y-4 overflow-y-auto">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Tiền mặt đầu ca</span>
                  <span className="font-mono-tabular">{formatVND(effectiveOpeningCash)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Bán hàng tiền mặt</span>
                  <span className="font-mono-tabular text-emerald-700">
                    +{formatVND(shiftTotals.cashSales)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Thu nợ tiền mặt</span>
                  <span className="font-mono-tabular text-emerald-700">
                    +{formatVND(shiftTotals.cashDebtCollected)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Thu khác tiền mặt</span>
                  <span className="font-mono-tabular text-emerald-700">
                    +{formatVND(shiftTotals.cashOtherIncome)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Chi tiền mặt</span>
                  <span className="font-mono-tabular text-amber-700">
                    -{formatVND(shiftTotals.cashExpenses)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 font-semibold text-slate-900">
                  <span>Tiền mặt dự kiến trong két</span>
                  <span className="font-mono-tabular text-sm">
                    {formatVND(shiftTotals.expectedCash)}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="actual-cash-input"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Số tiền mặt đếm thực tế trong két (đ)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowDenomCounter((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline whitespace-nowrap"
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    {showDenomCounter ? 'Ẩn đếm mệnh giá' : 'Đếm theo mệnh giá tờ tiền'}
                  </button>
                </div>

                {showDenomCounter && (
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-slate-700">
                        Nhập số tờ (500k → 1k):{' '}
                        <strong className="font-mono-tabular text-teal-700">
                          {formatVND(countedDenomTotal)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={handleResetDenoms}
                        className="text-slate-500 hover:text-red-600 font-medium"
                      >
                        Xoá đếm
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {VND_DENOMINATIONS.map((denom) => {
                        const qty = denomCounts[denom] ?? '';
                        return (
                          <label
                            key={denom}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2 py-1"
                          >
                            <span className="text-[11px] font-mono-tabular font-medium text-slate-600 shrink-0">
                              {denom / 1000}k
                            </span>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              value={qty}
                              onChange={(e) => handleDenomChange(denom, e.target.value)}
                              placeholder="0"
                              aria-label={`Số tờ ${denom.toLocaleString('vi-VN')} đồng`}
                              className="w-14 text-right text-xs font-mono-tabular font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-teal-600 rounded px-1"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <input
                  id="actual-cash-input"
                  type="number"
                  min={0}
                  value={actualCashInput}
                  onChange={(e) => setActualCashInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
                <p
                  className={`text-xs font-mono-tabular font-medium ${
                    shiftDiff === 0
                      ? 'text-emerald-700'
                      : shiftDiff > 0
                        ? 'text-teal-700'
                        : 'text-red-600'
                  }`}
                >
                  Chênh lệch:{' '}
                  {shiftDiff === 0
                    ? 'Khớp hoàn toàn (0 đ)'
                    : shiftDiff > 0
                      ? `Thừa +${formatVND(shiftDiff)}`
                      : `Thiếu ${formatVND(shiftDiff)}`}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ghi chú bàn giao
                </label>
                <input
                  type="text"
                  value={shiftNote}
                  onChange={(e) => setShiftNote(e.target.value)}
                  placeholder="Ví dụ: Ca sáng bàn giao đầy đủ..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {shiftError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {shiftError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setShowDenomCounter(false);
                    setDenomCounts({});
                    setCloseShiftOpen(false);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                >
                  Xác nhận chốt ca
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Check-in Modal inside Cashbook */}
      {checkInOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                Check-in ca · {currentStaff.name}
              </h3>
              <button
                type="button"
                onClick={() => setCheckInOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmCheckIn} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Chọn ca làm việc
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {SHIFT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCheckInShiftLabel(preset)}
                      className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                        checkInShiftLabel === preset
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={checkInShiftLabel}
                  onChange={(e) => setCheckInShiftLabel(e.target.value)}
                  placeholder="Ca Sáng / Ca Chiều / Ca Tối..."
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tiền mặt đầu ca (đ)
                </label>
                <input
                  type="number"
                  min={0}
                  value={checkInCashInput}
                  onChange={(e) => setCheckInCashInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú ca</label>
                <input
                  type="text"
                  value={checkInNoteInput}
                  onChange={(e) => setCheckInNoteInput(e.target.value)}
                  placeholder="Ví dụ: Đủ tiền lẻ thối khách..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {checkInErr && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {checkInErr}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCheckInOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Xác nhận Check-in
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
