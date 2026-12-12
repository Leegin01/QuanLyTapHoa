import { useMemo } from 'react';
import { encodeBarcode } from '../utils/barcode';

interface BarcodeSvgProps {
  value: string;
  height?: number;
  className?: string;
  label?: string;
}

export function BarcodeSvg({ value, height = 38, className = '', label }: BarcodeSvgProps) {
  const encoded = useMemo(() => encodeBarcode(value), [value]);
  const quiet = 6;
  const totalWidth = encoded.modules.length + quiet * 2;

  const rects = useMemo(() => {
    const bars: Array<{ x: number; w: number }> = [];
    let runStart = -1;
    for (let i = 0; i <= encoded.modules.length; i += 1) {
      const isBar = i < encoded.modules.length && encoded.modules[i] === '1';
      if (isBar && runStart === -1) {
        runStart = i;
      } else if (!isBar && runStart !== -1) {
        bars.push({ x: quiet + runStart, w: i - runStart });
        runStart = -1;
      }
    }
    return bars;
  }, [encoded.modules]);

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label ?? `Mã vạch ${encoded.format} ${encoded.text}`}
      className={`bg-white block ${className}`}
    >
      <rect width={totalWidth} height={height} fill="#ffffff" />
      {rects.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={1} width={bar.w} height={height - 2} fill="#0f172a" />
      ))}
    </svg>
  );
}
