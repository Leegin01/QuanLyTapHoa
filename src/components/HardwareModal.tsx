import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  KeyRound,
  Play,
  Printer,
  RefreshCw,
  ScanBarcode,
  Speaker,
  Tag,
  Trash2,
  Usb,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import {
  DetectedHardwareInventory,
  DiscoveredLanPrinterInfo,
  HardwareSettings,
  NetworkInterfaceInfo,
  NoPrinterFallbackMode,
} from '../hooks/useHardwareDevices';
import { BankPaymentEvent, PayOSStatus, StoreSettings } from '../types/store';
import {
  EscPosEncoding,
  LabelPaperSize,
  LabelPrinterMode,
  LabelProtocol,
  PrinterConnectionMode,
  ReceiptPaperSize,
  TagPrintKind,
  isWebHidSupported,
  isWebSerialSupported,
  isWebUsbSupported,
} from '../utils/escposPrinter';
import { formatDateTime, formatVND } from '../utils/format';
import { LABEL_SIZE_PRESETS, resolveLabelDimensionsMm } from '../utils/labelConfig';
import {
  SpeakerChimeStyle,
  SpeakerTriggerMode,
  SpeakerVoiceEngine,
  formatSpeakerAnnouncement,
} from '../utils/paymentSpeaker';
import { QrCodeSvg } from './QrCodeSvg';

export type HardwareTab = 'receipt' | 'label' | 'scanner' | 'speaker' | 'network';

interface HardwareModalProps {
  isOpen: boolean;
  initialTab?: HardwareTab;
  onClose: () => void;
  hardware: HardwareSettings;
  printerLabel: string;
  printerConnected: boolean;
  labelPrinterLabel: string;
  labelPrinterConnected: boolean;
  serialScannerConnected: boolean;
  physicalScannerDetected: boolean;
  physicalScannerSource: string;
  shouldHideCameraScanner: boolean;
  lastScannedCode: string;
  statusMsg: string;
  detected: DetectedHardwareInventory;
  networkInfo: {
    hostname: string;
    interfaces: NetworkInterfaceInfo[];
    localOnlyMode?: boolean;
  };
  suppressPrintNode?: boolean;
  lanPrinters: DiscoveredLanPrinterInfo[];
  lanScanning: boolean;
  speakerHasToken: boolean;
  lastSpeakerNotice: string;
  recentBankPayments: BankPaymentEvent[];
  bankWebhookHasSecret: boolean;
  settings: StoreSettings;
  onUpdateHardware: (patch: Partial<HardwareSettings>) => void;
  onScanDevices: () => void;
  onScanLanNetwork: (subnetPrefix?: string, port?: number) => void;
  onTestLanPrinter: (host: string, port?: number) => Promise<boolean>;
  onActivateLanReceiptPrinter: (host: string, port?: number) => Promise<boolean>;
  onActivateLanLabelPrinter: (host: string, port?: number) => Promise<boolean>;
  onConnectSerialPrinter: () => void;
  onConnectUsbPrinter: () => void;
  onDisconnectPrinter: () => void;
  onConnectLabelUsbPrinter: () => void;
  onConnectLabelSerialPrinter: () => void;
  onDisconnectLabelPrinter: () => void;
  onPrintTest: () => void;
  onPrintLabelTest: () => void;
  onSaveTestPdf: () => void;
  onConnectHidScanner: () => void;
  onResetHidScanner: () => void;
  onConnectSerialScanner: () => void;
  onDisconnectSerialScanner: () => void;
  onOpenCameraScanner: () => void;
  onSaveSpeakerToken: (token: string) => Promise<boolean>;
  onClearSpeakerToken: () => void;
  onTestSpeaker: () => void;
  onSaveBankWebhookSecret: (secret: string) => Promise<boolean>;
  onClearBankWebhookSecret: () => void;
  systemSpeakerAutoMuted?: boolean;
  payosStatus: PayOSStatus | null;
  onSavePayOSConfig: (creds: {
    clientId?: string;
    apiKey?: string;
    checksumKey?: string;
  }) => Promise<boolean>;
  onClearPayOSConfig: () => void;
  onConfirmPayOSWebhook: (webhookUrl?: string) => Promise<boolean>;
  onTestPayOSWebhook: (opts?: {
    amount?: number;
    reference?: string;
  }) => Promise<BankPaymentEvent | null>;
}

export function HardwareModal({
  isOpen,
  onClose,
  hardware,
  printerLabel,
  printerConnected,
  labelPrinterLabel,
  labelPrinterConnected,
  serialScannerConnected,
  physicalScannerDetected,
  physicalScannerSource,
  shouldHideCameraScanner,
  lastScannedCode,
  statusMsg,
  detected,
  networkInfo,
  lanPrinters,
  lanScanning,
  speakerHasToken,
  lastSpeakerNotice,
  recentBankPayments,
  bankWebhookHasSecret,
  settings,
  onUpdateHardware,
  onScanDevices,
  onScanLanNetwork,
  onTestLanPrinter,
  onActivateLanReceiptPrinter,
  onActivateLanLabelPrinter,
  onConnectSerialPrinter,
  onConnectUsbPrinter,
  onDisconnectPrinter,
  onConnectLabelUsbPrinter,
  onConnectLabelSerialPrinter,
  onDisconnectLabelPrinter,
  onPrintTest,
  onPrintLabelTest,
  onSaveTestPdf,
  onConnectHidScanner,
  onResetHidScanner,
  onConnectSerialScanner,
  onDisconnectSerialScanner,
  onOpenCameraScanner,
  onSaveSpeakerToken,
  onClearSpeakerToken,
  onTestSpeaker,
  onSaveBankWebhookSecret,
  onClearBankWebhookSecret,
  systemSpeakerAutoMuted = false,
  initialTab,
  payosStatus,
  onSavePayOSConfig,
  onClearPayOSConfig,
  onConfirmPayOSWebhook,
  onTestPayOSWebhook,
  suppressPrintNode = false,
}: HardwareModalProps) {
  const [activeTab, setActiveTab] = useState<HardwareTab>(initialTab ?? 'receipt');
  const [subnetInput, setSubnetInput] = useState<string>('');
  const [tokenInput, setTokenInput] = useState<string>('');
  const [savingToken, setSavingToken] = useState<boolean>(false);
  const [bankSecretInput, setBankSecretInput] = useState<string>('');
  const [savingBankSecret, setSavingBankSecret] = useState<boolean>(false);

  const [payosClientIdInput, setPayosClientIdInput] = useState<string>('');
  const [payosApiKeyInput, setPayosApiKeyInput] = useState<string>('');
  const [payosChecksumInput, setPayosChecksumInput] = useState<string>('');
  const [savingPayos, setSavingPayos] = useState<boolean>(false);
  const [confirmingPayos, setConfirmingPayos] = useState<boolean>(false);
  const [testingPayos, setTestingPayos] = useState<boolean>(false);
  const [payosWebhookUrlInput, setPayosWebhookUrlInput] = useState<string>(() =>
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/payments/payos-webhook`
      : ''
  );
  const [copiedPayosUrl, setCopiedPayosUrl] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (payosStatus?.webhookUrl) {
      setPayosWebhookUrlInput(payosStatus.webhookUrl);
    } else if (typeof window !== 'undefined' && !payosWebhookUrlInput) {
      setPayosWebhookUrlInput(`${window.location.origin}/api/payments/payos-webhook`);
    }
  }, [payosStatus?.webhookUrl, payosWebhookUrlInput]);

  if (!isOpen) return null;

  const webUsbOk = isWebUsbSupported();
  const webSerialOk = isWebSerialSupported();
  const webHidOk = isWebHidSupported();
  const resolvedLabelDims = resolveLabelDimensionsMm(
    hardware.labelSize,
    hardware.labelCustomWidthMm,
    hardware.labelCustomHeightMm
  );
  const primaryLanIface =
    networkInfo.interfaces.find((i) => i.isPrivateLan) ?? networkInfo.interfaces[0];
  const speakerPreview = formatSpeakerAnnouncement({
    template: hardware.speakerTemplate,
    amount: 125000,
    storeName: settings.storeName,
    paymentMethod: 'transfer',
    reference: 'HD-DEMO',
  });

  const handleSaveToken = async () => {
    if (!tokenInput.trim()) return;
    setSavingToken(true);
    try {
      const ok = await onSaveSpeakerToken(tokenInput);
      if (ok) {
        setTokenInput('');
      }
    } finally {
      setSavingToken(false);
    }
  };

  const handleSaveBankSecret = async () => {
    if (!bankSecretInput.trim()) return;
    setSavingBankSecret(true);
    try {
      const ok = await onSaveBankWebhookSecret(bankSecretInput);
      if (ok) {
        setBankSecretInput('');
      }
    } finally {
      setSavingBankSecret(false);
    }
  };

  const webhookEndpointUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/payments/bank-webhook`
      : '/api/payments/bank-webhook';

  const defaultPayosWebhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/payments/payos-webhook`
      : '/api/payments/payos-webhook';

  const handleSavePayos = async () => {
    if (
      !payosClientIdInput.trim() &&
      !payosApiKeyInput.trim() &&
      !payosChecksumInput.trim()
    ) {
      return;
    }
    setSavingPayos(true);
    try {
      const ok = await onSavePayOSConfig({
        clientId: payosClientIdInput.trim() || undefined,
        apiKey: payosApiKeyInput.trim() || undefined,
        checksumKey: payosChecksumInput.trim() || undefined,
      });
      if (ok) {
        setPayosClientIdInput('');
        setPayosApiKeyInput('');
        setPayosChecksumInput('');
      }
    } finally {
      setSavingPayos(false);
    }
  };

  const handleConfirmPayosWebhook = async () => {
    setConfirmingPayos(true);
    try {
      await onConfirmPayOSWebhook(payosWebhookUrlInput.trim() || defaultPayosWebhookUrl);
    } finally {
      setConfirmingPayos(false);
    }
  };

  const handleTestPayos = async () => {
    setTestingPayos(true);
    try {
      await onTestPayOSWebhook({
        amount: 50000,
        reference: 'PAYOS-TEST',
      });
    } finally {
      setTestingPayos(false);
    }
  };

  const handleCopyPayosWebhookUrl = async () => {
    const target = payosWebhookUrlInput.trim() || defaultPayosWebhookUrl;
    try {
      await navigator.clipboard.writeText(target);
      setCopiedPayosUrl(true);
      window.setTimeout(() => setCopiedPayosUrl(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cấu hình thiết bị quầy thu ngân"
    >
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Thiết bị quầy: Máy in nhiệt, In tem, Quét mã, Loa &amp; Mạng LAN/Wi-Fi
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

        {/* Navigation Tabs */}
        <div className="px-5 pt-2.5 border-b border-slate-200 bg-white flex items-center gap-1.5 overflow-x-auto shrink-0">
          {(
            [
              { id: 'receipt', label: 'Máy in hoá đơn', icon: Printer },
              { id: 'label', label: 'Máy in tem giá', icon: Tag },
              { id: 'scanner', label: 'Máy quét mã & QR', icon: ScanBarcode },
              { id: 'speaker', label: 'Loa nhận tiền', icon: Speaker },
              { id: 'network', label: 'Wi-Fi / LAN & Dò tìm', icon: Wifi },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-teal-700 text-teal-800 bg-teal-50/50'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* TAB 1: THERMAL RECEIPT PRINTER */}
          {activeTab === 'receipt' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-2 flex-wrap">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Máy in hoá đơn nhiệt (K58 / K80 / A4)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Hỗ trợ kết nối USB ESC/POS, Serial/COM, LAN/Wi-Fi (TCP cổng 9100), hoặc Driver Windows
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    printerConnected ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {printerLabel}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chế độ kết nối
                  </label>
                  <select
                    value={hardware.printerMode}
                    onChange={(e) =>
                      onUpdateHardware({ printerMode: e.target.value as PrinterConnectionMode })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="system">Mặc định (Driver Windows / PDF)</option>
                    <option value="lan">Mạng LAN / Wi-Fi (IP:9100)</option>
                    <option value="usb">USB trực tiếp (ESC/POS)</option>
                    <option value="serial">Cổng Serial / COM</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Khổ giấy hoá đơn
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
                    Bảng mã chữ máy in nhiệt
                  </label>
                  <select
                    value={hardware.escposEncoding}
                    onChange={(e) =>
                      onUpdateHardware({ escposEncoding: e.target.value as EscPosEncoding })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="ascii">Không dấu chuẩn (Tương thích 100%)</option>
                    <option value="utf8">UTF-8 Có dấu (Máy đời mới)</option>
                  </select>
                </div>
              </div>

              {/* LAN/Wi-Fi IP config */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Wifi className="w-3.5 h-3.5 text-teal-700" />
                    <span className="text-xs font-semibold text-slate-800">
                      Kết nối máy in nhiệt qua LAN / Wi-Fi (Raw TCP 9100)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('network')}
                    className="text-[11px] font-medium text-teal-700 hover:underline"
                  >
                    Mở công cụ dò IP máy in LAN →
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={hardware.lanHost}
                    onChange={(e) => onUpdateHardware({ lanHost: e.target.value })}
                    placeholder="IP máy in (VD: 192.168.1.200)"
                    className="flex-1 min-w-[180px] px-3 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={hardware.lanPort}
                    onChange={(e) =>
                      onUpdateHardware({ lanPort: Number(e.target.value) || 9100 })
                    }
                    placeholder="9100"
                    className="w-24 px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void onTestLanPrinter(hardware.lanHost, hardware.lanPort || 9100)
                    }
                    disabled={!hardware.lanHost.trim()}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-45"
                  >
                    Kiểm tra IP
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onActivateLanReceiptPrinter(
                        hardware.lanHost,
                        hardware.lanPort || 9100
                      )
                    }
                    disabled={!hardware.lanHost.trim()}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-45"
                  >
                    Dùng máy in LAN này
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hardware.autoPrintTransferQr}
                    onChange={(e) =>
                      onUpdateHardware({ autoPrintTransferQr: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>Tự in phiếu QR khi chọn Chuyển khoản</span>
                </label>

                <label className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hardware.autoPrintOnCheckout}
                    onChange={(e) =>
                      onUpdateHardware({ autoPrintOnCheckout: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>Tự động in ngay sau khi thanh toán</span>
                </label>

                <label className="sm:col-span-2 flex items-center gap-2 p-2.5 bg-teal-50/70 border border-teal-200 rounded-md text-xs font-medium text-teal-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hardware.autoCheckoutAndPrintOnBankPayment}
                    onChange={(e) =>
                      onUpdateHardware({
                        autoCheckoutAndPrintOnBankPayment: e.target.checked,
                      })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>
                    Tự động chốt đơn &amp; in bill ngay khi PayOS / Ngân hàng báo đã nhận tiền
                  </span>
                </label>

                <label className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hardware.openCashDrawer}
                    onChange={(e) =>
                      onUpdateHardware({ openCashDrawer: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>Tự bật két thu ngân (RJ11) khi thu tiền mặt</span>
                </label>

                <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                  <span className="text-xs font-medium text-slate-700">Tốc độ Baud Serial</span>
                  <select
                    value={hardware.baudRate}
                    onChange={(e) => onUpdateHardware({ baudRate: Number(e.target.value) })}
                    className="px-2 py-1 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value={9600}>9600 bps</option>
                    <option value={19200}>19200 bps</option>
                    <option value={38400}>38400 bps</option>
                    <option value={115200}>115200 bps</option>
                  </select>
                </div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    Chế độ dự phòng khi không kết nối trực tiếp
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Lưu PDF tự động hoặc mở hộp thoại in Windows/LAN Driver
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
                    In thử hoá đơn
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* TAB 2: BARCODE & PRICE LABEL PRINTER */}
          {activeTab === 'label' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-2 flex-wrap">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Máy in tem nhãn &amp; tem giá sản phẩm (TSPL / ESC-POS / PDF A4)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Tương thích Xprinter XP-350B / 365B / 420B, TSC, Godex, HPRT và in cuộn giấy nhiệt K58/K80
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    labelPrinterConnected ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {labelPrinterLabel}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chế độ in tem
                  </label>
                  <select
                    value={hardware.labelMode}
                    onChange={(e) =>
                      onUpdateHardware({ labelMode: e.target.value as LabelPrinterMode })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="pdf">Xuất tệp PDF A4 / A5 (Chuẩn)</option>
                    <option value="system">Hộp thoại in hệ thống (Driver)</option>
                    <option value="lan">Máy in tem LAN / Wi-Fi (IP:9100)</option>
                    <option value="usb">Máy in tem USB trực tiếp</option>
                    <option value="serial">Máy in tem Serial / COM</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Loại tem mặc định
                  </label>
                  <select
                    value={hardware.labelKind}
                    onChange={(e) =>
                      onUpdateHardware({ labelKind: e.target.value as TagPrintKind })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="product">Tem mã hàng (Dán sản phẩm)</option>
                    <option value="shelf">Tem giá kệ hàng (Kẹp viền kệ)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Giao thức lệnh in tem
                  </label>
                  <select
                    value={hardware.labelProtocol}
                    onChange={(e) =>
                      onUpdateHardware({ labelProtocol: e.target.value as LabelProtocol })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="tspl">TSPL2 (Xprinter 350B/365B, TSC, Godex)</option>
                    <option value="escpos">ESC/POS (In tem trên giấy cuộn K58/K80)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kích thước con tem
                  </label>
                  <select
                    value={hardware.labelSize}
                    onChange={(e) =>
                      onUpdateHardware({ labelSize: e.target.value as LabelPaperSize })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {LABEL_SIZE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label} — {preset.description}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {hardware.labelSize === 'custom' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 bg-teal-50/50 border border-teal-200 rounded-md items-end">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Chiều rộng tem (mm)
                    </label>
                    <input
                      type="number"
                      min={25}
                      max={180}
                      value={hardware.labelCustomWidthMm}
                      onChange={(e) =>
                        onUpdateHardware({
                          labelCustomWidthMm: Number(e.target.value) || 50,
                        })
                      }
                      className="w-full px-3 py-1.5 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Chiều cao tem (mm)
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={120}
                      value={hardware.labelCustomHeightMm}
                      onChange={(e) =>
                        onUpdateHardware({
                          labelCustomHeightMm: Number(e.target.value) || 30,
                        })
                      }
                      className="w-full px-3 py-1.5 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <p className="col-span-2 sm:col-span-1 text-xs text-teal-800 font-medium">
                    Khổ áp dụng: {resolvedLabelDims.label}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Khổ đang chọn: <strong className="text-slate-700">{resolvedLabelDims.label}</strong> (
                  {hardware.labelKind === 'shelf' ? 'Tem giá kệ hàng' : 'Tem mã hàng'} · Áp dụng cho cả in nhiệt TSPL2 và xuất PDF A4).
                </p>
              )}

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-teal-700" />
                  <span className="text-xs font-semibold text-slate-800">
                    Địa chỉ IP máy in tem qua LAN / Wi-Fi (cổng 9100)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={hardware.labelLanHost}
                    onChange={(e) => onUpdateHardware({ labelLanHost: e.target.value })}
                    placeholder="IP máy in tem (VD: 192.168.1.201)"
                    className="flex-1 min-w-[180px] px-3 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={hardware.labelLanPort}
                    onChange={(e) =>
                      onUpdateHardware({ labelLanPort: Number(e.target.value) || 9100 })
                    }
                    placeholder="9100"
                    className="w-24 px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void onActivateLanLabelPrinter(
                        hardware.labelLanHost,
                        hardware.labelLanPort || 9100
                      )
                    }
                    disabled={!hardware.labelLanHost.trim()}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-45"
                  >
                    Kiểm tra &amp; Lưu IP in tem
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onConnectLabelUsbPrinter}
                  disabled={!webUsbOk}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45"
                >
                  <Usb className="w-3.5 h-3.5" />
                  Kết nối máy in tem USB
                </button>
                <button
                  type="button"
                  onClick={onConnectLabelSerialPrinter}
                  disabled={!webSerialOk}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45"
                >
                  <Tag className="w-3.5 h-3.5" />
                  Kết nối máy in tem Serial
                </button>
                {labelPrinterConnected && (
                  <button
                    type="button"
                    onClick={onDisconnectLabelPrinter}
                    className="px-3 py-2 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                  >
                    Ngắt máy in tem
                  </button>
                )}
                <button
                  type="button"
                  onClick={onPrintLabelTest}
                  className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  <Tag className="w-3.5 h-3.5" />
                  In thử 1 tem mẫu
                </button>
              </div>
            </section>
          )}

          {/* TAB 3: BARCODE & QR SCANNERS */}
          {activeTab === 'scanner' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-2 flex-wrap">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Máy quét mã vạch 1D &amp; Mã QR 2D (USB HID, 2.4GHz, Bluetooth, Serial, Camera)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Nhận diện EAN-13/8, UPC, Code 128/39/93, ITF, Codabar, GS1 DataBar, QR Code, Data Matrix, Aztec, PDF417
                  </p>
                </div>
                {lastScannedCode && (
                  <span className="text-xs font-mono-tabular text-teal-700">
                    Mã gần nhất: {lastScannedCode}
                  </span>
                )}
              </div>

              {/* Physical Scanner Connection Status Banner */}
              <div
                className={`p-3 rounded-md border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  physicalScannerDetected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {physicalScannerDetected
                      ? `Đã tìm thấy kết nối máy quét: ${physicalScannerSource}`
                      : 'Chưa tìm thấy kết nối máy quét mã QR / mã vạch chuyên dụng'}
                  </p>
                  <p className="text-[11px] opacity-90">
                    {physicalScannerDetected
                      ? shouldHideCameraScanner
                        ? 'Nút Quét Camera trên màn hình Quầy & Kho hàng đang được tự động ẩn.'
                        : 'Bạn đang giữ bật nút Quét Camera cùng với máy quét vật lý.'
                      : 'Hệ thống tự động hiển thị nút Quét bằng Camera máy tính tại Quầy bán hàng & Kho hàng.'}
                  </p>
                </div>
                {physicalScannerDetected && !serialScannerConnected && (
                  <button
                    type="button"
                    onClick={onResetHidScanner}
                    className="px-2.5 py-1.5 text-[11px] font-medium bg-white border border-emerald-300 text-emerald-900 rounded hover:bg-emerald-100 shrink-0 whitespace-nowrap"
                  >
                    Đặt lại trạng thái máy quét HID
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="flex items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md cursor-pointer">
                  <span className="flex items-center gap-2.5 text-xs text-slate-800 font-medium">
                    <ScanBarcode className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>
                      Nhận diện máy quét USB HID / Không dây 2.4GHz / Bluetooth toàn màn hình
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
                    <ScanBarcode className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>
                      Tự chốt mã sau chuỗi quét nhanh (Hỗ trợ máy quét không cấu hình Enter/Tab cuối dòng)
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={hardware.hidAutoBurstFlush}
                    onChange={(e) => onUpdateHardware({ hidAutoBurstFlush: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md cursor-pointer">
                  <span className="flex items-center gap-2.5 text-xs text-slate-800 font-medium">
                    <Camera className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>
                      Tự động ẩn nút Quét Camera khi tìm thấy kết nối máy quét mã QR / mã vạch
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={hardware.autoHideCameraWhenScannerFound}
                    onChange={(e) =>
                      onUpdateHardware({ autoHideCameraWhenScannerFound: e.target.checked })
                    }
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
                  onClick={onConnectHidScanner}
                  disabled={!webHidOk}
                  title={
                    !webHidOk
                      ? 'Trình duyệt hiện tại không bật WebHID — vẫn quét USB HID/2.4GHz/Bluetooth trực tiếp bình thường'
                      : 'Chọn đầu đọc USB HID hoặc Bluetooth để nhận diện ngay'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-45 whitespace-nowrap"
                >
                  <Usb className="w-3.5 h-3.5" />
                  Ghép nối máy quét USB HID / Bluetooth
                </button>

                <button
                  type="button"
                  onClick={onOpenCameraScanner}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5 text-teal-700" />
                  Mở Camera quét mã (Webcam / Camera máy)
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
                    Kết nối cổng Serial / COM
                  </button>
                )}
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1">
                <p className="font-semibold text-slate-800">Trạng thái đầu đọc &amp; Camera</p>
                <p className="text-teal-800">{detected.hidDeviceSummary}</p>
                {detected.hidDevices.length > 0 && (
                  <p className="text-slate-600 font-mono-tabular">
                    Thiết bị HID đã cấp quyền:{' '}
                    {detected.hidDevices.map((d) => `${d.name} (${d.vendorLabel})`).join(' · ')}
                  </p>
                )}
                <p className="text-slate-600">
                  Camera khả dụng:{' '}
                  {detected.cameras.length > 0
                    ? detected.cameras.map((c) => c.label).join(' · ')
                    : 'Sẵn sàng khi cấp quyền trình duyệt'}
                </p>
              </div>
            </section>
          )}

          {/* TAB 4: PAYMENT-RECEIVED VOICE SPEAKER */}
          {activeTab === 'speaker' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-2 flex-wrap">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Loa thông báo nhận tiền (Loa máy tính / Bluetooth / Wi-Fi LAN)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Tự động phát chuông &ldquo;Ting-Ting&rdquo; + đọc to số tiền tiếng Việt ngay khi thu tiền hoặc thu nợ
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-teal-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hardware.speakerEnabled && !systemSpeakerAutoMuted}
                    onChange={(e) => onUpdateHardware({ speakerEnabled: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>
                    {systemSpeakerAutoMuted ? 'Loa hệ thống đã tự tắt' : 'Bật loa thông báo hệ thống'}
                  </span>
                </label>
              </div>

              {/* Integrated External Speaker Auto-Mute Box */}
              <div
                className={`p-3.5 rounded-md border space-y-2.5 ${
                  systemSpeakerAutoMuted
                    ? 'bg-emerald-50/70 border-emerald-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-slate-900 block">
                      Đã có loa tích hợp sẵn tính năng thông báo tiền về (TingBox / Loa ngân hàng / Loa độc lập)
                    </span>
                    <span className="text-[11px] text-slate-600 block mt-0.5">
                      Khi bật tuỳ chọn này (hoặc khi kết nối Loa Wi-Fi/LAN rời), loa trên hệ thống sẽ tự động tắt để không bị phát trùng hai tiếng cùng lúc.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={hardware.hasIntegratedExternalSpeaker}
                    onChange={(e) =>
                      onUpdateHardware({ hasIntegratedExternalSpeaker: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0 mt-0.5"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/80 text-[11px] font-medium text-slate-700 cursor-pointer">
                  <span>
                    Tự động tắt loa trên hệ thống khi có loa tích hợp sẵn thông báo tiền về
                  </span>
                  <input
                    type="checkbox"
                    checked={hardware.autoMuteSystemSpeakerWhenIntegrated}
                    onChange={(e) =>
                      onUpdateHardware({
                        autoMuteSystemSpeakerWhenIntegrated: e.target.checked,
                      })
                    }
                    className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0"
                  />
                </label>

                {systemSpeakerAutoMuted && (
                  <p className="text-[11px] font-medium text-emerald-900 bg-white/90 border border-emerald-200 rounded px-2.5 py-1.5">
                    Loa trên hệ thống đang tự động tắt. Hệ thống vẫn tự chốt đơn &amp; in bill khi PayOS/Ngân hàng báo nhận tiền thành công.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Khi nào phát loa?
                  </label>
                  <select
                    value={hardware.speakerMode}
                    onChange={(e) =>
                      onUpdateHardware({ speakerMode: e.target.value as SpeakerTriggerMode })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="transfer_only">Chỉ khi khách Chuyển khoản / Thu nợ CK</option>
                    <option value="all">Mọi đơn đã thanh toán (Tiền mặt &amp; Chuyển khoản)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Âm báo chuông đầu câu
                  </label>
                  <select
                    value={hardware.speakerChimeStyle}
                    onChange={(e) =>
                      onUpdateHardware({
                        speakerChimeStyle: e.target.value as SpeakerChimeStyle,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="tingting">Ting-Ting thanh toán (Khuyên dùng)</option>
                    <option value="bell">Chuông ngân ba nốt</option>
                    <option value="chime">Âm thanh nhẹ nhàng</option>
                    <option value="none">Không chuông (Chỉ đọc chữ)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="speaker-voice-engine" className="block text-xs font-medium text-slate-700 mb-1">
                    Nguồn giọng đọc Tiếng Việt
                  </label>
                  <select
                    id="speaker-voice-engine"
                    value={hardware.speakerVoiceEngine}
                    onChange={(e) =>
                      onUpdateHardware({
                        speakerVoiceEngine: e.target.value as SpeakerVoiceEngine,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="auto">Tự động (Giọng Việt chuẩn + dự phòng offline)</option>
                    <option value="vietnamese_audio">Giọng đọc Tiếng Việt trực tuyến</option>
                    <option value="browser">Giọng trình duyệt / Windows SAPI</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="speaker-volume" className="block text-xs font-medium text-slate-700 mb-1">
                    Âm lượng ({Math.round(hardware.speakerVolume * 100)}%)
                  </label>
                  <input
                    id="speaker-volume"
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.1}
                    value={hardware.speakerVolume}
                    onChange={(e) =>
                      onUpdateHardware({ speakerVolume: Number(e.target.value) })
                    }
                    className="w-full accent-teal-700"
                  />
                </div>

                <div>
                  <label htmlFor="speaker-rate" className="block text-xs font-medium text-slate-700 mb-1">
                    Tốc độ giọng đọc ({hardware.speakerRate.toFixed(1)}x)
                  </label>
                  <input
                    id="speaker-rate"
                    type="range"
                    min={0.8}
                    max={1.3}
                    step={0.1}
                    value={hardware.speakerRate}
                    onChange={(e) =>
                      onUpdateHardware({ speakerRate: Number(e.target.value) })
                    }
                    className="w-full accent-teal-700"
                  />
                </div>

                <label className="sm:col-span-2 flex items-center justify-between gap-2 p-2.5 bg-teal-50/70 border border-teal-200 rounded-md text-xs font-medium text-teal-950 cursor-pointer">
                  <span>Tự động đọc loa ngay khi nhận tiền chuyển khoản qua mã QR ngân hàng</span>
                  <input
                    type="checkbox"
                    checked={hardware.speakerAutoAnnounceBankQr}
                    onChange={(e) =>
                      onUpdateHardware({ speakerAutoAnnounceBankQr: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">
                    Mẫu câu thông báo (hỗ trợ: {'{amountWords}'}, {'{amount}'}, {'{store}'}, {'{method}'})
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hardware.speakerVoiceEnabled}
                      onChange={(e) =>
                        onUpdateHardware({ speakerVoiceEnabled: e.target.checked })
                      }
                      className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                    />
                    <span>Đọc giọng tiếng Việt</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={hardware.speakerTemplate}
                  onChange={(e) => onUpdateHardware({ speakerTemplate: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-3 py-1.5">
                  Đọc thử ví dụ (125.000 đ): <strong className="text-teal-800">&ldquo;{speakerPreview}&rdquo;</strong>
                </p>
              </div>

              {/* PayOS Direct Integration Setup */}
              <div className="p-4 bg-teal-50/50 border border-teal-200 rounded-md space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                      <p className="text-xs font-semibold text-slate-900">
                        Cài đặt PayOS — Nhận thông báo tiền về tài khoản &amp; Tự đọc loa
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Lấy 3 khoá từ <strong className="text-slate-800">my.payos.vn &rarr; Kênh thanh toán &rarr; Kết nối API</strong> để tự động tạo QR PayOS, xác thực chữ ký HMAC-SHA256 và đọc loa ngay khi tiền về.
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap ${
                      payosStatus?.configured
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {payosStatus?.configured ? 'Đã kết nối PayOS' : 'Chưa đủ 3 khoá PayOS'}
                  </span>
                </div>

                {payosStatus?.accountInfo?.accountNumber && (
                  <div className="bg-white border border-emerald-200 rounded px-3 py-2 text-xs text-emerald-900 flex items-center justify-between gap-2 flex-wrap">
                    <span>
                      Tài khoản nhận PayOS:{' '}
                      <strong>
                        {payosStatus.accountInfo.shortName || payosStatus.accountInfo.name}
                      </strong>{' '}
                      · <span className="font-mono-tabular">{payosStatus.accountInfo.accountNumber}</span>{' '}
                      ({payosStatus.accountInfo.accountName})
                    </span>
                    {payosStatus.webhookConfirmedAt && (
                      <span className="text-[11px] text-emerald-700">
                        Đã xác nhận Webhook
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Client ID {payosStatus?.hasClientId ? `(${payosStatus.clientIdPreview})` : ''}
                    </label>
                    <input
                      type="text"
                      value={payosClientIdInput}
                      onChange={(e) => setPayosClientIdInput(e.target.value)}
                      placeholder={
                        payosStatus?.hasClientId
                          ? 'Đã lưu Client ID (nhập mới để đổi)'
                          : 'Nhập x-client-id'
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      API Key {payosStatus?.hasApiKey ? '(Đã lưu)' : ''}
                    </label>
                    <input
                      type="password"
                      value={payosApiKeyInput}
                      onChange={(e) => setPayosApiKeyInput(e.target.value)}
                      placeholder={
                        payosStatus?.hasApiKey ? 'Đã lưu API Key' : 'Nhập x-api-key'
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Checksum Key {payosStatus?.hasChecksumKey ? '(Đã lưu)' : ''}
                    </label>
                    <input
                      type="password"
                      value={payosChecksumInput}
                      onChange={(e) => setPayosChecksumInput(e.target.value)}
                      placeholder={
                        payosStatus?.hasChecksumKey
                          ? 'Đã lưu Checksum Key'
                          : 'Nhập Checksum Key'
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      savingPayos ||
                      (!payosClientIdInput.trim() &&
                        !payosApiKeyInput.trim() &&
                        !payosChecksumInput.trim())
                    }
                    onClick={() => void handleSavePayos()}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-45"
                  >
                    {savingPayos ? 'Đang lưu...' : 'Lưu khoá PayOS'}
                  </button>

                  {payosStatus?.configured && (
                    <button
                      type="button"
                      disabled={testingPayos}
                      onClick={() => void handleTestPayos()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-300 rounded-md hover:bg-teal-50 disabled:opacity-50"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {testingPayos ? 'Đang kiểm tra...' : 'Kiểm tra PayOS → Đọc loa thử'}
                    </button>
                  )}

                  {(payosStatus?.hasClientId ||
                    payosStatus?.hasApiKey ||
                    payosStatus?.hasChecksumKey) &&
                    payosStatus?.source !== 'env' && (
                      <button
                        type="button"
                        onClick={onClearPayOSConfig}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 ml-auto"
                      >
                        <Trash2 className="w-3 h-3" />
                        Xoá khoá PayOS
                      </button>
                    )}
                </div>

                <div className="pt-2 border-t border-teal-200/80 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-[11px] font-medium text-slate-700">
                      PayOS Webhook URL (dán vào mục Webhook trên my.payos.vn hoặc bấm Đăng ký tự động)
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleCopyPayosWebhookUrl()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 hover:underline"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedPayosUrl ? 'Đã sao chép!' : 'Sao chép URL'}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="url"
                      value={payosWebhookUrlInput}
                      onChange={(e) => setPayosWebhookUrlInput(e.target.value)}
                      placeholder={defaultPayosWebhookUrl}
                      className="flex-1 min-w-[220px] px-2.5 py-1.5 text-[11px] font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      disabled={confirmingPayos || !payosStatus?.configured}
                      onClick={() => void handleConfirmPayosWebhook()}
                      className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
                    >
                      {confirmingPayos ? 'Đang xác thực...' : 'Đăng ký Webhook với PayOS'}
                    </button>
                  </div>
                  {(payosStatus?.lastPingAt || payosStatus?.lastWebhookAt) && (
                    <p className="text-[11px] text-slate-600">
                      {payosStatus.lastPingAt
                        ? `PayOS ping xác thực gần nhất: ${formatDateTime(payosStatus.lastPingAt)}`
                        : ''}
                      {payosStatus.lastPingAt && payosStatus.lastWebhookAt ? ' · ' : ''}
                      {payosStatus.lastWebhookAt
                        ? `Giao dịch PayOS gần nhất: ${formatDateTime(payosStatus.lastWebhookAt)}`
                        : ''}
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-teal-200/80 space-y-2">
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <span>
                      Tự động tạo mã QR PayOS khi chọn Chuyển khoản (tự bắt tiền về &amp; đọc loa kể cả trên localhost)
                    </span>
                    <input
                      type="checkbox"
                      checked={hardware.usePayosDynamicQr}
                      onChange={(e) =>
                        onUpdateHardware({ usePayosDynamicQr: e.target.checked })
                      }
                      className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-teal-950 cursor-pointer">
                    <span>
                      Tự động chốt đơn, phát loa &amp; in bill ngay khi nhận tiền chuyển khoản thành công
                    </span>
                    <input
                      type="checkbox"
                      checked={hardware.autoCheckoutAndPrintOnBankPayment}
                      onChange={(e) =>
                        onUpdateHardware({
                          autoCheckoutAndPrintOnBankPayment: e.target.checked,
                        })
                      }
                      className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0"
                    />
                  </label>
                </div>
              </div>

              {/* Bank Transfer Webhook Listener (SePay / Casso / SMS Forwarder) */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      Webhook ngân hàng khác (SePay, Casso, MacroDroid / Tasker SMS)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Dùng nếu bạn nhận biến động số dư từ SePay, Casso hoặc app đọc thông báo SMS điện thoại
                    </p>
                  </div>
                </div>

                <div className="text-[11px] bg-white border border-slate-200 rounded px-2.5 py-1.5 font-mono-tabular text-slate-700 break-all">
                  POST {webhookEndpointUrl}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    value={bankSecretInput}
                    onChange={(e) => setBankSecretInput(e.target.value)}
                    placeholder={
                      bankWebhookHasSecret
                        ? 'Đã lưu Secret Webhook ngân hàng (nhập mới nếu cần đổi)'
                        : 'Secret / API Key xác thực Webhook (tuỳ chọn — lưu trên máy chủ)'
                    }
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    disabled={savingBankSecret || !bankSecretInput.trim()}
                    onClick={() => void handleSaveBankSecret()}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-45"
                  >
                    {savingBankSecret ? 'Đang lưu...' : 'Lưu Secret'}
                  </button>
                  {bankWebhookHasSecret && (
                    <button
                      type="button"
                      onClick={onClearBankWebhookSecret}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                    >
                      <Trash2 className="w-3 h-3" />
                      Xoá Secret
                    </button>
                  )}
                </div>

                {recentBankPayments.length > 0 && (
                  <div className="pt-1 border-t border-slate-200 space-y-1">
                    <p className="text-[11px] font-medium text-slate-600">
                      Giao dịch chuyển khoản vừa nhận ({recentBankPayments.length}):
                    </p>
                    <ul className="space-y-1 max-h-28 overflow-y-auto">
                      {recentBankPayments.slice(0, 5).map((ev) => (
                        <li
                          key={ev.id}
                          className="flex items-center justify-between gap-2 text-[11px] bg-white border border-slate-200 rounded px-2.5 py-1"
                        >
                          <span className="text-slate-700 truncate">
                            <strong>{ev.bankName}</strong> ·{' '}
                            <span className="font-mono-tabular">{ev.reference || ev.content}</span>
                          </span>
                          <span className="font-mono-tabular font-semibold text-emerald-700 shrink-0">
                            +{formatVND(ev.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Optional Wi-Fi / LAN Smart Speaker Webhook */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-slate-800 block">
                      Gửi đồng thời ra Loa Wi-Fi / Loa LAN rời (Webhook / Home Assistant / ESP32)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Hỗ trợ IP nội bộ http://192.168.x.x/... hoặc dịch vụ https:// bên ngoài
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={hardware.speakerWebhookEnabled}
                    onChange={(e) =>
                      onUpdateHardware({ speakerWebhookEnabled: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                </label>

                {hardware.speakerWebhookEnabled && (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200">
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={hardware.speakerWebhookMethod}
                        onChange={(e) =>
                          onUpdateHardware({
                            speakerWebhookMethod: e.target.value === 'GET' ? 'GET' : 'POST',
                          })
                        }
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="POST">POST JSON</option>
                        <option value="GET">GET Query</option>
                      </select>
                      <input
                        type="url"
                        value={hardware.speakerWebhookUrl}
                        onChange={(e) =>
                          onUpdateHardware({ speakerWebhookUrl: e.target.value })
                        }
                        placeholder="http://192.168.1.210/speak hoặc https://..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value)}
                        placeholder={
                          speakerHasToken
                            ? 'Token xác thực đã lưu trên máy chủ (nhập mới nếu cần đổi)'
                            : 'Bearer Token bảo mật loa (tuỳ chọn — lưu tại máy chủ)'
                        }
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                      <button
                        type="button"
                        disabled={savingToken || !tokenInput.trim()}
                        onClick={() => void handleSaveToken()}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-45"
                      >
                        {savingToken ? 'Đang lưu...' : 'Lưu Token'}
                      </button>
                      {speakerHasToken && (
                        <button
                          type="button"
                          onClick={onClearSpeakerToken}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                        >
                          <Trash2 className="w-3 h-3" />
                          Xoá Token
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-slate-500">
                  {lastSpeakerNotice
                    ? `Vừa phát: "${lastSpeakerNotice}"`
                    : 'Dùng loa máy tính, loa Bluetooth hoặc loa Wi-Fi gắn tại quầy'}
                </span>
                <button
                  type="button"
                  onClick={onTestSpeaker}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  <Play className="w-3.5 h-3.5" />
                  Phát loa thử 100.000 đ
                </button>
              </div>
            </section>
          )}

          {/* TAB 5: WI-FI / LAN NETWORK & AUTO-DISCOVERY */}
          {activeTab === 'network' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-2 flex-wrap">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Kết nối Wi-Fi / Mạng LAN &amp; Dò tìm thiết bị
                  </h4>
                  <p className="text-xs text-slate-500">
                    Truy cập POS từ điện thoại/máy tính bảng chung Wi-Fi và dò IP máy in cổng 9100 tự động
                  </p>
                </div>
                <button
                  type="button"
                  disabled={detected.scanning}
                  onClick={onScanDevices}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-300 rounded hover:bg-teal-50 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${detected.scanning ? 'animate-spin' : ''}`} />
                  Quét USB / Serial / Camera
                </button>
              </div>

              {/* Access from Mobile/Tablet on same Wi-Fi */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Globe className="w-3.5 h-3.5 text-teal-700" />
                    <span>
                      Địa chỉ Wi-Fi / LAN của máy chủ ({networkInfo.hostname || 'POS Server'})
                    </span>
                  </div>
                  {networkInfo.interfaces.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Chưa phát hiện card mạng LAN/Wi-Fi nội bộ hoặc đang chạy chế độ chỉ nội máy.
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {networkInfo.interfaces.map((iface) => (
                        <li
                          key={`${iface.name}-${iface.ip}`}
                          className="text-xs font-mono-tabular text-slate-700 flex items-center gap-2"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="font-semibold">{iface.accessUrl}</span>
                          <span className="text-[11px] font-sans text-slate-500">
                            ({iface.kind === 'wifi' ? 'Wi-Fi' : iface.kind === 'ethernet' ? 'Cáp LAN' : iface.name})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[11px] text-slate-500">
                    {networkInfo.localOnlyMode
                      ? 'Bản Windows (.exe) hiện chạy chế độ nội bộ an toàn trên máy thu ngân (chỉ máy này truy cập, máy in LAN/Wi-Fi 9100 vẫn in trực tiếp bình thường). Để dùng điện thoại chung Wi-Fi, hãy khởi chạy bản máy chủ web hoặc đặt HOST=0.0.0.0.'
                      : 'Mở ứng dụng chế độ máy chủ trên Windows để điện thoại/tablet chung Wi-Fi quét QR đăng nhập bán hàng.'}
                  </p>
                </div>

                {primaryLanIface && (
                  <div className="bg-white p-2 border border-slate-200 rounded-md shrink-0 text-center">
                    <QrCodeSvg
                      value={primaryLanIface.accessUrl}
                      size={88}
                      label="QR truy cập LAN/Wi-Fi"
                    />
                    <span className="block text-[10px] font-mono-tabular text-slate-500 mt-1">
                      {primaryLanIface.ip}
                    </span>
                  </div>
                )}
              </div>

              {/* LAN Printer Discovery */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      Dò tìm máy in nhiệt / máy in tem trong mạng LAN &amp; Wi-Fi (cổng 9100)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Để trống dải mạng để tự quét theo lớp mạng hiện tại (VD: 192.168.1)
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={subnetInput}
                    onChange={(e) => setSubnetInput(e.target.value)}
                    placeholder={
                      primaryLanIface?.subnetPrefix
                        ? `Mặc định: ${primaryLanIface.subnetPrefix}`
                        : 'Dải mạng (VD: 192.168.1)'
                    }
                    className="flex-1 min-w-[180px] px-3 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    disabled={lanScanning}
                    onClick={() => void onScanLanNetwork(subnetInput || undefined, 9100)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                  >
                    <Wifi className={`w-3.5 h-3.5 ${lanScanning ? 'animate-pulse' : ''}`} />
                    {lanScanning ? 'Đang dò 254 IP...' : 'Dò tìm máy in LAN'}
                  </button>
                </div>

                {lanPrinters.length > 0 && (
                  <div className="space-y-1.5">
                    {lanPrinters.map((p) => (
                      <div
                        key={`${p.host}:${p.port}`}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-white border border-slate-200 rounded"
                      >
                        <div className="text-xs font-mono-tabular text-slate-800">
                          <strong>
                            {p.host}:{p.port}
                          </strong>{' '}
                          <span className="text-emerald-700">({p.latencyMs} ms)</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void onActivateLanReceiptPrinter(p.host, p.port)}
                            className="px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                          >
                            Gán làm Máy in hoá đơn
                          </button>
                          <button
                            type="button"
                            onClick={() => void onActivateLanLabelPrinter(p.host, p.port)}
                            className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded hover:bg-slate-200"
                          >
                            Gán làm Máy in tem
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* USB & Serial detected list */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-1">
                  <p className="font-semibold text-slate-700">Thiết bị USB / Serial đã cấp quyền</p>
                  {detected.usbDevices.length === 0 && detected.serialPorts.length === 0 ? (
                    <p className="text-slate-500">Chưa có thiết bị USB/Serial nào được ghép đôi trực tiếp.</p>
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

                <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-1">
                  <p className="font-semibold text-slate-700">Camera &amp; Máy quét</p>
                  <p className="text-teal-800 truncate">{detected.hidDeviceSummary}</p>
                  {detected.hidDevices.length > 0 && (
                    <p className="text-slate-600 truncate font-mono-tabular">
                      HID: {detected.hidDevices.map((d) => d.name).join(', ')}
                    </p>
                  )}
                  <p className="text-slate-600 truncate">
                    Camera:{' '}
                    {detected.cameras.length > 0
                      ? `${detected.cameras.length} thiết bị (${detected.cameras[0].label})`
                      : 'Chưa cấp quyền camera'}
                  </p>
                </div>
              </div>
            </section>
          )}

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
        {!suppressPrintNode && (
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
        )}
      </div>
    </div>
  );
}
