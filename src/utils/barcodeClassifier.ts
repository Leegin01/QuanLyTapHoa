import { extractCandidateCodesFromScan, normalizeScannedCode } from './barcode';

export interface OnlineBarcodeLookupResult {
  ok?: boolean;
  found: boolean;
  code: string;
  name?: string;
  brand?: string;
  quantity?: string;
  categoriesTags?: string[];
  source?: string;
}

export interface ScannedProductClassification {
  sku: string;
  recognized: boolean;
  confidence: 'high' | 'medium' | 'none';
  sourceLabel: string;
  name: string;
  category: string;
  unit: string;
  costPrice?: number;
  sellPrice?: number;
  expiryDate?: string;
  warningMessage?: string;
}

interface StructuredQrMetadata {
  sku?: string;
  name?: string;
  category?: string;
  unit?: string;
  sellPrice?: number;
  costPrice?: number;
  expiryDate?: string;
  sourceLabel?: string;
}

function normalizeGs1Date(yyMmDd: string): string | undefined {
  if (!/^\d{6}$/.test(yyMmDd)) return undefined;
  const yy = Number(yyMmDd.slice(0, 2));
  const mm = Number(yyMmDd.slice(2, 4));
  let dd = Number(yyMmDd.slice(4, 6));
  if (mm < 1 || mm > 12) return undefined;
  // GS1 AI (17) allows DD = 00 meaning end of month
  if (dd === 0) dd = 28;
  if (dd < 1 || dd > 31) return undefined;
  const year = 2000 + yy;
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function parsePositiveNum(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const digits = raw.replace(/[^\d]/g, '');
    if (!digits) return undefined;
    const val = Number(digits);
    return Number.isFinite(val) && val > 0 ? Math.round(val) : undefined;
  }
  return undefined;
}

export function parseStructuredQrMetadata(rawScan: string): StructuredQrMetadata | null {
  const base = normalizeScannedCode(rawScan);
  if (!base) return null;

  const result: StructuredQrMetadata = {};

  // 1. GS1 AI (17) expiry date (YYMMDD)
  const gs1ExpMatch =
    base.match(/\(17\)\s*(\d{6})/) ||
    (/^01\d{14}17\d{6}/.test(base.replace(/\s+/g, ''))
      ? [base, base.replace(/\s+/g, '').slice(18, 24)]
      : null);
  if (gs1ExpMatch?.[1]) {
    const exp = normalizeGs1Date(gs1ExpMatch[1]);
    if (exp) result.expiryDate = exp;
  }

  // 2. JSON QR
  if (
    (base.startsWith('{') && base.endsWith('}')) ||
    (base.startsWith('"{') && base.endsWith('}"'))
  ) {
    try {
      const normalizedJson = base.startsWith('"{')
        ? JSON.parse(base)
        : base.includes("'") && !base.includes('"')
          ? base.replace(/'/g, '"')
          : base;
      const obj =
        typeof normalizedJson === 'string'
          ? (JSON.parse(normalizedJson) as Record<string, unknown>)
          : (normalizedJson as Record<string, unknown>);
      if (obj && typeof obj === 'object') {
        const skuVal = obj.sku ?? obj.barcode ?? obj.code ?? obj.gtin ?? obj.ean;
        const nameVal = obj.name ?? obj.productName ?? obj.ten ?? obj.title;
        const catVal = obj.category ?? obj.cat ?? obj.danhMuc ?? obj.loai ?? obj.type;
        const unitVal = obj.unit ?? obj.dvt ?? obj.uom;
        const sellVal = obj.sellPrice ?? obj.price ?? obj.gia;
        const costVal = obj.costPrice ?? obj.cost ?? obj.giaNhap;
        const expVal = obj.expiryDate ?? obj.hsd ?? obj.exp;

        if (typeof skuVal === 'string' || typeof skuVal === 'number') {
          result.sku = String(skuVal).trim();
        }
        if (typeof nameVal === 'string' && nameVal.trim()) result.name = nameVal.trim();
        if (typeof catVal === 'string' && catVal.trim()) result.category = catVal.trim();
        if (typeof unitVal === 'string' && unitVal.trim()) result.unit = unitVal.trim();
        result.sellPrice = parsePositiveNum(sellVal);
        result.costPrice = parsePositiveNum(costVal);
        if (typeof expVal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expVal.trim())) {
          result.expiryDate = expVal.trim();
        }
        result.sourceLabel = 'Mã QR dữ liệu sản phẩm (JSON)';
        return result;
      }
    } catch {
      // Fall through to key-value / pipe parsers
    }
  }

  // 3. URL QR with embedded product query params
  if (/^https?:\/\//i.test(base) || /^www\./i.test(base)) {
    try {
      const url = new URL(/^www\./i.test(base) ? `https://${base}` : base);
      const skuParam =
        url.searchParams.get('sku') ||
        url.searchParams.get('barcode') ||
        url.searchParams.get('code') ||
        url.searchParams.get('gtin') ||
        url.searchParams.get('ean');
      const nameParam =
        url.searchParams.get('name') ||
        url.searchParams.get('title') ||
        url.searchParams.get('ten');
      const catParam =
        url.searchParams.get('category') ||
        url.searchParams.get('cat') ||
        url.searchParams.get('loai');
      const unitParam = url.searchParams.get('unit') || url.searchParams.get('dvt');
      const priceParam = url.searchParams.get('price') || url.searchParams.get('sellPrice');

      if (skuParam) result.sku = skuParam.trim();
      if (nameParam) result.name = nameParam.trim();
      if (catParam) result.category = catParam.trim();
      if (unitParam) result.unit = unitParam.trim();
      if (priceParam) result.sellPrice = parsePositiveNum(priceParam);
      if (result.name || result.category || result.sellPrice) {
        result.sourceLabel = 'Mã QR đường dẫn (URL)';
        return result;
      }
    } catch {
      // Ignore malformed URL
    }
  }

  // 4. Pipe-delimited QR: SKU|Name|Category|Unit|SellPrice|CostPrice
  if (base.includes('|')) {
    const parts = base.split('|').map((s) => s.trim());
    if (parts.length >= 2 && parts[0]) {
      result.sku = parts[0];
      if (parts[1]) result.name = parts[1];
      if (parts[2]) result.category = parts[2];
      if (parts[3]) result.unit = parts[3];
      if (parts[4]) result.sellPrice = parsePositiveNum(parts[4]);
      if (parts[5]) result.costPrice = parsePositiveNum(parts[5]);
      result.sourceLabel = 'Mã QR định dạng ngăn cách (|)';
      return result;
    }
  }

  // 5. Key-value multi-field QR text: "SKU: 893...; NAME: Coca; CAT: Đồ uống; PRICE: 10000"
  const kvPairs = base.match(
    /\b(?:sku|barcode|code|ma|name|ten|cat|category|loai|danhmuc|unit|dvt|price|gia)\s*[:=]\s*[^;|,\n]+/gi
  );
  if (kvPairs && kvPairs.length >= 2) {
    for (const pair of kvPairs) {
      const sepIdx = pair.search(/[:=]/);
      if (sepIdx <= 0) continue;
      const key = pair.slice(0, sepIdx).trim().toLowerCase();
      const val = pair.slice(sepIdx + 1).trim();
      if (!val) continue;
      if (['sku', 'barcode', 'code', 'ma'].includes(key)) result.sku = val;
      else if (['name', 'ten'].includes(key)) result.name = val;
      else if (['cat', 'category', 'loai', 'danhmuc'].includes(key)) result.category = val;
      else if (['unit', 'dvt'].includes(key)) result.unit = val;
      else if (['price', 'gia'].includes(key)) result.sellPrice = parsePositiveNum(val);
    }
    if (result.name || result.category || result.sku) {
      result.sourceLabel = 'Mã QR văn bản (Key:Value)';
      return result;
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}

const KEYWORD_CATEGORY_RULES: Array<{
  pattern: RegExp;
  category: string;
  defaultUnit: string;
}> = [
  {
    pattern:
      /(nước\s*ngọt|nước\s*suối|nước\s*khoáng|trà\s*xanh|trà\s*sữa|cà\s*phê|cafe|coffee|sữa\s*tươi|sữa\s*đặc|sữa\s*bột|sữa\s*chua\s*uống|bia\b|beer|rượu|nước\s*tăng\s*lực|sting|red\s*bull|coca|pepsi|7up|sprite|fanta|nutriboost|revive|aquafina|lavie|dasani|vinamilk|th\s*true|beverages?|drinks?|sodas?|juices?|waters?|milks?|dairy-drinks)/i,
    category: 'Đồ uống',
    defaultUnit: 'Lon',
  },
  {
    pattern:
      /(nước\s*mắm|nước\s*tương|xì\s*dầu|dầu\s*ăn|hạt\s*nêm|bột\s*ngọt|mì\s*chính|gia\s*vị|tương\s*ớt|tương\s*cà|muối|đường|tiêu|sa\s*tế|giấm|dầu\s*hào|knorr|maggi|nam\s*ngư|chinsu|cholimex|ajinomoto|condiments?|sauces?|spices?|seasonings?|cooking-oils?)/i,
    category: 'Gia vị',
    defaultUnit: 'Chai',
  },
  {
    pattern:
      /(bánh\b|kẹo\b|snack|bim\s*bim|khoai\s*tây|chocolate|sô\s*cô\s*la|chocopie|oreo|cosy|kinh\s*đô|bibica|oishi|poca|lay's|biscuits?|cookies?|candies|snacks?|sweets?|confectioneries?)/i,
    category: 'Bánh kẹo',
    defaultUnit: 'Gói',
  },
  {
    pattern:
      /(mì\s*tôm|mì\s*ăn\s*liền|phở\s*gói|bún\s*khô|miến|cháo\s*gói|gạo|đậu|nếp|ngũ\s*cốc|đồ\s*hộp|cá\s*hộp|hảo\s*hảo|omachi|kokomi|acecook|vifon|noodles?|pasta|rice|cereals?|canned-foods?|instant)/i,
    category: 'Thực phẩm khô',
    defaultUnit: 'Gói',
  },
  {
    pattern:
      /(dầu\s*gội|sữa\s*tắm|bột\s*giặt|nước\s*giặt|nước\s*xả|nước\s*rửa\s*chén|nước\s*lau\s*sàn|kem\s*đánh\s*răng|bàn\s*chải|xà\s*phòng|khăn\s*giấy|giấy\s*vệ\s*sinh|tã\s*giấy|băng\s*vệ\s*sinh|sunlight|omo|comfort|clear|sunsilk|lifebuoy|ps\b|colgate|close-up|detergents?|shampoos?|soaps?|cosmetics?|hygiene)/i,
    category: 'Hoá mỹ phẩm',
    defaultUnit: 'Chai',
  },
  {
    pattern: /(sách|truyện|vở|tập\s*học|bút\s*bi|văn\s*phòng\s*phẩm|isbn)/i,
    category: 'Sách & Văn phòng phẩm',
    defaultUnit: 'Cuốn',
  },
];

function inferUnitFromText(text: string, fallbackUnit: string): string {
  const lower = text.toLowerCase();
  if (/(lon\b|can\b)/.test(lower)) return 'Lon';
  if (/(chai\b|lít\b|\d+\s*ml\b|\d+\s*l\b)/.test(lower)) return 'Chai';
  if (/(thùng\b|case\b)/.test(lower)) return 'Thùng';
  if (/(lốc\b|pack\b)/.test(lower)) return 'Lốc';
  if (/(hộp\b|box\b)/.test(lower)) return 'Hộp';
  if (/(gói\b|túi\b|bịch\b|\d+\s*g\b)/.test(lower)) return 'Gói';
  return fallbackUnit;
}

export function classifyFromTextKeywords(
  text: string,
  extraTags: string[] = []
): { category: string; unit: string } | null {
  const combined = [text, ...extraTags].filter(Boolean).join(' ');
  if (!combined.trim()) return null;

  for (const rule of KEYWORD_CATEGORY_RULES) {
    if (rule.pattern.test(combined)) {
      return {
        category: rule.category,
        unit: inferUnitFromText(combined, rule.defaultUnit),
      };
    }
  }
  return null;
}

interface PrefixRule {
  prefix: string;
  category: string;
  unit: string;
  sourceLabel: string;
}

const KNOWN_PREFIX_CATALOG: PrefixRule[] = [
  { prefix: '8934563', category: 'Đồ uống', unit: 'Hộp', sourceLabel: 'Nhãn Vinamilk (GS1 VN)' },
  { prefix: '8935217', category: 'Đồ uống', unit: 'Hộp', sourceLabel: 'Nhãn TH True Milk (GS1 VN)' },
  { prefix: '8934588', category: 'Đồ uống', unit: 'Lon', sourceLabel: 'Nhãn Coca-Cola VN (GS1 VN)' },
  { prefix: '8935049', category: 'Đồ uống', unit: 'Chai', sourceLabel: 'Nhãn Suntory PepsiCo VN (GS1 VN)' },
  { prefix: '8934775', category: 'Đồ uống', unit: 'Lon', sourceLabel: 'Nhãn Sabeco (GS1 VN)' },
  { prefix: '8934597', category: 'Đồ uống', unit: 'Lon', sourceLabel: 'Nhãn Habeco (GS1 VN)' },
  { prefix: '8934822', category: 'Đồ uống', unit: 'Hộp', sourceLabel: 'Nhãn Cà phê Trung Nguyên (GS1 VN)' },
  { prefix: '8934673', category: 'Thực phẩm khô', unit: 'Gói', sourceLabel: 'Nhãn Acecook VN (GS1 VN)' },
  { prefix: '8934605', category: 'Thực phẩm khô', unit: 'Gói', sourceLabel: 'Nhãn Vifon (GS1 VN)' },
  { prefix: '8934804', category: 'Gia vị', unit: 'Chai', sourceLabel: 'Nhãn Masan Consumer (GS1 VN)' },
  { prefix: '8935001', category: 'Gia vị', unit: 'Chai', sourceLabel: 'Nhãn Cholimex Food (GS1 VN)' },
  { prefix: '8934683', category: 'Bánh kẹo', unit: 'Gói', sourceLabel: 'Nhãn Kinh Đô (GS1 VN)' },
  { prefix: '8934743', category: 'Bánh kẹo', unit: 'Gói', sourceLabel: 'Nhãn Bibica (GS1 VN)' },
  { prefix: '8934868', category: 'Hoá mỹ phẩm', unit: 'Chai', sourceLabel: 'Nhãn Unilever VN (GS1 VN)' },
  { prefix: '4902430', category: 'Hoá mỹ phẩm', unit: 'Chai', sourceLabel: 'Nhãn P&G (GS1)' },
];

export function analyzeScannedProductCode(
  rawScan: string,
  onlineLookup?: OnlineBarcodeLookupResult | null
): ScannedProductClassification {
  const candidates = extractCandidateCodesFromScan(rawScan);
  const primarySku =
    candidates.find((c) => !c.startsWith('{') && !/^https?:\/\//i.test(c) && !c.includes('|')) ??
    candidates[0] ??
    normalizeScannedCode(rawScan);

  // 1. Check structured QR payloads (JSON / URL / Pipe / Key-Value / GS1 AI)
  const structured = parseStructuredQrMetadata(rawScan);
  const effectiveSku = structured?.sku || primarySku;

  if (structured && (structured.category || structured.name)) {
    const inferred = classifyFromTextKeywords(
      [structured.name, structured.category].filter(Boolean).join(' ')
    );
    const resolvedCategory = structured.category || inferred?.category || '';
    const resolvedUnit = structured.unit || inferred?.unit || 'Cái';
    const recognized = Boolean(resolvedCategory);

    return {
      sku: effectiveSku,
      recognized,
      confidence: recognized ? 'high' : 'none',
      sourceLabel: structured.sourceLabel || 'Dữ liệu nhúng trong mã QR',
      name: structured.name || '',
      category: resolvedCategory,
      unit: resolvedUnit,
      costPrice: structured.costPrice,
      sellPrice: structured.sellPrice,
      expiryDate: structured.expiryDate,
      warningMessage: recognized
        ? undefined
        : 'Mã QR chưa kèm danh mục hàng hoá — vui lòng nhập tay Danh mục trước khi lưu.',
    };
  }

  // 2. Check online OpenFoodFacts lookup result if provided
  if (onlineLookup?.found && (onlineLookup.name || (onlineLookup.categoriesTags && onlineLookup.categoriesTags.length > 0))) {
    const textHint = [onlineLookup.name, onlineLookup.brand, onlineLookup.quantity]
      .filter(Boolean)
      .join(' ');
    const inferred = classifyFromTextKeywords(
      textHint,
      onlineLookup.categoriesTags ?? []
    );
    const prefixMatch = KNOWN_PREFIX_CATALOG.find((r) => effectiveSku.startsWith(r.prefix));

    const category = inferred?.category || prefixMatch?.category || 'Thực phẩm khô';
    const unit = inferred?.unit || prefixMatch?.unit || inferUnitFromText(textHint, 'Cái');
    const cleanName = [
      onlineLookup.name?.trim(),
      onlineLookup.brand &&
      onlineLookup.name &&
      !onlineLookup.name.toLowerCase().includes(onlineLookup.brand.toLowerCase())
        ? `(${onlineLookup.brand})`
        : '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    return {
      sku: effectiveSku,
      recognized: true,
      confidence: inferred ? 'high' : 'medium',
      sourceLabel: 'CSDL mã vạch quốc tế OpenFoodFacts',
      name: cleanName || onlineLookup.name || '',
      category,
      unit,
      expiryDate: structured?.expiryDate,
    };
  }

  // 3. Check local Vietnamese GS1 manufacturer prefix catalog
  const digitsOnly = effectiveSku.replace(/\D/g, '');
  const eanDigits =
    digitsOnly.length === 14 && digitsOnly.startsWith('0')
      ? digitsOnly.slice(1)
      : digitsOnly;

  const matchedPrefix = KNOWN_PREFIX_CATALOG.find((rule) =>
    eanDigits.startsWith(rule.prefix)
  );
  if (matchedPrefix) {
    return {
      sku: effectiveSku,
      recognized: true,
      confidence: 'medium',
      sourceLabel: matchedPrefix.sourceLabel,
      name: '',
      category: matchedPrefix.category,
      unit: matchedPrefix.unit,
      expiryDate: structured?.expiryDate,
    };
  }

  // 4. ISBN Book prefix (978 / 979)
  if ((eanDigits.startsWith('978') || eanDigits.startsWith('979')) && eanDigits.length === 13) {
    return {
      sku: effectiveSku,
      recognized: true,
      confidence: 'high',
      sourceLabel: 'Mã sách chuẩn quốc tế ISBN',
      name: '',
      category: 'Sách & Văn phòng phẩm',
      unit: 'Cuốn',
      expiryDate: structured?.expiryDate,
    };
  }

  // 5. Fallback keyword check on raw scan text itself (if readable non-numeric text)
  if (!/^\d+$/.test(effectiveSku)) {
    const keywordMatch = classifyFromTextKeywords(rawScan);
    if (keywordMatch) {
      return {
        sku: effectiveSku,
        recognized: true,
        confidence: 'medium',
        sourceLabel: 'Phân loại theo từ khoá trên mã QR',
        name: '',
        category: keywordMatch.category,
        unit: keywordMatch.unit,
        expiryDate: structured?.expiryDate,
      };
    }
  }

  // 6. Unrecognized initially -> MUST prompt user for manual Tên sản phẩm & Danh mục
  return {
    sku: effectiveSku,
    recognized: false,
    confidence: 'none',
    sourceLabel: 'Chưa nhận diện được phân loại ban đầu',
    name: '',
    category: '',
    unit: '',
    expiryDate: structured?.expiryDate,
    warningMessage:
      'Chưa nhận diện được loại hàng hoá từ mã này — vui lòng nhập tay Tên sản phẩm và Danh mục bên dưới.',
  };
}
