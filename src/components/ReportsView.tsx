import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  HardDrive,
  Laptop,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { QrCodeSvg } from './QrCodeSvg';
import { PWAInstallButton } from './WindowsUpdateModal';
import {
  CashbookEntry,
  Customer,
  Invoice,
  Product,
  QrPaymentProvider,
  StoreBankAccount,
  StoreSettings,
  mergeProductCategories,
} from '../types/store';
import { formatDateTime, formatShortDate, formatVND, getExpiryStatus } from '../utils/format';
import {
  QR_PAYMENT_PROVIDERS,
  VIETNAM_BANKS,
  buildPaymentQrPayload,
  getPrimaryBankAccount,
  getQrProviderMeta,
  getStoreBankAccounts,
} from '../utils/vietqr';
import { LocalStorageMetadata } from '../utils/windowsLocalStorage';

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
  onOpenWindowsUpdateModal?: (tab?: 'windows' | 'github') => void;
  pwaInstallable?: boolean;
  pwaInstalled?: boolean;
  pwaIsIOS?: boolean;
  onTriggerNativeInstall?: () => Promise<boolean>;
  localStorageMeta?: LocalStorageMetadata;
  onLinkWindowsFolder?: () => Promise<{ ok: boolean; importedPayload?: string | null; message: string }>;
  onUnlinkWindowsFolder?: () => Promise<void>;
  onOpenWindowsDataFolder?: () => Promise<boolean>;
}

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
  pwaInstallable = false,
  pwaInstalled = false,
  pwaIsIOS = false,
  onTriggerNativeInstall,
  localStorageMeta,
  onLinkWindowsFolder,
  onUnlinkWindowsFolder,
  onOpenWindowsDataFolder,
}: ReportsViewProps) {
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

  const activeInvoices = useMemo(
    () => invoices.filter((i) => i.status !== 'voided'),
    [invoices]
  );

  const metrics = useMemo(() => {
    const totalRevenue = activeInvoices.reduce((s, i) => s + i.totalAmount, 0);
    const totalGrossProfit = activeInvoices.reduce(
      (s, i) => s + (i.totalAmount - i.totalCost),
      0
    );
    const totalExpenses = cashbookEntries
      .filter((e) => e.type === 'expense')
      .reduce((s, e) => s + e.amount, 0);
    const netProfit = totalGrossProfit - totalExpenses;
    const avgOrder = activeInvoices.length > 0 ? totalRevenue / activeInvoices.length : 0;
    const totalDebt = customers.reduce((s, c) => s + c.balance, 0);

    const todayStr = new Date().toDateString();
    const todayRevenue = activeInvoices
      .filter((i) => new Date(i.createdAt).toDateString() === todayStr)
      .reduce((s, i) => s + i.totalAmount, 0);

    const cashRev = activeInvoices
      .filter((i) => i.paymentMethod === 'cash')
      .reduce((s, i) => s + i.totalAmount, 0);
    const transferRev = activeInvoices
      .filter((i) => i.paymentMethod === 'transfer')
      .reduce((s, i) => s + i.totalAmount, 0);
    const creditRev = activeInvoices
      .filter((i) => i.paymentMethod === 'credit')
      .reduce((s, i) => s + i.totalAmount, 0);

    return {
      totalRevenue,
      totalGrossProfit,
      totalExpenses,
      netProfit,
      avgOrder,
      totalDebt,
      todayRevenue,
      cashRev,
      transferRev,
      creditRev,
    };
  }, [activeInvoices, customers, cashbookEntries]);

  const dailySeries = useMemo(() => {
    const days: Array<{ key: string; label: string; revenue: number }> = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      const key = d.toDateString();
      const revenue = activeInvoices
        .filter((inv) => new Date(inv.createdAt).toDateString() === key)
        .reduce((sum, inv) => sum + inv.totalAmount, 0);
      days.push({
        key,
        label: formatShortDate(d.toISOString()),
        revenue,
      });
    }
    return days;
  }, [activeInvoices]);

  const maxDailyRevenue = Math.max(1, ...dailySeries.map((d) => d.revenue));

  const categoryBreakdown = useMemo(() => {
    const productCategoryMap = new Map<string, string>();
    for (const p of products) {
      productCategoryMap.set(p.id, p.category);
    }

    const totals = new Map<string, { revenue: number; profit: number }>();
    for (const cat of mergeProductCategories(products)) {
      totals.set(cat, { revenue: 0, profit: 0 });
    }

    for (const inv of activeInvoices) {
      if (inv.items.length === 0) continue;
      const lineGrosses = inv.items.map((item) => item.sellPrice * item.quantity);
      const lineGrossSum = lineGrosses.reduce((s, v) => s + v, 0);
      const targetDiscount = Math.min(lineGrossSum, Math.max(0, inv.discount || 0));

      let allocatedDiscount = 0;
      const lineDiscounts = lineGrosses.map((gross, idx) => {
        if (targetDiscount === 0 || lineGrossSum === 0) return 0;
        if (idx === lineGrosses.length - 1) {
          return Math.max(0, targetDiscount - allocatedDiscount);
        }
        const share = Math.round((targetDiscount * gross) / lineGrossSum);
        allocatedDiscount += share;
        return share;
      });

      inv.items.forEach((item, idx) => {
        const cat = productCategoryMap.get(item.productId) ?? 'Khác';
        const cur = totals.get(cat) ?? { revenue: 0, profit: 0 };
        const rev = Math.max(0, lineGrosses[idx] - lineDiscounts[idx]);
        const cost = item.costPrice * item.quantity;
        const prof = rev - cost;
        totals.set(cat, { revenue: cur.revenue + rev, profit: cur.profit + prof });
      });
    }

    const list = Array.from(totals.entries()).map(([category, vals]) => ({
      category,
      revenue: vals.revenue,
      profit: vals.profit,
    }));
    const maxRev = Math.max(1, ...list.map((c) => c.revenue));
    return list
      .sort((a, b) => b.revenue - a.revenue)
      .map((item) => ({
        ...item,
        widthPct: item.revenue > 0 ? Math.max(6, Math.round((item.revenue / maxRev) * 100)) : 0,
      }));
  }, [activeInvoices, products]);

  const topProducts = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; quantity: number; revenue: number }
    >();
    for (const inv of activeInvoices) {
      for (const item of inv.items) {
        const key = item.productId.startsWith('custom-') ? `custom:${item.name}` : item.productId;
        const existing = map.get(key) ?? {
          key,
          name: item.name,
          quantity: 0,
          revenue: 0,
        };
        existing.quantity += item.baseQuantity ?? item.quantity;
        existing.revenue += item.sellPrice * item.quantity;
        map.set(key, existing);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);
  }, [activeInvoices]);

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
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Doanh thu hôm nay</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {formatVND(metrics.todayRevenue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            TB đơn: {formatVND(metrics.avgOrder)} ({activeInvoices.length} đơn)
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Tổng doanh thu ghi nhận</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {formatVND(metrics.totalRevenue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            TM {formatVND(metrics.cashRev)} · CK {formatVND(metrics.transferRev)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Lãi gộp &amp; Chi phí vận hành</p>
          <p className="font-mono-tabular text-xl font-bold text-teal-700 mt-1">
            {formatVND(metrics.totalGrossProfit)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            Chi phí đã chi: {formatVND(metrics.totalExpenses)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Lợi nhuận ròng thực tế</p>
          <p
            className={`font-mono-tabular text-xl font-bold mt-1 ${
              metrics.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatVND(metrics.netProfit)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
            Khách còn nợ: {formatVND(metrics.totalDebt)}
          </p>
        </div>
      </div>

      {/* 7-Day Revenue Chart + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Doanh thu 7 ngày gần nhất</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Chỉ tính hoá đơn hợp lệ chưa huỷ
              </p>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-3 items-end h-52 pt-4 border-b border-slate-200 pb-2">
            {dailySeries.map((day) => {
              const heightPct = Math.round((day.revenue / maxDailyRevenue) * 100);
              return (
                <div key={day.key} className="flex flex-col items-center justify-end h-full gap-2">
                  <span className="font-mono-tabular text-[11px] text-slate-500 text-center">
                    {day.revenue > 0 ? `${Math.round(day.revenue / 1000)}k` : '0'}
                  </span>
                  <div className="w-full max-w-[38px] bg-slate-100 rounded-t h-36 flex items-end overflow-hidden">
                    <div
                      className="w-full bg-teal-700 rounded-t transition-all"
                      style={{ height: `${day.revenue > 0 ? Math.max(8, heightPct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-7 gap-3 pt-2">
            {dailySeries.map((day) => (
              <p key={day.key} className="text-center font-mono-tabular text-xs text-slate-500">
                {day.label}
              </p>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h2 className="text-sm font-semibold text-slate-900">Doanh thu theo danh mục</h2>
          </div>
          <div className="p-5 space-y-4">
            {categoryBreakdown.map((item) => (
              <div key={item.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{item.category}</span>
                  <span className="font-mono-tabular text-slate-600">
                    {formatVND(item.revenue)} · Lãi{' '}
                    <strong className="text-emerald-700">{formatVND(item.profit)}</strong>
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-700 rounded-full"
                    style={{ width: `${item.widthPct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top Selling + Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h2 className="text-sm font-semibold text-slate-900">Sản phẩm bán chạy</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {topProducts.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">Chưa có dữ liệu bán hàng.</p>
            ) : (
              topProducts.map((item, idx) => (
                <div key={item.key} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {idx + 1}. {item.name}
                    </p>
                    <p className="text-xs text-slate-500 font-mono-tabular mt-0.5">
                      Đã bán: {item.quantity}
                    </p>
                  </div>
                  <p className="font-mono-tabular text-sm font-semibold text-slate-900 whitespace-nowrap">
                    {formatVND(item.revenue)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Cảnh báo tồn kho &amp; hạn sử dụng
            </h2>
            <span className="text-xs font-mono-tabular text-slate-500">
              {alertProducts.length} mặt hàng
            </span>
          </div>
          <div className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
            {alertProducts.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Tất cả mặt hàng đều đủ tồn kho và còn hạn dài.
              </p>
            ) : (
              alertProducts.map((p) => {
                const exp = getExpiryStatus(p.expiryDate);
                return (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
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
                <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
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
                Lưu trữ cục bộ trên máy Windows &amp; Hệ thống
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                <ShieldCheck className="w-3 h-3" />
                100% nội bộ
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Toàn bộ dữ liệu bán hàng, kho, công nợ được lưu ngay trên bộ nhớ máy tính Windows, không lưu lên server.
            </p>
          </div>

          {/* Windows Local Storage Status Box */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
            <div className="flex items-start gap-2.5">
              <HardDrive className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold text-slate-900">
                  {localStorageMeta?.mode === 'electron_disk'
                    ? 'Đang lưu trực tiếp vào ổ đĩa máy Windows (.exe)'
                    : localStorageMeta?.mode === 'windows_folder'
                      ? `Đang đồng bộ trực tiếp vào thư mục Windows: "${localStorageMeta.folderName}"`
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
                Thiết bị quầy, Cài đặt Windows &amp; Cập nhật hệ thống
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {printerConnected
                  ? `Máy in đang kết nối: ${printerLabel}`
                  : printerLabel || 'Cập nhật phần mềm trực tiếp từ github.com/Leegin01/QuanLyTapHoa'}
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
                <>
                  {pwaInstallable && onTriggerNativeInstall ? (
                    <PWAInstallButton
                      isInstallable={pwaInstallable}
                      isInstalled={pwaInstalled}
                      isIOS={pwaIsIOS}
                      onInstallPrompt={onTriggerNativeInstall}
                      onOpenInstallModal={() => onOpenWindowsUpdateModal('windows')}
                    />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onOpenWindowsUpdateModal('windows')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                  >
                    <Laptop className="w-3.5 h-3.5" />
                    Cài đặt Windows (.exe)
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenWindowsUpdateModal('github')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Cập nhật hệ thống (GitHub)
                  </button>
                </>
              )}
            </div>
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
    </div>
  );
}
