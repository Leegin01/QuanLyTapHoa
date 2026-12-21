import { useEffect, useRef, useState } from 'react';
import { BarcodeFormat, BrowserMultiFormatReader } from '@zxing/browser';
import { Camera, RefreshCw, X } from 'lucide-react';
import { normalizeScannedCode } from '../utils/barcode';

interface CameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}

interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

const ALL_SUPPORTED_ZXING_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.QR_CODE,
  BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.AZTEC,
  BarcodeFormat.PDF_417,
  BarcodeFormat.MAXICODE,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.UPC_EAN_EXTENSION,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.RSS_14,
  BarcodeFormat.RSS_EXPANDED,
];

const FORMAT_LABELS: Record<string, string> = {
  [BarcodeFormat.QR_CODE]: 'QR Code',
  [BarcodeFormat.DATA_MATRIX]: 'Data Matrix',
  [BarcodeFormat.AZTEC]: 'Aztec',
  [BarcodeFormat.PDF_417]: 'PDF417',
  [BarcodeFormat.MAXICODE]: 'MaxiCode',
  [BarcodeFormat.EAN_13]: 'EAN-13',
  [BarcodeFormat.EAN_8]: 'EAN-8',
  [BarcodeFormat.UPC_A]: 'UPC-A',
  [BarcodeFormat.UPC_E]: 'UPC-E',
  [BarcodeFormat.CODE_128]: 'Code 128',
  [BarcodeFormat.CODE_39]: 'Code 39',
  [BarcodeFormat.CODE_93]: 'Code 93',
  [BarcodeFormat.ITF]: 'ITF (2 of 5)',
  [BarcodeFormat.CODABAR]: 'Codabar',
  [BarcodeFormat.RSS_14]: 'GS1 DataBar',
  [BarcodeFormat.RSS_EXPANDED]: 'GS1 DataBar Exp',
  qr_code: 'QR Code',
  micro_qr_code: 'Micro QR',
  data_matrix: 'Data Matrix',
  aztec: 'Aztec',
  pdf417: 'PDF417',
  ean_13: 'EAN-13',
  ean_8: 'EAN-8',
  upc_a: 'UPC-A',
  upc_e: 'UPC-E',
  code_128: 'Code 128',
  code_39: 'Code 39',
  code_93: 'Code 93',
  itf: 'ITF',
  codabar: 'Codabar',
};

function formatDetectedLabel(rawFormat: BarcodeFormat | string | undefined): string {
  if (rawFormat === undefined || rawFormat === null) return '';
  return FORMAT_LABELS[String(rawFormat)] ?? String(rawFormat);
}

interface NativeBarcodeDetectorLike {
  detect: (
    source: HTMLVideoElement
  ) => Promise<Array<{ rawValue?: string; format?: string }>>;
}

interface BarcodeDetectorCtorLike {
  new (options?: { formats?: string[] }): NativeBarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

export function CameraScannerModal({
  isOpen,
  onClose,
  onDetected,
}: CameraScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [continuous, setContinuous] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastCode, setLastCode] = useState('');
  const [lastFormat, setLastFormat] = useState('');
  const [cameras, setCameras] = useState<CameraDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const lastEmitRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  const continuousRef = useRef(continuous);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    continuousRef.current = continuous;
  }, [continuous]);

  const refreshCameraList = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const list = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = list
        .filter((d) => d.kind === 'videoinput')
        .map((cam, idx) => ({
          deviceId: cam.deviceId,
          label: cam.label || `Camera #${idx + 1}`,
        }));
      setCameras(videoInputs);
      if (
        selectedDeviceId &&
        videoInputs.every((cam) => cam.deviceId !== selectedDeviceId)
      ) {
        setSelectedDeviceId('');
      }
    } catch {
      // Ignore enumerateDevices block
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setLastCode('');
    setLastFormat('');

    // DecodeHintType numeric indices: POSSIBLE_FORMATS=2, TRY_HARDER=3, ENABLE_CODE_39_EXTENDED_MODE=7
    const hints = new Map<number, unknown>([
      [2, ALL_SUPPORTED_ZXING_FORMATS],
      [3, true],
      [7, true],
    ]);
    const reader = new BrowserMultiFormatReader(hints as never, {
      delayBetweenScanAttempts: 120,
      delayBetweenScanSuccess: 650,
    });

    let controls: { stop: () => void } | null = null;
    let nativeDetectorTimer: number | null = null;
    let active = true;

    const handleDecodedCode = (rawText: string, formatLabel: string) => {
      if (!active) return;
      const text = normalizeScannedCode(rawText);
      if (!text) return;

      const now = Date.now();
      if (lastEmitRef.current.code === text && now - lastEmitRef.current.at < 1400) {
        return;
      }
      lastEmitRef.current = { code: text, at: now };
      setLastCode(text);
      setLastFormat(formatLabel);
      onDetectedRef.current(text);
      if (!continuousRef.current) {
        onCloseRef.current();
      }
    };

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setErrorMsg(
            'Trình duyệt chưa hỗ trợ truy cập camera. Hãy dùng Chrome/Edge hoặc máy quét USB.'
          );
          return;
        }
        const videoEl = videoRef.current;
        if (!videoEl) return;

        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? {
              deviceId: { exact: selectedDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        controls = await reader.decodeFromConstraints(
          { video: videoConstraints },
          videoEl,
          (result) => {
            if (!active || !result) return;
            handleDecodedCode(
              result.getText(),
              formatDetectedLabel(result.getBarcodeFormat?.())
            );
          }
        );

        if (!active) {
          controls?.stop();
          controls = null;
          return;
        }

        // Parallel Chromium native BarcodeDetector boost for ultra-fast 1D & 2D detection (incl. Micro QR)
        const DetectorCtor = (
          window as unknown as { BarcodeDetector?: BarcodeDetectorCtorLike }
        ).BarcodeDetector;
        if (active && DetectorCtor) {
          try {
            const supported = DetectorCtor.getSupportedFormats
              ? await DetectorCtor.getSupportedFormats()
              : [];
            const nativeDetector =
              supported.length > 0
                ? new DetectorCtor({ formats: supported })
                : new DetectorCtor();
            let detecting = false;
            nativeDetectorTimer = window.setInterval(() => {
              if (
                !active ||
                detecting ||
                !videoEl ||
                videoEl.readyState < 2 ||
                videoEl.videoWidth === 0
              ) {
                return;
              }
              detecting = true;
              void nativeDetector
                .detect(videoEl)
                .then((items) => {
                  if (!active || !items || items.length === 0) return;
                  const hit = items.find((it) => it.rawValue);
                  if (hit?.rawValue) {
                    handleDecodedCode(hit.rawValue, formatDetectedLabel(hit.format));
                  }
                })
                .catch(() => {
                  // Ignore frame decode error
                })
                .finally(() => {
                  detecting = false;
                });
            }, 180);
          } catch {
            // Native BarcodeDetector unavailable on this platform; ZXing remains active
          }
        }

        if (active) {
          void refreshCameraList();
        }
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? `Không thể mở camera: ${err.message}`
            : 'Không thể truy cập camera thiết bị.'
        );
      }
    };

    void startCamera();

    return () => {
      active = false;
      if (nativeDetectorTimer !== null) {
        window.clearInterval(nativeDetectorTimer);
      }
      controls?.stop();
    };
  }, [isOpen, selectedDeviceId]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quét mã vạch và QR bằng camera"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">Quét mã vạch / QR bằng Camera</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900"
            aria-label="Đóng camera"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {cameras.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                aria-label="Chọn thiết bị camera"
              >
                <option value="">Tự chọn camera sau / mặc định</option>
                {cameras.map((cam) => (
                  <option key={cam.deviceId} value={cam.deviceId}>
                    {cam.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void refreshCameraList()}
                className="p-1.5 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md"
                title="Làm mới danh sách camera"
                aria-label="Làm mới danh sách camera"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="relative aspect-[4/3] bg-slate-900 rounded-md overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              className="w-full h-full object-cover"
              muted
              playsInline
            />
            <div className="absolute inset-8 border-2 border-teal-400/70 rounded-lg pointer-events-none" />
          </div>

          <p className="text-[11px] text-slate-500">
            Hỗ trợ mọi chuẩn mã vạch 1D (EAN-13, EAN-8, UPC-A/E, Code 128, Code 39/93, ITF, Codabar, GS1) &amp; mã 2D (QR, Data Matrix, Aztec, PDF417).
          </p>

          {errorMsg ? (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
              {errorMsg}
            </p>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 truncate">
                {lastCode ? (
                  <>
                    Vừa quét: <strong className="font-mono-tabular text-teal-700">{lastCode}</strong>
                  </>
                ) : (
                  'Đưa mã vạch sản phẩm hoặc mã QR vào khung hình...'
                )}
              </span>
              {lastFormat && (
                <span className="shrink-0 font-mono-tabular text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded px-1.5 py-0.5">
                  {lastFormat}
                </span>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={continuous}
                onChange={(e) => setContinuous(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Quét liên tục nhiều món</span>
            </label>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
