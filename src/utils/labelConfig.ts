export type TagPrintKind = 'product' | 'shelf';

export type LabelPaperSize =
  | '35x22'
  | '40x30'
  | '50x30'
  | '58x40'
  | '60x40'
  | '70x30'
  | '80x35'
  | '100x40'
  | 'custom';

export interface LabelSizePreset {
  id: LabelPaperSize;
  label: string;
  widthMm: number;
  heightMm: number;
  recommendedKind: TagPrintKind;
  description: string;
}

export const LABEL_SIZE_PRESETS: LabelSizePreset[] = [
  {
    id: '35x22',
    label: '35 × 22 mm',
    widthMm: 35,
    heightMm: 22,
    recommendedKind: 'product',
    description: 'Tem mã hàng nhỏ (dán gói/hộp)',
  },
  {
    id: '40x30',
    label: '40 × 30 mm',
    widthMm: 40,
    heightMm: 30,
    recommendedKind: 'product',
    description: 'Tem mã hàng phổ biến nhất',
  },
  {
    id: '50x30',
    label: '50 × 30 mm',
    widthMm: 50,
    heightMm: 30,
    recommendedKind: 'product',
    description: 'Tem mã hàng ngang rõ nét',
  },
  {
    id: '58x40',
    label: '58 × 40 mm',
    widthMm: 58,
    heightMm: 40,
    recommendedKind: 'product',
    description: 'Tem mã hàng lớn / Mã QR',
  },
  {
    id: '60x40',
    label: '60 × 40 mm',
    widthMm: 60,
    heightMm: 40,
    recommendedKind: 'shelf',
    description: 'Tem giá kệ hàng cỡ vừa',
  },
  {
    id: '70x30',
    label: '70 × 30 mm',
    widthMm: 70,
    heightMm: 30,
    recommendedKind: 'shelf',
    description: 'Tem kẹp viền kệ ngang',
  },
  {
    id: '80x35',
    label: '80 × 35 mm',
    widthMm: 80,
    heightMm: 35,
    recommendedKind: 'shelf',
    description: 'Tem giá kệ siêu thị chuẩn',
  },
  {
    id: '100x40',
    label: '100 × 40 mm',
    widthMm: 100,
    heightMm: 40,
    recommendedKind: 'shelf',
    description: 'Tem giá kệ lớn (kèm giá thùng/sỉ)',
  },
  {
    id: 'custom',
    label: 'Tuỳ chỉnh (mm)',
    widthMm: 50,
    heightMm: 30,
    recommendedKind: 'shelf',
    description: 'Nhập chiều rộng × chiều cao theo khổ giấy thực tế',
  },
];

export function clampLabelDimensionMm(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function resolveLabelDimensionsMm(
  size: LabelPaperSize,
  customWidthMm?: number,
  customHeightMm?: number
): { widthMm: number; heightMm: number; label: string } {
  if (size === 'custom') {
    const widthMm = clampLabelDimensionMm(customWidthMm, 25, 180, 50);
    const heightMm = clampLabelDimensionMm(customHeightMm, 15, 120, 30);
    return {
      widthMm,
      heightMm,
      label: `${widthMm} × ${heightMm} mm (Tuỳ chỉnh)`,
    };
  }

  const preset = LABEL_SIZE_PRESETS.find((p) => p.id === size) ?? LABEL_SIZE_PRESETS[1];
  return {
    widthMm: preset.widthMm,
    heightMm: preset.heightMm,
    label: preset.label,
  };
}

export interface A4LabelGridLayout {
  cols: number;
  rows: number;
  perPage: number;
  cardWidthMm: number;
  cardHeightMm: number;
  marginXMm: number;
  marginYMm: number;
  gapXMm: number;
  gapYMm: number;
}

/**
 * Calculates how many labels of exact size (widthMm × heightMm) fit cleanly on an A4 sheet (210 × 297 mm),
 * preserving exact physical print dimensions when cut out for shelves or product stickers.
 */
export function computeA4LabelGrid(widthMm: number, heightMm: number): A4LabelGridLayout {
  const pageW = 210;
  const pageH = 297;
  const minMarginX = 8;
  const headerAreaMm = 18;
  const bottomMarginMm = 10;
  const gapXMm = 3;
  const gapYMm = 3.5;

  const usableW = pageW - minMarginX * 2;
  const usableH = pageH - headerAreaMm - bottomMarginMm;

  const safeW = Math.min(usableW, Math.max(25, widthMm));
  const safeH = Math.min(usableH, Math.max(15, heightMm));

  const cols = Math.max(1, Math.floor((usableW + gapXMm) / (safeW + gapXMm)));
  const rows = Math.max(1, Math.floor((usableH + gapYMm) / (safeH + gapYMm)));
  const totalCardsW = cols * safeW + (cols - 1) * gapXMm;
  const marginXMm = Math.max(minMarginX, (pageW - totalCardsW) / 2);

  return {
    cols,
    rows,
    perPage: cols * rows,
    cardWidthMm: safeW,
    cardHeightMm: safeH,
    marginXMm,
    marginYMm: headerAreaMm,
    gapXMm,
    gapYMm,
  };
}
