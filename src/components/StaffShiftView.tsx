import { useMemo, useState } from 'react';
import {
  Clock,
  Download,
  KeyRound,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ALL_STAFF_PERMISSIONS,
  PERMISSION_LABELS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SHIFT_PRESETS,
  getSuggestedShiftLabel,
} from '../data/seed';
import {
  ActiveShift,
  CashbookEntry,
  DebtTransaction,
  Invoice,
  ShiftClosingRecord,
  StaffMember,
  StaffPermission,
  StaffRole,
  StoreSettings,
} from '../types/store';
import {
  downloadCsv,
  formatDateOnly,
  formatDateTime,
  formatTimeOnly,
  formatVND,
} from '../utils/format';

interface StaffShiftViewProps {
  staffMembers: StaffMember[];
  currentStaff: StaffMember;
  canManageStaff: boolean;
  canManageCashbook: boolean;
  activeShift: ActiveShift | null;
  shiftClosings: ShiftClosingRecord[];
  invoices: Invoice[];
  debtTransactions: DebtTransaction[];
  cashbookEntries: CashbookEntry[];
  settings: StoreSettings;
  onOpenSwitchModal: () => void;
  onLogout?: () => void;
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
  onAddStaffMember: (params: {
    name: string;
    role: StaffRole;
    phone: string;
    pin: string;
    permissions: StaffPermission[];
  }) => { ok: true; member: StaffMember } | { ok: false; message: string };
  onUpdateStaffMember: (
    staffId: string,
    patch: {
      name?: string;
      role?: StaffRole;
      phone?: string;
      permissions?: StaffPermission[];
      active?: boolean;
      newPin?: string;
      clearPin?: boolean;
    }
  ) => { ok: true } | { ok: false; message: string };
  onDeleteStaffMember: (staffId: string) => { ok: true } | { ok: false; message: string };
}

export function StaffShiftView({
  staffMembers,
  currentStaff,
  canManageStaff,
  canManageCashbook,
  activeShift,
  shiftClosings,
  invoices,
  debtTransactions,
  cashbookEntries,
  settings,
  onOpenSwitchModal,
  onLogout,
  onCheckInShift,
  onCloseShift,
  onAddStaffMember,
  onUpdateStaffMember,
  onDeleteStaffMember,
}: StaffShiftViewProps) {
  // Check-in form state
  const [checkInModalOpen, setCheckInModalOpen] = useState(false);
  const [checkInStaffId, setCheckInStaffId] = useState(currentStaff.id);
  const [checkInShiftLabel, setCheckInShiftLabel] = useState(() => getSuggestedShiftLabel());
  const [checkInCash, setCheckInCash] = useState(String(settings.openingCash));
  const [checkInNote, setCheckInNote] = useState('');
  const [checkInError, setCheckInError] = useState('');

  // Check-out form state
  const [checkOutModalOpen, setCheckOutModalOpen] = useState(false);
  const [actualCashInput, setActualCashInput] = useState('');
  const [checkOutNote, setCheckOutNote] = useState('');
  const [checkOutError, setCheckOutError] = useState('');

  // Staff modal state
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('cashier');
  const [staffPerms, setStaffPerms] = useState<StaffPermission[]>(ROLE_DEFAULT_PERMISSIONS.cashier);
  const [staffPin, setStaffPin] = useState('');
  const [clearPinFlag, setClearPinFlag] = useState(false);
  const [staffActive, setStaffActive] = useState(true);
  const [staffError, setStaffError] = useState('');
  const [staffNotice, setStaffNotice] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const shiftBoundaryTime = useMemo(() => {
    if (activeShift) return new Date(activeShift.checkInAt).getTime();
    if (shiftClosings.length > 0) {
      return shiftClosings.reduce((latestMs, s) => {
        const ms = s.closedAt ? new Date(s.closedAt).getTime() : 0;
        return Number.isFinite(ms) && ms > latestMs ? ms : latestMs;
      }, 0);
    }
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return todayStart.getTime();
  }, [activeShift, shiftClosings]);

  const shiftTotals = useMemo(() => {
    const opening = activeShift ? activeShift.openingCash : settings.openingCash;
    const validInvoices = invoices.filter(
      (i) => i.status !== 'voided' && new Date(i.createdAt).getTime() >= shiftBoundaryTime
    );
    const cashSales = validInvoices
      .filter((i) => i.paymentMethod === 'cash')
      .reduce((s, i) => s + i.totalAmount, 0);
    const transferSales = validInvoices
      .filter((i) => i.paymentMethod === 'transfer')
      .reduce((s, i) => s + i.totalAmount, 0);
    const creditSales = validInvoices
      .filter((i) => i.paymentMethod === 'credit')
      .reduce((s, i) => s + i.totalAmount, 0);

    const cashDebtCollected = debtTransactions
      .filter(
        (d) =>
          d.type === 'payment' &&
          (d.paymentMethod ?? 'cash') === 'cash' &&
          !d.note.startsWith('Hoàn trả') &&
          new Date(d.createdAt).getTime() >= shiftBoundaryTime
      )
      .reduce((s, d) => s + d.amount, 0);

    const shiftCashbook = cashbookEntries.filter(
      (e) => new Date(e.createdAt).getTime() >= shiftBoundaryTime
    );
    const cashOtherIncome = shiftCashbook
      .filter((e) => e.type === 'income' && e.paymentMethod === 'cash')
      .reduce((s, e) => s + e.amount, 0);
    const cashExpenses = shiftCashbook
      .filter((e) => e.type === 'expense' && e.paymentMethod === 'cash')
      .reduce((s, e) => s + e.amount, 0);

    const expectedCash =
      opening + cashSales + cashDebtCollected + cashOtherIncome - cashExpenses;

    return {
      opening,
      orderCount: validInvoices.length,
      cashSales,
      transferSales,
      creditSales,
      cashDebtCollected,
      cashOtherIncome,
      cashExpenses,
      expectedCash,
    };
  }, [
    activeShift,
    settings.openingCash,
    invoices,
    debtTransactions,
    cashbookEntries,
    shiftBoundaryTime,
  ]);

  const visibleShiftClosings = useMemo(
    () =>
      canManageStaff
        ? shiftClosings
        : shiftClosings.filter((sc) => sc.staffId === currentStaff.id),
    [canManageStaff, shiftClosings, currentStaff.id]
  );

  const canCheckInOut = canManageCashbook || canManageStaff;

  const parsedActual = Number(actualCashInput);
  const actualCashVal =
    actualCashInput.trim() === ''
      ? shiftTotals.expectedCash
      : Number.isFinite(parsedActual)
        ? Math.round(parsedActual)
        : 0;
  const shiftDiff = actualCashVal - shiftTotals.expectedCash;

  const openCheckInModal = () => {
    setCheckInStaffId(currentStaff.id);
    setCheckInShiftLabel(getSuggestedShiftLabel());
    setCheckInCash(String(settings.openingCash));
    setCheckInNote('');
    setCheckInError('');
    setCheckInModalOpen(true);
  };

  const handleConfirmCheckIn = (e: React.FormEvent) => {
    e.preventDefault();
    const cash = Number(checkInCash);
    if (!Number.isFinite(cash) || cash < 0) {
      setCheckInError('Tiền đầu ca không được âm.');
      return;
    }
    const res = onCheckInShift({
      staffId: checkInStaffId,
      shiftLabel: checkInShiftLabel,
      openingCash: Math.round(cash),
      note: checkInNote,
    });
    if (!res.ok) {
      setCheckInError(res.message);
      return;
    }
    setCheckInModalOpen(false);
    setStaffNotice(`Đã Check-in ${res.shift.shiftLabel} (${res.shift.id}) cho ${res.shift.staffName}.`);
  };

  const openCheckOutModal = () => {
    setActualCashInput(String(Math.max(0, shiftTotals.expectedCash)));
    setCheckOutNote('');
    setCheckOutError('');
    setCheckOutModalOpen(true);
  };

  const handleConfirmCheckOut = (e: React.FormEvent) => {
    e.preventDefault();
    const actual = Number(actualCashInput);
    if (!Number.isFinite(actual) || actual < 0) {
      setCheckOutError('Tiền mặt thực tế không hợp lệ.');
      return;
    }
    onCloseShift({
      openingCash: shiftTotals.opening,
      cashSales: shiftTotals.cashSales,
      cashDebtCollected: shiftTotals.cashDebtCollected,
      cashOtherIncome: shiftTotals.cashOtherIncome,
      cashExpenses: shiftTotals.cashExpenses,
      expectedCash: shiftTotals.expectedCash,
      actualCash: Math.round(actual),
      note: checkOutNote,
      transferSales: shiftTotals.transferSales,
      creditSales: shiftTotals.creditSales,
    });
    setCheckOutModalOpen(false);
    setStaffNotice('Đã Check-out ca & lưu biên bản bàn giao két.');
  };

  const openAddStaff = () => {
    setEditingStaff(null);
    setStaffName('');
    setStaffPhone('');
    setStaffRole('cashier');
    setStaffPerms([...ROLE_DEFAULT_PERMISSIONS.cashier]);
    setStaffPin('');
    setClearPinFlag(false);
    setStaffActive(true);
    setStaffError('');
    setStaffModalOpen(true);
  };

  const openEditStaff = (m: StaffMember) => {
    setEditingStaff(m);
    setStaffName(m.name);
    setStaffPhone(m.phone);
    setStaffRole(m.role);
    setStaffPerms([...m.permissions]);
    setStaffPin('');
    setClearPinFlag(false);
    setStaffActive(m.active);
    setStaffError('');
    setStaffModalOpen(true);
  };

  const handleRoleChange = (role: StaffRole) => {
    setStaffRole(role);
    setStaffPerms([...ROLE_DEFAULT_PERMISSIONS[role]]);
  };

  const togglePerm = (perm: StaffPermission) => {
    setStaffPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleSaveStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) {
      const res = onAddStaffMember({
        name: staffName,
        role: staffRole,
        phone: staffPhone,
        pin: staffPin,
        permissions: staffPerms,
      });
      if (!res.ok) {
        setStaffError(res.message);
        return;
      }
      setStaffModalOpen(false);
      setStaffNotice(`Đã thêm nhân viên "${res.member.name}".`);
      return;
    }

    const res = onUpdateStaffMember(editingStaff.id, {
      name: staffName,
      role: staffRole,
      phone: staffPhone,
      permissions: staffPerms,
      active: staffActive,
      newPin: staffPin || undefined,
      clearPin: clearPinFlag,
    });
    if (!res.ok) {
      setStaffError(res.message);
      return;
    }
    setStaffModalOpen(false);
    setStaffNotice(`Đã cập nhật phân quyền cho "${staffName.trim() || editingStaff.name}".`);
  };

  const handleExportShiftsCsv = () => {
    const headers = [
      'STT',
      'Mã ca',
      'Tên ca làm',
      'Nhân viên trực',
      'Ngày Check-in',
      'Giờ Check-in',
      'Ngày Check-out',
      'Giờ Check-out',
      'Thời lượng (phút)',
      'Tiền đầu ca (đ)',
      'Bán hàng TM (đ)',
      'Thu nợ TM (đ)',
      'Thu khác TM (đ)',
      'Chi TM (đ)',
      'Chuyển khoản (đ)',
      'Ghi nợ (đ)',
      'Két dự kiến (đ)',
      'Két thực tế (đ)',
      'Chênh lệch (đ)',
      'Ghi chú bàn giao',
    ];
    const rows = visibleShiftClosings.map((sc, idx) => [
      idx + 1,
      sc.id,
      sc.shiftLabel || 'Ca làm việc',
      sc.staffName || 'Không rõ',
      sc.checkInAt ? formatDateOnly(sc.checkInAt) : formatDateOnly(sc.closedAt),
      sc.checkInAt ? formatTimeOnly(sc.checkInAt) : '—',
      formatDateOnly(sc.closedAt),
      formatTimeOnly(sc.closedAt),
      sc.durationMinutes ?? '',
      sc.openingCash,
      sc.cashSales,
      sc.cashDebtCollected,
      sc.cashOtherIncome,
      sc.cashExpenses,
      sc.transferSales ?? 0,
      sc.creditSales ?? 0,
      sc.expectedCash,
      sc.actualCash,
      sc.difference,
      sc.note || '',
    ]);
    downloadCsv(`lich-su-ca-lam-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, {
      summaryRows: [
        [
          '',
          'TỔNG CỘNG',
          `${visibleShiftClosings.length} ca`,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          visibleShiftClosings.reduce((s, c) => s + c.cashSales, 0),
          visibleShiftClosings.reduce((s, c) => s + c.cashDebtCollected, 0),
          visibleShiftClosings.reduce((s, c) => s + c.cashOtherIncome, 0),
          visibleShiftClosings.reduce((s, c) => s + c.cashExpenses, 0),
          visibleShiftClosings.reduce((s, c) => s + (c.transferSales ?? 0), 0),
          visibleShiftClosings.reduce((s, c) => s + (c.creditSales ?? 0), 0),
          '',
          '',
          visibleShiftClosings.reduce((s, c) => s + c.difference, 0),
          '',
        ],
      ],
    });
  };

  return (
    <div className="space-y-6">
      {staffNotice && (
        <div className="bg-teal-50 border border-teal-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-teal-900">{staffNotice}</span>
          <button
            type="button"
            onClick={() => setStaffNotice('')}
            className="text-teal-700 hover:text-teal-950"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Row: Current Operator & Shift Check-in/Check-out Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-teal-700 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4" />
                Tài khoản đang trực quầy
              </span>
              <span className="text-xs text-slate-500 font-mono-tabular">
                {currentStaff.pinHash ? 'Đã khoá PIN' : 'Chưa đặt PIN'}
              </span>
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">{currentStaff.name}</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Vai trò: <strong className="text-slate-900">{ROLE_LABELS[currentStaff.role]}</strong>
                {currentStaff.phone ? ` · ${currentStaff.phone}` : ''}
              </p>
            </div>
            <div className="pt-1 flex flex-wrap gap-1.5 text-[11px] text-slate-600">
              <span>Quyền hạn:</span>
              <span className="font-medium text-slate-800">
                {currentStaff.role === 'owner'
                  ? 'Toàn quyền hệ thống (8/8 chức năng)'
                  : currentStaff.permissions.map((p) => PERMISSION_LABELS[p].label).join(', ') ||
                    'Chỉ xem'}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onOpenSwitchModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Đổi nhân viên / Khoá ca
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
              >
                <LogOut className="w-3.5 h-3.5" />
                Đăng xuất
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-teal-700" />
                Trạng thái ca làm việc (Check-in / Check-out)
              </span>
              {activeShift ? (
                <div className="mt-1.5">
                  <h2 className="font-display text-lg font-bold text-emerald-700">
                    Đang mở {activeShift.shiftLabel} ({activeShift.id}) · {activeShift.staffName}
                  </h2>
                  <p className="text-xs text-slate-600 font-mono-tabular mt-0.5">
                    Check-in lúc: {formatDateTime(activeShift.checkInAt)} · Đầu ca:{' '}
                    {formatVND(activeShift.openingCash)}
                  </p>
                </div>
              ) : (
                <div className="mt-1.5">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Chưa Check-in ca làm việc
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {canCheckInOut
                      ? 'Bấm "Check-in vào ca" trước khi mở két để ghi nhận giờ công và tiền bàn giao đầu ca.'
                      : 'Tài khoản hiện tại không có quyền mở két / chốt ca (chỉ Thu ngân hoặc Quản lý thực hiện).'}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!activeShift ? (
                <button
                  type="button"
                  disabled={!canCheckInOut}
                  onClick={openCheckInModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-45 whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Check-in vào ca
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canCheckInOut}
                  onClick={openCheckOutModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Check-out &amp; Chốt ca
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
            <div>
              <p className="text-slate-500">Đơn trong ca</p>
              <p className="font-mono-tabular font-bold text-slate-900 text-sm mt-0.5">
                {shiftTotals.orderCount} đơn
              </p>
            </div>
            <div>
              <p className="text-slate-500">Bán tiền mặt</p>
              <p className="font-mono-tabular font-bold text-emerald-700 text-sm mt-0.5">
                +{formatVND(shiftTotals.cashSales)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Chuyển khoản</p>
              <p className="font-mono-tabular font-bold text-teal-700 text-sm mt-0.5">
                {formatVND(shiftTotals.transferSales)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Két dự kiến hiện tại</p>
              <p className="font-mono-tabular font-bold text-slate-900 text-sm mt-0.5">
                {formatVND(shiftTotals.expectedCash)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Staff Accounts & Permissions Table — visible ONLY to staffAdmin / Owner */}
      {canManageStaff && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Danh sách nhân viên &amp; Phân quyền ({staffMembers.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tạo tài khoản thu ngân, thủ kho và giới hạn quyền huỷ đơn, sửa giá, xuất báo cáo.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddStaff}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm nhân viên
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Họ tên</th>
                  <th className="py-2.5 px-4">Vai trò</th>
                  <th className="py-2.5 px-4">Quyền được cấp</th>
                  <th className="py-2.5 px-4">Mã PIN</th>
                  <th className="py-2.5 px-4">Trạng thái</th>
                  <th className="py-2.5 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {staffMembers.map((m) => {
                  const isCurrent = m.id === currentStaff.id;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-900">
                          {m.name}
                          {isCurrent && (
                            <span className="ml-2 text-xs font-medium text-teal-700">· Đang trực</span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 font-mono-tabular">
                          {m.phone || 'Chưa nhập SĐT'}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                        {ROLE_LABELS[m.role]}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-md">
                        {m.role === 'owner'
                          ? 'Toàn quyền quản trị'
                          : m.permissions.length > 0
                            ? m.permissions.map((p) => PERMISSION_LABELS[p].label).join(' · ')
                            : 'Không có quyền'}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono-tabular whitespace-nowrap">
                        {m.pinHash ? (
                          <span className="text-emerald-700 font-medium">Đã bảo vệ PIN</span>
                        ) : (
                          <span className="text-slate-400">Chưa đặt</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            m.active ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {m.active ? 'Đang hoạt động' : 'Tạm khoá'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditStaff(m)}
                            title="Sửa phân quyền & PIN"
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {!isCurrent &&
                            (confirmDeleteId === m.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = onDeleteStaffMember(m.id);
                                    if (!res.ok) {
                                      setStaffNotice(res.message);
                                    }
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded"
                                >
                                  Xoá
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[11px] text-slate-600 bg-slate-100 rounded"
                                >
                                  Huỷ
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(m.id)}
                                title="Xoá nhân viên"
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Shift Check-in / Check-out History */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {canManageStaff
                ? `Lịch sử Check-in / Check-out ca làm việc (${visibleShiftClosings.length})`
                : `Lịch sử Check-in / Check-out ca của tôi (${visibleShiftClosings.length})`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Lưu đầy đủ giờ vào ca, giờ ra ca, doanh thu theo ca và chênh lệch tiền mặt bàn giao
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportShiftsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Xuất CSV lịch sử ca
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4">Mã ca</th>
                <th className="py-2.5 px-4">Nhân viên</th>
                <th className="py-2.5 px-4">Check-in</th>
                <th className="py-2.5 px-4">Check-out</th>
                <th className="py-2.5 px-4 text-right">Đầu ca</th>
                <th className="py-2.5 px-4 text-right">Dự kiến két</th>
                <th className="py-2.5 px-4 text-right">Thực tế két</th>
                <th className="py-2.5 px-4 text-right">Chênh lệch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {visibleShiftClosings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                    Chưa có biên bản Check-out ca nào. Hãy bấm &ldquo;Check-in vào ca&rdquo; và
                    &ldquo;Check-out &amp; Chốt ca&rdquo; khi kết thúc ca làm việc.
                  </td>
                </tr>
              ) : (
                visibleShiftClosings.map((sc) => (
                  <tr key={sc.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900">
                      {sc.id}
                      {sc.shiftLabel ? (
                        <span className="block text-[11px] font-sans font-medium text-teal-700">
                          {sc.shiftLabel}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium text-slate-800">
                      {sc.staffName || 'Thu ngân'}
                      {sc.note ? (
                        <p className="text-[11px] text-slate-500 font-normal">{sc.note}</p>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {sc.checkInAt ? formatDateTime(sc.checkInAt) : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(sc.closedAt)}
                      {typeof sc.durationMinutes === 'number' && (
                        <span className="block text-[11px] text-slate-400">
                          {sc.durationMinutes} phút
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-xs">
                      {formatVND(sc.openingCash)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-xs">
                      {formatVND(sc.expectedCash)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-xs font-semibold text-slate-900">
                      {formatVND(sc.actualCash)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono-tabular text-xs font-semibold whitespace-nowrap ${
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
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Check-in Modal */}
      {checkInModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Check-in vào ca bán hàng</h3>
              <button
                type="button"
                onClick={() => setCheckInModalOpen(false)}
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
                  placeholder="Hoặc nhập tên ca tuỳ chỉnh (VD: Ca Gãy, Ca Cuối tuần)..."
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nhân viên nhận ca
                </label>
                {canManageStaff ? (
                  <select
                    value={checkInStaffId}
                    onChange={(e) => setCheckInStaffId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {staffMembers
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({ROLE_LABELS[m.role]})
                        </option>
                      ))}
                  </select>
                ) : (
                  <div className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-800">
                    {currentStaff.name} ({ROLE_LABELS[currentStaff.role]})
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tiền mặt kiểm nhận đầu ca (đ)
                </label>
                <input
                  type="number"
                  min={0}
                  value={checkInCash}
                  onChange={(e) => setCheckInCash(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ghi chú đầu ca
                </label>
                <input
                  type="text"
                  value={checkInNote}
                  onChange={(e) => setCheckInNote(e.target.value)}
                  placeholder="Ví dụ: Đủ tiền lẻ thối khách..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {checkInError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {checkInError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCheckInModalOpen(false)}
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

      {/* Check-out Modal */}
      {checkOutModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                Check-out ca &amp; Kiểm két bàn giao
              </h3>
              <button
                type="button"
                onClick={() => setCheckOutModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmCheckOut} className="p-5 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-1.5 text-xs">
                {activeShift && (
                  <div className="flex justify-between pb-1.5 border-b border-slate-200 font-medium text-slate-800">
                    <span>Ca {activeShift.id} · {activeShift.staffName}</span>
                    <span className="font-mono-tabular">{formatTimeOnly(activeShift.checkInAt)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Tiền đầu ca</span>
                  <span className="font-mono-tabular">{formatVND(shiftTotals.opening)}</span>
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

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tiền mặt đếm thực tế khi Check-out (đ)
                </label>
                <input
                  type="number"
                  min={0}
                  value={actualCashInput}
                  onChange={(e) => setActualCashInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
                <p
                  className={`text-xs font-mono-tabular mt-1.5 font-medium ${
                    shiftDiff === 0
                      ? 'text-emerald-700'
                      : shiftDiff > 0
                        ? 'text-teal-700'
                        : 'text-red-600'
                  }`}
                >
                  Chênh lệch:{' '}
                  {shiftDiff === 0
                    ? 'Khớp quỹ (0 đ)'
                    : shiftDiff > 0
                      ? `Thừa +${formatVND(shiftDiff)}`
                      : `Thiếu ${formatVND(shiftDiff)}`}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ghi chú bàn giao ca sau
                </label>
                <input
                  type="text"
                  value={checkOutNote}
                  onChange={(e) => setCheckOutNote(e.target.value)}
                  placeholder="Ví dụ: Đã kiểm đủ tiền, chuyển ca chiều..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              {checkOutError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {checkOutError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCheckOutModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                >
                  Xác nhận Check-out ca
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Staff & Permissions Modal */}
      {canManageStaff && staffModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingStaff ? `Phân quyền · ${editingStaff.name}` : 'Thêm nhân viên mới'}
              </h3>
              <button
                type="button"
                onClick={() => setStaffModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Họ tên nhân viên *
                  </label>
                  <input
                    type="text"
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Số điện thoại
                  </label>
                  <input
                    type="text"
                    value={staffPhone}
                    onChange={(e) => setStaffPhone(e.target.value)}
                    placeholder="090..."
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nhóm vai trò
                  </label>
                  <select
                    value={staffRole}
                    onChange={(e) => handleRoleChange(e.target.value as StaffRole)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="owner">Chủ cửa hàng / Quản lý</option>
                    <option value="cashier">Thu ngân bán hàng</option>
                    <option value="warehouse">Thủ kho / Kiểm hàng</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1 flex items-center gap-1">
                    <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                    <span>
                      {editingStaff?.pinHash ? 'Đổi mã PIN mới (4–6 số)' : 'Đặt mã PIN (4–6 số)'}
                    </span>
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={staffPin}
                    onChange={(e) => {
                      setStaffPin(e.target.value.replace(/[^\d]/g, ''));
                      setClearPinFlag(false);
                    }}
                    placeholder={
                      editingStaff?.pinHash ? 'Để trống nếu giữ PIN cũ' : 'Không bắt buộc'
                    }
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  {editingStaff?.pinHash && (
                    <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearPinFlag}
                        onChange={(e) => {
                          setClearPinFlag(e.target.checked);
                          if (e.target.checked) setStaffPin('');
                        }}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                      />
                      <span>Xoá mã PIN (mở không cần PIN)</span>
                    </label>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Chi tiết quyền hạn được phép sử dụng
                </label>
                {staffRole === 'owner' ? (
                  <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-3 py-2">
                    Vai trò Chủ cửa hàng mặc định có toàn bộ 8 quyền hạn trong hệ thống.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {ALL_STAFF_PERMISSIONS.map((perm) => (
                      <label
                        key={perm}
                        className="flex items-start gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md cursor-pointer hover:bg-slate-100/70"
                      >
                        <input
                          type="checkbox"
                          checked={staffPerms.includes(perm)}
                          onChange={() => togglePerm(perm)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                        />
                        <span className="text-xs">
                          <strong className="block text-slate-900">
                            {PERMISSION_LABELS[perm].label}
                          </strong>
                          <span className="text-[11px] text-slate-500">
                            {PERMISSION_LABELS[perm].desc}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {editingStaff && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={staffActive}
                    onChange={(e) => setStaffActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>Tài khoản đang hoạt động (bỏ chọn để tạm khoá nhân viên nghỉ việc)</span>
                </label>
              )}

              {staffError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {staffError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setStaffModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Lưu nhân viên
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
