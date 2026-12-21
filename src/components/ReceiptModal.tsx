import { useEffect, useState } from 'react';
import { Check, Copy, Download, Printer, RotateCcw, Send, X } from 'lucide-react';
import { EInvoiceResult, Invoice, StoreSettings } from '../types/store';
import { ReceiptPaperSize } from '../utils/escposPrinter';
import { formatDateTime, formatVND, getPaymentMethodLabel } from '../utils/format';
import { buildQrForBankAccount, getPrimaryBankAccount, getQrProviderMeta } from '../utils/vietqr';
import { QrCodeSvg } from './QrCodeSvg';

interface PrintOutcome {
  mode: 'escpos' | 'pdf' | 'browser';
  filename?: string;
  fallbackFromThermal?: boolean;
}

interface ReceiptModalProps {
  invoice: Invoice | null;
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
  printerLabel: string;
  onPaperSizeChange: (size: ReceiptPaperSize) => void;
  onPrintInvoice: (invoice: Invoice) => Promise<PrintOutcome>;
  onSavePdf: (invoice: Invoice) => string;
  onClose: () => void;
  onVoidInvoice?: (invoiceId: string) => void;
  onIssueEInvoice?: (
    invoice: Invoice
  ) => Promise<{ ok: true; result: EInvoiceResult } | { ok: false; message: string }>;
}

export function ReceiptModal({
  invoice,
  settings,
  paperSize,
  printerLabel,
  onPaperSizeChange,
  onPrintInvoice,
  onSavePdf,
  onClose,
  onVoidInvoice,
  onIssueEInvoice,
}: ReceiptModalProps) {
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    setConfirmVoid(false);
    setActionError('');
    setActionNotice('');
    setCopiedId(false);
  }, [invoice?.id]);

  if (!invoice) return null;

  const changeAmount =
    invoice.paymentMethod === 'cash' && invoice.amountPaid > invoice.totalAmount
      ? invoice.amountPaid - invoice.totalAmount
      : 0;

  const activeAccount = getPrimaryBankAccount(settings);
  const qrMeta = getQrProviderMeta(activeAccount?.qrType);
  const vietQrPayload =
    invoice.paymentMethod === 'transfer' && activeAccount
      ? buildQrForBankAccount({
          account: activeAccount,
          fallbackSettings: settings,
          amount: invoice.totalAmount,
          purpose: invoice.id,
        })
      : '';

  const eInvoiceQrPayload = invoice.eInvoice
    ? `HDDT|${invoice.eInvoice.provider.toUpperCase()}|${invoice.eInvoice.templateCode}|${invoice.eInvoice.invoiceSeries}|${invoice.eInvoice.invoiceNumber}|${invoice.eInvoice.lookupCode}`
    : '';

  const handleClose = () => {
    setConfirmVoid(false);
    setActionError('');
    setActionNotice('');
    onClose();
  };

  const handleIssue = async () => {
    if (!onIssueEInvoice) return;
    setIssuing(true);
    setActionError('');
    setActionNotice('');
    const res = await onIssueEInvoice(invoice);
    setIssuing(false);
    if (!res.ok) {
      setActionError(res.message);
    } else {
      setActionNotice(
        `Đã phát hành HĐĐT số ${res.result.invoiceNumber} (${res.result.provider.toUpperCase()}).`
      );
    }
  };

  const handlePrint = async () => {
    setPrinting(true);
    setActionError('');
    setActionNotice('');
    try {
      const outcome = await onPrintInvoice(invoice);
      if (outcome.mode === 'pdf') {
        setActionNotice(
          outcome.fallbackFromThermal
            ? `Máy in nhiệt ngắt kết nối — đã tự động lưu tệp ${outcome.filename ?? `${invoice.id}.pdf`}.`
            : `Chưa kết nối máy in — đã tự động lưu tệp ${outcome.filename ?? `${invoice.id}.pdf`}.`
        );
      } else if (outcome.mode === 'escpos') {
        setActionNotice('Đã gửi lệnh in ra máy in nhiệt.');
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? `Lỗi máy in: ${err.message}` : 'Không thể gửi lệnh tới máy in.'
      );
    } finally {
      setPrinting(false);
    }
  };

  const handleSavePdf = () => {
    setActionError('');
    const filename = onSavePdf(invoice);
    setActionNotice(`Đã tải xuống tệp PDF: ${filename}`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 bg-slate-50 shrink-0 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h3 id="receipt-title" className="text-sm font-semibold text-slate-900 truncate">
              Hoá đơn · {invoice.id}
            </h3>
            {invoice.status === 'voided' && (
              <span className="text-xs font-medium text-red-600 shrink-0">· Đã huỷ</span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <select
              value={paperSize}
              onChange={(e) => onPaperSizeChange(e.target.value as ReceiptPaperSize)}
              aria-label="Khổ giấy in"
              className="px-2 py-1 text-xs bg-white border border-slate-200 rounded focus:outline-none"
            >
              <option value="80mm">K80 (80mm)</option>
              <option value="58mm">K58 (58mm)</option>
              <option value="a4">A4</option>
            </select>
            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md transition-colors"
              aria-label="Đóng hoá đơn"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          id="printable-receipt"
          data-paper={paperSize}
          className="p-6 space-y-4 bg-white text-slate-900 overflow-y-auto mx-auto w-full"
        >
          <div className="text-center border-b border-dashed border-slate-300 pb-4">
            <p className="font-display text-lg font-bold text-slate-900">{settings.storeName}</p>
            <p className="text-xs text-slate-500 mt-1">{settings.address}</p>
            <p className="text-xs text-slate-500 font-mono-tabular mt-0.5">
              ĐT: {settings.phone}
            </p>
            {invoice.status === 'voided' && (
              <p className="text-xs font-semibold text-red-600 mt-2">
                HOÁ ĐƠN ĐÃ HUỶ / HOÀN TRẢ KHO
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-y-1.5 text-xs">
            <span className="text-slate-500">Mã hoá đơn</span>
            <span className="text-right font-mono-tabular font-medium text-slate-900 inline-flex items-center justify-end gap-1.5">
              {invoice.id}
              <button
                type="button"
                onClick={() => {
                  if (!navigator.clipboard) return;
                  void navigator.clipboard
                    .writeText(invoice.id)
                    .then(() => {
                      setCopiedId(true);
                      window.setTimeout(() => setCopiedId(false), 2000);
                    })
                    .catch(() => {
                      // Clipboard blocked inside restricted iframe
                    });
                }}
                title="Sao chép mã hoá đơn"
                aria-label="Sao chép mã hoá đơn"
                className="inline-flex items-center gap-0.5 text-[11px] font-sans text-teal-700 hover:text-teal-900 print:hidden"
              >
                {copiedId ? (
                  <>
                    <Check className="w-3 h-3" />
                    Đã chép
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Sao chép
                  </>
                )}
              </button>
            </span>
            <span className="text-slate-500">Thời gian</span>
            <span className="text-right font-mono-tabular text-slate-700">
              {formatDateTime(invoice.createdAt)}
            </span>
            <span className="text-slate-500">Khách hàng</span>
            <span className="text-right font-medium text-slate-900">
              {invoice.buyerCompany || invoice.customerName}
            </span>
            {invoice.buyerTaxCode && (
              <>
                <span className="text-slate-500">MST người mua</span>
                <span className="text-right font-mono-tabular text-slate-800">
                  {invoice.buyerTaxCode}
                </span>
              </>
            )}
            {invoice.buyerAddress && (
              <>
                <span className="text-slate-500">Địa chỉ người mua</span>
                <span className="text-right text-slate-700">{invoice.buyerAddress}</span>
              </>
            )}
            <span className="text-slate-500">Thanh toán</span>
            <span className="text-right font-medium text-slate-900">
              {getPaymentMethodLabel(invoice.paymentMethod)}
            </span>
          </div>

          <div className="border-t border-b border-dashed border-slate-300 py-3">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-100">
                  <th className="text-left font-medium pb-2 pr-2">Mặt hàng</th>
                  <th className="text-right font-medium pb-2 px-1.5 whitespace-nowrap">SL</th>
                  <th className="text-right font-medium pb-2 px-1.5 whitespace-nowrap">Đơn giá</th>
                  <th className="text-right font-medium pb-2 pl-1.5 whitespace-nowrap">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoice.items.map((item, idx) => (
                  <tr key={`${item.productId}-${item.unitMode ?? 'unit'}-${idx}`}>
                    <td className="py-2 pr-2 text-slate-900 font-medium break-words">{item.name}</td>
                    <td className="py-2 px-1.5 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                      {formatVND(item.sellPrice)}
                    </td>
                    <td className="py-2 pl-1.5 text-right font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                      {formatVND(item.sellPrice * item.quantity)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1.5 text-sm">
            {invoice.discount > 0 && (
              <>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Tạm tính</span>
                  <span className="font-mono-tabular">{formatVND(invoice.subtotal)}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-emerald-700">
                  <span>Giảm giá</span>
                  <span className="font-mono-tabular">-{formatVND(invoice.discount)}</span>
                </div>
              </>
            )}
            <div className="flex items-center justify-between font-semibold text-slate-900">
              <span>Tổng cộng</span>
              <span className="font-mono-tabular text-base">{formatVND(invoice.totalAmount)}</span>
            </div>
            {invoice.paymentMethod === 'cash' && (
              <>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Khách đưa</span>
                  <span className="font-mono-tabular">{formatVND(invoice.amountPaid)}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Tiền thừa</span>
                  <span className="font-mono-tabular">{formatVND(changeAmount)}</span>
                </div>
              </>
            )}

            {vietQrPayload && activeAccount && (
              <div className="pt-3 border-t border-dashed border-slate-300 flex flex-col items-center text-center gap-1.5">
                <QrCodeSvg
                  value={vietQrPayload}
                  size={136}
                  label={`Mã ${qrMeta.shortLabel} thanh toán ${invoice.id}`}
                />
                <p className="text-xs font-semibold text-slate-900">
                  Quét mã {qrMeta.shortLabel} · {formatVND(invoice.totalAmount)}
                </p>
                <p className="text-[11px] text-slate-600">
                  {activeAccount.bankName || qrMeta.shortLabel} ·{' '}
                  <span className="font-mono-tabular">
                    {activeAccount.accountNumber || activeAccount.merchantId}
                  </span>
                  {activeAccount.accountOwner ? ` · ${activeAccount.accountOwner}` : ''}
                </p>
                <p className="text-[11px] text-slate-500 font-mono-tabular">
                  Nội dung CK: {invoice.id}
                </p>
              </div>
            )}

            {invoice.eInvoice && (
              <div className="pt-3 border-t border-dashed border-slate-300 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-600 space-y-0.5 min-w-0">
                  <p className="font-semibold text-teal-800">
                    HĐĐT ({invoice.eInvoice.provider.toUpperCase()} · Đã phát hành)
                  </p>
                  <p className="font-mono-tabular">
                    Mẫu {invoice.eInvoice.templateCode} · {invoice.eInvoice.invoiceSeries} · Số{' '}
                    {invoice.eInvoice.invoiceNumber}
                  </p>
                  <p className="font-mono-tabular truncate">
                    Tra cứu: {invoice.eInvoice.lookupCode}
                  </p>
                </div>
                {eInvoiceQrPayload && (
                  <QrCodeSvg
                    value={eInvoiceQrPayload}
                    size={76}
                    label="Mã QR tra cứu hoá đơn điện tử"
                  />
                )}
              </div>
            )}

            {invoice.note && (
              <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
                Ghi chú: {invoice.note}
              </p>
            )}
          </div>

          <p className="text-center text-xs text-slate-500 pt-2">
            Cảm ơn quý khách và hẹn gặp lại!
          </p>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 shrink-0 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Đầu ra: {printerLabel}</span>
            <span className="font-mono-tabular">Khổ {paperSize.toUpperCase()}</span>
          </div>

          {actionError && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-1.5">
              {actionError}
            </p>
          )}
          {actionNotice && (
            <p className="text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded px-3 py-1.5">
              {actionNotice}
            </p>
          )}
          {confirmVoid ? (
            <div className="flex items-center justify-between gap-2 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              <span className="text-xs text-red-700 font-medium">
                Hoàn kho &amp; huỷ hoá đơn này?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmVoid(false)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded"
                >
                  Không
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onVoidInvoice?.(invoice.id);
                    setConfirmVoid(false);
                    onClose();
                  }}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700"
                >
                  Xác nhận huỷ
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                {onVoidInvoice && invoice.status !== 'voided' && (
                  <button
                    type="button"
                    onClick={() => setConfirmVoid(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Huỷ / Hoàn trả
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {onIssueEInvoice && invoice.status !== 'voided' && !invoice.eInvoice && (
                  <button
                    type="button"
                    disabled={issuing}
                    onClick={handleIssue}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {issuing ? 'Đang gửi...' : 'Xuất HĐĐT'}
                  </button>
                )}
                {invoice.eInvoice?.xmlPayload && (
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([invoice.eInvoice!.xmlPayload], {
                        type: 'application/xml;charset=utf-8',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${invoice.id}-TT91-2026.xml`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Tải XML TT91
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSavePdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Lưu PDF
                </button>
                <button
                  type="button"
                  disabled={printing}
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {printing ? 'Đang in...' : 'In hoá đơn'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
