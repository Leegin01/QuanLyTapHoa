// Deterministic 1D Barcode encoder (EAN-13 for valid 12/13-digit numeric SKUs, Code128B fallback for all SKUs)

const EAN_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];

const EAN_G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
];

const EAN_R = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
];

const EAN_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

function computeEan13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(first12[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
}

function encodeEan13(digits: string): string | null {
  let code13 = digits;
  if (digits.length === 12) {
    code13 = digits + String(computeEan13CheckDigit(digits));
  } else if (digits.length === 13) {
    const expected = computeEan13CheckDigit(digits.slice(0, 12));
    if (Number(digits[12]) !== expected) {
      return null;
    }
  } else {
    return null;
  }

  const first = Number(code13[0]);
  const pattern = EAN_PARITY[first];
  let bits = '101'; // Left guard
  for (let i = 1; i <= 6; i += 1) {
    const d = Number(code13[i]);
    bits += pattern[i - 1] === 'L' ? EAN_L[d] : EAN_G[d];
  }
  bits += '01010'; // Center guard
  for (let i = 7; i <= 12; i += 1) {
    const d = Number(code13[i]);
    bits += EAN_R[d];
  }
  bits += '101'; // Right guard
  return bits;
}

// Standard Code 128 patterns (indices 0..106)
const CODE128_PATTERNS = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
  '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
  '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
  '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
  '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
  '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
  '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
  '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
  '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
  '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
  '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
  '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
  '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
  '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
  '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
  '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
  '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
  '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
  '11010011100', '1100011101011',
];

function sanitizeAsciiCode128B(value: string): string {
  const clean = value
    .trim()
    .split('')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  return clean || '000000';
}

function encodeCode128B(value: string): string {
  const text = sanitizeAsciiCode128B(value);
  const startCodeB = 104;
  const stopCode = 106;

  let checksum = startCodeB;
  let bits = CODE128_PATTERNS[startCodeB];

  for (let i = 0; i < text.length; i += 1) {
    const val = text.charCodeAt(i) - 32;
    checksum += val * (i + 1);
    bits += CODE128_PATTERNS[val];
  }

  const checkIdx = checksum % 103;
  bits += CODE128_PATTERNS[checkIdx];
  bits += CODE128_PATTERNS[stopCode];
  return bits;
}

export interface EncodedBarcode {
  format: 'EAN-13' | 'Code128';
  modules: string;
  text: string;
}

export function encodeBarcode(rawValue: string): EncodedBarcode {
  const clean = rawValue.trim() || '000000';
  if (/^\d{12,13}$/.test(clean)) {
    const eanBits = encodeEan13(clean);
    if (eanBits) {
      const normalized =
        clean.length === 12 ? clean + String(computeEan13CheckDigit(clean)) : clean;
      return { format: 'EAN-13', modules: eanBits, text: normalized };
    }
  }
  const text = sanitizeAsciiCode128B(clean);
  return {
    format: 'Code128',
    modules: encodeCode128B(text),
    text,
  };
}

export function normalizeScannedCode(rawValue: string): string {
  // Strip STX/ETX/control chars and common AIM symbology prefixes (]C1, ]E0, ]E4, ]Q1, ]d2, ]I1)
  return rawValue
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/^\](?:C1|E0|E4|Q1|d2|I1)/i, '')
    .trim();
}

export function doesSkuMatchScan(sku: string, rawScan: string): boolean {
  const a = normalizeScannedCode(sku).toLowerCase();
  const b = normalizeScannedCode(rawScan).toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;

  // Match 12-digit stored SKU against scanned 13-digit EAN-13 (with computed check digit) or vice versa
  if (/^\d{12,13}$/.test(a) && /^\d{12,13}$/.test(b)) {
    const encA = encodeBarcode(a);
    const encB = encodeBarcode(b);
    if (encA.format === 'EAN-13' && encB.format === 'EAN-13' && encA.text === encB.text) {
      return true;
    }
    if (encA.format === 'EAN-13' && encA.text === b) return true;
    if (encB.format === 'EAN-13' && encB.text === a) return true;
    // Match UPC-A (12 digits) vs EAN-13 (0 + 12 digits)
    if (a.replace(/^0+/, '') === b.replace(/^0+/, '')) return true;
  }
  return false;
}

export interface ScannedProductMatch<T> {
  product: T;
  unitMode: 'unit' | 'pack';
}

export function findProductMatchByScannedCode<
  T extends {
    sku: string;
    packSku?: string;
    packUnit?: string;
    packSize?: number;
  },
>(products: T[], rawScan: string): ScannedProductMatch<T> | undefined {
  const normalized = normalizeScannedCode(rawScan);
  const clean = normalized.toLowerCase();
  if (!clean) return undefined;

  const hasPack = (p: T) =>
    Boolean(p.packUnit) && typeof p.packSize === 'number' && p.packSize > 1;

  const exactPack = products.find(
    (p) => p.packSku && normalizeScannedCode(p.packSku).toLowerCase() === clean
  );
  if (exactPack) {
    return { product: exactPack, unitMode: hasPack(exactPack) ? 'pack' : 'unit' };
  }

  const exactUnit = products.find(
    (p) => normalizeScannedCode(p.sku).toLowerCase() === clean
  );
  if (exactUnit) {
    return { product: exactUnit, unitMode: 'unit' };
  }

  const fuzzyPack = products.find(
    (p) => p.packSku && doesSkuMatchScan(p.packSku, normalized)
  );
  if (fuzzyPack) {
    return { product: fuzzyPack, unitMode: hasPack(fuzzyPack) ? 'pack' : 'unit' };
  }

  const fuzzyUnit = products.find((p) => doesSkuMatchScan(p.sku, normalized));
  if (fuzzyUnit) {
    return { product: fuzzyUnit, unitMode: 'unit' };
  }

  return undefined;
}

export function findProductByScannedCode<T extends { sku: string; packSku?: string }>(
  products: T[],
  rawScan: string
): T | undefined {
  return findProductMatchByScannedCode(products, rawScan)?.product;
}

export function isMissingOrInternalSku(sku: string | undefined | null): boolean {
  const clean = (sku ?? '').trim();
  if (!clean) return true;
  // Auto-generated internal IDs from product sanitization (e.g. p-171..., custom-...) are not real barcodes
  if (/^(p|custom)-[\w-]+$/i.test(clean)) return true;
  return false;
}

export function generateRandomEan13Sku(existingCodes?: Iterable<string>): string {
  const taken = new Set<string>();
  if (existingCodes) {
    for (const c of existingCodes) {
      if (c) taken.add(c.trim().toLowerCase());
    }
  }
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const body = String(Math.floor(100000000 + Math.random() * 900000000));
    const first12 = `893${body}`;
    const ean13 = `${first12}${computeEan13CheckDigit(first12)}`;
    if (!taken.has(ean13.toLowerCase())) {
      return ean13;
    }
  }
  const fallback12 = `893${String(Date.now()).slice(-9).padStart(9, '0')}`;
  return `${fallback12}${computeEan13CheckDigit(fallback12)}`;
}

export function drawBarcodeOnCanvas(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  width: number,
  height: number
) {
  const encoded = encodeBarcode(value);
  const quietModules = 6;
  const totalModules = encoded.modules.length + quietModules * 2;
  const modW = width / totalModules;

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, width, height);

  ctx.fillStyle = '#0f172a';
  let runStart = -1;
  for (let i = 0; i <= encoded.modules.length; i += 1) {
    const isBar = i < encoded.modules.length && encoded.modules[i] === '1';
    if (isBar && runStart === -1) {
      runStart = i;
    } else if (!isBar && runStart !== -1) {
      const bx = x + (quietModules + runStart) * modW;
      const bw = Math.max(0.8, (i - runStart) * modW);
      ctx.fillRect(bx, y + 2, bw, Math.max(8, height - 4));
      runStart = -1;
    }
  }
  ctx.restore();
}
