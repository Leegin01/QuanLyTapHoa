import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Clock,
  Coffee,
  Download,
  FolderOpen,
  HardDrive,
  Package,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { QrCodeSvg } from './QrCodeSvg';
import { SystemEnvPanel } from './SystemEnvPanel';
import {
  CashbookEntry,
  Customer,
  Invoice,
  Product,
  QrPaymentProvider,
  StoreBankAccount,
  StoreSettings,
} from '../types/store';
import {
  ReportPeriod,
  computeCategoryPerformance,
  computeDailyRevenueSeries,
  computeInventoryValuation,
  computePeakHours,
  computePeriodSummary,
  computeTopProducts,
  filterInvoicesByPeriod,
} from '../utils/analytics';
import {
  downloadCsv,
  formatDateTime,
  formatVND,
  getExpiryStatus,
} from '../utils/format';
import {
  QR_PAYMENT_PROVIDERS,
  VIETNAM_BANKS,
  buildPaymentQrPayload,
  getPrimaryBankAccount,
  getQrProviderMeta,
  getStoreBankAccounts,
} from '../utils/vietqr';
import { LocalStorageMetadata } from '../utils/windowsLocalStorage';
import { computeOperationalAlerts } from '../utils/storeOperations';

interface ReportsViewProps {
  products: Product[];
  invoices: Invoice[];
  customers: Customer[];
  cashbookEntries: CashbookEntry[];
  settings: StoreSettings;
  onUpdateSettings: (settings: StoreSettings) => void;
  onExportBackup: () => string;
  onImportBackup: (jsonText: string) => boolean;
  onOpenResetModal: () => void;
  onOpenHardwareModal?: () => void;
  printerLabel?: string;
  printerConnected?: boolean;
  onOpenWindowsUpdateModal?: () => void;
  localStorageMeta?: LocalStorageMetadata;
  onLinkWindowsFolder?: () => Promise<{ ok: boolean; importedPayload?: string | null; message: string }>;
  onUnlinkWindowsFolder?: () => Promise<void>;
  onOpenWindowsDataFolder?: () => Promise<boolean>;
  onNavigateInventory?: (filter: 'all' | 'outOfStock' | 'lowStock' | 'expiring') => void;
  onNavigateCredit?: () => void;
  isAdmin?: boolean;
  cafeOccupiedCount?: number;
  adminEnvToken?: string | null;
  onAdminEnvTokenChange?: (token: string | null) => void;
  hasExeUpdate?: boolean;
  exeUpdateVersion?: string | null;
  systemUpdateState?: {
    phase: 'idle' | 'checking' | 'downloading' | 'installing' | 'success' | 'up-to-date' | 'error';
    message?: string | null;
    progressPercent?: number;
    transferredBytes?: number;
    totalBytes?: number;
    downloadUrl?: string | null;
    downloadName?: string | null;
  };
}

const REPORT_PERIOD_OPTIONS: Array<{ id: ReportPeriod; label: string }> = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7days', label: '7 ngày' },
  { id: '30days', label: '30 ngày' },
  { id: 'month', label: 'Tháng này' },
  { id: 'all', label: 'Tất cả' },
];

const BANK_GROUPS: Array<{
  key: 'vietnam' | 'digital' | 'wallet' | 'international' | 'thailand';
  label: string;
}> = [
  { key: 'vietnam', label: 'Ngân hàng thương mại Việt Nam' },
  { key: 'digital', label: 'Ngân hàng số' },
  { key: 'wallet', label: 'Ví điện tử / Mobile Money' },
  { key: 'thailand', label: 'Ngân hàng Thái Lan (ThaiQR)' },
  { key: 'international', label: 'Ngân hàng liên doanh & quốc tế tại VN' },
];

export function ReportsView({
  products,
  invoices,
  customers,
  cashbookEntries,
  settings,
  onUpdateSettings,
  onExportBackup,
  onImportBackup,
  onOpenResetModal,
  onOpenHardwareModal,
  printerLabel,
  printerConnected,
  onOpenWindowsUpdateModal,
  localStorageMeta,
  onLinkWindowsFolder,
  onUnlinkWindowsFolder,
  onOpenWindowsDataFolder,
  onNavigateInventory,
  onNavigateCredit,
  isAdmin = false,
  cafeOccupiedCount = 0,
  adminEnvToken = null,
  onAdminEnvTokenChange,
  hasExeUpdate = false,
  exeUpdateVersion = null,
  systemUpdateState,
}: ReportsViewProps) {
  const [period, setPeriod] = useState<ReportPeriod>('all');
  const [topSortBy, setTopSortBy] = useState<'revenue' | 'quantity'>('revenue');
  const [storeName, setStoreName] = useState(settings.storeName);
  const [phone, setPhone] = useState(settings.phone);
  const [address, setAddress] = useState(settings.address);
  const [savedNotice, setSavedNotice] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [backupNotice, setBackupNotice] = useState('');
  const [backupError, setBackupError] = useState(false);
  const [storageActionNotice, setStorageActionNotice] = useState('');
  const [storageActionError, setStorageActionError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Multi-bank / multi-QR editor state
  const configuredAccounts = useMemo(() => getStoreBankAccounts(settings), [settings]);
  const primaryAccount = useMemo(() => getPrimaryBankAccount(settings), [settings]);

  const [showAccountForm, setShowAccountForm] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [formQrType, setFormQrType] = useState<QrPaymentProvider>('vietqr');
  const [formBankName, setFormBankName] = useState(VIETNAM_BANKS[0].name);
  const [formAccountNumber, setFormAccountNumber] = useState('');
  const [formAccountOwner, setFormAccountOwner] = useState('');
  const [formMerchantId, setFormMerchantId] = useState('');
  const [formTerminalId, setFormTerminalId] = useState('');
  const [accountFormError, setAccountFormError] = useState('');

  useEffect(() => {
    setStoreName(settings.storeName);
    setPhone(settings.phone);
    setAddress(settings.address);
  }, [settings]);

  const periodInvoices = useMemo(
    () => filterInvoicesByPeriod(invoices, period),
    [invoices, period]
  );

  const summary = useMemo(
    () =>
      computePeriodSummary({
        invoices,
        cashbookEntries,
        customers,
        period,
      }),
    [invoices, cashbookEntries, customers, period]
  );

  const chartDaysCount = period === '30days' ? 14 : period === 'month' ? 14 : 7;

  const dailySeries = useMemo(
    () => computeDailyRevenueSeries(invoices, chartDaysCount),
    [invoices, chartDaysCount]
  );

  const maxDailyRevenue = Math.max(1, ...dailySeries.map((d) => d.revenue));

  const categoryBreakdown = useMemo(
    () => computeCategoryPerformance(periodInvoices, products),
    [periodInvoices, products]
  );

  const topProducts = useMemo(
    () => computeTopProducts(periodInvoices, topSortBy, 8),
    [periodInvoices, topSortBy]
  );

  const peakHours = useMemo(() => computePeakHours(periodInvoices), [periodInvoices]);

  const inventoryValuation = useMemo(() => computeInventoryValuation(products), [products]);

  const operationalAlerts = useMemo(
    () =>
      computeOperationalAlerts({
        summary,
        inventoryValuation,
      }),
    [summary, inventoryValuation]
  );

  const alertProducts = useMemo(
    () =>
      products
        .filter((p) => {
          const exp = getExpiryStatus(p.expiryDate);
          return p.stock <= p.minStock || exp.tone === 'warning' || exp.tone === 'danger';
        })
        .sort((a, b) => a.stock - b.stock),
    [products]
  );

  const paymentSplit = useMemo(() => {
    const total = Math.max(
      1,
      summary.cashRevenue + summary.transferRevenue + summary.creditRevenue
    );
    const hasRevenue =
      summary.cashRevenue + summary.transferRevenue + summary.creditRevenue > 0;
    return [
      {
        id: 'cash',
        label: 'Tiền mặt',
        amount: summary.cashRevenue,
        pct: hasRevenue ? Math.round((summary.cashRevenue / total) * 1000) / 10 : 0,
        barClass: 'bg-emerald-600',
      },
      {
        id: 'transfer',
        label: 'Chuyển khoản',
        amount: summary.transferRevenue,
        pct: hasRevenue ? Math.round((summary.transferRevenue / total) * 1000) / 10 : 0,
        barClass: 'bg-blue-600',
      },
      {
        id: 'credit',
        label: 'Ghi nợ',
        amount: summary.creditRevenue,
        pct: hasRevenue ? Math.round((summary.creditRevenue / total) * 1000) / 10 : 0,
        barClass: 'bg-amber-500',
      },
    ];
  }, [summary]);

  const handleExportReportCsv = () => {
    const periodLabel =
      REPORT_PERIOD_OPTIONS.find((opt) => opt.id === period)?.label ?? 'Tất cả';
    const headers = [
      'Nhóm báo cáo',
      'Chỉ tiêu / Danh mục / Sản phẩm',
      'Số lượng / Số đơn',
      'Doanh thu (đ)',
      'Giá vốn / Chi phí (đ)',
      'Lợi nhuận (đ)',
      'Biên lãi / Tỷ trọng (%)',
    ];
    const rows: Array<Array<string | number>> = [
      ['Tổng quan', `Kỳ báo cáo: ${periodLabel}`, summary.invoiceCount, summary.revenue, summary.totalCost, summary.grossProfit, summary.grossMarginPct],
      ['Tổng quan', 'Chi phí vận hành', '', '', summary.expenses, -summary.expenses, ''],
      ['Tổng quan', 'Thu nhập khác', '', summary.otherIncome, '', summary.otherIncome, ''],
      ['Tổng quan', 'Lợi nhuận ròng', '', '', '', summary.netProfit, ''],
      ['Thanh toán', 'Tiền mặt', '', summary.cashRevenue, '', '', paymentSplit[0].pct],
      ['Thanh toán', 'Chuyển khoản', '', summary.transferRevenue, '', '', paymentSplit[1].pct],
      ['Thanh toán', 'Ghi nợ', '', summary.creditRevenue, '', '', paymentSplit[2].pct],
      ...categoryBreakdown.map((c) => [
        'Danh mục',
        c.category,
        '',
        c.revenue,
        c.cost,
        c.profit,
        c.marginPct,
      ]),
      ...topProducts.map((p) => [
        'Sản phẩm nổi bật',
        p.name,
        p.quantity,
        p.revenue,
        Math.max(0, p.revenue - p.profit),
        p.profit,
        p.marginPct,
      ]),
      [
        'Định giá kho',
        `Tổng ${inventoryValuation.totalSkus} SKU`,
        inventoryValuation.totalUnits,
        inventoryValuation.totalRetailValue,
        inventoryValuation.totalCostValue,
        inventoryValuation.expectedGrossProfit,
        inventoryValuation.avgMarginPct,
      ],
    ];
    downloadCsv(`bao-cao-${period}-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const formQrMeta = getQrProviderMeta(formQrType);

  const previewQrPayload = useMemo(() => {
    const cleanAcc = formAccountNumber.trim();
    const cleanMerchant = formMerchantId.trim();
    if (!cleanAcc && !cleanMerchant) return '';
    return buildPaymentQrPayload({
      qrType: formQrType,
      bankName: formBankName,
      accountNumber: cleanAcc,
      accountOwner: formAccountOwner.trim(),
      merchantId: cleanMerchant || undefined,
      terminalId: formTerminalId.trim() || undefined,
      amount: 50000,
      purpose: 'TEST QR',
    });
  }, [
    formQrType,
    formBankName,
    formAccountNumber,
    formAccountOwner,
    formMerchantId,
    formTerminalId,
  ]);

  const resetAccountForm = () => {
    setShowAccountForm(false);
    setEditingAccountId(null);
    setFormQrType('vietqr');
    setFormBankName(VIETNAM_BANKS[0].name);
    setFormAccountNumber('');
    setFormAccountOwner('');
    setFormMerchantId('');
    setFormTerminalId('');
    setAccountFormError('');
  };

  const openAddAccountForm = () => {
    setEditingAccountId(null);
    setFormQrType('vietqr');
    setFormBankName(VIETNAM_BANKS[0].name);
    setFormAccountNumber('');
    setFormAccountOwner(primaryAccount?.accountOwner || '');
    setFormMerchantId('');
    setFormTerminalId('');
    setAccountFormError('');
    setShowAccountForm(true);
  };

  const openEditAccountForm = (acc: StoreBankAccount) => {
    setEditingAccountId(acc.id);
    setFormQrType(acc.qrType);
    setFormBankName(acc.bankName || VIETNAM_BANKS[0].name);
    setFormAccountNumber(acc.accountNumber);
    setFormAccountOwner(acc.accountOwner);
    setFormMerchantId(acc.merchantId ?? '');
    setFormTerminalId(acc.terminalId ?? '');
    setAccountFormError('');
    setShowAccountForm(true);
  };

  const commitBankAccounts = (nextList: StoreBankAccount[], nextDefaultId?: string) => {
    const resolvedDefault =
      nextList.find((a) => a.id === nextDefaultId) ??
      nextList.find((a) => a.isDefault) ??
      nextList[0];
    const normalizedList = nextList.map((a) => ({
      ...a,
      isDefault: resolvedDefault ? a.id === resolvedDefault.id : false,
    }));

    onUpdateSettings({
      ...settings,
      storeName: storeName.trim() || settings.storeName,
      phone: phone.trim(),
      address: address.trim(),
      bankAccounts: normalizedList,
      defaultBankAccountId: resolvedDefault?.id ?? '',
      bankName: resolvedDefault?.bankName ?? '',
      bankAccount: resolvedDefault?.accountNumber ?? '',
      bankOwner: resolvedDefault?.accountOwner ?? '',
    });
  };

  const handleSaveBankAccount = () => {
    const cleanAcc = formAccountNumber.trim();
    const cleanMerchant = formMerchantId.trim();
    if (!cleanAcc && !cleanMerchant) {
      setAccountFormError(`Vui lòng nhập ${formQrMeta.accountLabel.toLowerCase()}.`);
      return;
    }

    const newEntry: StoreBankAccount = {
      id: editingAccountId || `bank-${Date.now()}`,
      qrType: formQrType,
      bankName: formBankName.trim() || formQrMeta.shortLabel,
      accountNumber: cleanAcc || cleanMerchant,
      accountOwner: formAccountOwner.trim().toUpperCase(),
      merchantId: cleanMerchant || undefined,
      terminalId: formTerminalId.trim() || undefined,
      isDefault:
        editingAccountId !== null
          ? configuredAccounts.find((a) => a.id === editingAccountId)?.isDefault
          : configuredAccounts.length === 0,
    };

    const nextList =
      editingAccountId !== null
        ? configuredAccounts.map((a) => (a.id === editingAccountId ? newEntry : a))
        : [...configuredAccounts, newEntry];

    const targetDefaultId =
      newEntry.isDefault || !primaryAccount ? newEntry.id : primaryAccount.id;
    commitBankAccounts(nextList, targetDefaultId);
    resetAccountForm();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleSetDefaultAccount = (accountId: string) => {
    commitBankAccounts(configuredAccounts, accountId);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleDeleteAccount = (accountId: string) => {
    const nextList = configuredAccounts.filter((a) => a.id !== accountId);
    const nextDefault =
      primaryAccount?.id === accountId ? nextList[0]?.id : primaryAccount?.id;
    commitBankAccounts(nextList, nextDefault);
    if (editingAccountId === accountId) {
      resetAccountForm();
    }
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim()) {
      setSettingsError('Vui lòng nhập tên cửa hàng tạp hoá.');
      setSavedNotice(false);
      return;
    }
    setSettingsError('');
    commitBankAccounts(configuredAccounts, primaryAccount?.id);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleLinkFolderAction = async () => {
    if (!onLinkWindowsFolder) return;
    const res = await onLinkWindowsFolder();
    if (!res.message) return;
    setStorageActionError(!res.ok);
    setStorageActionNotice(res.message);
    setTimeout(() => setStorageActionNotice(''), 5000);
  };

  const handleUnlinkFolderAction = async () => {
    if (!onUnlinkWindowsFolder) return;
    await onUnlinkWindowsFolder();
    setStorageActionError(false);
    setStorageActionNotice('Đã ngắt liên kết thư mục đồng bộ ngoài. Dữ liệu vẫn lưu cục bộ trên máy này.');
    setTimeout(() => setStorageActionNotice(''), 4000);
  };

  const handleOpenDataFolder = async () => {
    if (!onOpenWindowsDataFolder) return;
    const ok = await onOpenWindowsDataFolder();
    if (!ok) {
      setStorageActionError(true);
      setStorageActionNotice('Không thể mở thư mục trên hệ thống này.');
      setTimeout(() => setStorageActionNotice(''), 3500);
    }
  };

  const handleDownloadBackup = () => {
    const json = onExportBackup();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sao-luu-tap-hoa-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setBackupError(false);
    setBackupNotice('Đã tải tệp sao lưu JSON.');
    setTimeout(() => setBackupNotice(''), 3000);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setBackupError(true);
      setBackupNotice('Tệp sao lưu quá lớn (tối đa 10MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const ok = onImportBackup(String(reader.result ?? ''));
      setBackupError(!ok);
      setBackupNotice(
        ok
          ? 'Đã khôi phục dữ liệu từ tệp sao lưu.'
          : 'Tệp sao lưu không hợp lệ hoặc bị hỏng cấu trúc JSON.'
      );
      setTimeout(() => setBackupNotice(''), 4000);
    };
    reader.onerror = () => {
      setBackupError(true);
      setBackupNotice('Không thể đọc tệp từ máy tính. Vui lòng thử lại.');
      setTimeout(() => setBackupNotice(''), 4000);
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      {/* Period Toolbar & Export */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-5 sm:flex items-center gap-1 p-1 bg-slate-100 rounded-md w-full sm:w-fit max-w-full">
          {REPORT_PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`px-1 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium rounded transition-colors whitespace-nowrap text-center ${
                period === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 flex-wrap">
          <span className="text-xs text-slate-500 font-mono-tabular">
            {summary.invoiceCount} đơn hợp lệ
            {summary.voidedCount > 0 ? ` · ${summary.voidedCount} đã huỷ` : ''}
          </span>
          <button
            type="button"
            onClick={handleExportReportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Xuất CSV báo cáo
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-4">
          <p className="text-xs text-slate-500">Doanh thu trong kỳ</p>
          <p className="font-mono-tabular text-lg sm:text-xl font-bold text-slate-900 mt-1">
            {formatVND(summary.revenue)}
          </p>
          <div className="text-[11px] mt-1 font-mono-tabular flex items-center gap-1.5 flex-wrap">
            {summary.revenueDeltaPct !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-semibold ${
                  summary.revenueDeltaPct >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {summary.revenueDeltaPct >= 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                {summary.revenueDeltaPct >= 0 ? '+' : ''}
                {summary.revenueDeltaPct}%
              </span>
            ) : null}
            <span className="text-slate-500">
              {summary.revenueDeltaPct !== null
                ? 'so với kỳ trước'
                : `Thực thu: ${formatVND(summary.cashRevenue + summary.transferRevenue)}`}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-4">
          <p className="text-xs text-slate-500">Giá trị đơn trung bình</p>
          <p className="font-mono-tabular text-lg sm:text-xl font-bold text-slate-900 mt-1">
            {formatVND(summary.avgOrderValue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            {summary.invoiceCount} hoá đơn · Giảm {formatVND(summary.totalDiscount)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-4">
          <p className="text-xs text-slate-500">Lãi gộp &amp; Biên lãi</p>
          <p className="font-mono-tabular text-lg sm:text-xl font-bold text-teal-700 mt-1">
            {formatVND(summary.grossProfit)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            Biên: {summary.grossMarginPct}% · Vốn {formatVND(summary.totalCost)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-4">
          <p className="text-xs text-slate-500">Lợi nhuận ròng</p>
          <p
            className={`font-mono-tabular text-lg sm:text-xl font-bold mt-1 ${
              summary.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatVND(summary.netProfit)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            Chi {formatVND(summary.expenses)}
            {summary.otherIncome > 0 ? ` · Thu khác ${formatVND(summary.otherIncome)}` : ''}
            {` · Nợ ${formatVND(summary.totalDebt)}`}
          </p>
        </div>
      </div>

      {/* Actionable Operational Alerts */}
      {operationalAlerts.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Gợi ý vận hành cần chú ý ({operationalAlerts.length})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {operationalAlerts.map((item) => (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs ${
                  item.tone === 'danger'
                    ? 'bg-red-50/70 border-red-200 text-red-900'
                    : item.tone === 'warning'
                      ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                      : 'bg-blue-50/70 border-blue-200 text-blue-900'
                }`}
              >
                <span className="leading-snug">{item.title}</span>
                {item.action && item.actionLabel && (
                  <button
                    type="button"
                    onClick={() => {
                      if (item.action === 'credit') onNavigateCredit?.();
                      else onNavigateInventory?.(item.action!);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 font-semibold underline hover:opacity-80 whitespace-nowrap"
                  >
                    {item.actionLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Inventory Valuation Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <Package className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Định giá tồn kho hiện tại</h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                {inventoryValuation.totalSkus} SKU · {inventoryValuation.totalUnits} đơn vị tồn
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 lg:gap-6 text-xs">
            <div>
              <p className="text-slate-500">Tổng vốn tồn</p>
              <p className="font-mono-tabular text-sm font-semibold text-slate-900 mt-0.5">
                {formatVND(inventoryValuation.totalCostValue)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Giá trị bán dự kiến</p>
              <p className="font-mono-tabular text-sm font-semibold text-slate-900 mt-0.5">
                {formatVND(inventoryValuation.totalRetailValue)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Lãi gộp tiềm năng</p>
              <p className="font-mono-tabular text-sm font-semibold text-teal-700 mt-0.5">
                {formatVND(inventoryValuation.expectedGrossProfit)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Biên lãi TB</p>
              <p className="font-mono-tabular text-sm font-semibold text-emerald-700 mt-0.5">
                {inventoryValuation.avgMarginPct}%
              </p>
            </div>
          </div>
        </div>

        {(inventoryValuation.outOfStockCount > 0 ||
          inventoryValuation.lowStockCount > 0 ||
          inventoryValuation.expiringCount > 0 ||
          inventoryValuation.expiredCount > 0) && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
            {inventoryValuation.outOfStockCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateInventory?.('outOfStock')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100 transition-colors"
              >
                <span className="font-mono-tabular font-semibold">
                  {inventoryValuation.outOfStockCount}
                </span>
                hết hàng
                {onNavigateInventory && <ArrowRight className="w-3 h-3" />}
              </button>
            )}
            {inventoryValuation.lowStockCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateInventory?.('lowStock')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100 transition-colors"
              >
                <span className="font-mono-tabular font-semibold">
                  {inventoryValuation.lowStockCount}
                </span>
                sắp hết hàng
                {onNavigateInventory && <ArrowRight className="w-3 h-3" />}
              </button>
            )}
            {(inventoryValuation.expiringCount > 0 || inventoryValuation.expiredCount > 0) && (
              <button
                type="button"
                onClick={() => onNavigateInventory?.('expiring')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded hover:bg-slate-200 transition-colors"
              >
                <span className="font-mono-tabular font-semibold">
                  {inventoryValuation.expiringCount + inventoryValuation.expiredCount}
                </span>
                cận / hết hạn
                {onNavigateInventory && <ArrowRight className="w-3 h-3" />}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Daily Revenue Chart + Payment Split & Peak Hours */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-teal-700" />
                Doanh thu {chartDaysCount} ngày gần nhất
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Chỉ tính hoá đơn hợp lệ chưa huỷ · Di chuột vào cột để xem lãi gộp
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[420px]">
              <div
                className="grid gap-2 items-end h-52 pt-4 border-b border-slate-200 pb-2"
                style={{ gridTemplateColumns: `repeat(${dailySeries.length}, minmax(0, 1fr))` }}
              >
                {dailySeries.map((day) => {
                  const heightPct = Math.round((day.revenue / maxDailyRevenue) * 100);
                  return (
                    <div
                      key={day.key}
                      className="flex flex-col items-center justify-end h-full gap-1.5"
                      title={`${day.label}: Doanh thu ${formatVND(day.revenue)} · Lãi gộp ${formatVND(day.profit)} (${day.orders} đơn)`}
                    >
                      <span className="font-mono-tabular text-[10px] text-slate-500 text-center">
                        {day.revenue > 0 ? `${Math.round(day.revenue / 1000)}k` : '0'}
                      </span>
                      <div className="w-full max-w-[36px] bg-slate-100 rounded-t h-36 flex items-end overflow-hidden">
                        <div
                          className="w-full bg-teal-700 rounded-t transition-all hover:bg-teal-600"
                          style={{ height: `${day.revenue > 0 ? Math.max(8, heightPct) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div
                className="grid gap-2 pt-2"
                style={{ gridTemplateColumns: `repeat(${dailySeries.length}, minmax(0, 1fr))` }}
              >
                {dailySeries.map((day) => (
                  <p key={day.key} className="text-center font-mono-tabular text-[11px] text-slate-500">
                    {day.label}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Tỷ trọng thanh toán</h2>
            <div className="w-full h-3 rounded-full overflow-hidden bg-slate-100 flex">
              {paymentSplit.map((seg) =>
                seg.pct > 0 ? (
                  <div
                    key={seg.id}
                    className={`h-full ${seg.barClass}`}
                    style={{ width: `${seg.pct}%` }}
                    title={`${seg.label}: ${formatVND(seg.amount)} (${seg.pct}%)`}
                  />
                ) : null
              )}
            </div>
            <div className="space-y-2">
              {paymentSplit.map((seg) => (
                <div key={seg.id} className="flex items-center justify-between text-xs gap-2">
                  <span className="inline-flex items-center gap-2 text-slate-700">
                    <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${seg.barClass}`} />
                    {seg.label}
                  </span>
                  <span className="font-mono-tabular text-slate-900 font-medium">
                    {formatVND(seg.amount)}{' '}
                    <span className="text-slate-500 font-normal">({seg.pct}%)</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-teal-700" />
                Khung giờ bán chạy
              </h2>
              <span className="text-[11px] text-slate-500">Top {Math.min(5, peakHours.length)}</span>
            </div>
            <div className="p-4 space-y-2.5">
              {peakHours.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-3">
                  Chưa có giao dịch trong kỳ đã chọn.
                </p>
              ) : (
                peakHours.slice(0, 5).map((slot) => (
                  <div key={slot.hour} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono-tabular font-medium text-slate-800">
                        {slot.label} · {slot.orders} đơn
                      </span>
                      <span className="font-mono-tabular text-slate-600">
                        {formatVND(slot.revenue)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-600 rounded-full"
                        style={{ width: `${slot.widthPct}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Category Performance + Top Selling + Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Hiệu suất theo danh mục</h2>
            <span className="text-[11px] text-slate-500">
              {categoryBreakdown.length} danh mục
            </span>
          </div>
          <div className="p-5 space-y-3.5 max-h-[340px] overflow-y-auto">
            {categoryBreakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">Chưa có dữ liệu danh mục.</p>
            ) : (
              categoryBreakdown.map((item) => (
                <div key={item.category} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                    <span className="font-medium text-slate-800">
                      {item.category}{' '}
                      {item.sharePct > 0 && (
                        <span className="font-mono-tabular text-slate-400 font-normal">
                          ({item.sharePct}%)
                        </span>
                      )}
                    </span>
                    <span className="font-mono-tabular text-slate-600">
                      {formatVND(item.revenue)} · Lãi{' '}
                      <strong className="text-emerald-700">{formatVND(item.profit)}</strong>
                      {item.revenue > 0 && (
                        <span className="text-slate-500"> ({item.marginPct}%)</span>
                      )}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-700 rounded-full"
                      style={{ width: `${item.widthPct}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-semibold text-slate-900">Sản phẩm bán chạy</h2>
            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded text-[11px]">
              <button
                type="button"
                onClick={() => setTopSortBy('revenue')}
                className={`px-2 py-1 rounded font-medium transition-colors ${
                  topSortBy === 'revenue'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Doanh thu
              </button>
              <button
                type="button"
                onClick={() => setTopSortBy('quantity')}
                className={`px-2 py-1 rounded font-medium transition-colors ${
                  topSortBy === 'quantity'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Số lượng
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
            {topProducts.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Chưa có dữ liệu bán hàng trong kỳ đã chọn.
              </p>
            ) : (
              topProducts.map((item, idx) => (
                <div key={item.key} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {idx + 1}. {item.name}
                    </p>
                    <p className="text-xs text-slate-500 font-mono-tabular mt-0.5">
                      Đã bán: {item.quantity} · Biên lãi {item.marginPct}%
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono-tabular text-sm font-semibold text-slate-900 whitespace-nowrap">
                      {formatVND(item.revenue)}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-emerald-700 whitespace-nowrap">
                      Lãi {formatVND(item.profit)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Stock & Expiry Alerts Card */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-sm font-semibold text-slate-900">
            Cảnh báo tồn kho &amp; hạn sử dụng
          </h2>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono-tabular text-slate-500">
              {alertProducts.length} mặt hàng
            </span>
            {onNavigateInventory && alertProducts.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigateInventory('lowStock')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
              >
                Mở Kho hàng
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
          {alertProducts.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Tất cả mặt hàng đều đủ tồn kho và còn hạn dài.
            </p>
          ) : (
            alertProducts.map((p) => {
              const exp = getExpiryStatus(p.expiryDate);
              return (
                <div key={p.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{p.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {p.category}
                      {exp.tone === 'warning' || exp.tone === 'danger'
                        ? ` · HSD: ${exp.label}`
                        : ` · Ngưỡng ${p.minStock} ${p.unit}`}
                    </p>
                  </div>
                  <span
                    className={`font-mono-tabular text-xs font-semibold whitespace-nowrap ${
                      p.stock <= 0 || exp.tone === 'danger' ? 'text-red-600' : 'text-amber-600'
                    }`}
                  >
                    Còn {p.stock} {p.unit}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Store Settings + Multi-Bank QR + Windows Local Storage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Thông tin cửa hàng &amp; tài khoản ngân hàng / QR
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Hỗ trợ 55+ ngân hàng &amp; chuẩn VietQR, VNPay-QR, ViettelPay, Payoo, ThaiQR PromptPay
            </p>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tên cửa hàng tạp hoá
                </label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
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
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Địa chỉ</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span
                className={`text-xs font-medium ${
                  settingsError ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {settingsError || (savedNotice ? 'Đã lưu thông tin cửa hàng & tài khoản QR.' : '')}
              </span>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors"
              >
                Lưu thông tin cửa hàng
              </button>
            </div>
          </form>

          {/* Multi-Bank / Multi-QR Accounts Manager */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-teal-700" />
                  Tài khoản nhận thanh toán QR ({configuredAccounts.length})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Có thể thêm nhiều ngân hàng &amp; ví khác nhau để đổi nhanh ngay tại quầy bán hàng
                </p>
              </div>
              {!showAccountForm && (
                <button
                  type="button"
                  onClick={openAddAccountForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm ngân hàng / QR
                </button>
              )}
            </div>

            {configuredAccounts.length === 0 ? (
              <div className="p-4 border border-dashed border-slate-300 rounded-md text-center space-y-2">
                <p className="text-xs text-slate-500">
                  Chưa có tài khoản ngân hàng hoặc ví QR nào được cấu hình.
                </p>
                {!showAccountForm && (
                  <button
                    type="button"
                    onClick={openAddAccountForm}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm tài khoản đầu tiên
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {configuredAccounts.map((acc) => {
                  const meta = getQrProviderMeta(acc.qrType);
                  const isDefault = primaryAccount?.id === acc.id;
                  return (
                    <div
                      key={acc.id}
                      className={`p-3 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                        isDefault
                          ? 'bg-teal-50/50 border-teal-300'
                          : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-slate-900 text-white">
                            {meta.shortLabel}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {acc.bankName}
                          </span>
                          {isDefault && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800">
                              <Star className="w-3 h-3 fill-teal-700 text-teal-700" />
                              Mặc định
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 font-mono-tabular">
                          {acc.accountNumber}
                          {acc.accountOwner ? ` · ${acc.accountOwner}` : ''}
                          {acc.merchantId && acc.merchantId !== acc.accountNumber
                            ? ` · MID: ${acc.merchantId}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isDefault && (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultAccount(acc.id)}
                            className="px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-white border border-teal-200 rounded hover:bg-teal-50"
                          >
                            Đặt mặc định
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditAccountForm(acc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100"
                        >
                          <Pencil className="w-3 h-3" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAccount(acc.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50"
                          aria-label={`Xoá tài khoản ${acc.bankName}`}
                        >
                          <Trash2 className="w-3 h-3" />
                          Xoá
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {showAccountForm && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-900">
                    {editingAccountId ? 'Chỉnh sửa tài khoản thanh toán' : 'Thêm tài khoản / cổng QR mới'}
                  </p>
                  <button
                    type="button"
                    onClick={resetAccountForm}
                    className="text-xs text-slate-500 hover:text-slate-800"
                  >
                    Đóng
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1.5">
                    Chuẩn mã QR thanh toán
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {QR_PAYMENT_PROVIDERS.map((provider) => {
                      const active = formQrType === provider.id;
                      return (
                        <button
                          key={provider.id}
                          type="button"
                          onClick={() => {
                            setFormQrType(provider.id);
                            setAccountFormError('');
                            if (!editingAccountId) {
                              if (provider.id === 'viettelpay') {
                                setFormBankName('Viettel Money');
                              } else if (provider.id === 'thaiqr') {
                                setFormBankName('PromptPay (ThaiQR)');
                              } else if (provider.id === 'vnpay') {
                                setFormBankName('VNPay-QR');
                              } else if (provider.id === 'payoo') {
                                setFormBankName('Payoo QR');
                              } else if (
                                formBankName === 'PromptPay (ThaiQR)' ||
                                formBankName === 'VNPay-QR' ||
                                formBankName === 'Payoo QR'
                              ) {
                                setFormBankName(VIETNAM_BANKS[0].name);
                              }
                            }
                          }}
                          className={`px-2 py-2 text-xs font-semibold rounded border text-center transition-colors ${
                            active
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {provider.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">{formQrMeta.description}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Ngân hàng / Cổng thanh toán
                    </label>
                    <select
                      value={formBankName}
                      onChange={(e) => setFormBankName(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      {formBankName &&
                        !VIETNAM_BANKS.some((b) => b.name === formBankName) &&
                        !['VNPay-QR', 'Payoo QR', 'PromptPay (ThaiQR)'].includes(formBankName) && (
                          <option value={formBankName}>{formBankName}</option>
                        )}
                      <optgroup label="Cổng thanh toán & Ví QR">
                        <option value="VNPay-QR">VNPay-QR (VNPAY)</option>
                        <option value="Payoo QR">Payoo QR (PAYOO)</option>
                        <option value="PromptPay (ThaiQR)">PromptPay (ThaiQR)</option>
                      </optgroup>
                      {BANK_GROUPS.map((grp) => {
                        const banks = VIETNAM_BANKS.filter((b) => b.group === grp.key);
                        if (banks.length === 0) return null;
                        return (
                          <optgroup key={grp.key} label={grp.label}>
                            {banks.map((bank) => (
                              <option key={bank.bin} value={bank.name}>
                                {bank.name} ({bank.shortName})
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      {formQrMeta.accountLabel}
                    </label>
                    <input
                      type="text"
                      value={formAccountNumber}
                      onChange={(e) => setFormAccountNumber(e.target.value)}
                      placeholder={formQrMeta.accountPlaceholder}
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Tên chủ tài khoản / Cửa hàng
                    </label>
                    <input
                      type="text"
                      value={formAccountOwner}
                      onChange={(e) => setFormAccountOwner(e.target.value)}
                      placeholder="VD: NGUYEN VAN A"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                {(formQrType === 'vnpay' || formQrType === 'payoo') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Mã Merchant ID (tuỳ chọn)
                      </label>
                      <input
                        type="text"
                        value={formMerchantId}
                        onChange={(e) => setFormMerchantId(e.target.value)}
                        placeholder={
                          formQrType === 'vnpay' ? 'VD: VNPAYMERCHANT01' : 'VD: PAYOO123456'
                        }
                        className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Mã Terminal / Điểm bán (tuỳ chọn)
                      </label>
                      <input
                        type="text"
                        value={formTerminalId}
                        onChange={(e) => setFormTerminalId(e.target.value)}
                        placeholder="VD: QUAY01"
                        className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                  </div>
                )}

                {previewQrPayload && (
                  <div className="flex items-center gap-3 p-2.5 bg-white border border-slate-200 rounded">
                    <QrCodeSvg value={previewQrPayload} size={72} label="Xem trước mã QR" />
                    <div className="text-[11px] text-slate-600 space-y-0.5 min-w-0">
                      <p className="font-semibold text-slate-800">
                        Xem trước mã {formQrMeta.shortLabel} (mẫu 50.000đ)
                      </p>
                      <p className="truncate">
                        {formBankName} · {formAccountNumber || formMerchantId}
                      </p>
                      <p className="text-slate-400 font-mono-tabular">
                        EMVCo CRC16 · Chuẩn {formQrMeta.currencyLabel}
                      </p>
                    </div>
                  </div>
                )}

                {accountFormError && (
                  <p className="text-xs font-medium text-red-600">{accountFormError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={resetAccountForm}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100"
                  >
                    Huỷ
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveBankAccount}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                  >
                    {editingAccountId ? 'Cập nhật tài khoản' : 'Lưu tài khoản QR'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right column: Windows Local Storage + Backup + System Update */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Lưu trữ dữ liệu &amp; Hệ thống
              </h2>
              <span className="text-[11px] font-medium text-emerald-700 whitespace-nowrap">
                Lưu nội bộ
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Toàn bộ dữ liệu bán hàng, kho, công nợ được lưu ngay trên bộ nhớ máy tính, không lưu lên server ngoài.
            </p>
          </div>

          {/* Local Storage Status Box */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
            <div className="flex items-start gap-2.5">
              <HardDrive className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold text-slate-900">
                  {localStorageMeta?.mode === 'electron_disk'
                    ? 'Đang lưu trực tiếp vào ổ đĩa trên máy'
                    : localStorageMeta?.mode === 'windows_folder'
                      ? `Đang đồng bộ trực tiếp vào thư mục: "${localStorageMeta.folderName}"`
                      : 'Đang lưu cục bộ trên bộ nhớ máy tính này'}
                </p>
                {localStorageMeta?.storeFilePath && (
                  <p className="text-[11px] text-slate-600 font-mono-tabular break-all">
                    Tệp dữ liệu: {localStorageMeta.storeFilePath}
                  </p>
                )}
                {localStorageMeta?.lastSavedAt && (
                  <p className="text-[11px] text-slate-500 font-mono-tabular">
                    Ghi nhận gần nhất: {formatDateTime(localStorageMeta.lastSavedAt)}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {localStorageMeta?.isElectron && onOpenWindowsDataFolder && (
                <button
                  type="button"
                  onClick={() => void handleOpenDataFolder()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-100"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-teal-700" />
                  Mở thư mục dữ liệu Windows
                </button>
              )}

              {!localStorageMeta?.isElectron &&
                localStorageMeta?.folderSyncSupported &&
                onLinkWindowsFolder && (
                  <button
                    type="button"
                    onClick={() => void handleLinkFolderAction()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-300 rounded hover:bg-teal-50"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    {localStorageMeta.mode === 'windows_folder'
                      ? 'Đổi thư mục lưu trên máy Windows'
                      : 'Chọn thư mục trên máy Windows để tự động lưu'}
                  </button>
                )}

              {!localStorageMeta?.isElectron &&
                localStorageMeta?.mode === 'windows_folder' &&
                onUnlinkWindowsFolder && (
                  <button
                    type="button"
                    onClick={() => void handleUnlinkFolderAction()}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100"
                  >
                    Ngắt liên kết
                  </button>
                )}
            </div>

            {storageActionNotice && (
              <p
                className={`text-[11px] font-medium ${
                  storageActionError ? 'text-red-600' : 'text-teal-700'
                }`}
              >
                {storageActionNotice}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Tải sao lưu JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Khôi phục từ tệp
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>

          {backupNotice && (
            <p
              className={`text-xs font-medium ${
                backupError ? 'text-red-600' : 'text-teal-700'
              }`}
            >
              {backupNotice}
            </p>
          )}

          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <div>
              <p className="text-xs font-semibold text-slate-800">
                Thiết bị quầy &amp; Cập nhật hệ thống
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {printerConnected
                  ? `Máy in đang kết nối: ${printerLabel}`
                  : printerLabel || 'Kiểm tra và cập nhật phiên bản phần mềm mới nhất'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {onOpenHardwareModal && (
                <button
                  type="button"
                  onClick={onOpenHardwareModal}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5 text-teal-700" />
                  Cấu hình máy in &amp; quét
                </button>
              )}
              {onOpenWindowsUpdateModal && (
                <button
                  type="button"
                  onClick={() => onOpenWindowsUpdateModal()}
                  disabled={
                    systemUpdateState?.phase === 'checking' ||
                    systemUpdateState?.phase === 'downloading' ||
                    systemUpdateState?.phase === 'installing'
                  }
                  title={
                    hasExeUpdate && exeUpdateVersion
                      ? `Có bản cập nhật mới v${exeUpdateVersion}`
                      : 'Tự động tải file .exe mới nhất từ GitHub và cập nhật'
                  }
                  className="relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      systemUpdateState?.phase === 'checking' ||
                      systemUpdateState?.phase === 'downloading' ||
                      systemUpdateState?.phase === 'installing'
                        ? 'animate-spin'
                        : ''
                    }`}
                  />
                  {systemUpdateState?.phase === 'checking'
                    ? 'Đang kiểm tra...'
                    : systemUpdateState?.phase === 'downloading'
                      ? `Đang tải ${systemUpdateState.progressPercent ?? 0}%`
                      : systemUpdateState?.phase === 'installing'
                        ? 'Đang cài đặt...'
                        : 'Cập nhật hệ thống'}
                  {hasExeUpdate && systemUpdateState?.phase !== 'downloading' && (
                    <span
                      className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                      aria-label="Có bản cập nhật mới"
                    />
                  )}
                </button>
              )}
            </div>
            {systemUpdateState?.phase === 'downloading' && (
              <div className="space-y-1">
                <div className="h-1.5 w-full bg-slate-200 rounded overflow-hidden">
                  <div
                    className="h-full bg-teal-700 transition-all duration-150"
                    style={{
                      width: `${Math.min(100, Math.max(2, systemUpdateState.progressPercent ?? 0))}%`,
                    }}
                  />
                </div>
                {systemUpdateState.totalBytes ? (
                  <p className="text-[11px] font-mono-tabular text-slate-500">
                    {((systemUpdateState.transferredBytes ?? 0) / (1024 * 1024)).toFixed(1)} MB /{' '}
                    {(systemUpdateState.totalBytes / (1024 * 1024)).toFixed(1)} MB
                  </p>
                ) : null}
              </div>
            )}
            {systemUpdateState?.message && (
              <p
                className={`text-[11px] font-medium ${
                  systemUpdateState.phase === 'error'
                    ? 'text-red-600'
                    : systemUpdateState.phase === 'success' ||
                        systemUpdateState.phase === 'up-to-date' ||
                        systemUpdateState.phase === 'installing'
                      ? 'text-emerald-700'
                      : 'text-slate-600'
                }`}
              >
                {systemUpdateState.message}{' '}
                {systemUpdateState.downloadUrl && (
                  <a
                    href={systemUpdateState.downloadUrl}
                    download={systemUpdateState.downloadName || undefined}
                    className="text-teal-700 underline font-semibold ml-1"
                  >
                    Tải lại {systemUpdateState.downloadName || 'file .exe'}
                  </a>
                )}
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">Reset dữ liệu về ban đầu</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Khôi phục dữ liệu mẫu hoặc xoá sạch giao dịch để bắt đầu bán thật
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenResetModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset dữ liệu về ban đầu
            </button>
          </div>
        </div>
      </div>

      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-teal-50 border border-teal-200 shrink-0">
              <Coffee className="w-4 h-4 text-teal-700" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-slate-900">
                  Tính năng bán quán cà phê
                </h2>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                    settings.cafeEnabled
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {settings.cafeEnabled ? 'Đang bật' : 'Đang ẩn'}
                </span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Khi tắt, mục <strong>Quán cà phê</strong> sẽ tự động ẩn khỏi menu bên trái và hộp
                tìm nhanh. Chỉ Chủ cửa hàng (Admin) mới thay đổi được cài đặt này.
              </p>
              {settings.cafeEnabled && cafeOccupiedCount > 0 && (
                <p className="text-[11px] font-medium text-amber-700">
                  Lưu ý: Hiện có {cafeOccupiedCount} bàn đang gọi món chưa thanh toán (dữ liệu bàn
                  vẫn được giữ lại nếu tạm ẩn).
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={Boolean(settings.cafeEnabled)}
            aria-label="Bật tắt tính năng bán quán cà phê"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                cafeEnabled: !settings.cafeEnabled,
              })
            }
            className={`inline-flex items-center gap-2.5 px-4 py-2.5 min-h-[40px] rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 self-start sm:self-center ${
              settings.cafeEnabled
                ? 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                : 'bg-teal-700 text-white border-teal-700 hover:bg-teal-800'
            }`}
          >
            <span
              className={`w-8 h-4.5 rounded-full relative inline-flex items-center transition-colors shrink-0 ${
                settings.cafeEnabled ? 'bg-teal-700' : 'bg-slate-300'
              }`}
              aria-hidden="true"
            >
              <span
                className={`w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform ${
                  settings.cafeEnabled ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>{settings.cafeEnabled ? 'Đang mở — Tắt để ẩn' : 'Mở bán quán cà phê'}</span>
          </button>
        </div>
      )}

      {isAdmin && onAdminEnvTokenChange && (
        <SystemEnvPanel
          isAdmin={isAdmin}
          adminToken={adminEnvToken}
          onAdminTokenChange={onAdminEnvTokenChange}
        />
      )}
    </div>
  );
}
