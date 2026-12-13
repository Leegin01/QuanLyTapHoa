import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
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

export function CameraScannerModal({
  isOpen,
  onClose,
  onDetected,
}: CameraScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [continuous, setContinuous] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastCode, setLastCode] = useState('');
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

    const reader = new BrowserMultiFormatReader();
    let controls: { stop: () => void } | null = null;
    let active = true;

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
          ? { deviceId: { exact: selectedDeviceId } }
          : { facingMode: { ideal: 'environment' } };

        controls = await reader.decodeFromConstraints(
          { video: videoConstraints },
          videoEl,
          (result) => {
            if (!active || !result) return;
            const text = normalizeScannedCode(result.getText());
            if (!text) return;

            const now = Date.now();
            if (
              lastEmitRef.current.code === text &&
              now - lastEmitRef.current.at < 1400
            ) {
              return;
            }
            lastEmitRef.current = { code: text, at: now };
            setLastCode(text);
            onDetectedRef.current(text);
            if (!continuousRef.current) {
              onCloseRef.current();
            }
          }
        );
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

          {errorMsg ? (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
              {errorMsg}
            </p>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-600">
                {lastCode ? (
                  <>
                    Vừa quét: <strong className="font-mono-tabular text-teal-700">{lastCode}</strong>
                  </>
                ) : (
                  'Đưa mã vạch sản phẩm hoặc mã QR vào khung hình...'
                )}
              </span>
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
