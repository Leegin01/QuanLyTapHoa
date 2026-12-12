import { useCallback, useEffect, useRef, useState } from 'react';
import { Invoice, Product, StoreSettings } from '../types/store';
import {
  PrinterConnectionMode,
  ReceiptPaperSize,
  SerialPortLike,
  UsbDeviceLike,
  buildEscPosReceiptBytes,
  buildEscPosTestBytes,
  buildEscPosTransferQrBytes,
  isWebSerialSupported,
  isWebUsbSupported,
  sendBytesToSerialPort,
  sendBytesToUsbPrinter,
} from '../utils/escposPrinter';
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

export interface HardwareSettings {
  printerMode: PrinterConnectionMode;
  noPrinterFallback: NoPrinterFallbackMode;
  paperSize: ReceiptPaperSize;
  baudRate: number;
  autoPrintOnCheckout: boolean;
  autoPrintTransferQr: boolean;
  hidScannerEnabled: boolean;
  beepEnabled: boolean;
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
  if (/printer|xprinter|epson|tm-|rp-|xp-|zywell|hprt|gprinter|bixolon|rongta|star|pos-58|pos-80/.test(lower)) {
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
  autoPrintOnCheckout: false,
  autoPrintTransferQr: true,
  hidScannerEnabled: true,
  beepEnabled: true,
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
      };
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_HARDWARE;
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

export function useHardwareDevices(params: {
  onGlobalBarcodeScan: (code: string) => void;
}) {
  const [hardware, setHardware] = useState<HardwareSettings>(loadHardwareSettings);
  const [printerLabel, setPrinterLabel] = useState<string>(() =>
    loadHardwareSettings().noPrinterFallback === 'pdf'
      ? 'Chưa có máy in (Tự lưu PDF)'
      : 'Máy in hệ thống (Trình duyệt)'
  );
  const [printerConnected, setPrinterConnected] = useState<boolean>(false);
  const [serialScannerConnected, setSerialScannerConnected] = useState<boolean>(false);
  const [lastScannedCode, setLastScannedCode] = useState<string>('');
  const [hardwareStatusMsg, setHardwareStatusMsg] = useState<string>('');
  const [detected, setDetected] = useState<DetectedHardwareInventory>({
    usbDevices: [],
    serialPorts: [],
    cameras: [],
    hidLastDetectedAt: null,
    hidDeviceSummary: 'Đầu đọc USB HID / Không dây 2.4GHz (Sẵn sàng tự nhận diện)',
    scanning: false,
  });

  const serialPrinterRef = useRef<SerialPortLike | null>(null);
  const usbPrinterRef = useRef<UsbDeviceLike | null>(null);
  const serialScannerRef = useRef<SerialPortLike | null>(null);
  const scanCallbackRef = useRef(params.onGlobalBarcodeScan);
  const beepEnabledRef = useRef(hardware.beepEnabled);
  const hardwareRef = useRef(hardware);
  hardwareRef.current = hardware;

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
            for (const code of parts) {
              const trimmed = code.trim();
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
              active: usbPrinterRef.current === dev,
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
              active: serialPrinterRef.current === port || serialScannerRef.current === port,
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
            ? `Đã quét & nhận diện: ${parts.join(', ')} (cùng đầu đọc USB HID sẵn sàng).`
            : 'Đã quét thiết bị: USB HID sẵn sàng. Chưa có máy in USB/Serial nào được cấp quyền trên trình duyệt — hệ thống sẽ tự lưu PDF khi in.'
        );
      }
    },
    [startSerialScannerReader]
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
      if (delta > 85) {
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
          const code = buffer.trim();
          buffer = '';
          fastBurstCount = 0;
          setLastScannedCode(code);
          setDetected((prev) => ({
            ...prev,
            hidLastDetectedAt: new Date().toISOString(),
            hidDeviceSummary: 'Đầu đọc USB / 2.4GHz HID (Đã nhận diện tín hiệu quét)',
          }));
          if (beepEnabledRef.current) {
            playScanBeepSound();
          }
          scanCallbackRef.current(code);
        } else {
          buffer = '';
          fastBurstCount = 0;
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [hardware.hidScannerEnabled]);

  const updateHardware = (patch: Partial<HardwareSettings>) => {
    setHardware((prev) => {
      const next = { ...prev, ...patch };
      if (!serialPrinterRef.current && !usbPrinterRef.current) {
        setPrinterLabel(
          next.noPrinterFallback === 'pdf'
            ? 'Chưa có máy in (Tự lưu PDF)'
            : 'Máy in hệ thống (Trình duyệt)'
        );
      }
      return next;
    });
  };

  const connectSerialPrinter = async () => {
    setHardwareStatusMsg('');
    if (!isWebSerialSupported()) {
      setHardwareStatusMsg(
        'Trình duyệt hiện tại không hỗ trợ Web Serial. Hãy dùng Chrome/Edge hoặc chọn chế độ In hệ thống.'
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
        'Trình duyệt hiện tại không hỗ trợ WebUSB. Hãy dùng Chrome/Edge hoặc chọn chế độ In hệ thống.'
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
    setPrinterLabel(
      hardware.noPrinterFallback === 'pdf'
        ? 'Chưa có máy in (Tự lưu PDF)'
        : 'Máy in hệ thống (Trình duyệt)'
    );
    updateHardware({ printerMode: 'system' });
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

      if (hardware.printerMode === 'serial' && serialPrinterRef.current) {
        try {
          const bytes = buildEscPosReceiptBytes({
            invoice,
            settings,
            paperSize: hardware.paperSize,
            qrPayload,
          });
          await sendBytesToSerialPort(serialPrinterRef.current, bytes);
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
          const bytes = buildEscPosReceiptBytes({
            invoice,
            settings,
            paperSize: hardware.paperSize,
            qrPayload,
          });
          await sendBytesToUsbPrinter(usbPrinterRef.current, bytes);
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
    [hardware.noPrinterFallback, hardware.paperSize, hardware.printerMode, handleHardwarePrinterFailure]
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

      if (hardware.printerMode === 'serial' && serialPrinterRef.current) {
        try {
          const bytes = buildEscPosTransferQrBytes({
            settings: params.settings,
            amount: params.amount,
            reference: params.reference,
            paperSize: hardware.paperSize,
            qrPayload,
          });
          await sendBytesToSerialPort(serialPrinterRef.current, bytes);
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
          const bytes = buildEscPosTransferQrBytes({
            settings: params.settings,
            amount: params.amount,
            reference: params.reference,
            paperSize: hardware.paperSize,
            qrPayload,
          });
          await sendBytesToUsbPrinter(usbPrinterRef.current, bytes);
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
    [hardware.noPrinterFallback, hardware.paperSize, hardware.printerMode, handleHardwarePrinterFailure]
  );

  const printPriceTagsDirect = useCallback(
    (params: {
      products: Product[];
      settings: StoreSettings;
      codeType?: PriceTagCodeType;
    }): { mode: 'pdf' | 'browser'; filename?: string } => {
      if (hardware.noPrinterFallback === 'pdf') {
        const filename = savePriceTagsPdf(params);
        return { mode: 'pdf', filename };
      }
      window.print();
      return { mode: 'browser' };
    },
    [hardware.noPrinterFallback]
  );

  const printTestPage = async (settings: StoreSettings) => {
    setHardwareStatusMsg('');
    try {
      if (hardware.printerMode === 'serial' && serialPrinterRef.current) {
        const bytes = buildEscPosTestBytes(settings, hardware.paperSize);
        await sendBytesToSerialPort(serialPrinterRef.current, bytes);
        setHardwareStatusMsg('Đã gửi lệnh in thử tới máy in Serial.');
        return;
      }
      if (hardware.printerMode === 'usb' && usbPrinterRef.current) {
        const bytes = buildEscPosTestBytes(settings, hardware.paperSize);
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

  const saveTestPdfDirect = (settings: StoreSettings) => {
    const filename = saveTestPrintPdf({ settings, paperSize: hardware.paperSize });
    setHardwareStatusMsg(`Đã tải xuống tệp PDF kiểm tra in ấn (${filename}).`);
    return filename;
  };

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

  const resetHardwareSettings = () => {
    try {
      localStorage.removeItem(HARDWARE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setHardware(DEFAULT_HARDWARE);
    if (!serialPrinterRef.current && !usbPrinterRef.current) {
      setPrinterLabel('Chưa có máy in (Tự lưu PDF)');
    }
    setHardwareStatusMsg('');
  };

  return {
    hardware,
    printerLabel,
    printerConnected,
    serialScannerConnected,
    lastScannedCode,
    hardwareStatusMsg,
    detected,
    refreshDetectedDevices,
    updateHardware,
    resetHardwareSettings,
    connectSerialPrinter,
    connectUsbPrinter,
    disconnectPrinter,
    printInvoiceDirect,
    saveInvoiceAsPdf,
    printTransferQrDirect,
    saveTransferQrAsPdf,
    printPriceTagsDirect,
    savePriceTagsAsPdf,
    printTestPage,
    saveTestPdfDirect,
    connectSerialScanner,
    disconnectSerialScanner,
  };
}
