import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Laptop, Printer, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import { PWAInstallButton } from './WindowsUpdateModal';
import {
  CashbookEntry,
  Customer,
  Invoice,
  PRODUCT_CATEGORIES,
  Product,
  StoreSettings,
} from '../types/store';
import { formatShortDate, formatVND, getExpiryStatus } from '../utils/format';
import { VIETNAM_BANKS } from '../utils/vietqr';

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
}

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
}: ReportsViewProps) {
  const [storeName, setStoreName] = useState(settings.storeName);
  const [phone, setPhone] = useState(settings.phone);
  const [address, setAddress] = useState(settings.address);
  const [bankName, setBankName] = useState(settings.bankName);
  const [bankAccount, setBankAccount] = useState(settings.bankAccount);
  const [bankOwner, setBankOwner] = useState(settings.bankOwner);
  const [savedNotice, setSavedNotice] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [backupNotice, setBackupNotice] = useState('');
  const [backupError, setBackupError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setStoreName(settings.storeName);
    setPhone(settings.phone);
    setAddress(settings.address);
    setBankName(settings.bankName);
    setBankAccount(settings.bankAccount);
    setBankOwner(settings.bankOwner);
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
    for (const cat of PRODUCT_CATEGORIES) {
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
        const cat = productCategoryMap.get(item.productId) ?? 'Thực phẩm khô';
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

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim()) {
      setSettingsError('Vui lòng nhập tên cửa hàng tạp hoá.');
      setSavedNotice(false);
      return;
    }
    setSettingsError('');
    onUpdateSettings({
      ...settings,
      storeName: storeName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      bankName: bankName.trim(),
      bankAccount: bankAccount.trim(),
      bankOwner: bankOwner.trim(),
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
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

      {/* Store Settings + JSON Backup + Reset Data */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Thông tin cửa hàng &amp; tài khoản chuyển khoản
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Hiển thị trên hoá đơn in và màn hình thanh toán chuyển khoản VietQR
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ngân hàng</label>
                <select
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {VIETNAM_BANKS.map((bank) => (
                    <option key={bank.bin} value={bank.name}>
                      {bank.name} ({bank.shortName})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Số tài khoản</label>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Chủ tài khoản</label>
                <input
                  type="text"
                  value={bankOwner}
                  onChange={(e) => setBankOwner(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span
                className={`text-xs font-medium ${
                  settingsError ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {settingsError || (savedNotice ? 'Đã lưu thông tin cửa hàng.' : '')}
              </span>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors"
              >
                Lưu thông tin
              </button>
            </div>
          </form>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Sao lưu, khôi phục &amp; Reset dữ liệu
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Xuất toàn bộ dữ liệu ra tệp JSON hoặc đưa phần mềm về trạng thái ban đầu
            </p>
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
                Thiết bị quầy, Cài đặt Windows &amp; Cập nhật GitHub
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {printerConnected
                  ? `Máy in đang kết nối: ${printerLabel}`
                  : printerLabel || 'Kết nối máy in nhiệt, máy quét mã, cài phần mềm lên Windows hoặc cập nhật từ GitHub'}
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
                    Cập nhật từ GitHub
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
