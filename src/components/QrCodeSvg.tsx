import { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeSvg({ value, size = 148, label }: QrCodeSvgProps) {
  const modules = useMemo(() => {
    if (!value) return null;
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const count = qr.modules.size;
      const coords: Array<{ x: number; y: number }> = [];
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.modules.get(r, c)) {
            coords.push({ x: c, y: r });
          }
        }
      }
      return { count, coords };
    } catch {
      return null;
    }
  }, [value]);

  if (!modules) return null;

  const pad = 2;
  const viewSize = modules.count + pad * 2;

  return (
    <div className="inline-flex flex-col items-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        role="img"
        aria-label={label || 'Mã QR'}
        className="bg-white border border-slate-200 rounded p-1"
      >
        <rect width={viewSize} height={viewSize} fill="#ffffff" />
        {modules.coords.map((pt) => (
          <rect
            key={`${pt.x}-${pt.y}`}
            x={pt.x + pad}
            y={pt.y + pad}
            width={1}
            height={1}
            fill="#0f172a"
          />
        ))}
      </svg>
    </div>
  );
}
