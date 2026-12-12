import { Download, Printer, X } from 'lucide-react';
import { StoreSettings } from '../types/store';
import { ReceiptPaperSize } from '../utils/escposPrinter';
import { formatDateTime, formatVND } from '../utils/format';
import { buildVietQrPayload } from '../utils/vietqr';
import { QrCodeSvg } from './QrCodeSvg';

interface TransferQrModalProps {
  slip: { amount: number; reference: string; notice?: string } | null;
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
  onClose: () => void;
  onPrintAgain: () => void;
  onSavePdf: (slip: { amount: number; reference: string }) => void;
}

export function TransferQrModal({
  slip,
  settings,
  paperSize,
  onClose,
  onPrintAgain,
  onSavePdf,
}: TransferQrModalProps) {
  if (!slip) return null;

  const qrPayload = buildVietQrPayload({
    bankName: settings.bankName,
    accountNumber: settings.bankAccount,
    amount: slip.amount,
    purpose: slip.reference,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Phiếu mã QR chuyển khoản"
    >
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 bg-slate-50">
          <h3 className="text-sm font-semibold text-slate-900">Phiếu QR chuyển khoản</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          id="printable-receipt"
          data-paper={paperSize}
          className="p-6 bg-white text-slate-900 text-center space-y-3 mx-auto w-full"
        >
          <div className="border-b border-dashed border-slate-300 pb-3">
            <p className="font-display text-base font-bold text-slate-900">{settings.storeName}</p>
            <p className="text-xs text-slate-500 mt-0.5">PHIẾU QUÉT MÃ VIETQR</p>
          </div>

          <div className="flex justify-center py-1">
            <QrCodeSvg value={qrPayload} size={168} label="Mã VietQR thanh toán" />
          </div>

          <div className="space-y-1 text-xs">
            <p className="text-slate-500">Số tiền cần chuyển</p>
            <p className="font-mono-tabular text-xl font-bold text-slate-900">
              {formatVND(slip.amount)}
            </p>
            <p className="text-slate-700 font-medium pt-1">
              {settings.bankName} ·{' '}
              <span className="font-mono-tabular">{settings.bankAccount}</span>
            </p>
            <p className="text-slate-600">{settings.bankOwner}</p>
            <p className="text-slate-500 font-mono-tabular">Nội dung: {slip.reference}</p>
            <p className="text-[11px] text-slate-400 font-mono-tabular pt-1">
              {formatDateTime(new Date().toISOString())}
            </p>
          </div>
        </div>

        {slip.notice && (
          <p className="mx-5 mb-3 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded px-3 py-1.5">
            {slip.notice}
          </p>
        )}

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={() => onSavePdf(slip)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100"
          >
            <Download className="w-3.5 h-3.5" />
            Lưu PDF
          </button>
          <button
            type="button"
            onClick={onPrintAgain}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
          >
            <Printer className="w-3.5 h-3.5" />
            In phiếu QR
          </button>
        </div>
      </div>
    </div>
  );
}
