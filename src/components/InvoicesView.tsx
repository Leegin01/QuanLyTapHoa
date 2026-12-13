import { useDeferredValue, useMemo, useState } from 'react';
import { Download, Eye, Printer, Search } from 'lucide-react';
import { Invoice, PaymentMethod } from '../types/store';
import {
  downloadCsv,
  formatCsvCodeCell,
  formatDateOnly,
  formatDateTime,
  formatTimeOnly,
  formatVND,
  getPaymentMethodLabel,
} from '../utils/format';

interface InvoicesViewProps {
  invoices: Invoice[];
  onViewInvoice: (invoice: Invoice) => void;
  onPrintInvoice: (invoice: Invoice) => void;
}

export function InvoicesView({ invoices, onViewInvoice, onPrintInvoice }: InvoicesViewProps) {
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | '7days' | 'month'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'voided'>('all');

  const deferredSearch = useDeferredValue(search);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const now = new Date();
    const todayStr = now.toDateString();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    return invoices.filter((inv) => {
      if (methodFilter !== 'all' && inv.paymentMethod !== methodFilter) return false;
      if (statusFilter === 'completed' && inv.status === 'voided') return false;
      if (statusFilter === 'voided' && inv.status !== 'voided') return false;

      if (periodFilter !== 'all') {
        const invDate = new Date(inv.createdAt);
        if (periodFilter === 'today' && invDate.toDateString() !== todayStr) return false;
        if (periodFilter === '7days' && invDate < sevenDaysAgo) return false;
        if (periodFilter === 'month' && invDate < monthStart) return false;
      }

      if (!q) return true;
      return (
        inv.id.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        (inv.buyerCompany ?? '').toLowerCase().includes(q) ||
        inv.items.some((item) => item.name.toLowerCase().includes(q))
      );
    });
  }, [invoices, deferredSearch, methodFilter, periodFilter, statusFilter]);

  const completedFiltered = useMemo(
    () => filtered.filter((inv) => inv.status !== 'voided'),
    [filtered]
  );

  const totalRevenue = useMemo(
    () => completedFiltered.reduce((s, inv) => s + inv.totalAmount, 0),
    [completedFiltered]
  );
  const totalProfit = useMemo(
    () => completedFiltered.reduce((s, inv) => s + (inv.totalAmount - inv.totalCost), 0),
    [completedFiltered]
  );

  const handleExportCsv = () => {
    const headers = [
      'STT',
      'Mã hoá đơn',
      'Ngày',
      'Giờ',
      'Khách hàng',
      'Thu ngân',
      'Mã SKU',
      'Tên sản phẩm',
      'ĐVT',
      'Số lượng',
      'Đơn giá (đ)',
      'Thành tiền (đ)',
      'Giảm giá đơn (đ)',
      'Tổng thanh toán đơn (đ)',
      'Giá vốn đơn (đ)',
      'Lãi gộp đơn (đ)',
      'Hình thức TT',
      'Số HĐĐT',
      'Trạng thái',
      'Ghi chú',
    ];

    const rows: Array<Array<string | number | boolean | null | undefined>> = [];
    let rowIndex = 0;

    for (const inv of filtered) {
      const isVoided = inv.status === 'voided';
      const invDate = formatDateOnly(inv.createdAt);
      const invTime = formatTimeOnly(inv.createdAt);
      const customerLabel = inv.buyerCompany || inv.customerName;
      const cashierLabel = inv.cashierName || 'Chủ cửa hàng';
      const paymentLabel = getPaymentMethodLabel(inv.paymentMethod);
      const eInvLabel = inv.eInvoice
        ? `${inv.eInvoice.provider.toUpperCase()} #${inv.eInvoice.invoiceNumber}`
        : 'Chưa xuất';
      const statusLabel = isVoided ? 'Đã huỷ' : 'Hoàn thành';

      if (inv.items.length === 0) {
        rowIndex += 1;
        rows.push([
          rowIndex,
          inv.id,
          invDate,
          invTime,
          customerLabel,
          cashierLabel,
          '',
          '—',
          '',
          0,
          0,
          0,
          inv.discount,
          inv.totalAmount,
          inv.totalCost,
          isVoided ? 0 : inv.totalAmount - inv.totalCost,
          paymentLabel,
          eInvLabel,
          statusLabel,
          inv.note || '',
        ]);
        continue;
      }

      inv.items.forEach((item, itemIdx) => {
        rowIndex += 1;
        const isFirst = itemIdx === 0;
        const lineTotal = Math.round(item.sellPrice * item.quantity);
        rows.push([
          rowIndex,
          inv.id,
          invDate,
          invTime,
          customerLabel,
          cashierLabel,
          formatCsvCodeCell(item.sku),
          item.name,
          item.unit,
          item.quantity,
          item.sellPrice,
          lineTotal,
          isFirst ? inv.discount : '',
          isFirst ? inv.totalAmount : '',
          isFirst ? inv.totalCost : '',
          isFirst ? (isVoided ? 0 : inv.totalAmount - inv.totalCost) : '',
          paymentLabel,
          eInvLabel,
          statusLabel,
          isFirst ? inv.note || '' : '',
        ]);
      });
    }

    const completedSubtotal = completedFiltered.reduce((s, inv) => s + inv.subtotal, 0);
    const completedDiscount = completedFiltered.reduce((s, inv) => s + inv.discount, 0);
    const completedCost = completedFiltered.reduce((s, inv) => s + inv.totalCost, 0);
    const completedQty = completedFiltered.reduce(
      (s, inv) => s + inv.items.reduce((itemSum, i) => itemSum + i.quantity, 0),
      0
    );
    downloadCsv(`hoa-don-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, {
      summaryRows: [
        [
          '',
          'TỔNG CỘNG (ĐƠN HỢP LỆ)',
          `${completedFiltered.length} đơn`,
          '',
          '',
          '',
          '',
          '',
          '',
          completedQty,
          '',
          completedSubtotal,
          completedDiscount,
          totalRevenue,
          completedCost,
          totalProfit,
          '',
          '',
          '',
          '',
        ],
      ],
    });
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã hoá đơn, tên khách hoặc sản phẩm..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>

            <select
              value={periodFilter}
              onChange={(e) =>
                setPeriodFilter(e.target.value as 'all' | 'today' | '7days' | 'month')
              }
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">Tất cả thời gian</option>
              <option value="today">Hôm nay</option>
              <option value="7days">7 ngày gần nhất</option>
              <option value="month">Tháng này</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'completed' | 'voided')
              }
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="completed">Hoàn thành</option>
              <option value="voided">Đã huỷ</option>
            </select>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0 flex-wrap">
            <span>
              Doanh thu:{' '}
              <strong className="font-mono-tabular text-slate-900">{formatVND(totalRevenue)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Lãi gộp:{' '}
              <strong className="font-mono-tabular text-teal-700">{formatVND(totalProfit)}</strong>
            </span>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất CSV
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'cash', label: 'Tiền mặt' },
              { id: 'transfer', label: 'Chuyển khoản' },
              { id: 'credit', label: 'Ghi nợ' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMethodFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                methodFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4">Mã HĐ</th>
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Khách hàng</th>
                <th className="py-2.5 px-4">Mặt hàng</th>
                <th className="py-2.5 px-4">Hình thức</th>
                <th className="py-2.5 px-4">HĐĐT</th>
                <th className="py-2.5 px-4 text-right">Tổng tiền</th>
                <th className="py-2.5 px-4 text-right">Lãi gộp</th>
                <th className="py-2.5 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 text-sm">
                    Chưa có hoá đơn nào khớp điều kiện tìm kiếm.
                  </td>
                </tr>
              ) : (
                filtered.map((invoice) => {
                  const isVoided = invoice.status === 'voided';
                  const profit = isVoided ? 0 : invoice.totalAmount - invoice.totalCost;
                  const summaryText =
                    invoice.items.length === 0
                      ? 'Không có mặt hàng'
                      : invoice.items.length === 1
                        ? `${invoice.items[0].name} (${invoice.items[0].quantity} ${invoice.items[0].unit})`
                        : `${invoice.items[0].name} và ${invoice.items.length - 1} món khác`;

                  return (
                    <tr
                      key={invoice.id}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        isVoided ? 'opacity-60' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {invoice.id}
                        {isVoided && (
                          <span className="ml-1.5 text-red-600 font-normal">· Đã huỷ</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(invoice.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {invoice.buyerCompany || invoice.customerName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                        {summaryText}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            invoice.paymentMethod === 'credit'
                              ? 'text-amber-700'
                              : invoice.paymentMethod === 'transfer'
                                ? 'text-teal-700'
                                : 'text-slate-700'
                          }`}
                        >
                          {getPaymentMethodLabel(invoice.paymentMethod)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {invoice.eInvoice ? (
                          <span className="font-mono-tabular font-medium text-teal-700">
                            {invoice.eInvoice.provider.toUpperCase()} · {invoice.eInvoice.invoiceNumber}
                          </span>
                        ) : (
                          <span className="text-slate-400">Chưa xuất</span>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                          isVoided ? 'line-through text-slate-400' : 'text-slate-900'
                        }`}
                      >
                        {formatVND(invoice.totalAmount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-emerald-700 whitespace-nowrap">
                        {isVoided ? '—' : formatVND(profit)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onPrintInvoice(invoice)}
                            title="In lại hoá đơn"
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewInvoice(invoice)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Xem
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
