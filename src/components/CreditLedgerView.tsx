import { useDeferredValue, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { BankPaymentEvent, Customer, DebtTransaction, StoreSettings } from '../types/store';
import { findMatchingBankPayment } from '../utils/bankPaymentMatch';
import {
  downloadCsv,
  formatCsvCodeCell,
  formatDateOnly,
  formatDateTime,
  formatVND,
} from '../utils/format';
import {
  buildQrForBankAccount,
  getPrimaryBankAccount,
  getQrProviderMeta,
  getStoreBankAccounts,
} from '../utils/vietqr';
import { QrCodeSvg } from './QrCodeSvg';

interface CreditLedgerViewProps {
  customers: Customer[];
  debtTransactions: DebtTransaction[];
  settings: StoreSettings;
  onAddCustomer: (data: {
    name: string;
    phone: string;
    address: string;
    initialDebt?: number;
  }) => void;
  onUpdateCustomer: (
    customerId: string,
    patch: { name: string; phone: string; address: string }
  ) => void;
  onDeleteCustomer: (customerId: string) => void;
  onAddManualDebtCharge: (customerId: string, amount: number, note: string) => void;
  onRecordDebtPayment: (
    customerId: string,
    amount: number,
    note: string,
    paymentMethod?: 'cash' | 'transfer'
  ) => void;
  onPrintTransferQr: (params: { amount: number; reference: string; accountId?: string }) => void;
  onPaymentCollected?: (params: {
    amount: number;
    paymentMethod: 'cash' | 'transfer';
    customerName: string;
    skipSpeaker?: boolean;
  }) => void;
  recentBankPayments?: BankPaymentEvent[];
  onSimulateBankPayment?: (opts: {
    amount: number;
    reference?: string;
    bankName?: string;
  }) => Promise<BankPaymentEvent | null>;
}

export function CreditLedgerView({
  customers,
  debtTransactions,
  settings,
  onAddCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onAddManualDebtCharge,
  onRecordDebtPayment,
  onPrintTransferQr,
  onPaymentCollected,
  recentBankPayments = [],
  onSimulateBankPayment,
}: CreditLedgerViewProps) {
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'owing' | 'settled'>('all');

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [initialDebt, setInitialDebt] = useState('');
  const [addError, setAddError] = useState('');

  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer'>('cash');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');
  const [selectedBankId, setSelectedBankId] = useState('');
  const [payQrSessionStartIso, setPayQrSessionStartIso] = useState<string>(() =>
    new Date().toISOString()
  );
  const [simulatingDebtQr, setSimulatingDebtQr] = useState(false);

  const storeBankAccounts = useMemo(() => getStoreBankAccounts(settings), [settings]);
  const activePayAccount = useMemo(
    () => getPrimaryBankAccount(settings, selectedBankId || undefined),
    [settings, selectedBankId]
  );
  const activeQrMeta = useMemo(
    () => getQrProviderMeta(activePayAccount?.qrType),
    [activePayAccount?.qrType]
  );

  const [chargingCustomer, setChargingCustomer] = useState<Customer | null>(null);
  const [chargeAmount, setChargeAmount] = useState('');
  const [chargeNote, setChargeNote] = useState('');
  const [chargeError, setChargeError] = useState('');

  const totalDebt = useMemo(
    () => customers.reduce((sum, c) => sum + c.balance, 0),
    [customers]
  );
  const debtorsCount = useMemo(
    () => customers.filter((c) => c.balance > 0).length,
    [customers]
  );

  const deferredSearch = useDeferredValue(search);

  const filteredCustomers = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return customers.filter((c) => {
      if (filterStatus === 'owing' && c.balance <= 0) return false;
      if (filterStatus === 'settled' && c.balance > 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    });
  }, [customers, deferredSearch, filterStatus]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setName('');
    setPhone('');
    setAddress('');
    setInitialDebt('');
    setAddError('');
    setIsAddOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setEditingCustomer(c);
    setName(c.name);
    setPhone(c.phone);
    setAddress(c.address);
    setInitialDebt('');
    setAddError('');
    setIsAddOpen(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setAddError('Vui lòng nhập tên khách hàng.');
      return;
    }
    if (editingCustomer) {
      onUpdateCustomer(editingCustomer.id, { name, phone, address });
    } else {
      const opening = Math.max(0, Number(initialDebt.replace(/[^\d]/g, '')) || 0);
      onAddCustomer({ name, phone, address, initialDebt: opening });
    }
    setIsAddOpen(false);
  };

  const handleConfirmPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingCustomer) return;
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayError('Số tiền khách trả phải lớn hơn 0 đ.');
      return;
    }
    if (amount > payingCustomer.balance) {
      setPayError(
        `Số tiền thu không được vượt quá dư nợ hiện tại (${formatVND(payingCustomer.balance)}).`
      );
      return;
    }
    const collectedAmount = Math.round(amount);
    const alreadyAnnounced = Boolean(matchedPayBankPayment);
    onRecordDebtPayment(payingCustomer.id, collectedAmount, payNote, payMethod);
    onPaymentCollected?.({
      amount: collectedAmount,
      paymentMethod: payMethod,
      customerName: payingCustomer.name,
      skipSpeaker: alreadyAnnounced,
    });
    setPayError('');
    setPayingCustomer(null);
    setPayAmount('');
    setPayNote('');
  };

  const handleConfirmCharge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chargingCustomer) return;
    const amount = Number(chargeAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setChargeError('Số tiền ghi nợ thêm phải lớn hơn 0 đ.');
      return;
    }
    onAddManualDebtCharge(chargingCustomer.id, Math.round(amount), chargeNote);
    setChargeError('');
    setChargingCustomer(null);
    setChargeAmount('');
    setChargeNote('');
  };

  const handleExportCsv = () => {
    const headers = [
      'STT',
      'Tên khách hàng',
      'Số điện thoại',
      'Địa chỉ',
      'Dư nợ hiện tại (đ)',
      'Trạng thái nợ',
      'Cập nhật gần nhất',
    ];
    const rows = filteredCustomers.map((c, idx) => [
      idx + 1,
      c.name,
      formatCsvCodeCell(c.phone),
      c.address || '',
      c.balance,
      c.balance > 0 ? 'Đang ghi nợ' : 'Đã tất toán',
      formatDateOnly(c.updatedAt),
    ]);
    const filteredDebtSum = filteredCustomers.reduce((s, c) => s + c.balance, 0);
    downloadCsv(`so-ghi-no-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, {
      summaryRows: [
        [
          '',
          'TỔNG CÔNG NỢ',
          `${filteredCustomers.length} khách`,
          '',
          filteredDebtSum,
          '',
          '',
        ],
      ],
    });
  };

  const parsedPayAmount = Number(payAmount) || 0;
  const matchedPayBankPayment = useMemo(() => {
    if (
      !payingCustomer ||
      payMethod !== 'transfer' ||
      parsedPayAmount <= 0 ||
      recentBankPayments.length === 0
    ) {
      return null;
    }
    return findMatchingBankPayment(recentBankPayments, {
      amount: parsedPayAmount,
      reference: `TRA-NO-${payingCustomer.id.toUpperCase()}`,
      sinceIso: payQrSessionStartIso,
    });
  }, [payingCustomer, payMethod, parsedPayAmount, recentBankPayments, payQrSessionStartIso]);

  return (
    <div className="space-y-5">
      {/* Top KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Tổng công nợ phải thu</p>
          <p
            className={`font-mono-tabular text-xl font-bold mt-1 ${
              totalDebt > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            {formatVND(totalDebt)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Khách hàng đang ghi nợ</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {debtorsCount} / {customers.length} khách
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500">Sổ khách quen</p>
            <p className="text-sm font-medium text-slate-900 mt-1">Quản lý &amp; thêm mới</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Thêm khách
            </button>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên khách, số điện thoại hoặc địa chỉ..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'owing', label: 'Đang nợ' },
              { id: 'settled', label: 'Đã tất toán' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterStatus(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filterStatus === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: Customers Table + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
            <h2 className="text-sm font-semibold text-slate-900">
              Danh sách khách hàng ({filteredCustomers.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Khách hàng</th>
                  <th className="py-2.5 px-4">Liên hệ</th>
                  <th className="py-2.5 px-4 text-right">Dư nợ hiện tại</th>
                  <th className="py-2.5 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-500 text-sm">
                      Không có khách hàng nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.map((customer) => (
                    <tr key={customer.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{customer.name}</p>
                        {customer.address && (
                          <p className="text-xs text-slate-500 mt-0.5">{customer.address}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {customer.phone || '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span
                          className={`font-mono-tabular font-semibold ${
                            customer.balance > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {customer.balance > 0 ? formatVND(customer.balance) : 'Đã tất toán'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setChargingCustomer(customer);
                              setChargeAmount('');
                              setChargeNote('');
                              setChargeError('');
                            }}
                            title="Ghi nợ thêm"
                            className="p-1.5 text-amber-700 hover:bg-amber-50 rounded transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(customer)}
                            title="Sửa thông tin"
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {customer.balance <= 0 && (
                            <button
                              type="button"
                              onClick={() => onDeleteCustomer(customer.id)}
                              title="Xoá khách hàng"
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={customer.balance <= 0}
                            onClick={() => {
                              setPayingCustomer(customer);
                              setPayAmount(String(customer.balance));
                              setPayMethod('cash');
                              setPayNote('');
                              setPayError('');
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors ml-1"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Thu nợ
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
            <h2 className="text-sm font-semibold text-slate-900">Lịch sử ghi nợ &amp; trả nợ</h2>
          </div>
          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {debtTransactions.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Chưa có giao dịch công nợ nào.
              </p>
            ) : (
              debtTransactions.map((tx) => {
                const customer = customers.find((c) => c.id === tx.customerId);
                return (
                  <div key={tx.id} className="px-4 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {customer?.name ?? 'Khách hàng'}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tx.type === 'charge' ? 'Ghi nợ' : 'Thanh toán nợ'} · {tx.note}
                      </p>
                      <p className="text-xs text-slate-400 font-mono-tabular mt-0.5">
                        {formatDateTime(tx.createdAt)}
                        {tx.invoiceId ? ` · ${tx.invoiceId}` : ''}
                      </p>
                    </div>
                    <span
                      className={`font-mono-tabular text-sm font-semibold whitespace-nowrap ${
                        tx.type === 'charge' ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {tx.type === 'charge' ? '+' : '-'}
                      {formatVND(tx.amount)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Add / Edit Customer Modal */}
      {isAddOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingCustomer ? 'Cập nhật thông tin khách hàng' : 'Thêm khách hàng mới'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tên khách hàng
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ví dụ: Chú Tư Bảo Vệ"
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
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="09xx xxx xxx"
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Địa chỉ</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Số nhà, hẻm..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {!editingCustomer && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nợ cũ chuyển từ sổ giấy (đ, tuỳ chọn)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={initialDebt}
                    onChange={(e) => setInitialDebt(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              )}
              {addError && <p className="text-xs font-medium text-red-600">{addError}</p>}
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  {editingCustomer ? 'Lưu thay đổi' : 'Lưu khách hàng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Debt Charge Modal */}
      {chargingCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Ghi nợ bổ sung</h3>
              <button
                type="button"
                onClick={() => setChargingCustomer(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmCharge} className="p-5 space-y-4">
              <div>
                <p className="text-sm font-medium text-slate-900">{chargingCustomer.name}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Dư nợ hiện tại:{' '}
                  <strong className="font-mono-tabular text-amber-700">
                    {formatVND(chargingCustomer.balance)}
                  </strong>
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Số tiền ghi nợ thêm (đ)
                </label>
                <input
                  type="number"
                  min={1000}
                  step={500}
                  value={chargeAmount}
                  onChange={(e) => setChargeAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lý do</label>
                <input
                  type="text"
                  value={chargeNote}
                  onChange={(e) => setChargeNote(e.target.value)}
                  placeholder="Ví dụ: Lấy thêm 2 bình nước..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {chargeError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {chargeError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setChargingCustomer(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 rounded-md hover:bg-amber-700"
                >
                  Xác nhận ghi nợ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Debt Modal (with Transfer VietQR exact amount support) */}
      {payingCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Thu tiền công nợ</h3>
              <button
                type="button"
                onClick={() => setPayingCustomer(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmPayment} className="p-5 space-y-4">
              <div>
                <p className="text-sm font-medium text-slate-900">{payingCustomer.name}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Đang nợ:{' '}
                  <strong className="font-mono-tabular text-amber-700">
                    {formatVND(payingCustomer.balance)}
                  </strong>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setPayMethod('cash')}
                  className={`py-1.5 text-xs font-medium rounded transition-colors ${
                    payMethod === 'cash'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tiền mặt
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPayMethod('transfer');
                    setPayQrSessionStartIso(new Date().toISOString());
                  }}
                  className={`py-1.5 text-xs font-medium rounded transition-colors ${
                    payMethod === 'transfer'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Chuyển khoản QR
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    Số tiền khách trả (đ)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setPayAmount(String(payingCustomer.balance));
                      setPayError('');
                    }}
                    className="text-[11px] font-medium text-teal-700 hover:underline"
                  >
                    Trả hết ({formatVND(payingCustomer.balance)})
                  </button>
                </div>
                <input
                  type="number"
                  min={1000}
                  max={payingCustomer.balance}
                  value={payAmount}
                  onChange={(e) => {
                    setPayAmount(e.target.value);
                    setPayError('');
                  }}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
              </div>

              {payMethod === 'transfer' && !activePayAccount && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                  Chưa cấu hình tài khoản ngân hàng / ví QR trong mục Báo cáo &amp; Cài đặt nên chưa
                  thể tạo mã QR thu nợ.
                </p>
              )}

              {payMethod === 'transfer' && activePayAccount && parsedPayAmount > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                  {storeBankAccounts.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {storeBankAccounts.map((acc) => {
                        const meta = getQrProviderMeta(acc.qrType);
                        const isActive = activePayAccount.id === acc.id;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => setSelectedBankId(acc.id)}
                            className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                              isActive
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {meta.shortLabel} · {acc.bankName || acc.accountNumber || acc.merchantId}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <QrCodeSvg
                      value={buildQrForBankAccount({
                        account: activePayAccount,
                        fallbackSettings: settings,
                        amount: parsedPayAmount,
                        purpose: `TRA NO ${payingCustomer.name}`,
                      })}
                      size={88}
                      label={`Mã ${activeQrMeta.shortLabel} thu nợ`}
                    />
                    <div className="text-xs space-y-0.5 min-w-0 flex-1">
                      <p className="font-semibold text-slate-800">
                        Mã {activeQrMeta.shortLabel} thu nợ
                      </p>
                      <p className="text-slate-600">
                        {activePayAccount.bankName || activeQrMeta.shortLabel} ·{' '}
                        <span className="font-mono-tabular">
                          {activePayAccount.accountNumber || activePayAccount.merchantId}
                        </span>
                      </p>
                      <p className="font-mono-tabular font-semibold text-teal-700">
                        {formatVND(parsedPayAmount)}
                      </p>
                    </div>
                  </div>
                  {matchedPayBankPayment && (
                    <div className="bg-emerald-50 border border-emerald-300 rounded px-2.5 py-2 flex items-center gap-2 text-xs text-emerald-900">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        Đã nhận {formatVND(matchedPayBankPayment.amount)} qua{' '}
                        {matchedPayBankPayment.bankName}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onPrintTransferQr({
                        amount: parsedPayAmount,
                        reference: `TRA-NO-${payingCustomer.id.toUpperCase()}`,
                        accountId: activePayAccount.id,
                      })
                    }
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 rounded hover:bg-teal-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    In phiếu QR thu nợ ({formatVND(parsedPayAmount)})
                  </button>
                  {onSimulateBankPayment && !matchedPayBankPayment && (
                    <button
                      type="button"
                      disabled={simulatingDebtQr}
                      onClick={() => {
                        setSimulatingDebtQr(true);
                        void onSimulateBankPayment({
                          amount: parsedPayAmount,
                          reference: `TRA-NO-${payingCustomer.id.toUpperCase()}`,
                          bankName: activePayAccount.bankName || activeQrMeta.shortLabel,
                        }).finally(() => setSimulatingDebtQr(false));
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {simulatingDebtQr ? 'Đang báo nhận tiền...' : 'Giả lập nhận tiền QR thu nợ'}
                    </button>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Tiền mặt hoặc chuyển khoản..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {payError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {payError}
                </p>
              )}
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPayingCustomer(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Xác nhận thu nợ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
