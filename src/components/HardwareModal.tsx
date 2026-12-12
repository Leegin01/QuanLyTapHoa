import { Camera, Download, Printer, RefreshCw, ScanBarcode, Usb, Volume2, X } from 'lucide-react';
import {
  DetectedHardwareInventory,
  HardwareSettings,
  NoPrinterFallbackMode,
} from '../hooks/useHardwareDevices';
import { StoreSettings } from '../types/store';
import {
  ReceiptPaperSize,
  isWebSerialSupported,
  isWebUsbSupported,
} from '../utils/escposPrinter';
import { formatDateTime } from '../utils/format';
import { QrCodeSvg } from './QrCodeSvg';

interface HardwareModalProps {
  isOpen: boolean;
  onClose: () => void;
  hardware: HardwareSettings;
  printerLabel: string;
  printerConnected: boolean;
  serialScannerConnected: boolean;
  lastScannedCode: string;
  statusMsg: string;
  detected: DetectedHardwareInventory;
  settings: StoreSettings;
  onUpdateHardware: (patch: Partial<HardwareSettings>) => void;
  onScanDevices: () => void;
  onConnectSerialPrinter: () => void;
  onConnectUsbPrinter: () => void;
  onDisconnectPrinter: () => void;
  onPrintTest: () => void;
  onSaveTestPdf: () => void;
  onConnectSerialScanner: () => void;
  onDisconnectSerialScanner: () => void;
  onOpenCameraScanner: () => void;
}

export function HardwareModal({
  isOpen,
  onClose,
  hardware,
  printerLabel,
  printerConnected,
  serialScannerConnected,
  lastScannedCode,
  statusMsg,
  detected,
  settings,
  onUpdateHardware,
  onScanDevices,
  onConnectSerialPrinter,
  onConnectUsbPrinter,
  onDisconnectPrinter,
  onPrintTest,
  onSaveTestPdf,
  onConnectSerialScanner,
  onDisconnectSerialScanner,
  onOpenCameraScanner,
}: HardwareModalProps) {
  if (!isOpen) return null;

  const webUsbOk = isWebUsbSupported();
  const webSerialOk = isWebSerialSupported();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cấu hình thiết bị quầy thu ngân"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Kết nối Máy in hoá đơn &amp; Máy quét mã vạch
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-6">
          {/* Auto-detected Hardware Inventory Strip */}
          <section className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h4 className="text-xs font-semibold text-slate-900">
                  Nhận diện tự động thiết bị kết nối
                </h4>
                <p className="text-[11px] text-slate-500">
                  Tự động nhận diện máy in USB/Serial đã cấp quyền, máy quét USB HID/2.4GHz và Camera
                </p>
              </div>
              <button
                type="button"
                disabled={detected.scanning}
                onClick={onScanDevices}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-300 rounded hover:bg-teal-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${detected.scanning ? 'animate-spin' : ''}`} />
                {detected.scanning ? 'Đang quét...' : 'Quét tìm thiết bị'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="bg-white border border-slate-200 rounded p-2.5 space-y-1">
                <p className="font-semibold text-slate-700">Máy in &amp; Cổng kết nối</p>
                {detected.usbDevices.length === 0 && detected.serialPorts.length === 0 ? (
                  <p className="text-slate-500">
                    Chưa có máy in USB/Serial ghép đôi trực tiếp (tự động lưu PDF hoặc in hệ thống).
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {detected.usbDevices.map((d, i) => (
                      <li key={`usb-${i}`} className="text-slate-700 font-mono-tabular truncate">
                        · USB: {d.name} ({d.vendorLabel})
                        {d.active ? ' · Đang kết nối' : ''}
                      </li>
                    ))}
                    {detected.serialPorts.map((p, i) => (
                      <li key={`ser-${i}`} className="text-slate-700 font-mono-tabular truncate">
                        · {p.label}
                        {p.active ? ' · Đang kết nối' : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded p-2.5 space-y-1">
                <p className="font-semibold text-slate-700">Máy quét mã &amp; Camera</p>
                <p className="text-teal-800 truncate">{detected.hidDeviceSummary}</p>
                <p className="text-slate-600 truncate">
                  Camera:{' '}
                  {detected.cameras.length > 0
                    ? `${detected.cameras.length} thiết bị (${detected.cameras[0].label})`
                    : 'Sẵn sàng khi cấp quyền trình duyệt'}
                </p>
              </div>
            </div>
          </section>
          {/* Printer Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">1. Máy in hoá đơn</h4>
                <p className="text-xs text-slate-500">
                  Hỗ trợ máy in hệ thống (LAN / Wi-Fi / USB Driver) và máy in nhiệt ESC/POS trực tiếp
                </p>
              </div>
              <span
                className={`text-xs font-medium ${
                  printerConnected ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {printerLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Khổ giấy in
                </label>
                <select
                  value={hardware.paperSize}
                  onChange={(e) =>
                    onUpdateHardware({ paperSize: e.target.value as ReceiptPaperSize })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="80mm">Khổ K80 (80mm)</option>
                  <option value="58mm">Khổ K58 (58mm)</option>
                  <option value="a4">Khổ A4 / A5</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tốc độ Baud (Serial)
                </label>
                <select
                  value={hardware.baudRate}
                  onChange={(e) => onUpdateHardware({ baudRate: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value={9600}>9600 bps</option>
                  <option value={19200}>19200 bps</option>
                  <option value={38400}>38400 bps</option>
                  <option value={115200}>115200 bps</option>
                </select>
              </div>

              <div className="flex flex-col justify-end gap-1.5">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hardware.autoPrintTransferQr}
                    onChange={(e) =>
                      onUpdateHardware({ autoPrintTransferQr: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>Tự in QR khi Chuyển khoản</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hardware.autoPrintOnCheckout}
                    onChange={(e) =>
                      onUpdateHardware({ autoPrintOnCheckout: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>Tự in mọi hoá đơn</span>
                </label>
              </div>
              <div className="sm:col-span-3 p-3 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    Khi không có máy in nhiệt kết nối
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Tự động xuất &amp; tải tệp PDF hoặc mở cửa sổ in hệ thống (máy in LAN / Wi-Fi)
                  </p>
                </div>
                <select
                  value={hardware.noPrinterFallback}
                  onChange={(e) =>
                    onUpdateHardware({
                      noPrinterFallback: e.target.value as NoPrinterFallbackMode,
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 shrink-0"
                >
                  <option value="pdf">Tự động lưu tệp PDF (Khuyên dùng)</option>
                  <option value="browser">Mở hộp thoại in hệ thống</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onConnectUsbPrinter}
                disabled={!webUsbOk}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
              >
                <Usb className="w-3.5 h-3.5" />
                Kết nối USB ESC/POS
              </button>
              <button
                type="button"
                onClick={onConnectSerialPrinter}
                disabled={!webSerialOk}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Kết nối Serial / COM
              </button>
              {printerConnected && (
                <button
                  type="button"
                  onClick={onDisconnectPrinter}
                  className="px-3 py-2 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 whitespace-nowrap"
                >
                  Ngắt kết nối nhiệt
                </button>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onSaveTestPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Lưu PDF thử
                </button>
                <button
                  type="button"
                  onClick={onPrintTest}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  In thử
                </button>
              </div>
            </div>
            {(!webUsbOk || !webSerialOk) && (
              <p className="text-[11px] text-slate-500">
                Lưu ý: Kết nối máy in nhiệt trực tiếp qua USB ESC/POS hoặc Serial chỉ khả dụng trên
                Chrome / Microsoft Edge máy tính. Khi chưa có máy in, hệ thống mặc định tự động lưu
                tệp PDF mỗi khi bạn bấm In.
              </p>
            )}
          </section>

          {/* Barcode Scanner Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  2. Máy quét mã vạch &amp; Mã QR
                </h4>
                <p className="text-xs text-slate-500">
                  Cắm đầu đọc mã vạch USB / không dây 2.4GHz để quét ngay cả khi chưa bấm vào ô tìm
                  kiếm
                </p>
              </div>
              {lastScannedCode && (
                <span className="text-xs font-mono-tabular text-teal-700">
                  Mã gần nhất: {lastScannedCode}
                </span>
              )}
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md cursor-pointer">
                <span className="flex items-center gap-2.5 text-xs text-slate-800 font-medium">
                  <ScanBarcode className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>
                    Nhận diện máy quét USB HID / Bluetooth HID toàn màn hình bán hàng
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={hardware.hidScannerEnabled}
                  onChange={(e) => onUpdateHardware({ hidScannerEnabled: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md cursor-pointer">
                <span className="flex items-center gap-2.5 text-xs text-slate-800 font-medium">
                  <Volume2 className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Phát âm báo &ldquo;tít&rdquo; khi quét thành công</span>
                </span>
                <input
                  type="checkbox"
                  checked={hardware.beepEnabled}
                  onChange={(e) => onUpdateHardware({ beepEnabled: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenCameraScanner}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-teal-700" />
                Quét bằng Camera thiết bị
              </button>

              {serialScannerConnected ? (
                <button
                  type="button"
                  onClick={onDisconnectSerialScanner}
                  className="px-3 py-2 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 whitespace-nowrap"
                >
                  Ngắt máy quét Serial
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onConnectSerialScanner}
                  disabled={!webSerialOk}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
                >
                  <ScanBarcode className="w-3.5 h-3.5" />
                  Kết nối máy quét cổng Serial / COM
                </button>
              )}
            </div>
            {!webSerialOk && (
              <p className="text-[11px] text-slate-500">
                Đầu đọc mã vạch USB / không dây 2.4GHz dạng bàn phím (HID) và nút &ldquo;Quét bằng
                Camera thiết bị&rdquo; hoạt động trên mọi trình duyệt. Chỉ cổng Serial/COM yêu cầu
                Chrome / Edge máy tính.
              </p>
            )}
          </section>

          {statusMsg && (
            <p className="text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-3 py-2">
              {statusMsg}
            </p>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
          >
            Hoàn tất
          </button>
        </div>

        {/* Hidden printable test receipt when browser system print dialog is chosen */}
        <div
          id="printable-receipt"
          data-paper={hardware.paperSize}
          className="hidden print:block p-5 bg-white text-slate-900 text-center space-y-2.5"
        >
          <p className="font-display text-base font-bold">{settings.storeName}</p>
          <p className="text-xs font-semibold text-teal-700">KIỂM TRA IN ẤN HỆ THỐNG</p>
          <p className="text-xs font-mono-tabular">
            Khổ giấy: {hardware.paperSize.toUpperCase()} · {formatDateTime(new Date().toISOString())}
          </p>
          <div className="flex justify-center py-1">
            <QrCodeSvg
              value={`POS-TEST-${settings.storeName}-${hardware.paperSize}`}
              size={110}
              label="Mã QR kiểm tra in"
            />
          </div>
          <p className="text-xs">Kết nối in hệ thống hoạt động bình thường!</p>
        </div>
      </div>
    </div>
  );
}
