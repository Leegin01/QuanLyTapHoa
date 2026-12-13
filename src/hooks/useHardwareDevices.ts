import { useCallback, useEffect, useRef, useState } from 'react';
import { Invoice, Product, StoreSettings } from '../types/store';
import { normalizeScannedCode } from '../utils/barcode';
import {
  EscPosEncoding,
  LabelPaperSize,
  LabelPrinterMode,
  LabelProtocol,
  PrinterConnectionMode,
  ReceiptPaperSize,
  SerialPortLike,
  UsbDeviceLike,
  buildEscPosPriceTagBytes,
  buildEscPosReceiptBytes,
  buildEscPosTestBytes,
  buildEscPosTransferQrBytes,
  buildTsplLabelBytes,
  buildTsplTestBytes,
  isWebSerialSupported,
  isWebUsbSupported,
  sendBytesToSerialPort,
  sendBytesToUsbPrinter,
  uint8ArrayToBase64,
} from '../utils/escposPrinter';
import {
  SpeakerChimeStyle,
  SpeakerTriggerMode,
  amountToVietnameseWords,
  formatSpeakerAnnouncement,
  speakPaymentAnnouncement,
} from '../utils/paymentSpeaker';
import {
  PriceTagCodeType,
  saveInvoicePdf,
  savePriceTagsPdf,
  saveTestPrintPdf,
  saveTransferQrPdf,
} from '../utils/pdfPrinter';
import { buildVietQrPayload } from '../utils/vietqr';

const HARDWARE_STORAGE_KEY = 'quan_ly_tap_hoa_hardware_v2';

export type NoPrinterFallbackMode = 'pdf' | 'browser';

export interface NetworkInterfaceInfo {
  name: string;
  ip: string;
  netmask: string;
  kind: 'wifi' | 'ethernet' | 'other';
  isPrivateLan: boolean;
  subnetPrefix: string | null;
  accessUrl: string;
}

export interface DiscoveredLanPrinterInfo {
  host: string;
  port: number;
  latencyMs: number;
}

export interface HardwareSettings {
  // Thermal receipt printer
  printerMode: PrinterConnectionMode;
  noPrinterFallback: NoPrinterFallbackMode;
  paperSize: ReceiptPaperSize;
  baudRate: number;
  lanHost: string;
  lanPort: number;
  escposEncoding: EscPosEncoding;
  openCashDrawer: boolean;
  autoPrintOnCheckout: boolean;
  autoPrintTransferQr: boolean;

  // Dedicated barcode & price label printer
  labelMode: LabelPrinterMode;
  labelProtocol: LabelProtocol;
  labelSize: LabelPaperSize;
  labelLanHost: string;
  labelLanPort: number;

  // Barcode / QR scanners
  hidScannerEnabled: boolean;
  hidAutoBurstFlush: boolean;
  beepEnabled: boolean;

  // Payment-received voice speaker ("Loa thông báo nhận tiền")
  speakerEnabled: boolean;
  speakerMode: SpeakerTriggerMode;
  speakerChimeEnabled: boolean;
  speakerVoiceEnabled: boolean;
  speakerChimeStyle: SpeakerChimeStyle;
  speakerVolume: number;
  speakerRate: number;
  speakerTemplate: string;
  speakerWebhookEnabled: boolean;
  speakerWebhookUrl: string;
  speakerWebhookMethod: 'POST' | 'GET';
}

export interface DetectedHardwareInventory {
  usbDevices: Array<{
    name: string;
    vendorLabel: string;
    vendorId?: number;
    productId?: number;
    kind: 'printer' | 'scanner' | 'unknown';
    suggestedPaper?: ReceiptPaperSize;
    active: boolean;
  }>;
  serialPorts: Array<{
    label: string;
    usbVendorId?: number;
    usbProductId?: number;
    vendorLabel: string;
    role: 'printer' | 'scanner' | 'unknown';
    active: boolean;
  }>;
  cameras: Array<{
    deviceId: string;
    label: string;
  }>;
  hidLastDetectedAt: string | null;
  hidDeviceSummary: string;
  scanning: boolean;
}

const KNOWN_USB_VENDORS: Record<number, { name: string; defaultKind: 'printer' | 'scanner' | 'unknown' }> = {
  0x04b8: { name: 'Epson POS', defaultKind: 'printer' },
  0x0519: { name: 'Star Micronics', defaultKind: 'printer' },
  0x1d90: { name: 'Citizen POS', defaultKind: 'printer' },
  0x1504: { name: 'Bixolon', defaultKind: 'printer' },
  0x20d1: { name: 'HPRT / Xprinter', defaultKind: 'printer' },
  0x0fe6: { name: 'Rongta / POS Printer', defaultKind: 'printer' },
  0x0471: { name: 'Gprinter / Thermal', defaultKind: 'printer' },
  0x6868: { name: 'POS Thermal Printer', defaultKind: 'printer' },
  0x0d3a: { name: 'Posiflex POS', defaultKind: 'printer' },
  0x0525: { name: 'Sunmi / Netchip POS', defaultKind: 'printer' },
  0x0483: { name: 'STMicroelectronics POS/Printer', defaultKind: 'printer' },
  0x1a86: { name: 'WCH CH340 USB-Serial (Xprinter/Zywell)', defaultKind: 'printer' },
  0x067b: { name: 'Prolific USB-Serial POS', defaultKind: 'printer' },
  0x10c4: { name: 'Silicon Labs CP210x POS', defaultKind: 'printer' },
  0x0403: { name: 'FTDI USB-Serial POS', defaultKind: 'printer' },
  0x0c2e: { name: 'Honeywell / Metrologic Scanner', defaultKind: 'scanner' },
  0x05e0: { name: 'Zebra / Symbol Scanner', defaultKind: 'scanner' },
  0x05f9: { name: 'Datalogic Scanner', defaultKind: 'scanner' },
  0x1eab: { name: 'Newland Barcode Scanner', defaultKind: 'scanner' },
  0x2dd6: { name: 'OPTICON / SuperLead Scanner', defaultKind: 'scanner' },
};

function describeVendor(vendorId?: number): { name: string; defaultKind: 'printer' | 'scanner' | 'unknown' } {
  if (!vendorId) return { name: 'Thiết bị USB chuẩn', defaultKind: 'unknown' };
  const known = KNOWN_USB_VENDORS[vendorId];
  if (known) return known;
  return {
    name: `USB VID 0x${vendorId.toString(16).padStart(4, '0').toUpperCase()}`,
    defaultKind: 'unknown',
  };
}

function classifyDeviceKind(
  productName: string | undefined,
  fallbackKind: 'printer' | 'scanner' | 'unknown'
): 'printer' | 'scanner' | 'unknown' {
  const lower = (productName || '').toLowerCase();
  if (/scanner|barcode|qr\s*read|honeywell|zebra|symbol|datalogic|newland|opticon/.test(lower)) {
    return 'scanner';
  }
  if (/printer|xprinter|epson|tm-|rp-|xp-|zywell|hprt|gprinter|bixolon|rongta|star|pos-58|pos-80|tsc|godex/.test(lower)) {
    return 'printer';
  }
  return fallbackKind;
}

function guessPaperSizeFromName(productName?: string): ReceiptPaperSize | undefined {
  const lower = (productName || '').toLowerCase();
  if (/(58|k58|pos-?58|xp-?58|rp-?58)/.test(lower)) return '58mm';
  if (/(80|k80|pos-?80|xp-?80|tm-t|rp-?80)/.test(lower)) return '80mm';
  return undefined;
}

const DEFAULT_HARDWARE: HardwareSettings = {
  printerMode: 'system',
  noPrinterFallback: 'pdf',
  paperSize: '80mm',
  baudRate: 9600,
  lanHost: '',
  lanPort: 9100,
  escposEncoding: 'ascii',
  openCashDrawer: false,
  autoPrintOnCheckout: false,
  autoPrintTransferQr: true,

  labelMode: 'pdf',
  labelProtocol: 'tspl',
  labelSize: '40x30',
  labelLanHost: '',
  labelLanPort: 9100,

  hidScannerEnabled: true,
  hidAutoBurstFlush: true,
  beepEnabled: true,

  speakerEnabled: true,
  speakerMode: 'transfer_only',
  speakerChimeEnabled: true,
  speakerVoiceEnabled: true,
  speakerChimeStyle: 'tingting',
  speakerVolume: 1,
  speakerRate: 1.0,
  speakerTemplate: 'Đã nhận thanh toán {amountWords} đồng',
  speakerWebhookEnabled: false,
  speakerWebhookUrl: '',
  speakerWebhookMethod: 'POST',
};

function loadHardwareSettings(): HardwareSettings {
  try {
    const raw = localStorage.getItem(HARDWARE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<HardwareSettings>;
      return {
        ...DEFAULT_HARDWARE,
        ...parsed,
        noPrinterFallback: parsed.noPrinterFallback === 'browser' ? 'browser' : 'pdf',
        lanPort: Number.isInteger(Number(parsed.lanPort)) ? Number(parsed.lanPort) : 9100,
        labelLanPort: Number.isInteger(Number(parsed.labelLanPort))
          ? Number(parsed.labelLanPort)
          : 9100,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_HARDWARE;
}

function getFallbackPrinterLabel(h: HardwareSettings): string {
  if (h.printerMode === 'lan' && h.lanHost.trim()) {
    return `Máy in LAN/Wi-Fi (${h.lanHost.trim()}:${h.lanPort || 9100})`;
  }
  return h.noPrinterFallback === 'pdf'
    ? 'Chưa có máy in (Tự lưu PDF)'
    : 'Máy in hệ thống (Trình duyệt)';
}

export function playScanBeepSound() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1800, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
    setTimeout(() => {
      void ctx.close();
    }, 150);
  } catch {
    // Ignore audio context block
  }
}

async function postLanPrintBytes(host: string, port: number, bytes: Uint8Array) {
  const res = await fetch('/api/hardware/lan-print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      host: host.trim(),
      port,
      dataBase64: uint8ArrayToBase64(bytes),
    }),
  });
  const payload = (await res.json()) as { ok?: boolean; message?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.message || 'Không thể gửi lệnh in qua LAN/Wi-Fi.');
  }
  return payload;
}

export function useHardwareDevices(params: {
  onGlobalBarcodeScan: (code: string) => void;
}) {
  const [hardware, setHardware] = useState<HardwareSettings>(loadHardwareSettings);
  const [printerLabel, setPrinterLabel] = useState<string>(() =>
    getFallbackPrinterLabel(loadHardwareSettings())
  );
  const [printerConnected, setPrinterConnected] = useState<boolean>(() => {
    const initial = loadHardwareSettings();
    return initial.printerMode === 'lan' && Boolean(initial.lanHost.trim());
  });
  const [labelPrinterConnected, setLabelPrinterConnected] = useState<boolean>(() => {
    const initial = loadHardwareSettings();
    return initial.labelMode === 'lan' && Boolean(initial.labelLanHost.trim());
  });
  const [labelPrinterLabel, setLabelPrinterLabel] = useState<string>(() => {
    const initial = loadHardwareSettings();
    if (initial.labelMode === 'lan' && initial.labelLanHost.trim()) {
      return `Máy in tem LAN (${initial.labelLanHost.trim()}:${initial.labelLanPort || 9100})`;
    }
    return initial.labelMode === 'system' ? 'In tem hệ thống' : 'Tải PDF tem A4 (Mặc định)';
  });

  const [serialScannerConnected, setSerialScannerConnected] = useState<boolean>(false);
  const [lastScannedCode, setLastScannedCode] = useState<string>('');
  const [hardwareStatusMsg, setHardwareStatusMsg] = useState<string>('');
  const [networkInfo, setNetworkInfo] = useState<{
    hostname: string;
    interfaces: NetworkInterfaceInfo[];
  }>({ hostname: '', interfaces: [] });
  const [lanPrinters, setLanPrinters] = useState<DiscoveredLanPrinterInfo[]>([]);
  const [lanScanning, setLanScanning] = useState<boolean>(false);
  const [speakerHasToken, setSpeakerHasToken] = useState<boolean>(false);
  const [lastSpeakerNotice, setLastSpeakerNotice] = useState<string>('');

  const [detected, setDetected] = useState<DetectedHardwareInventory>({
    usbDevices: [],
    serialPorts: [],
    cameras: [],
    hidLastDetectedAt: null,
    hidDeviceSummary: 'Đầu đọc USB HID / Không dây 2.4GHz / Bluetooth (Sẵn sàng)',
    scanning: false,
  });

  const serialPrinterRef = useRef<SerialPortLike | null>(null);
  const usbPrinterRef = useRef<UsbDeviceLike | null>(null);
  const serialLabelPrinterRef = useRef<SerialPortLike | null>(null);
  const usbLabelPrinterRef = useRef<UsbDeviceLike | null>(null);
  const serialScannerRef = useRef<SerialPortLike | null>(null);
  const scanCallbackRef = useRef(params.onGlobalBarcodeScan);
  const beepEnabledRef = useRef(hardware.beepEnabled);
  const hardwareRef = useRef(hardware);
  hardwareRef.current = hardware;

  const lastAnnouncementRef = useRef<{
    amount: number;
    storeName: string;
    paymentMethod?: 'cash' | 'transfer' | 'credit';
    reference?: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    scanCallbackRef.current = params.onGlobalBarcodeScan;
  }, [params.onGlobalBarcodeScan]);

  useEffect(() => {
    beepEnabledRef.current = hardware.beepEnabled;
  }, [hardware.beepEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(HARDWARE_STORAGE_KEY, JSON.stringify(hardware));
    } catch {
      // Ignore storage errors
    }
  }, [hardware]);

  const refreshNetworkAndSpeakerStatus = useCallback(async () => {
    try {
      const [netRes, spkRes] = await Promise.all([
        fetch('/api/hardware/network'),
        fetch('/api/hardware/speaker-config'),
      ]);
      if (netRes.ok) {
        const netData = (await netRes.json()) as {
          ok?: boolean;
          hostname?: string;
          interfaces?: NetworkInterfaceInfo[];
        };
        if (netData.ok) {
          setNetworkInfo({
            hostname: netData.hostname || '',
            interfaces: Array.isArray(netData.interfaces) ? netData.interfaces : [],
          });
        }
      }
      if (spkRes.ok) {
        const spkData = (await spkRes.json()) as { ok?: boolean; hasToken?: boolean };
        if (spkData.ok) {
          setSpeakerHasToken(Boolean(spkData.hasToken));
        }
      }
    } catch {
      // Ignore network status failure when offline
    }
  }, []);

  useEffect(() => {
    void refreshNetworkAndSpeakerStatus();
  }, [refreshNetworkAndSpeakerStatus]);

  const startSerialScannerReader = useCallback((port: SerialPortLike) => {
    if (!port.readable) return;
    const reader = port.readable.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    void (async () => {
      try {
        while (serialScannerRef.current === port) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split(/[\r\n\t]+/);
            buffer = parts.pop() ?? '';
            for (const rawCode of parts) {
              const trimmed = normalizeScannedCode(rawCode);
              if (trimmed) {
                setLastScannedCode(trimmed);
                if (beepEnabledRef.current) playScanBeepSound();
                scanCallbackRef.current(trimmed);
              }
            }
          }
        }
      } catch {
        // Port closed or disconnected
      } finally {
        reader.releaseLock();
        if (serialScannerRef.current === port) {
          serialScannerRef.current = null;
          setSerialScannerConnected(false);
        }
      }
    })();
  }, []);

  const refreshDetectedDevices = useCallback(
    async (opts?: { autoReconnect?: boolean; announce?: boolean }) => {
      const autoReconnect = opts?.autoReconnect ?? true;
      setDetected((prev) => ({ ...prev, scanning: true }));
      void refreshNetworkAndSpeakerStatus();

      const usbList: DetectedHardwareInventory['usbDevices'] = [];
      const serialList: DetectedHardwareInventory['serialPorts'] = [];
      const cameraList: DetectedHardwareInventory['cameras'] = [];

      // 1. Inspect authorized WebUSB devices (Printers / POS devices)
      if (isWebUsbSupported()) {
        try {
          const navUsb = navigator as unknown as {
            usb: { getDevices: () => Promise<UsbDeviceLike[]> };
          };
          const devices = await navUsb.usb.getDevices();
          for (const dev of devices) {
            const vendor = describeVendor(dev.vendorId);
            const kind = classifyDeviceKind(dev.productName, vendor.defaultKind);
            const suggestedPaper = guessPaperSizeFromName(dev.productName);
            const name = dev.productName || dev.manufacturerName || vendor.name;

            if (
              autoReconnect &&
              !usbPrinterRef.current &&
              !serialPrinterRef.current &&
              hardwareRef.current.printerMode !== 'lan' &&
              (kind === 'printer' || hardwareRef.current.printerMode === 'usb')
            ) {
              try {
                if (!dev.opened) {
                  await dev.open();
                }
                usbPrinterRef.current = dev;
                setPrinterConnected(true);
                setPrinterLabel(`${name} (Tự nhận diện USB)`);
                setHardware((prev) => ({
                  ...prev,
                  printerMode: 'usb',
                  paperSize: suggestedPaper ?? prev.paperSize,
                }));
              } catch {
                // Device busy or blocked by OS driver
              }
            }

            usbList.push({
              name,
              vendorLabel: vendor.name,
              vendorId: dev.vendorId,
              productId: dev.productId,
              kind,
              suggestedPaper,
              active: usbPrinterRef.current === dev || usbLabelPrinterRef.current === dev,
            });
          }
        } catch {
          // Ignore getDevices errors
        }
      }

      // 2. Inspect authorized WebSerial ports (Thermal printers & Serial scanners)
      if (isWebSerialSupported()) {
        try {
          const navSerial = navigator as unknown as {
            serial: { getPorts: () => Promise<SerialPortLike[]> };
          };
          const ports = await navSerial.serial.getPorts();
          for (let i = 0; i < ports.length; i += 1) {
            const port = ports[i];
            const info = port.getInfo?.() ?? {};
            const vendor = describeVendor(info.usbVendorId);
            const isPrinterActive = serialPrinterRef.current === port;
            const isScannerActive = serialScannerRef.current === port;
            let role: 'printer' | 'scanner' | 'unknown' =
              isPrinterActive
                ? 'printer'
                : isScannerActive
                  ? 'scanner'
                  : vendor.defaultKind;

            if (
              autoReconnect &&
              !serialPrinterRef.current &&
              !usbPrinterRef.current &&
              hardwareRef.current.printerMode !== 'lan' &&
              (hardwareRef.current.printerMode === 'serial' || role === 'printer')
            ) {
              try {
                await port.open({ baudRate: hardwareRef.current.baudRate });
                serialPrinterRef.current = port;
                role = 'printer';
                setPrinterConnected(true);
                setPrinterLabel(`${vendor.name} (Serial ${hardwareRef.current.baudRate} bps)`);
                setHardware((prev) => ({ ...prev, printerMode: 'serial' }));
              } catch {
                // Port already open or unavailable
              }
            } else if (
              autoReconnect &&
              !serialScannerRef.current &&
              role === 'scanner'
            ) {
              try {
                await port.open({ baudRate: 9600 });
                serialScannerRef.current = port;
                setSerialScannerConnected(true);
                startSerialScannerReader(port);
              } catch {
                // Ignore busy serial scanner
              }
            }

            serialList.push({
              label: `Cổng Serial #${i + 1} · ${vendor.name}`,
              usbVendorId: info.usbVendorId,
              usbProductId: info.usbProductId,
              vendorLabel: vendor.name,
              role,
              active:
                serialPrinterRef.current === port ||
                serialLabelPrinterRef.current === port ||
                serialScannerRef.current === port,
            });
          }
        } catch {
          // Ignore getPorts errors
        }
      }

      // 3. Enumerate Cameras (Video Inputs)
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devs.filter((d) => d.kind === 'videoinput');
          videoInputs.forEach((cam, idx) => {
            cameraList.push({
              deviceId: cam.deviceId,
              label: cam.label || `Camera thiết bị #${idx + 1}`,
            });
          });
        } catch {
          // Ignore enumerateDevices block
        }
      }

      setDetected((prev) => ({
        ...prev,
        usbDevices: usbList,
        serialPorts: serialList,
        cameras: cameraList,
        scanning: false,
      }));

      if (opts?.announce) {
        const parts: string[] = [];
        if (usbList.length > 0) parts.push(`${usbList.length} thiết bị USB`);
        if (serialList.length > 0) parts.push(`${serialList.length} cổng Serial`);
        if (cameraList.length > 0) parts.push(`${cameraList.length} Camera`);
        setHardwareStatusMsg(
          parts.length > 0
            ? `Đã quét & nhận diện: ${parts.join(', ')} (cùng đầu đọc USB/Bluetooth HID sẵn sàng).`
            : 'Đã quét thiết bị: USB/Bluetooth HID sẵn sàng. Nếu dùng máy in mạng Wi-Fi/LAN hãy bấm "Dò máy in LAN".'
        );
      }
    },
    [refreshNetworkAndSpeakerStatus, startSerialScannerReader]
  );

  // Auto-detect on mount & subscribe to hotplug events
  useEffect(() => {
    void refreshDetectedDevices({ autoReconnect: true, announce: false });

    const onDeviceChanged = () => {
      void refreshDetectedDevices({ autoReconnect: true, announce: false });
    };

    const navUsb = navigator as unknown as {
      usb?: {
        addEventListener?: (evt: string, fn: () => void) => void;
        removeEventListener?: (evt: string, fn: () => void) => void;
      };
    };
    const navSerial = navigator as unknown as {
      serial?: {
        addEventListener?: (evt: string, fn: () => void) => void;
        removeEventListener?: (evt: string, fn: () => void) => void;
      };
    };

    navUsb.usb?.addEventListener?.('connect', onDeviceChanged);
    navUsb.usb?.addEventListener?.('disconnect', onDeviceChanged);
    navSerial.serial?.addEventListener?.('connect', onDeviceChanged);
    navSerial.serial?.addEventListener?.('disconnect', onDeviceChanged);
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChanged);

    return () => {
      navUsb.usb?.removeEventListener?.('connect', onDeviceChanged);
      navUsb.usb?.removeEventListener?.('disconnect', onDeviceChanged);
      navSerial.serial?.removeEventListener?.('connect', onDeviceChanged);
      navSerial.serial?.removeEventListener?.('disconnect', onDeviceChanged);
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChanged);
    };
  }, [refreshDetectedDevices]);

  // Global USB / 2.4GHz / Bluetooth HID Keyboard-Wedge Barcode & QR Scanner Auto-Detector
  useEffect(() => {
    if (!hardware.hidScannerEnabled) return;

    let buffer = '';
    let fastBurstCount = 0;
    let lastKeyTime = 0;
    let flushTimer: number | null = null;

    const clearTimer = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
    };

    const dispatchCode = (rawCode: string) => {
      clearTimer();
      const code = normalizeScannedCode(rawCode);
      buffer = '';
      fastBurstCount = 0;
      if (code.length < 3) return;
      setLastScannedCode(code);
      setDetected((prev) => ({
        ...prev,
        hidLastDetectedAt: new Date().toISOString(),
        hidDeviceSummary: 'Đầu đọc USB / 2.4GHz / Bluetooth HID (Đã nhận tín hiệu quét)',
      }));
      if (beepEnabledRef.current) {
        playScanBeepSound();
      }
      scanCallbackRef.current(code);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditingField =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);

      if (isEditingField) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const now = Date.now();
      const delta = now - lastKeyTime;
      if (delta > 95) {
        buffer = '';
        fastBurstCount = 0;
      } else if (delta <= 65) {
        fastBurstCount += 1;
      }
      lastKeyTime = now;

      const isTerminator = e.key === 'Enter' || (e.key === 'Tab' && fastBurstCount >= 3);
      if (isTerminator) {
        if (buffer.length >= 4) {
          e.preventDefault();
          dispatchCode(buffer);
        } else {
          clearTimer();
          buffer = '';
          fastBurstCount = 0;
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
        // Support suffix-less scanners when enabled: flush rapid burst after short idle gap
        if (hardwareRef.current.hidAutoBurstFlush) {
          clearTimer();
          flushTimer = window.setTimeout(() => {
            if (fastBurstCount >= 4 && buffer.length >= 6) {
              dispatchCode(buffer);
            } else {
              buffer = '';
              fastBurstCount = 0;
            }
          }, 115);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimer();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [hardware.hidScannerEnabled]);

  const updateHardware = (patch: Partial<HardwareSettings>) => {
    setHardware((prev) => {
      const next = { ...prev, ...patch };
      if (!serialPrinterRef.current && !usbPrinterRef.current) {
        setPrinterLabel(getFallbackPrinterLabel(next));
        setPrinterConnected(next.printerMode === 'lan' && Boolean(next.lanHost.trim()));
      }
      if (!serialLabelPrinterRef.current && !usbLabelPrinterRef.current) {
        if (next.labelMode === 'lan' && next.labelLanHost.trim()) {
          setLabelPrinterLabel(`Máy in tem LAN (${next.labelLanHost.trim()}:${next.labelLanPort || 9100})`);
          setLabelPrinterConnected(true);
        } else if (next.labelMode === 'system') {
          setLabelPrinterLabel('In tem hệ thống');
          setLabelPrinterConnected(false);
        } else if (next.labelMode === 'pdf') {
          setLabelPrinterLabel('Tải PDF tem A4 (Mặc định)');
          setLabelPrinterConnected(false);
        }
      }
      return next;
    });
  };

  // ---------- Network & LAN Printer Discovery ----------
  const scanLanNetwork = async (subnetPrefix?: string, port = 9100) => {
    setLanScanning(true);
    setHardwareStatusMsg('');
    try {
      const res = await fetch('/api/hardware/lan-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subnetPrefix, port }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        subnet?: string;
        port?: number;
        printers?: DiscoveredLanPrinterInfo[];
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || 'Dò tìm máy in mạng LAN/Wi-Fi thất bại.');
      }
      const found = Array.isArray(data.printers) ? data.printers : [];
      setLanPrinters(found);
      setHardwareStatusMsg(
        found.length > 0
          ? `Đã tìm thấy ${found.length} máy in mạng mở cổng ${data.port} trong dải ${data.subnet}.x.`
          : `Đã dò 254 địa chỉ trong dải ${data.subnet}.x cổng ${data.port} nhưng chưa thấy máy in. Hãy kiểm tra IP tĩnh của máy in hoặc dùng In hệ thống.`
      );
      return found;
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể dò máy in mạng LAN / Wi-Fi.'
      );
      return [];
    } finally {
      setLanScanning(false);
    }
  };

  const testLanPrinter = async (host: string, port = 9100) => {
    setHardwareStatusMsg('');
    try {
      const res = await fetch('/api/hardware/lan-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host, port }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      setHardwareStatusMsg(
        data.message || (data.ok ? 'Kết nối thành công.' : 'Kết nối thất bại.')
      );
      return Boolean(data.ok);
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể kiểm tra máy in LAN/Wi-Fi.'
      );
      return false;
    }
  };

  const activateLanReceiptPrinter = async (host: string, port = 9100) => {
    const cleanHost = host.trim();
    const ok = await testLanPrinter(cleanHost, port);
    updateHardware({
      printerMode: 'lan',
      lanHost: cleanHost,
      lanPort: port,
    });
    if (ok) {
      serialPrinterRef.current = null;
      usbPrinterRef.current = null;
      setPrinterConnected(true);
      setPrinterLabel(`Máy in LAN/Wi-Fi (${cleanHost}:${port})`);
    }
    return ok;
  };

  const activateLanLabelPrinter = async (host: string, port = 9100) => {
    const cleanHost = host.trim();
    const ok = await testLanPrinter(cleanHost, port);
    updateHardware({
      labelMode: 'lan',
      labelLanHost: cleanHost,
      labelLanPort: port,
    });
    if (ok) {
      serialLabelPrinterRef.current = null;
      usbLabelPrinterRef.current = null;
      setLabelPrinterConnected(true);
      setLabelPrinterLabel(`Máy in tem LAN (${cleanHost}:${port})`);
    }
    return ok;
  };

  // ---------- Receipt Printer Connections ----------
  const connectSerialPrinter = async () => {
    setHardwareStatusMsg('');
    if (!isWebSerialSupported()) {
      setHardwareStatusMsg(
        'Trình duyệt hiện tại không hỗ trợ Web Serial. Hãy dùng Chrome/Edge hoặc kết nối LAN/Wi-Fi.'
      );
      return false;
    }
    try {
      const nav = navigator as unknown as {
        serial: { requestPort: () => Promise<SerialPortLike> };
      };
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: hardware.baudRate });
      serialPrinterRef.current = port;
      usbPrinterRef.current = null;
      const info = port.getInfo?.() ?? {};
      const vendor = describeVendor(info.usbVendorId);
      setPrinterConnected(true);
      setPrinterLabel(`${vendor.name} (Serial ${hardware.baudRate} bps)`);
      updateHardware({ printerMode: 'serial' });
      setHardwareStatusMsg(`Đã kết nối máy in nhiệt Serial: ${vendor.name}.`);
      void refreshDetectedDevices({ autoReconnect: false, announce: false });
      return true;
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể kết nối máy in Serial.'
      );
      return false;
    }
  };

  const connectUsbPrinter = async () => {
    setHardwareStatusMsg('');
    if (!isWebUsbSupported()) {
      setHardwareStatusMsg(
        'Trình duyệt hiện tại không hỗ trợ WebUSB. Hãy dùng Chrome/Edge hoặc kết nối LAN/Wi-Fi.'
      );
      return false;
    }
    try {
      const nav = navigator as unknown as {
        usb: { requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike> };
      };
      const device = await nav.usb.requestDevice({ filters: [] });
      await device.open();
      usbPrinterRef.current = device;
      serialPrinterRef.current = null;
      const suggestedPaper = guessPaperSizeFromName(device.productName);
      const label = device.productName || describeVendor(device.vendorId).name;
      setPrinterConnected(true);
      setPrinterLabel(label);
      updateHardware({
        printerMode: 'usb',
        ...(suggestedPaper ? { paperSize: suggestedPaper } : {}),
      });
      setHardwareStatusMsg(
        `Đã kết nối máy in USB: ${label}${suggestedPaper ? ` (tự chọn khổ ${suggestedPaper})` : ''}.`
      );
      void refreshDetectedDevices({ autoReconnect: false, announce: false });
      return true;
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể kết nối máy in USB.'
      );
      return false;
    }
  };

  const disconnectPrinter = async () => {
    try {
      if (serialPrinterRef.current) {
        await serialPrinterRef.current.close();
        serialPrinterRef.current = null;
      }
      if (usbPrinterRef.current) {
        await usbPrinterRef.current.close();
        usbPrinterRef.current = null;
      }
    } catch {
      // Ignore close error
    }
    setPrinterConnected(false);
    updateHardware({ printerMode: 'system' });
    setPrinterLabel(
      hardware.noPrinterFallback === 'pdf'
        ? 'Chưa có máy in (Tự lưu PDF)'
        : 'Máy in hệ thống (Trình duyệt)'
    );
    void refreshDetectedDevices({ autoReconnect: false, announce: false });
  };

  // ---------- Label Printer Connections ----------
  const connectLabelUsbPrinter = async () => {
    setHardwareStatusMsg('');
    if (!isWebUsbSupported()) {
      setHardwareStatusMsg('Trình duyệt chưa hỗ trợ WebUSB cho máy in tem. Hãy dùng LAN/Wi-Fi hoặc PDF A4.');
      return false;
    }
    try {
      const nav = navigator as unknown as {
        usb: { requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike> };
      };
      const device = await nav.usb.requestDevice({ filters: [] });
      await device.open();
      usbLabelPrinterRef.current = device;
      serialLabelPrinterRef.current = null;
      const label = device.productName || describeVendor(device.vendorId).name;
      setLabelPrinterConnected(true);
      setLabelPrinterLabel(`Máy in tem USB: ${label}`);
      updateHardware({ labelMode: 'usb' });
      setHardwareStatusMsg(`Đã kết nối máy in tem USB: ${label}.`);
      void refreshDetectedDevices({ autoReconnect: false, announce: false });
      return true;
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể kết nối máy in tem USB.'
      );
      return false;
    }
  };

  const connectLabelSerialPrinter = async () => {
    setHardwareStatusMsg('');
    if (!isWebSerialSupported()) {
      setHardwareStatusMsg('Trình duyệt chưa hỗ trợ WebSerial cho máy in tem. Hãy dùng LAN/Wi-Fi hoặc PDF A4.');
      return false;
    }
    try {
      const nav = navigator as unknown as {
        serial: { requestPort: () => Promise<SerialPortLike> };
      };
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: hardware.baudRate });
      serialLabelPrinterRef.current = port;
      usbLabelPrinterRef.current = null;
      const info = port.getInfo?.() ?? {};
      const vendor = describeVendor(info.usbVendorId);
      setLabelPrinterConnected(true);
      setLabelPrinterLabel(`Máy in tem Serial (${vendor.name})`);
      updateHardware({ labelMode: 'serial' });
      setHardwareStatusMsg(`Đã kết nối máy in tem Serial: ${vendor.name}.`);
      void refreshDetectedDevices({ autoReconnect: false, announce: false });
      return true;
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể kết nối máy in tem Serial.'
      );
      return false;
    }
  };

  const disconnectLabelPrinter = async () => {
    try {
      if (serialLabelPrinterRef.current) {
        await serialLabelPrinterRef.current.close();
        serialLabelPrinterRef.current = null;
      }
      if (usbLabelPrinterRef.current) {
        await usbLabelPrinterRef.current.close();
        usbLabelPrinterRef.current = null;
      }
    } catch {
      // Ignore close error
    }
    setLabelPrinterConnected(false);
    updateHardware({ labelMode: 'pdf' });
    setLabelPrinterLabel('Tải PDF tem A4 (Mặc định)');
    void refreshDetectedDevices({ autoReconnect: false, announce: false });
  };

  const handleHardwarePrinterFailure = useCallback((reason: string) => {
    serialPrinterRef.current = null;
    usbPrinterRef.current = null;
    setPrinterConnected(false);
    setHardware((prev) => {
      setPrinterLabel(
        prev.noPrinterFallback === 'pdf'
          ? 'Chưa có máy in (Tự lưu PDF)'
          : 'Máy in hệ thống (Trình duyệt)'
      );
      return { ...prev, printerMode: 'system' };
    });
    setHardwareStatusMsg(
      `Máy in nhiệt đã ngắt kết nối (${reason}). Đã chuyển sang chế độ dự phòng tự động.`
    );
  }, []);

  const saveInvoiceAsPdf = useCallback(
    (invoice: Invoice, settings: StoreSettings): string => {
      return saveInvoicePdf({ invoice, settings, paperSize: hardware.paperSize });
    },
    [hardware.paperSize]
  );

  const saveTransferQrAsPdf = useCallback(
    (params: { settings: StoreSettings; amount: number; reference: string }): string => {
      return saveTransferQrPdf({
        settings: params.settings,
        amount: params.amount,
        reference: params.reference,
        paperSize: hardware.paperSize,
      });
    },
    [hardware.paperSize]
  );

  const savePriceTagsAsPdf = useCallback(
    (params: {
      products: Product[];
      settings: StoreSettings;
      codeType?: PriceTagCodeType;
    }): string => {
      return savePriceTagsPdf(params);
    },
    []
  );

  const printInvoiceDirect = useCallback(
    async (
      invoice: Invoice,
      settings: StoreSettings
    ): Promise<{ mode: 'escpos' | 'pdf' | 'browser'; filename?: string; fallbackFromThermal?: boolean }> => {
      const qrPayload =
        invoice.paymentMethod === 'transfer' && settings.bankAccount
          ? buildVietQrPayload({
              bankName: settings.bankName,
              accountNumber: settings.bankAccount,
              amount: invoice.totalAmount,
              purpose: invoice.id,
            })
          : invoice.eInvoice
            ? `HDDT|${invoice.eInvoice.provider}|${invoice.eInvoice.invoiceSeries}|${invoice.eInvoice.invoiceNumber}|${invoice.eInvoice.lookupCode}`
            : invoice.id;

      const fallbackPrint = (fallbackFromThermal: boolean) => {
        if (hardware.noPrinterFallback === 'pdf') {
          const filename = saveInvoicePdf({
            invoice,
            settings,
            paperSize: hardware.paperSize,
          });
          return { mode: 'pdf' as const, filename, fallbackFromThermal };
        }
        window.print();
        return { mode: 'browser' as const, fallbackFromThermal };
      };

      const buildBytes = () =>
        buildEscPosReceiptBytes({
          invoice,
          settings,
          paperSize: hardware.paperSize,
          qrPayload,
          encoding: hardware.escposEncoding,
          openCashDrawer: hardware.openCashDrawer && invoice.paymentMethod === 'cash',
        });

      if (hardware.printerMode === 'lan' && hardware.lanHost.trim()) {
        try {
          await postLanPrintBytes(hardware.lanHost, hardware.lanPort || 9100, buildBytes());
          return { mode: 'escpos' };
        } catch (err) {
          setHardwareStatusMsg(
            err instanceof Error
              ? `Không in được qua LAN (${err.message}). Đã chuyển sang chế độ dự phòng.`
              : 'Không in được qua LAN. Đã chuyển sang chế độ dự phòng.'
          );
          return fallbackPrint(true);
        }
      }

      if (hardware.printerMode === 'serial' && serialPrinterRef.current) {
        try {
          await sendBytesToSerialPort(serialPrinterRef.current, buildBytes());
          return { mode: 'escpos' };
        } catch (err) {
          handleHardwarePrinterFailure(
            err instanceof Error ? err.message : 'Lỗi cổng Serial'
          );
          return fallbackPrint(true);
        }
      }

      if (hardware.printerMode === 'usb' && usbPrinterRef.current) {
        try {
          await sendBytesToUsbPrinter(usbPrinterRef.current, buildBytes());
          return { mode: 'escpos' };
        } catch (err) {
          handleHardwarePrinterFailure(
            err instanceof Error ? err.message : 'Lỗi cổng USB'
          );
          return fallbackPrint(true);
        }
      }

      return fallbackPrint(false);
    },
    [
      hardware.escposEncoding,
      hardware.lanHost,
      hardware.lanPort,
      hardware.noPrinterFallback,
      hardware.openCashDrawer,
      hardware.paperSize,
      hardware.printerMode,
      handleHardwarePrinterFailure,
    ]
  );

  const printTransferQrDirect = useCallback(
    async (params: {
      settings: StoreSettings;
      amount: number;
      reference: string;
    }): Promise<{ mode: 'escpos' | 'pdf' | 'browser'; filename?: string }> => {
      const qrPayload = buildVietQrPayload({
        bankName: params.settings.bankName,
        accountNumber: params.settings.bankAccount,
        amount: params.amount,
        purpose: params.reference,
      });

      const fallbackQr = () => {
        if (hardware.noPrinterFallback === 'pdf') {
          const filename = saveTransferQrPdf({
            settings: params.settings,
            amount: params.amount,
            reference: params.reference,
            paperSize: hardware.paperSize,
          });
          return { mode: 'pdf' as const, filename };
        }
        return { mode: 'browser' as const };
      };

      const buildBytes = () =>
        buildEscPosTransferQrBytes({
          settings: params.settings,
          amount: params.amount,
          reference: params.reference,
          paperSize: hardware.paperSize,
          qrPayload,
          encoding: hardware.escposEncoding,
        });

      if (hardware.printerMode === 'lan' && hardware.lanHost.trim()) {
        try {
          await postLanPrintBytes(hardware.lanHost, hardware.lanPort || 9100, buildBytes());
          return { mode: 'escpos' };
        } catch {
          return fallbackQr();
        }
      }

      if (hardware.printerMode === 'serial' && serialPrinterRef.current) {
        try {
          await sendBytesToSerialPort(serialPrinterRef.current, buildBytes());
          return { mode: 'escpos' };
        } catch (err) {
          handleHardwarePrinterFailure(
            err instanceof Error ? err.message : 'Lỗi cổng Serial'
          );
          return fallbackQr();
        }
      }

      if (hardware.printerMode === 'usb' && usbPrinterRef.current) {
        try {
          await sendBytesToUsbPrinter(usbPrinterRef.current, buildBytes());
          return { mode: 'escpos' };
        } catch (err) {
          handleHardwarePrinterFailure(
            err instanceof Error ? err.message : 'Lỗi cổng USB'
          );
          return fallbackQr();
        }
      }

      return fallbackQr();
    },
    [
      hardware.escposEncoding,
      hardware.lanHost,
      hardware.lanPort,
      hardware.noPrinterFallback,
      hardware.paperSize,
      hardware.printerMode,
      handleHardwarePrinterFailure,
    ]
  );

  const printPriceTagsDirect = useCallback(
    async (params: {
      products: Product[];
      settings: StoreSettings;
      codeType?: PriceTagCodeType;
    }): Promise<{ mode: 'tspl' | 'escpos' | 'pdf' | 'browser'; filename?: string }> => {
      const bytes =
        hardware.labelProtocol === 'tspl'
          ? buildTsplLabelBytes({
              products: params.products,
              settings: params.settings,
              labelSize: hardware.labelSize,
              codeType: params.codeType,
            })
          : buildEscPosPriceTagBytes({
              products: params.products,
              settings: params.settings,
              paperSize: hardware.paperSize,
              codeType: params.codeType,
              encoding: hardware.escposEncoding,
            });

      const resolvedMode: 'tspl' | 'escpos' =
        hardware.labelProtocol === 'tspl' ? 'tspl' : 'escpos';

      try {
        if (hardware.labelMode === 'lan' && hardware.labelLanHost.trim()) {
          await postLanPrintBytes(
            hardware.labelLanHost,
            hardware.labelLanPort || 9100,
            bytes
          );
          return { mode: resolvedMode };
        }
        if (hardware.labelMode === 'usb' && usbLabelPrinterRef.current) {
          await sendBytesToUsbPrinter(usbLabelPrinterRef.current, bytes);
          return { mode: resolvedMode };
        }
        if (hardware.labelMode === 'serial' && serialLabelPrinterRef.current) {
          await sendBytesToSerialPort(serialLabelPrinterRef.current, bytes);
          return { mode: resolvedMode };
        }
        // If thermal printer is directly connected and protocol is ESC/POS, allow printing roll tags on it
        if (hardware.labelProtocol === 'escpos' && hardware.labelMode === 'system') {
          if (hardware.printerMode === 'lan' && hardware.lanHost.trim()) {
            await postLanPrintBytes(hardware.lanHost, hardware.lanPort || 9100, bytes);
            return { mode: 'escpos' };
          }
          if (hardware.printerMode === 'usb' && usbPrinterRef.current) {
            await sendBytesToUsbPrinter(usbPrinterRef.current, bytes);
            return { mode: 'escpos' };
          }
          if (hardware.printerMode === 'serial' && serialPrinterRef.current) {
            await sendBytesToSerialPort(serialPrinterRef.current, bytes);
            return { mode: 'escpos' };
          }
        }
      } catch (err) {
        setHardwareStatusMsg(
          err instanceof Error
            ? `Lỗi in tem trực tiếp (${err.message}). Đã tự động chuyển sang lưu PDF A4.`
            : 'Lỗi in tem trực tiếp. Đã tự động chuyển sang lưu PDF A4.'
        );
        const filename = savePriceTagsPdf(params);
        return { mode: 'pdf', filename };
      }

      if (hardware.labelMode === 'system') {
        window.print();
        return { mode: 'browser' };
      }

      const filename = savePriceTagsPdf(params);
      return { mode: 'pdf', filename };
    },
    [
      hardware.escposEncoding,
      hardware.labelLanHost,
      hardware.labelLanPort,
      hardware.labelMode,
      hardware.labelProtocol,
      hardware.labelSize,
      hardware.lanHost,
      hardware.lanPort,
      hardware.paperSize,
      hardware.printerMode,
    ]
  );

  const printTestPage = async (settings: StoreSettings) => {
    setHardwareStatusMsg('');
    const bytes = buildEscPosTestBytes(
      settings,
      hardware.paperSize,
      hardware.escposEncoding,
      hardware.openCashDrawer
    );
    try {
      if (hardware.printerMode === 'lan' && hardware.lanHost.trim()) {
        await postLanPrintBytes(hardware.lanHost, hardware.lanPort || 9100, bytes);
        setHardwareStatusMsg(
          `Đã gửi lệnh in thử tới máy in LAN/Wi-Fi (${hardware.lanHost}:${hardware.lanPort || 9100}).`
        );
        return;
      }
      if (hardware.printerMode === 'serial' && serialPrinterRef.current) {
        await sendBytesToSerialPort(serialPrinterRef.current, bytes);
        setHardwareStatusMsg('Đã gửi lệnh in thử tới máy in Serial.');
        return;
      }
      if (hardware.printerMode === 'usb' && usbPrinterRef.current) {
        await sendBytesToUsbPrinter(usbPrinterRef.current, bytes);
        setHardwareStatusMsg('Đã gửi lệnh in thử tới máy in USB.');
        return;
      }
      if (hardware.noPrinterFallback === 'pdf') {
        const filename = saveTestPrintPdf({ settings, paperSize: hardware.paperSize });
        setHardwareStatusMsg(
          `Chưa kết nối máy in — đã tự động lưu tệp PDF in thử (${filename}).`
        );
        return;
      }
      window.print();
      setHardwareStatusMsg('Đã mở hộp thoại in hệ thống cho trang in thử.');
    } catch (err) {
      handleHardwarePrinterFailure(err instanceof Error ? err.message : 'Lỗi máy in');
      const filename = saveTestPrintPdf({ settings, paperSize: hardware.paperSize });
      setHardwareStatusMsg(
        `Không in được qua cổng nhiệt — đã tự động lưu tệp PDF in thử (${filename}).`
      );
    }
  };

  const printLabelTestPage = async (settings: StoreSettings) => {
    setHardwareStatusMsg('');
    const testProduct: Product = {
      id: 'label-test',
      sku: '8934563138165',
      name: 'Sản phẩm in thử tem giá',
      category: 'Khác',
      unit: 'Cái',
      costPrice: 10000,
      sellPrice: 15000,
      stock: 10,
      minStock: 2,
    };
    const res = await printPriceTagsDirect({
      products: [testProduct],
      settings,
      codeType: 'barcode',
    });
    if (res.mode === 'tspl' || res.mode === 'escpos') {
      setHardwareStatusMsg(`Đã gửi lệnh in thử tem (${res.mode.toUpperCase()}) tới máy in tem.`);
    } else if (res.mode === 'pdf') {
      setHardwareStatusMsg(`Đã xuất tệp PDF tem mẫu (${res.filename}).`);
    } else {
      setHardwareStatusMsg('Đã mở hộp thoại in hệ thống cho tem mẫu.');
    }
  };

  const saveTestPdfDirect = (settings: StoreSettings) => {
    const filename = saveTestPrintPdf({ settings, paperSize: hardware.paperSize });
    setHardwareStatusMsg(`Đã tải xuống tệp PDF kiểm tra in ấn (${filename}).`);
    return filename;
  };

  // Suppress unused warning when buildTsplTestBytes is exposed or verified
  void buildTsplTestBytes;

  // ---------- Scanner Connections ----------
  const connectSerialScanner = async () => {
    setHardwareStatusMsg('');
    if (!isWebSerialSupported()) {
      setHardwareStatusMsg(
        'Trình duyệt không hỗ trợ cổng Serial. Bạn vẫn có thể dùng máy quét USB HID hoặc Camera.'
      );
      return;
    }
    try {
      const nav = navigator as unknown as {
        serial: { requestPort: () => Promise<SerialPortLike> };
      };
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 9600 });
      serialScannerRef.current = port;
      setSerialScannerConnected(true);
      setHardwareStatusMsg('Đã kết nối máy quét mã vạch qua cổng Serial.');
      startSerialScannerReader(port);
      void refreshDetectedDevices({ autoReconnect: false, announce: false });
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể kết nối máy quét Serial.'
      );
    }
  };

  const disconnectSerialScanner = async () => {
    try {
      if (serialScannerRef.current) {
        await serialScannerRef.current.close();
        serialScannerRef.current = null;
      }
    } catch {
      // Ignore close error
    }
    setSerialScannerConnected(false);
    void refreshDetectedDevices({ autoReconnect: false, announce: false });
  };

  // ---------- Payment-Received Speaker ("Loa thông báo nhận tiền") ----------
  const saveSpeakerToken = async (token: string): Promise<boolean> => {
    setHardwareStatusMsg('');
    try {
      const res = await fetch('/api/hardware/speaker-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json()) as { ok?: boolean; hasToken?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setHardwareStatusMsg(data.message || 'Không thể lưu Token loa thông báo.');
        return false;
      }
      setSpeakerHasToken(Boolean(data.hasToken));
      setHardwareStatusMsg(data.message || 'Đã lưu Token loa an toàn trên máy chủ.');
      return true;
    } catch (err) {
      setHardwareStatusMsg(
        err instanceof Error ? err.message : 'Không thể lưu Token loa thông báo.'
      );
      return false;
    }
  };

  const clearSpeakerToken = async () => {
    setHardwareStatusMsg('');
    try {
      const res = await fetch('/api/hardware/speaker-config', { method: 'DELETE' });
      const data = (await res.json()) as { ok?: boolean; hasToken?: boolean; message?: string };
      setSpeakerHasToken(Boolean(data.hasToken));
      if (data.message) setHardwareStatusMsg(data.message);
    } catch {
      // Ignore delete errors
    }
  };

  const announcePaymentReceived = useCallback(
    async (opts: {
      amount: number;
      storeName: string;
      paymentMethod?: 'cash' | 'transfer' | 'credit';
      reference?: string;
      force?: boolean;
    }): Promise<{ spoken: boolean; webhookOk?: boolean; message: string }> => {
      const current = hardwareRef.current;
      if (!opts.force) {
        if (!current.speakerEnabled) {
          return { spoken: false, message: 'Loa thông báo đang tắt.' };
        }
        if (opts.paymentMethod === 'credit') {
          return { spoken: false, message: 'Đơn ghi nợ chưa thu tiền.' };
        }
        if (current.speakerMode === 'transfer_only' && opts.paymentMethod === 'cash') {
          return { spoken: false, message: 'Đang cấu hình chỉ đọc khi nhận chuyển khoản.' };
        }
      }

      if (opts.amount <= 0) {
        return { spoken: false, message: 'Số tiền bằng 0.' };
      }

      const message = formatSpeakerAnnouncement({
        template: current.speakerTemplate,
        amount: opts.amount,
        storeName: opts.storeName,
        paymentMethod: opts.paymentMethod,
        reference: opts.reference,
      });

      lastAnnouncementRef.current = {
        amount: opts.amount,
        storeName: opts.storeName,
        paymentMethod: opts.paymentMethod,
        reference: opts.reference,
        message,
      };
      setLastSpeakerNotice(message);

      const localPromise = speakPaymentAnnouncement({
        text: message,
        volume: current.speakerVolume,
        rate: current.speakerRate,
        chimeStyle: current.speakerChimeStyle,
        chimeEnabled: current.speakerChimeEnabled,
        voiceEnabled: current.speakerVoiceEnabled,
      });

      let webhookOk: boolean | undefined;
      if (current.speakerWebhookEnabled && current.speakerWebhookUrl.trim()) {
        try {
          const res = await fetch('/api/hardware/speaker-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: current.speakerWebhookUrl.trim(),
              method: current.speakerWebhookMethod,
              amount: Math.round(opts.amount),
              amountWords: amountToVietnameseWords(opts.amount),
              message,
              reference: opts.reference || '',
              paymentMethod: opts.paymentMethod || 'transfer',
              storeName: opts.storeName,
            }),
          });
          const data = (await res.json()) as { ok?: boolean; message?: string };
          webhookOk = Boolean(data.ok);
          if (!data.ok && opts.force && data.message) {
            setHardwareStatusMsg(data.message);
          }
        } catch {
          webhookOk = false;
        }
      }

      await localPromise;
      return { spoken: true, webhookOk, message };
    },
    []
  );

  const replayLastAnnouncement = useCallback(async () => {
    const last = lastAnnouncementRef.current;
    if (!last) return null;
    return announcePaymentReceived({ ...last, force: true });
  }, [announcePaymentReceived]);

  const testSpeaker = async (settings: StoreSettings) => {
    setHardwareStatusMsg('');
    const result = await announcePaymentReceived({
      amount: 100000,
      storeName: settings.storeName,
      paymentMethod: 'transfer',
      reference: 'TEST-LOA',
      force: true,
    });
    if (result.webhookOk === false) {
      setHardwareStatusMsg(
        `Đã phát âm thanh loa trên máy tính (${result.message}), nhưng gửi tới loa Wi-Fi/Webhook báo lỗi — vui lòng kiểm tra lại URL loa.`
      );
    } else if (result.webhookOk === true) {
      setHardwareStatusMsg(
        `Đã phát loa thông báo và gửi tín hiệu thành công tới loa Wi-Fi/LAN: "${result.message}".`
      );
    } else {
      setHardwareStatusMsg(`Đã phát loa thử: "${result.message}".`);
    }
  };

  const resetHardwareSettings = () => {
    try {
      localStorage.removeItem(HARDWARE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setHardware(DEFAULT_HARDWARE);
    if (!serialPrinterRef.current && !usbPrinterRef.current) {
      setPrinterLabel('Chưa có máy in (Tự lưu PDF)');
      setPrinterConnected(false);
    }
    if (!serialLabelPrinterRef.current && !usbLabelPrinterRef.current) {
      setLabelPrinterLabel('Tải PDF tem A4 (Mặc định)');
      setLabelPrinterConnected(false);
    }
    setHardwareStatusMsg('');
  };

  return {
    hardware,
    printerLabel,
    printerConnected,
    labelPrinterLabel,
    labelPrinterConnected,
    serialScannerConnected,
    lastScannedCode,
    hardwareStatusMsg,
    detected,
    networkInfo,
    lanPrinters,
    lanScanning,
    speakerHasToken,
    lastSpeakerNotice,
    refreshDetectedDevices,
    refreshNetworkAndSpeakerStatus,
    scanLanNetwork,
    testLanPrinter,
    activateLanReceiptPrinter,
    activateLanLabelPrinter,
    updateHardware,
    resetHardwareSettings,
    connectSerialPrinter,
    connectUsbPrinter,
    disconnectPrinter,
    connectLabelUsbPrinter,
    connectLabelSerialPrinter,
    disconnectLabelPrinter,
    printInvoiceDirect,
    saveInvoiceAsPdf,
    printTransferQrDirect,
    saveTransferQrAsPdf,
    printPriceTagsDirect,
    savePriceTagsAsPdf,
    printTestPage,
    printLabelTestPage,
    saveTestPdfDirect,
    connectSerialScanner,
    disconnectSerialScanner,
    saveSpeakerToken,
    clearSpeakerToken,
    announcePaymentReceived,
    replayLastAnnouncement,
    testSpeaker,
  };
}
