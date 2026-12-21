import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Loader2,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  Product,
  StockAdjustmentReason,
  StockAdjustmentRecord,
  StockInRecord,
  StoreSettings,
  mergeProductCategories,
} from '../types/store';
import {
  OnlineBarcodeLookupResult,
  ScannedProductClassification,
  analyzeScannedProductCode,
} from '../utils/barcodeClassifier';
import {
  findProductMatchByScannedCode,
  generateRandomEan13Sku,
  isMissingOrInternalSku,
  normalizeScannedCode,
} from '../utils/barcode';
import {
  computeInventoryValuation,
  computeProductMarginPct,
} from '../utils/analytics';
import { computeReorderPlan } from '../utils/storeOperations';
import {
  downloadCsv,
  formatCsvCodeCell,
  formatDateTime,
  formatVND,
  getExpiryStatus,
  getStockStatus,
} from '../utils/format';
import {
  LABEL_SIZE_PRESETS,
  LabelPaperSize,
  TagPrintKind,
  resolveLabelDimensionsMm,
} from '../utils/labelConfig';
import { PriceTagCodeType } from '../utils/pdfPrinter';
import { createScannerBurstTracker } from '../utils/scannerBurst';
import { BarcodeSvg } from './BarcodeSvg';
import { QrCodeSvg } from './QrCodeSvg';

export interface PrintTagsConfigOptions {
  tagKind: TagPrintKind;
  labelSize: LabelPaperSize;
  customWidthMm?: number;
  customHeightMm?: number;
}

interface InventoryViewProps {
  products: Product[];
  stockIns: StockInRecord[];
  stockAdjustments: StockAdjustmentRecord[];
  settings: StoreSettings;
  onAddProduct: (data: Omit<Product, 'id'>) => void;
  onUpdateProduct: (id: string, patch: Partial<Omit<Product, 'id'>>) => void;
  onRestockProduct: (params: {
    id: string;
    addedQuantity: number;
    unitCost: number;
    supplier: string;
    note: string;
    expiryDate?: string;
  }) => void;
  onAdjustStock: (params: {
    id: string;
    newStock: number;
    reason: StockAdjustmentReason;
    note: string;
  }) => void;
  onDeleteProduct: (id: string) => void;
  onPrintTags: (
    products: Product[],
    codeType: PriceTagCodeType,
    options?: PrintTagsConfigOptions
  ) =>
    | Promise<{ mode: 'tspl' | 'escpos' | 'pdf' | 'browser'; filename?: string }>
    | { mode: 'tspl' | 'escpos' | 'pdf' | 'browser'; filename?: string };
  onSaveTagsPdf: (
    products: Product[],
    codeType: PriceTagCodeType,
    options?: PrintTagsConfigOptions
  ) => string;
  labelKind?: TagPrintKind;
  labelSize?: LabelPaperSize;
  labelCustomWidthMm?: number;
  labelCustomHeightMm?: number;
  onUpdateLabelConfig?: (patch: {
    labelKind?: TagPrintKind;
    labelSize?: LabelPaperSize;
    labelCustomWidthMm?: number;
    labelCustomHeightMm?: number;
  }) => void;
  scannedBarcode?: { code: string; seq: number } | null;
  onOpenCameraScanner?: () => void;
  hideCameraScanner?: boolean;
  hidAutoBurstFlush?: boolean;
  onNotifyPhysicalScanner?: (code: string) => void;
  initialAlertFilter?: 'all' | 'outOfStock' | 'lowStock' | 'expiring';
  initialAlertFilterSeq?: number;
}

interface ProductFormState {
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPrice: string;
  sellPrice: string;
  stock: string;
  minStock: string;
  expiryDate: string;
  packUnit: string;
  packSize: string;
  packPrice: string;
  packSku: string;
  wholesaleMinQty: string;
  wholesalePrice: string;
}

const EMPTY_FORM: ProductFormState = {
  sku: '',
  name: '',
  category: 'Đồ uống',
  unit: 'Lon',
  costPrice: '',
  sellPrice: '',
  stock: '20',
  minStock: '10',
  expiryDate: '',
  packUnit: '',
  packSize: '',
  packPrice: '',
  packSku: '',
  wholesaleMinQty: '',
  wholesalePrice: '',
};

const ADJUSTMENT_REASON_LABELS: Record<StockAdjustmentReason, string> = {
  recount: 'Kiểm đếm thực tế',
  damaged: 'Hư hỏng / Đổ vỡ',
  expired: 'Hết hạn sử dụng',
  internal: 'Gia đình sử dụng',
};

export function InventoryView({
  products,
  stockIns,
  stockAdjustments,
  settings,
  onAddProduct,
  onUpdateProduct,
  onRestockProduct,
  onAdjustStock,
  onDeleteProduct,
  onPrintTags,
  onSaveTagsPdf,
  labelKind = 'product',
  labelSize = '40x30',
  labelCustomWidthMm = 60,
  labelCustomHeightMm = 35,
  onUpdateLabelConfig,
  scannedBarcode,
  onOpenCameraScanner,
  hideCameraScanner = false,
  hidAutoBurstFlush = true,
  onNotifyPhysicalScanner,
  initialAlertFilter = 'all',
  initialAlertFilterSeq = 0,
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<'products' | 'history' | 'adjustments'>('products');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [alertFilter, setAlertFilter] = useState<'all' | 'outOfStock' | 'lowStock' | 'expiring'>(
    initialAlertFilter
  );
  const [sortBy, setSortBy] = useState<
    'default' | 'stock_asc' | 'price_desc' | 'price_asc' | 'expiry_asc' | 'name_asc'
  >('default');

  useEffect(() => {
    if (initialAlertFilterSeq > 0) {
      setActiveTab('products');
      setAlertFilter(initialAlertFilter);
    }
  }, [initialAlertFilter, initialAlertFilterSeq]);

  const availableCategories = useMemo(() => mergeProductCategories(products), [products]);

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [scanClassification, setScanClassification] =
    useState<ScannedProductClassification | null>(null);
  const [lookingUpOnline, setLookingUpOnline] = useState(false);

  const [restockTarget, setRestockTarget] = useState<Product | null>(null);
  const [restockQty, setRestockQty] = useState('12');
  const [restockCost, setRestockCost] = useState('');
  const [restockSupplier, setRestockSupplier] = useState('');
  const [restockNote, setRestockNote] = useState('');
  const [restockExpiry, setRestockExpiry] = useState('');
  const [restockError, setRestockError] = useState('');

  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustNewStock, setAdjustNewStock] = useState('');
  const [adjustReason, setAdjustReason] = useState<StockAdjustmentReason>('recount');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustError, setAdjustError] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [tagCodeType, setTagCodeType] = useState<PriceTagCodeType>('barcode');
  const [localTagKind, setLocalTagKind] = useState<TagPrintKind>(labelKind);
  const [localLabelSize, setLocalLabelSize] = useState<LabelPaperSize>(labelSize);
  const [localCustomWidthMm, setLocalCustomWidthMm] = useState<number>(labelCustomWidthMm);
  const [localCustomHeightMm, setLocalCustomHeightMm] = useState<number>(labelCustomHeightMm);
  const [tagNotice, setTagNotice] = useState('');
  const [tagOverrides, setTagOverrides] = useState<
    Record<string, { sku?: string; sellPrice?: string; autoGeneratedSku?: boolean }>
  >({});
  const [customTags, setCustomTags] = useState<
    Array<{ id: string; name: string; unit: string; sku: string; sellPrice: string }>
  >([]);
  const [syncTagChangesToInventory, setSyncTagChangesToInventory] = useState(true);
  const [inventoryNotice, setInventoryNotice] = useState('');

  const noticeTimerRef = useRef<number | null>(null);
  const lastHandledScanSeqRef = useRef<number>(0);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const categoryInputRef = useRef<HTMLInputElement>(null);
  const dirtyFieldsRef = useRef<{ name: boolean; category: boolean; unit: boolean }>({
    name: false,
    category: false,
    unit: false,
  });
  const pendingLookupCodeRef = useRef<string>('');
  const lastAutoClassifiedInputRef = useRef<string>('');
  const searchBurstTrackerRef = useRef(
    createScannerBurstTracker({
      resetGapMs: 120,
      minFastTransitionsForAutoFlush: 3,
      minLengthForAutoFlush: 4,
      minLengthForTerminator: 3,
    })
  );
  const searchBurstTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setLocalTagKind(labelKind);
  }, [labelKind]);

  useEffect(() => {
    setLocalLabelSize(labelSize);
  }, [labelSize]);

  useEffect(() => {
    setLocalCustomWidthMm(labelCustomWidthMm);
  }, [labelCustomWidthMm]);

  useEffect(() => {
    setLocalCustomHeightMm(labelCustomHeightMm);
  }, [labelCustomHeightMm]);

  const showInventoryNotice = (msg: string, ms = 3600) => {
    setInventoryNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setInventoryNotice('');
      noticeTimerRef.current = null;
    }, ms);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (searchBurstTimerRef.current !== null) {
        window.clearTimeout(searchBurstTimerRef.current);
      }
    };
  }, []);

  const deferredSearch = useDeferredValue(search);

  const filteredProducts = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (alertFilter === 'outOfStock' && p.stock > 0) return false;
      if (alertFilter === 'lowStock' && (p.stock <= 0 || p.stock > p.minStock)) return false;
      if (alertFilter === 'expiring') {
        const exp = getExpiryStatus(p.expiryDate);
        if (exp.tone !== 'warning' && exp.tone !== 'danger') return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        Boolean(p.packSku && p.packSku.toLowerCase().includes(q))
      );
    });

    if (sortBy === 'stock_asc') {
      return [...list].sort((a, b) => a.stock - b.stock);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.sellPrice - a.sellPrice);
    }
    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.sellPrice - b.sellPrice);
    }
    if (sortBy === 'expiry_asc') {
      return [...list].sort((a, b) => {
        if (!a.expiryDate && !b.expiryDate) return 0;
        if (!a.expiryDate) return 1;
        if (!b.expiryDate) return -1;
        return new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime();
      });
    }
    if (sortBy === 'name_asc') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    return list;
  }, [products, deferredSearch, categoryFilter, alertFilter, sortBy]);

  const valuation = useMemo(() => computeInventoryValuation(products), [products]);
  const reorderPlan = useMemo(() => computeReorderPlan(products), [products]);

  const handleExportReorderCsv = () => {
    const headers = [
      'Mã SKU',
      'Tên sản phẩm',
      'ĐVT',
      'Tồn hiện tại',
      'Tồn tối thiểu',
      'Đề xuất nhập',
      'Giá nhập (đ)',
      'Ước tính vốn (đ)',
      'Mức ưu tiên',
    ];
    const rows = reorderPlan.items.map((item) => [
      formatCsvCodeCell(item.sku),
      item.name,
      item.unit,
      item.currentStock,
      item.minStock,
      item.suggestedQty,
      item.unitCost,
      item.estimatedCost,
      item.urgency === 'out' ? 'Hết hàng - Gấp' : 'Sắp hết',
    ]);
    downloadCsv(
      `de-xuat-nhap-hang-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  const summary = useMemo(
    () => ({
      totalSkus: valuation.totalSkus,
      totalUnits: valuation.totalUnits,
      inventoryValue: valuation.totalCostValue,
      retailValue: valuation.totalRetailValue,
      avgMarginPct: valuation.avgMarginPct,
      outOfStockCount: valuation.outOfStockCount,
      lowCount: valuation.lowStockCount,
      expiringCount: valuation.expiringCount + valuation.expiredCount,
    }),
    [valuation]
  );

  const collectAllSkus = (extraCodes: string[] = []): Set<string> => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.sku) set.add(p.sku.trim().toLowerCase());
      if (p.packSku) set.add(p.packSku.trim().toLowerCase());
    }
    for (const c of extraCodes) {
      if (c) set.add(c.trim().toLowerCase());
    }
    return set;
  };

  const runAutoClassification = (rawCode: string) => {
    const trimmed = rawCode.trim();
    pendingLookupCodeRef.current = '';
    lastAutoClassifiedInputRef.current = trimmed;
    setLookingUpOnline(false);

    if (!trimmed) {
      setScanClassification(null);
      return;
    }

    const localResult = analyzeScannedProductCode(trimmed);
    setScanClassification(localResult);

    setForm((prev) => {
      if (localResult.recognized) {
        return {
          ...prev,
          sku: localResult.sku || trimmed,
          category: dirtyFieldsRef.current.category
            ? prev.category
            : localResult.category || prev.category,
          unit: dirtyFieldsRef.current.unit ? prev.unit : localResult.unit || prev.unit || 'Cái',
          name: dirtyFieldsRef.current.name ? prev.name : localResult.name || prev.name,
          sellPrice: localResult.sellPrice ? String(localResult.sellPrice) : prev.sellPrice,
          costPrice: localResult.costPrice ? String(localResult.costPrice) : prev.costPrice,
          expiryDate: localResult.expiryDate || prev.expiryDate,
        };
      }
      return {
        ...prev,
        sku: localResult.sku || trimmed,
        category: dirtyFieldsRef.current.category ? prev.category : '',
        name: dirtyFieldsRef.current.name ? prev.name : '',
        unit: dirtyFieldsRef.current.unit ? prev.unit : 'Cái',
      };
    });

    if (!localResult.recognized || !localResult.name) {
      window.setTimeout(() => nameInputRef.current?.focus(), 60);
    }

    const lookupCode = localResult.sku;
    const shouldLookupOnline =
      Boolean(lookupCode) &&
      /^[A-Za-z0-9\-_.]{8,32}$/.test(lookupCode) &&
      (!localResult.recognized || !localResult.name);

    if (shouldLookupOnline) {
      pendingLookupCodeRef.current = lookupCode;
      setLookingUpOnline(true);
      void fetch(`/api/products/barcode-lookup/${encodeURIComponent(lookupCode)}`)
        .then((res) => (res.ok ? (res.json() as Promise<OnlineBarcodeLookupResult>) : null))
        .then((onlineResult) => {
          if (pendingLookupCodeRef.current !== lookupCode || !onlineResult?.found) return;
          const enriched = analyzeScannedProductCode(trimmed, onlineResult);
          setScanClassification(enriched);
          setForm((prev) => ({
            ...prev,
            name:
              !dirtyFieldsRef.current.name && enriched.name && !prev.name.trim()
                ? enriched.name
                : prev.name,
            category:
              !dirtyFieldsRef.current.category && enriched.category && !prev.category.trim()
                ? enriched.category
                : prev.category,
            unit:
              !dirtyFieldsRef.current.unit && enriched.unit
                ? enriched.unit
                : prev.unit,
          }));
        })
        .catch(() => {
          // Offline / lookup unavailable — local manual classification remains active
        })
        .finally(() => {
          if (pendingLookupCodeRef.current === lookupCode) {
            setLookingUpOnline(false);
          }
        });
    }
  };

  const openCreateModal = (prefillSku?: string) => {
    setEditingProduct(null);
    dirtyFieldsRef.current = { name: false, category: false, unit: false };
    pendingLookupCodeRef.current = '';
    lastAutoClassifiedInputRef.current = '';
    setLookingUpOnline(false);
    setFormError('');

    const trimmed = prefillSku?.trim() || '';
    if (trimmed) {
      setForm({
        ...EMPTY_FORM,
        sku: trimmed,
        name: '',
        category: '',
      });
      setIsFormOpen(true);
      runAutoClassification(trimmed);
      return;
    }

    const nextSku = generateRandomEan13Sku(collectAllSkus());
    setScanClassification(null);
    setForm({
      ...EMPTY_FORM,
      sku: nextSku,
    });
    setIsFormOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    dirtyFieldsRef.current = { name: false, category: false, unit: false };
    pendingLookupCodeRef.current = '';
    lastAutoClassifiedInputRef.current = '';
    setLookingUpOnline(false);
    setScanClassification(null);
    setForm({
      sku: product.sku,
      name: product.name,
      category: product.category,
      unit: product.unit,
      costPrice: String(product.costPrice),
      sellPrice: String(product.sellPrice),
      stock: String(product.stock),
      minStock: String(product.minStock),
      expiryDate: product.expiryDate ?? '',
      packUnit: product.packUnit ?? '',
      packSize: product.packSize ? String(product.packSize) : '',
      packPrice: product.packPrice ? String(product.packPrice) : '',
      packSku: product.packSku ?? '',
      wholesaleMinQty: product.wholesaleMinQty ? String(product.wholesaleMinQty) : '',
      wholesalePrice: product.wholesalePrice ? String(product.wholesalePrice) : '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const openRestockModal = (product: Product, isPackScan = false) => {
    setRestockTarget(product);
    setRestockQty(product.packSize ? String(product.packSize) : '12');
    setRestockCost(String(product.costPrice));
    setRestockSupplier('');
    setRestockNote(isPackScan && product.packUnit ? `Nhập theo ${product.packUnit}` : '');
    setRestockExpiry(product.expiryDate ?? '');
    setRestockError('');
  };

  const handleInventoryBarcodeScan = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;

    const match = findProductMatchByScannedCode(products, code);
    if (match) {
      setIsFormOpen(false);
      setAdjustTarget(null);
      setTagModalOpen(false);
      openRestockModal(match.product, match.unitMode === 'pack');
      showInventoryNotice(
        `Đã nhận diện mã SKU sẵn có "${match.product.sku}" của "${match.product.name}" — nhập số lượng để cộng tồn kho.`
      );
      return;
    }

    setRestockTarget(null);
    setAdjustTarget(null);
    setTagModalOpen(false);
    openCreateModal(code);
    showInventoryNotice(
      `Đã quét mã mới "${code}" — kiểm tra phân loại hoặc nhập thông tin để thêm vào kho.`
    );
  };

  useEffect(() => {
    if (!scannedBarcode || scannedBarcode.seq === lastHandledScanSeqRef.current) return;
    lastHandledScanSeqRef.current = scannedBarcode.seq;
    handleInventoryBarcodeScan(scannedBarcode.code);
  });

  const openAdjustModal = (product: Product) => {
    setAdjustTarget(product);
    setAdjustNewStock(String(product.stock));
    setAdjustReason('recount');
    setAdjustNote('');
    setAdjustError('');
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const costPrice = Number(form.costPrice);
    const sellPrice = Number(form.sellPrice);
    const stock = Number(form.stock);
    const minStock = Number(form.minStock);

    if (!form.name.trim() || !form.sku.trim() || !form.unit.trim() || !form.category.trim()) {
      setFormError(
        !form.category.trim()
          ? 'Vui lòng chọn hoặc nhập Danh mục sản phẩm trước khi lưu.'
          : 'Vui lòng nhập đầy đủ mã SKU, tên sản phẩm, danh mục và đơn vị tính.'
      );
      if (!form.category.trim()) {
        categoryInputRef.current?.focus();
      }
      return;
    }
    if (
      !Number.isFinite(costPrice) ||
      costPrice < 0 ||
      !Number.isFinite(sellPrice) ||
      sellPrice <= 0
    ) {
      setFormError('Giá nhập phải >= 0 đ và giá bán lẻ phải > 0 đ.');
      return;
    }
    if (!Number.isFinite(stock) || stock < 0 || !Number.isFinite(minStock) || minStock < 0) {
      setFormError('Số lượng tồn kho và ngưỡng sắp hết phải >= 0.');
      return;
    }

    const cleanSku = form.sku.trim();
    const cleanPackSku = form.packSku.trim();

    const duplicateSku = products.find(
      (p) =>
        p.id !== editingProduct?.id &&
        (p.sku.toLowerCase() === cleanSku.toLowerCase() ||
          (p.packSku && p.packSku.toLowerCase() === cleanSku.toLowerCase()))
    );
    if (duplicateSku) {
      setFormError(`Mã SKU "${cleanSku}" đã tồn tại cho sản phẩm ${duplicateSku.name}.`);
      return;
    }

    const packSizeNum = Math.floor(Number(form.packSize) || 0);
    const packPriceNum = Number(form.packPrice) || 0;
    if ((form.packSize.trim() || form.packPrice.trim() || cleanPackSku) && !form.packUnit.trim()) {
      setFormError('Vui lòng nhập tên Đơn vị lớn (VD: Thùng, Lốc) khi khai báo quy đổi.');
      return;
    }
    if (form.packUnit.trim() && packSizeNum < 2) {
      setFormError('Nếu khai báo đơn vị Thùng/Lốc, số lượng quy đổi phải >= 2.');
      return;
    }
    if (cleanPackSku) {
      if (cleanPackSku.toLowerCase() === cleanSku.toLowerCase()) {
        setFormError('Mã vạch thùng/lốc riêng không được trùng với mã SKU đơn vị lẻ.');
        return;
      }
      const duplicatePackSku = products.find(
        (p) =>
          p.id !== editingProduct?.id &&
          (p.sku.toLowerCase() === cleanPackSku.toLowerCase() ||
            (p.packSku && p.packSku.toLowerCase() === cleanPackSku.toLowerCase()))
      );
      if (duplicatePackSku) {
        setFormError(
          `Mã vạch thùng/lốc "${cleanPackSku}" đã được dùng cho sản phẩm ${duplicatePackSku.name}.`
        );
        return;
      }
    }
    const wholesaleMinNum = Math.floor(Number(form.wholesaleMinQty) || 0);
    const wholesalePriceNum = Number(form.wholesalePrice) || 0;
    if ((form.wholesaleMinQty.trim() || form.wholesalePrice.trim()) && (wholesaleMinNum < 2 || wholesalePriceNum <= 0)) {
      setFormError('Nếu khai báo giá bán sỉ, cần nhập số lượng từ >= 2 và đơn giá sỉ > 0 đ.');
      return;
    }

    const payload: Omit<Product, 'id'> = {
      sku: cleanSku,
      name: form.name.trim(),
      category: form.category.trim(),
      unit: form.unit.trim(),
      costPrice: Math.max(0, Math.round(costPrice)),
      sellPrice: Math.max(0, Math.round(sellPrice)),
      stock: Math.max(0, Math.floor(stock)),
      minStock: Math.max(0, Math.floor(minStock)),
      expiryDate: form.expiryDate || undefined,
      packUnit: form.packUnit.trim() && packSizeNum > 1 ? form.packUnit.trim() : undefined,
      packSize: form.packUnit.trim() && packSizeNum > 1 ? packSizeNum : undefined,
      packPrice:
        form.packUnit.trim() && packSizeNum > 1 && packPriceNum > 0
          ? Math.round(packPriceNum)
          : undefined,
      packSku:
        form.packUnit.trim() && packSizeNum > 1 && cleanPackSku ? cleanPackSku : undefined,
      wholesaleMinQty: wholesaleMinNum > 1 && wholesalePriceNum > 0 ? wholesaleMinNum : undefined,
      wholesalePrice:
        wholesaleMinNum > 1 && wholesalePriceNum > 0 ? Math.round(wholesalePriceNum) : undefined,
    };

    if (editingProduct) {
      onUpdateProduct(editingProduct.id, payload);
    } else {
      onAddProduct(payload);
    }
    setIsFormOpen(false);
  };

  const handleConfirmRestock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget) return;
    const qty = Math.floor(Number(restockQty));
    const unitCost = Number(restockCost);
    if (!Number.isFinite(qty) || qty <= 0) {
      setRestockError('Số lượng nhập kho phải là số nguyên lớn hơn 0.');
      return;
    }
    if (restockCost.trim() !== '' && (!Number.isFinite(unitCost) || unitCost < 0)) {
      setRestockError('Giá nhập kho không được nhỏ hơn 0.');
      return;
    }
    onRestockProduct({
      id: restockTarget.id,
      addedQuantity: qty,
      unitCost:
        restockCost.trim() === '' ? restockTarget.costPrice : Math.max(0, Math.round(unitCost)),
      supplier: restockSupplier,
      note: restockNote,
      expiryDate: restockExpiry || undefined,
    });
    setRestockError('');
    setRestockTarget(null);
  };

  const handleConfirmAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    if (adjustNewStock.trim() === '') {
      setAdjustError('Vui lòng nhập số lượng tồn thực tế.');
      return;
    }
    const parsed = Number(adjustNewStock);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setAdjustError('Số lượng tồn thực tế phải lớn hơn hoặc bằng 0.');
      return;
    }
    onAdjustStock({
      id: adjustTarget.id,
      newStock: Math.floor(parsed),
      reason: adjustReason,
      note: adjustNote,
    });
    setAdjustError('');
    setAdjustTarget(null);
  };

  const handleExportCsv = () => {
    const headers = [
      'STT',
      'Mã SKU / Mã vạch',
      'Tên sản phẩm',
      'Danh mục',
      'ĐVT lẻ',
      'Giá nhập (đ)',
      'Giá bán lẻ (đ)',
      'Tồn kho',
      'Định mức tối thiểu',
      'Giá trị tồn vốn (đ)',
      'Hạn sử dụng',
      'ĐVT lớn',
      'Mã vạch thùng/lốc',
      'SL quy đổi',
      'Giá bán lớn (đ)',
      'SL sỉ từ',
      'Giá sỉ (đ)',
      'Trạng thái kho',
    ];
    const rows = filteredProducts.map((p, idx) => [
      idx + 1,
      formatCsvCodeCell(p.sku),
      p.name,
      p.category,
      p.unit,
      p.costPrice,
      p.sellPrice,
      p.stock,
      p.minStock,
      p.stock * p.costPrice,
      p.expiryDate || 'Không theo dõi',
      p.packUnit || '',
      formatCsvCodeCell(p.packSku),
      p.packSize ?? '',
      p.packPrice ?? '',
      p.wholesaleMinQty ?? '',
      p.wholesalePrice ?? '',
      getStockStatus(p.stock, p.minStock).label,
    ]);
    const totalUnits = filteredProducts.reduce((s, p) => s + p.stock, 0);
    const totalCostValue = filteredProducts.reduce((s, p) => s + p.stock * p.costPrice, 0);
    downloadCsv(`kho-hang-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, {
      summaryRows: [
        [
          '',
          'TỔNG CỘNG',
          `${filteredProducts.length} mặt hàng`,
          '',
          '',
          '',
          '',
          totalUnits,
          '',
          totalCostValue,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
        ],
      ],
    });
  };

  const getTagExistingCodes = (
    overrides = tagOverrides,
    adHoc = customTags
  ): Set<string> => {
    const codes = collectAllSkus();
    Object.values(overrides).forEach((ov) => {
      if (ov.sku) codes.add(ov.sku.trim().toLowerCase());
    });
    adHoc.forEach((ct) => {
      if (ct.sku) codes.add(ct.sku.trim().toLowerCase());
    });
    return codes;
  };

  const ensureMissingSkusInOverrides = (
    targetIds: string[],
    currentOverrides: Record<string, { sku?: string; sellPrice?: string; autoGeneratedSku?: boolean }>
  ) => {
    const next = { ...currentOverrides };
    const used = getTagExistingCodes(next, customTags);
    for (const id of targetIds) {
      const prod = products.find((p) => p.id === id);
      if (!prod) continue;
      if (!next[id]?.sku && isMissingOrInternalSku(prod.sku)) {
        const generated = generateRandomEan13Sku(used);
        used.add(generated);
        next[id] = {
          ...next[id],
          sku: generated,
          autoGeneratedSku: true,
        };
      }
    }
    return next;
  };

  const openTagModal = () => {
    const validIds = selectedTagIds.filter((id) => products.some((p) => p.id === id));
    const initialIds =
      validIds.length === 0 ? filteredProducts.slice(0, 8).map((p) => p.id) : validIds;
    setSelectedTagIds(initialIds);
    setTagOverrides((prev) => ensureMissingSkusInOverrides(initialIds, prev));
    setTagNotice('');
    setTagModalOpen(true);
  };

  const toggleTagProduct = (id: string) => {
    setSelectedTagIds((prev) => {
      const exists = prev.includes(id);
      const nextIds = exists ? prev.filter((item) => item !== id) : [...prev, id];
      if (!exists) {
        setTagOverrides((ov) => ensureMissingSkusInOverrides([id], ov));
      }
      return nextIds;
    });
  };

  const handleRerollProductTagSku = (productId: string) => {
    setTagOverrides((prev) => {
      const used = getTagExistingCodes(prev, customTags);
      const newSku = generateRandomEan13Sku(used);
      return {
        ...prev,
        [productId]: {
          ...prev[productId],
          sku: newSku,
          autoGeneratedSku: true,
        },
      };
    });
  };

  const handleAssignRandomSkusForAllMissing = () => {
    setTagOverrides((prev) => ensureMissingSkusInOverrides(selectedTagIds, prev));
    setTagNotice('Đã tạo mã SKU chuẩn EAN-13 ngẫu nhiên cho các sản phẩm chưa có mã vạch/QR.');
  };

  const handleAddCustomTag = () => {
    const used = getTagExistingCodes();
    const randomSku = generateRandomEan13Sku(used);
    setCustomTags((prev) => [
      ...prev,
      {
        id: `tag-custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: '',
        unit: 'Cái',
        sku: randomSku,
        sellPrice: '',
      },
    ]);
    setTagNotice('Đã thêm tem mới với mã ngẫu nhiên — hãy nhập tên hàng và giá bán.');
  };

  const tagProducts = useMemo(() => {
    const selected = products
      .filter((p) => selectedTagIds.includes(p.id))
      .map((p) => {
        const ov = tagOverrides[p.id];
        const effectiveSku = (ov?.sku ?? p.sku).trim() || p.sku;
        const parsedPrice =
          ov?.sellPrice !== undefined && ov.sellPrice.trim() !== ''
            ? Math.max(0, Math.round(Number(ov.sellPrice) || 0))
            : p.sellPrice;
        return {
          ...p,
          sku: effectiveSku,
          sellPrice: parsedPrice,
        };
      });

    const adHoc: Product[] = customTags
      .filter((ct) => ct.name.trim() || ct.sellPrice.trim())
      .map((ct) => ({
        id: ct.id,
        sku: ct.sku.trim() || generateRandomEan13Sku(),
        name: ct.name.trim() || 'Sản phẩm mới (tự nhập)',
        category: 'Khác',
        unit: ct.unit.trim() || 'Cái',
        costPrice: 0,
        sellPrice: Math.max(0, Math.round(Number(ct.sellPrice) || 0)),
        stock: 1,
        minStock: 0,
      }));

    return [...selected, ...adHoc];
  }, [products, selectedTagIds, tagOverrides, customTags]);

  const syncModifiedTagFieldsToCatalog = () => {
    if (!syncTagChangesToInventory) return;
    for (const p of products) {
      if (!selectedTagIds.includes(p.id)) continue;
      const ov = tagOverrides[p.id];
      if (!ov) continue;
      const patch: Partial<Omit<Product, 'id'>> = {};
      if (ov.sku && ov.sku.trim() && ov.sku.trim() !== p.sku) {
        patch.sku = ov.sku.trim();
      }
      if (ov.sellPrice !== undefined && ov.sellPrice.trim() !== '') {
        const nextPrice = Math.max(0, Math.round(Number(ov.sellPrice) || 0));
        if (nextPrice > 0 && nextPrice !== p.sellPrice) {
          patch.sellPrice = nextPrice;
        }
      }
      if (Object.keys(patch).length > 0) {
        onUpdateProduct(p.id, patch);
      }
    }
  };

  const formCost = Number(form.costPrice) || 0;
  const formSell = Number(form.sellPrice) || 0;
  const formMarginPct =
    formSell > 0 ? Math.round(((formSell - formCost) / formSell) * 100) : 0;

  return (
    <div className="space-y-5">
      {inventoryNotice && (
        <div className="bg-teal-50 border border-teal-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-teal-900">{inventoryNotice}</span>
          <button
            type="button"
            onClick={() => setInventoryNotice('')}
            className="text-xs text-teal-700 hover:underline shrink-0"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Tổng mặt hàng</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {summary.totalSkus} SKU
          </p>
          <p className="text-[11px] text-slate-500 font-mono-tabular mt-1">
            {summary.totalUnits} đơn vị tồn kho
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Giá trị vốn tồn kho</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {formatVND(summary.inventoryValue)}
          </p>
          <p className="text-[11px] text-slate-500 font-mono-tabular mt-1">
            Bán dự kiến: {formatVND(summary.retailValue)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Biên lãi gộp TB</p>
          <p className="font-mono-tabular text-xl font-bold text-teal-700 mt-1">
            {summary.avgMarginPct}%
          </p>
          <p className="text-[11px] text-slate-500 font-mono-tabular mt-1">
            Hết hàng: {summary.outOfStockCount} · Sắp hết: {summary.lowCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Cận / Hết hạn (&le;30 ngày)</p>
          <p
            className={`font-mono-tabular text-xl font-bold mt-1 ${
              summary.expiringCount > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            {summary.expiringCount} SKU
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {summary.expiringCount > 0 ? 'Ưu tiên đẩy bán hoặc kiểm kho' : 'Tình trạng hạn dùng tốt'}
          </p>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'products'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Danh mục tồn kho ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lịch sử nhập kho ({stockIns.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('adjustments')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'adjustments'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kiểm kho &amp; Hao hụt ({stockAdjustments.length})
          </button>
        </div>

        {activeTab === 'products' && (
          <div className="flex items-center gap-2 flex-wrap">
            {onOpenCameraScanner && !hideCameraScanner && (
              <button
                type="button"
                onClick={onOpenCameraScanner}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 transition-colors whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5" />
                Quét mã nhập hàng
              </button>
            )}
            <button
              type="button"
              onClick={openTagModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Tag className="w-3.5 h-3.5 text-teal-700" />
              In tem giá kệ
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất CSV
            </button>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Thêm sản phẩm
            </button>
          </div>
        )}
      </div>

      {activeTab === 'products' && (
        <>
          {/* Controls */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    const clearBurstTimer = () => {
                      if (searchBurstTimerRef.current !== null) {
                        window.clearTimeout(searchBurstTimerRef.current);
                        searchBurstTimerRef.current = null;
                      }
                    };

                    const action = searchBurstTrackerRef.current.handleKey({
                      key: e.key,
                      timestampMs: Date.now(),
                      ctrlKey: e.ctrlKey,
                      metaKey: e.metaKey,
                      altKey: e.altKey,
                    });

                    if (action.type === 'commit') {
                      clearBurstTimer();
                      const clean = normalizeScannedCode(action.code);
                      if (action.wasFastBurst && clean) {
                        e.preventDefault();
                        onNotifyPhysicalScanner?.(clean);
                        handleInventoryBarcodeScan(clean);
                        setSearch('');
                        return;
                      }
                    } else if (action.type === 'reset') {
                      clearBurstTimer();
                    } else if (
                      action.type === 'buffering' &&
                      action.scheduleAutoFlush &&
                      hidAutoBurstFlush
                    ) {
                      clearBurstTimer();
                      searchBurstTimerRef.current = window.setTimeout(() => {
                        const flushed = searchBurstTrackerRef.current.flushOnIdle();
                        if (flushed.type === 'commit') {
                          const clean = normalizeScannedCode(flushed.code);
                          if (clean.length >= 4) {
                            onNotifyPhysicalScanner?.(clean);
                            handleInventoryBarcodeScan(clean);
                            setSearch('');
                          }
                        }
                      }, 115);
                    }

                    if (e.key !== 'Enter' && e.key !== 'Tab') return;
                    const q = normalizeScannedCode(search);
                    if (!q) return;
                    const match = findProductMatchByScannedCode(products, q);
                    if (
                      match ||
                      (e.key === 'Enter' &&
                        /^[a-z0-9\-_]{4,}$/i.test(q) &&
                        filteredProducts.length === 0)
                    ) {
                      e.preventDefault();
                      handleInventoryBarcodeScan(q);
                      setSearch('');
                    }
                  }}
                  placeholder="Quét mã vạch nhập kho hoặc tìm tên, SKU..."
                  className="w-full pl-9 pr-8 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
                <Barcode className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Lọc theo danh mục"
                className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="all">Tất cả danh mục</option>
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as
                      | 'default'
                      | 'stock_asc'
                      | 'price_desc'
                      | 'price_asc'
                      | 'expiry_asc'
                      | 'name_asc'
                  )
                }
                aria-label="Sắp xếp sản phẩm"
                className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="default">Sắp xếp: Mặc định</option>
                <option value="stock_asc">Tồn thấp → cao</option>
                <option value="price_desc">Giá bán cao → thấp</option>
                <option value="price_asc">Giá bán thấp → cao</option>
                <option value="expiry_asc">Hạn dùng gần nhất</option>
                <option value="name_asc">Tên A → Z</option>
              </select>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'all', label: `Tất cả (${summary.totalSkus})` },
                    { id: 'outOfStock', label: `Hết hàng (${summary.outOfStockCount})` },
                    { id: 'lowStock', label: `Sắp hết (${summary.lowCount})` },
                    { id: 'expiring', label: `Cận hạn (${summary.expiringCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setAlertFilter(f.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      alertFilter === f.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {reorderPlan.items.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 text-xs text-amber-950 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Gợi ý nhập bổ sung: {reorderPlan.items.length} mặt hàng ({reorderPlan.outOfStockCount} hết hàng, {reorderPlan.lowStockCount} sắp hết)
                  </p>
                  <p className="text-amber-800 mt-0.5 font-mono-tabular">
                    Đề xuất nhập {reorderPlan.totalUnitsToOrder} đơn vị · Ước tính vốn cần chuẩn bị:{' '}
                    <span className="font-semibold">{formatVND(reorderPlan.totalEstimatedCost)}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => setAlertFilter(reorderPlan.outOfStockCount > 0 ? 'outOfStock' : 'lowStock')}
                  className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 transition-colors whitespace-nowrap"
                >
                  Lọc hàng cần nhập
                </button>
                <button
                  type="button"
                  onClick={handleExportReorderCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 rounded-md hover:bg-amber-800 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Xuất phiếu gợi ý nhập
                </button>
              </div>
            </div>
          )}

          {/* Product Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto overflow-y-auto max-h-[54vh]">
              <table className="w-full min-w-[920px] text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
                  <tr className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                    <th className="py-2.5 px-2">Mã SKU</th>
                    <th className="py-2.5 px-2 min-w-[160px]">Tên sản phẩm</th>
                    <th className="py-2.5 px-2">Danh mục</th>
                    <th className="py-2.5 px-2">ĐVT</th>
                    <th className="py-2.5 px-2 text-right">Giá nhập</th>
                    <th className="py-2.5 px-2 text-right">Giá bán</th>
                    <th className="py-2.5 px-2 text-right">Tồn</th>
                    <th className="py-2.5 px-2">HSD</th>
                    <th className="py-2.5 px-2">Trạng thái</th>
                    <th className="py-2.5 px-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-[13px]">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-500 text-sm">
                        Không có sản phẩm nào khớp bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((product) => {
                      const status = getStockStatus(product.stock, product.minStock);
                      const expiry = getExpiryStatus(product.expiryDate);
                      const isConfirmingDel = confirmDeleteId === product.id;

                      return (
                        <tr key={product.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 px-2 font-mono-tabular text-[11px] text-slate-500 whitespace-nowrap">
                            <div>{product.sku}</div>
                            {product.packSku && (
                              <div className="text-[10px] text-teal-700">
                                {product.packUnit || 'Thùng'}: {product.packSku}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-2 min-w-[160px]">
                            <p className="font-medium text-slate-900 leading-snug">{product.name}</p>
                            {product.wholesaleMinQty && product.wholesalePrice && (
                              <p className="text-[11px] text-slate-500 font-mono-tabular mt-0.5 whitespace-nowrap">
                                Sỉ &ge;{product.wholesaleMinQty} {product.unit}:{' '}
                                {formatVND(product.wholesalePrice)}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-xs text-slate-600 whitespace-nowrap">
                            {product.category}
                          </td>
                          <td className="py-2.5 px-2 text-xs text-slate-600 whitespace-nowrap">
                            <span>{product.unit}</span>
                            {product.packUnit && product.packSize && (
                              <p className="text-[10px] text-teal-700 font-mono-tabular">
                                1 {product.packUnit} = {product.packSize} {product.unit}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                            {formatVND(product.costPrice)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-tabular whitespace-nowrap">
                            <p className="font-semibold text-slate-900">
                              {formatVND(product.sellPrice)}
                            </p>
                            <p className="text-[10px] text-emerald-700">
                              Lãi {computeProductMarginPct(product.costPrice, product.sellPrice)}%
                              {product.packPrice && product.packUnit
                                ? ` · ${formatVND(product.packPrice)}/${product.packUnit}`
                                : ''}
                            </p>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                            {product.stock}
                          </td>
                          <td className="py-2.5 px-2 font-mono-tabular text-xs whitespace-nowrap">
                            <span
                              className={
                                expiry.tone === 'danger'
                                  ? 'text-red-600 font-medium'
                                  : expiry.tone === 'warning'
                                    ? 'text-amber-600 font-medium'
                                    : 'text-slate-500'
                              }
                            >
                              {expiry.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${
                                status.tone === 'danger'
                                  ? 'text-red-600'
                                  : status.tone === 'warning'
                                    ? 'text-amber-600'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {status.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-right whitespace-nowrap">
                            {isConfirmingDel ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteProduct(product.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700"
                                >
                                  Xoá
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[11px] text-slate-600 bg-slate-100 rounded hover:bg-slate-200"
                                >
                                  Huỷ
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => openRestockModal(product)}
                                  title="Nhập thêm hàng"
                                  className="p-1.5 text-teal-700 hover:bg-teal-50 rounded transition-colors"
                                >
                                  <PackagePlus className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openAdjustModal(product)}
                                  title="Kiểm kho / Điều chỉnh tồn"
                                  className="p-1.5 text-amber-700 hover:bg-amber-50 rounded transition-colors"
                                >
                                  <ClipboardCheck className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(product)}
                                  title="Chỉnh sửa"
                                  className="p-1.5 text-slate-600 hover:bg-slate-100 rounded transition-colors"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(product.id)}
                                  title="Xoá sản phẩm"
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'history' && (
        /* Stock-in History Table */
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto overflow-y-auto max-h-[48vh]">
            <table className="w-full min-w-[840px] text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
                <tr className="text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Mã phiếu</th>
                  <th className="py-2.5 px-4">Thời gian</th>
                  <th className="py-2.5 px-4">Sản phẩm</th>
                  <th className="py-2.5 px-4">Nhà cung cấp</th>
                  <th className="py-2.5 px-4 text-right">Số lượng</th>
                  <th className="py-2.5 px-4 text-right">Giá nhập</th>
                  <th className="py-2.5 px-4 text-right">Thành tiền</th>
                  <th className="py-2.5 px-4">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {stockIns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500 text-sm">
                      Chưa có phiếu nhập kho nào được ghi nhận.
                    </td>
                  </tr>
                ) : (
                  stockIns.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {rec.id}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(rec.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{rec.productName}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{rec.supplier}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                        +{rec.quantity} {rec.unit}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                        {formatVND(rec.unitCost)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                        {formatVND(rec.totalCost)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500">{rec.note || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'adjustments' && (
        /* Stock Adjustments History Table */
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto overflow-y-auto max-h-[48vh]">
            <table className="w-full min-w-[820px] text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
                <tr className="text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Mã phiếu</th>
                  <th className="py-2.5 px-4">Thời gian</th>
                  <th className="py-2.5 px-4">Sản phẩm</th>
                  <th className="py-2.5 px-4">Lý do</th>
                  <th className="py-2.5 px-4 text-right">Tồn cũ</th>
                  <th className="py-2.5 px-4 text-right">Thực tế</th>
                  <th className="py-2.5 px-4 text-right">Chênh lệch</th>
                  <th className="py-2.5 px-4">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {stockAdjustments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500 text-sm">
                      Chưa có phiếu kiểm kho / xuất huỷ nào. Bấm biểu tượng kiểm kho ở từng sản phẩm để điều chỉnh tồn thực tế.
                    </td>
                  </tr>
                ) : (
                  stockAdjustments.map((adj) => (
                    <tr key={adj.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {adj.id}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(adj.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{adj.productName}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">
                        {ADJUSTMENT_REASON_LABELS[adj.reason]}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-500 whitespace-nowrap">
                        {adj.previousStock} {adj.unit}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                        {adj.newStock} {adj.unit}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                          adj.delta < 0
                            ? 'text-red-600'
                            : adj.delta > 0
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {adj.delta > 0 ? `+${adj.delta}` : adj.delta} {adj.unit}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500">{adj.note || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingProduct ? 'Cập nhật sản phẩm' : 'Thêm sản phẩm mới'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
              {(scanClassification || lookingUpOnline) && !editingProduct && (
                <div
                  className={`rounded-md border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
                    scanClassification?.recognized
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}
                >
                  {lookingUpOnline ? (
                    <Loader2 className="w-4 h-4 text-teal-700 animate-spin shrink-0 mt-0.5" />
                  ) : scanClassification?.recognized ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <p className="font-semibold">
                      {scanClassification?.recognized
                        ? `Đã nhận diện (${scanClassification.sourceLabel}) → Danh mục: ${scanClassification.category}`
                        : scanClassification?.warningMessage ||
                          'Chưa nhận diện được loại hàng hoá từ mã vừa quét'}
                    </p>
                    {scanClassification && !scanClassification.recognized && (
                      <p className="text-[11px] text-amber-800">
                        Vui lòng nhập tay <strong>Tên sản phẩm</strong> và chọn hoặc tự nhập{' '}
                        <strong>Danh mục hàng hoá</strong> bên dưới trước khi lưu.
                      </p>
                    )}
                    {lookingUpOnline && (
                      <p className="text-[11px] text-teal-700">
                        Đang tra cứu thêm thông tin sản phẩm từ cơ sở dữ liệu mã vạch...
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="inv-sku" className="block text-xs font-medium text-slate-700 mb-1">
                    Mã SKU / Mã vạch (quét máy quét trực tiếp)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="inv-sku"
                      type="text"
                      value={form.sku}
                      onChange={(e) => setForm({ ...form, sku: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' && e.key !== 'Tab') return;
                        const code = form.sku.trim();
                        if (!editingProduct && code) {
                          const existingMatch = findProductMatchByScannedCode(products, code);
                          if (existingMatch) {
                            e.preventDefault();
                            setIsFormOpen(false);
                            openRestockModal(existingMatch.product, existingMatch.unitMode === 'pack');
                            showInventoryNotice(
                              `Đã lấy mã SKU sẵn có "${existingMatch.product.sku}" (${existingMatch.product.name}) — nhập số lượng để cộng tồn kho.`
                            );
                            return;
                          }
                          if (lastAutoClassifiedInputRef.current !== code) {
                            dirtyFieldsRef.current = { name: false, category: false, unit: false };
                            runAutoClassification(code);
                          }
                        }
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          nameInputRef.current?.focus();
                        }
                      }}
                      placeholder="Quét mã vạch sản phẩm..."
                      className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setScanClassification(null);
                        setForm({
                          ...form,
                          sku: generateRandomEan13Sku(collectAllSkus([form.packSku])),
                        });
                      }}
                      title="Tạo mã SKU ngẫu nhiên chuẩn EAN-13"
                      className="px-2.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 shrink-0 whitespace-nowrap"
                    >
                      Tạo mã
                    </button>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="inv-category"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Danh mục (chọn hoặc tự nhập mới)
                  </label>
                  <input
                    ref={categoryInputRef}
                    id="inv-category"
                    type="text"
                    list="inventory-category-presets"
                    value={form.category}
                    onChange={(e) => {
                      dirtyFieldsRef.current.category = true;
                      setForm({ ...form, category: e.target.value });
                    }}
                    placeholder="VD: Đồ gia dụng, Văn phòng phẩm..."
                    className={`w-full px-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                      scanClassification && !scanClassification.recognized && !form.category.trim()
                        ? 'border-amber-400 bg-amber-50/40'
                        : 'border-slate-200'
                    }`}
                  />
                  <datalist id="inventory-category-presets">
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {availableCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          dirtyFieldsRef.current.category = true;
                          setForm((prev) => ({ ...prev, category: cat }));
                        }}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                          form.category === cat
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="inv-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Tên sản phẩm
                </label>
                <input
                  id="inv-name"
                  ref={nameInputRef}
                  type="text"
                  value={form.name}
                  onChange={(e) => {
                    dirtyFieldsRef.current.name = true;
                    setForm({ ...form, name: e.target.value });
                  }}
                  placeholder="Ví dụ: Sữa đặc Ông Thọ 380g"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="inv-unit" className="block text-xs font-medium text-slate-700 mb-1">
                    Đơn vị lẻ
                  </label>
                  <input
                    id="inv-unit"
                    type="text"
                    value={form.unit}
                    onChange={(e) => {
                      dirtyFieldsRef.current.unit = true;
                      setForm({ ...form, unit: e.target.value });
                    }}
                    placeholder="Lon, Gói, Chai..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Giá nhập (đ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.costPrice}
                    onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Giá bán lẻ (đ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.sellPrice}
                    onChange={(e) => setForm({ ...form, sellPrice: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {formSell > 0 && (
                <p
                  className={`text-xs font-mono-tabular ${
                    formSell < formCost ? 'text-red-600 font-medium' : 'text-slate-600'
                  }`}
                >
                  {formSell < formCost
                    ? `Cảnh báo: Giá bán đang thấp hơn giá nhập (${formatVND(formSell - formCost)}/${form.unit || 'đv'}).`
                    : `Lãi dự kiến: ${formatVND(formSell - formCost)}/${form.unit || 'đv'} (${formMarginPct}% biên lãi).`}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Số lượng tồn kho
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ngưỡng sắp hết
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.minStock}
                    onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hạn sử dụng
                  </label>
                  <input
                    type="date"
                    value={form.expiryDate}
                    onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {/* Pack / Wholesale Options */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-slate-800">
                  Bán theo Thùng / Lốc &amp; Giá bán sỉ (tuỳ chọn)
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Đơn vị lớn
                    </label>
                    <input
                      type="text"
                      value={form.packUnit}
                      onChange={(e) => setForm({ ...form, packUnit: e.target.value })}
                      placeholder="Thùng / Lốc"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Số {form.unit || 'đv'} / thùng
                    </label>
                    <input
                      type="number"
                      min={2}
                      value={form.packSize}
                      onChange={(e) => setForm({ ...form, packSize: e.target.value })}
                      placeholder="24"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Giá 1 thùng (đ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.packPrice}
                      onChange={(e) => setForm({ ...form, packPrice: e.target.value })}
                      placeholder="225000"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Mã vạch {form.packUnit.trim() || 'Thùng / Lốc'} riêng (tuỳ chọn)
                  </label>
                  <input
                    type="text"
                    value={form.packSku}
                    onChange={(e) => setForm({ ...form, packSku: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.preventDefault();
                    }}
                    placeholder="Quét mã trên vỏ thùng nếu khác mã lon/chai lẻ"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Mua sỉ từ số lượng ({form.unit || 'đv'})
                    </label>
                    <input
                      type="number"
                      min={2}
                      value={form.wholesaleMinQty}
                      onChange={(e) => setForm({ ...form, wholesaleMinQty: e.target.value })}
                      placeholder="Ví dụ: 10"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Đơn giá sỉ (đ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.wholesalePrice}
                      onChange={(e) => setForm({ ...form, wholesalePrice: e.target.value })}
                      placeholder="Ví dụ: 9500"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                  </div>
                </div>
              </div>

              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0 space-y-2.5">
                {formError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2"
                  >
                    {formError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                  >
                    Huỷ
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                  >
                    {editingProduct ? 'Lưu thay đổi' : 'Thêm vào kho'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Restock Modal */}
      {restockTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Tạo phiếu nhập kho</h3>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmRestock} className="p-5 space-y-4">
              <div>
                <p className="text-sm font-medium text-slate-900">{restockTarget.name}</p>
                <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                  SKU: <span className="font-semibold text-teal-700">{restockTarget.sku}</span>
                  {restockTarget.packSku ? ` · Mã ${restockTarget.packUnit || 'thùng'}: ${restockTarget.packSku}` : ''}
                  {' · '}Tồn hiện tại: {restockTarget.stock} {restockTarget.unit}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Số lượng nhập ({restockTarget.unit})
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={restockQty}
                    onChange={(e) => setRestockQty(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Giá nhập mới (đ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={restockCost}
                    onChange={(e) => setRestockCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nhà cung cấp
                  </label>
                  <input
                    type="text"
                    value={restockSupplier}
                    onChange={(e) => setRestockSupplier(e.target.value)}
                    placeholder="Ví dụ: NPP Hưng Phát"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hạn sử dụng lô mới
                  </label>
                  <input
                    type="date"
                    value={restockExpiry}
                    onChange={(e) => setRestockExpiry(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú</label>
                <input
                  type="text"
                  value={restockNote}
                  onChange={(e) => setRestockNote(e.target.value)}
                  placeholder="Ví dụ: Nhập 1 thùng..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {restockError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {restockError}
                </p>
              )}
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRestockTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Xác nhận nhập kho
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Adjustment / Write-off Modal */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Kiểm kho &amp; Điều chỉnh tồn</h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmAdjust} className="p-5 space-y-4">
              <div>
                <p className="text-sm font-medium text-slate-900">{adjustTarget.name}</p>
                <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                  Tồn trên sổ hiện tại: {adjustTarget.stock} {adjustTarget.unit}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Số lượng thực tế ({adjustTarget.unit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={adjustNewStock}
                    onChange={(e) => setAdjustNewStock(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lý do</label>
                  <select
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value as StockAdjustmentReason)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="recount">Kiểm đếm thực tế</option>
                    <option value="damaged">Hư hỏng / Đổ vỡ</option>
                    <option value="expired">Hết hạn sử dụng</option>
                    <option value="internal">Gia đình sử dụng</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú</label>
                <input
                  type="text"
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Ví dụ: Vỡ 1 chai khi dọn kệ..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {adjustError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {adjustError}
                </p>
              )}
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Lưu kiểm kho
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shelf Price & Barcode Tag Print Modal */}
      {tagModalOpen && (() => {
        const resolvedTagDims = resolveLabelDimensionsMm(
          localLabelSize,
          localCustomWidthMm,
          localCustomHeightMm
        );
        const tagOptions: PrintTagsConfigOptions = {
          tagKind: localTagKind,
          labelSize: localLabelSize,
          customWidthMm: localCustomWidthMm,
          customHeightMm: localCustomHeightMm,
        };
        const previewGridCols =
          resolvedTagDims.widthMm >= 75
            ? 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-2 sm:grid-cols-3';

        return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">
                    In tem giá kệ hàng &amp; mã hàng ({tagProducts.length} tem · {resolvedTagDims.label})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Chọn loại tem (Mã hàng / Giá kệ), kích thước (mm) và kiểu mã (Mã vạch / Mã QR)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTagModalOpen(false)}
                  className="p-1 text-slate-500 hover:text-slate-900 shrink-0"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Tag Kind Toggle */}
                <div className="flex items-center gap-1 p-1 bg-slate-200/80 rounded-md">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalTagKind('product');
                      onUpdateLabelConfig?.({ labelKind: 'product' });
                      setTagNotice('');
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      localTagKind === 'product'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tem mã hàng
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalTagKind('shelf');
                      onUpdateLabelConfig?.({ labelKind: 'shelf' });
                      setTagNotice('');
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      localTagKind === 'shelf'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tem giá kệ hàng
                  </button>
                </div>

                {/* Code Type Toggle */}
                <div className="flex items-center gap-1 p-1 bg-slate-200/80 rounded-md">
                  <button
                    type="button"
                    onClick={() => {
                      setTagCodeType('barcode');
                      setTagNotice('');
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      tagCodeType === 'barcode'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mã vạch (Barcode)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTagCodeType('qr');
                      setTagNotice('');
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      tagCodeType === 'qr'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mã QR
                  </button>
                </div>

                {/* Size Selector */}
                <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto min-w-0">
                  <label htmlFor="tag-size-select" className="text-xs font-medium text-slate-600 shrink-0">
                    Kích thước:
                  </label>
                  <select
                    id="tag-size-select"
                    value={localLabelSize}
                    onChange={(e) => {
                      const nextSize = e.target.value as LabelPaperSize;
                      setLocalLabelSize(nextSize);
                      onUpdateLabelConfig?.({ labelSize: nextSize });
                      setTagNotice('');
                    }}
                    className="w-full sm:w-auto max-w-full min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {LABEL_SIZE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label} — {preset.description}
                      </option>
                    ))}
                  </select>

                  {localLabelSize === 'custom' && (
                    <div className="inline-flex items-center gap-1 text-xs">
                      <input
                        type="number"
                        min={25}
                        max={180}
                        value={localCustomWidthMm}
                        onChange={(e) => {
                          const w = Number(e.target.value) || 50;
                          setLocalCustomWidthMm(w);
                          onUpdateLabelConfig?.({ labelCustomWidthMm: w });
                        }}
                        aria-label="Chiều rộng tem tuỳ chỉnh (mm)"
                        className="w-16 px-2 py-1 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                      />
                      <span className="text-slate-500">×</span>
                      <input
                        type="number"
                        min={15}
                        max={120}
                        value={localCustomHeightMm}
                        onChange={(e) => {
                          const h = Number(e.target.value) || 30;
                          setLocalCustomHeightMm(h);
                          onUpdateLabelConfig?.({ labelCustomHeightMm: h });
                        }}
                        aria-label="Chiều cao tem tuỳ chỉnh (mm)"
                        className="w-16 px-2 py-1 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                      />
                      <span className="text-slate-500">mm</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 space-y-3 border-r border-slate-100 pr-3 max-h-[62vh] overflow-y-auto">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 flex-wrap">
                  <span className="text-xs font-semibold text-slate-700">
                    Chọn sản phẩm &amp; chỉnh mã / giá
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAssignRandomSkusForAllMissing}
                      className="text-xs font-medium text-slate-600 hover:text-teal-700 hover:underline"
                    >
                      Tạo mã thiếu
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextIds =
                          selectedTagIds.length === products.length
                            ? []
                            : products.map((p) => p.id);
                        setSelectedTagIds(nextIds);
                        if (nextIds.length > 0) {
                          setTagOverrides((ov) => ensureMissingSkusInOverrides(nextIds, ov));
                        }
                      }}
                      className="text-xs font-medium text-teal-700 hover:underline"
                    >
                      {selectedTagIds.length === products.length ? 'Bỏ chọn hết' : 'Chọn tất cả'}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {products.map((p) => {
                    const checked = selectedTagIds.includes(p.id);
                    const ov = tagOverrides[p.id];
                    const effectiveSku = ov?.sku ?? p.sku;
                    const effectivePrice = ov?.sellPrice ?? String(p.sellPrice);
                    const isRandom = Boolean(ov?.autoGeneratedSku) || isMissingOrInternalSku(p.sku);
                    return (
                      <div
                        key={p.id}
                        className={`rounded-md border p-2 transition-colors ${
                          checked
                            ? 'border-teal-200 bg-teal-50/40'
                            : 'border-slate-100 hover:border-slate-200'
                        }`}
                      >
                        <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTagProduct(p.id)}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                          />
                          <span className="truncate flex-1 font-medium">{p.name}</span>
                          <span className="font-mono-tabular text-slate-500 shrink-0">
                            {formatVND(
                              ov?.sellPrice !== undefined && ov.sellPrice.trim() !== ''
                                ? Math.max(0, Math.round(Number(ov.sellPrice) || 0))
                                : p.sellPrice
                            )}
                          </span>
                        </label>

                        {checked && (
                          <div className="mt-2 pt-2 border-t border-teal-100 grid grid-cols-12 gap-1.5 items-center">
                            <div className="col-span-7 flex items-center gap-1">
                              <input
                                type="text"
                                value={effectiveSku}
                                onChange={(e) =>
                                  setTagOverrides((prev) => ({
                                    ...prev,
                                    [p.id]: {
                                      ...prev[p.id],
                                      sku: e.target.value,
                                      autoGeneratedSku: false,
                                    },
                                  }))
                                }
                                placeholder="Mã SKU / Barcode"
                                aria-label={`Mã SKU tem ${p.name}`}
                                className="w-full px-2 py-1 text-[11px] font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                              />
                              <button
                                type="button"
                                onClick={() => handleRerollProductTagSku(p.id)}
                                title={
                                  isRandom
                                    ? 'Đổi mã SKU ngẫu nhiên khác'
                                    : 'Tạo mã SKU ngẫu nhiên mới'
                                }
                                className="p-1 text-teal-700 bg-white border border-slate-200 rounded hover:bg-teal-50 shrink-0"
                              >
                                <RefreshCw className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="col-span-5">
                              <input
                                type="number"
                                min={0}
                                value={effectivePrice}
                                onChange={(e) =>
                                  setTagOverrides((prev) => ({
                                    ...prev,
                                    [p.id]: {
                                      ...prev[p.id],
                                      sellPrice: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="Nhập giá (đ)"
                                aria-label={`Nhập tay giá tem ${p.name}`}
                                className="w-full px-2 py-1 text-[11px] font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600 text-right"
                              />
                            </div>
                            {ov?.autoGeneratedSku && (
                              <p className="col-span-12 text-[10px] text-teal-700">
                                Đã tự tạo mã ngẫu nhiên (chưa có mã vạch/QR gốc)
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Ad-hoc custom tags (no existing barcode needed, random SKU + manual price) */}
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Tem tự nhập (SP chưa có mã)
                    </span>
                    <button
                      type="button"
                      onClick={handleAddCustomTag}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                    >
                      <Plus className="w-3 h-3" />
                      Thêm tem tự nhập
                    </button>
                  </div>

                  {customTags.map((ct) => (
                    <div
                      key={ct.id}
                      className="p-2.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={ct.name}
                          onChange={(e) =>
                            setCustomTags((prev) =>
                              prev.map((item) =>
                                item.id === ct.id ? { ...item, name: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Tên sản phẩm..."
                          className="flex-1 px-2 py-1 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                        />
                        <input
                          type="text"
                          value={ct.unit}
                          onChange={(e) =>
                            setCustomTags((prev) =>
                              prev.map((item) =>
                                item.id === ct.id ? { ...item, unit: e.target.value } : item
                              )
                            )
                          }
                          placeholder="ĐVT"
                          className="w-16 px-2 py-1 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCustomTags((prev) => prev.filter((item) => item.id !== ct.id))
                          }
                          className="p-1 text-slate-400 hover:text-red-600"
                          title="Xoá tem tự nhập"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-12 gap-1.5 items-center">
                        <div className="col-span-7 flex items-center gap-1">
                          <input
                            type="text"
                            value={ct.sku}
                            onChange={(e) =>
                              setCustomTags((prev) =>
                                prev.map((item) =>
                                  item.id === ct.id ? { ...item, sku: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Mã ngẫu nhiên"
                            className="w-full px-2 py-1 text-[11px] font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const used = getTagExistingCodes();
                              const nextSku = generateRandomEan13Sku(used);
                              setCustomTags((prev) =>
                                prev.map((item) =>
                                  item.id === ct.id ? { ...item, sku: nextSku } : item
                                )
                              );
                            }}
                            title="Tạo mã ngẫu nhiên khác"
                            className="p-1 text-teal-700 bg-white border border-slate-200 rounded hover:bg-teal-50 shrink-0"
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="col-span-5">
                          <input
                            type="number"
                            min={0}
                            value={ct.sellPrice}
                            onChange={(e) =>
                              setCustomTags((prev) =>
                                prev.map((item) =>
                                  item.id === ct.id ? { ...item, sellPrice: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Nhập tay giá (đ)"
                            className="w-full px-2 py-1 text-[11px] font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600 text-right"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7">
                {tagProducts.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-12">
                    Chọn sản phẩm hoặc bấm &ldquo;Thêm tem tự nhập&rdquo; bên trái để xem trước tem giá.
                  </p>
                ) : (
                  <div
                    id="printable-receipt"
                    data-paper="a4"
                    className={`grid ${previewGridCols} gap-3 bg-white`}
                  >
                    {tagProducts.map((p) => (
                      <div
                        key={p.id}
                        className={`border rounded overflow-hidden flex flex-col justify-between break-inside-avoid bg-white ${
                          localTagKind === 'shelf' ? 'border-teal-700' : 'border-slate-300 p-3 gap-2'
                        }`}
                      >
                        {localTagKind === 'shelf' ? (
                          <>
                            <div className="bg-teal-700 text-white px-2.5 py-1 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold truncate">
                                {settings.storeName}
                              </span>
                              <span className="text-[9px] font-mono-tabular opacity-85 shrink-0">
                                {resolvedTagDims.widthMm}×{resolvedTagDims.heightMm}
                              </span>
                            </div>
                            <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                              <p className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                                {p.name}
                              </p>
                              <div className="flex items-end justify-between gap-2 border-t border-dashed border-slate-200 pt-1.5">
                                <div className="min-w-0">
                                  <p className="font-mono-tabular text-lg font-extrabold text-teal-800 leading-none">
                                    {formatVND(p.sellPrice)}
                                  </p>
                                  <p className="text-[10px] text-slate-600 mt-1">
                                    ĐVT: {p.unit}
                                    {p.packUnit && p.packPrice
                                      ? ` · ${p.packUnit}: ${formatVND(p.packPrice)}`
                                      : ''}
                                  </p>
                                </div>
                                {tagCodeType === 'qr' && (
                                  <QrCodeSvg value={p.sku} size={40} label={`SKU ${p.sku}`} />
                                )}
                              </div>
                              {tagCodeType === 'barcode' ? (
                                <div className="space-y-0.5 pt-1">
                                  <BarcodeSvg
                                    value={p.sku}
                                    height={28}
                                    className="w-full h-7"
                                    label={`Mã vạch ${p.sku}`}
                                  />
                                  <p className="font-mono-tabular text-[10px] text-slate-500 text-center">
                                    {p.sku}
                                  </p>
                                </div>
                              ) : (
                                <p className="font-mono-tabular text-[10px] text-slate-400 text-right">
                                  SKU: {p.sku}
                                </p>
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                                <span className="truncate">{settings.storeName}</span>
                                <span className="font-mono-tabular shrink-0">
                                  {resolvedTagDims.widthMm}×{resolvedTagDims.heightMm}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-slate-900 leading-snug mt-0.5 line-clamp-2">
                                {p.name}
                              </p>
                            </div>

                            {tagCodeType === 'barcode' ? (
                              <div className="space-y-1.5 pt-1.5 border-t border-dashed border-slate-200">
                                <div>
                                  <p className="font-mono-tabular text-base font-bold text-slate-900">
                                    {formatVND(p.sellPrice)}
                                  </p>
                                  <p className="text-[10px] text-slate-500">
                                    /{p.unit}
                                    {p.packUnit && p.packPrice
                                      ? ` · ${p.packUnit}: ${formatVND(p.packPrice)}`
                                      : ''}
                                  </p>
                                </div>
                                <BarcodeSvg
                                  value={p.sku}
                                  height={32}
                                  className="w-full h-8"
                                  label={`Mã vạch ${p.sku}`}
                                />
                                <p className="font-mono-tabular text-[10px] text-slate-500 text-center">
                                  {p.sku}
                                </p>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-end justify-between gap-2 pt-1.5 border-t border-dashed border-slate-200">
                                  <div>
                                    <p className="font-mono-tabular text-base font-bold text-slate-900">
                                      {formatVND(p.sellPrice)}
                                    </p>
                                    <p className="text-[10px] text-slate-500">
                                      /{p.unit}
                                      {p.packUnit && p.packPrice
                                        ? ` · ${p.packUnit}: ${formatVND(p.packPrice)}`
                                        : ''}
                                    </p>
                                  </div>
                                  <QrCodeSvg value={p.sku} size={42} label={`SKU ${p.sku}`} />
                                </div>
                                <p className="font-mono-tabular text-[10px] text-slate-400 text-center">
                                  {p.sku}
                                </p>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="space-y-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncTagChangesToInventory}
                    onChange={(e) => setSyncTagChangesToInventory(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>Lưu mã SKU mới tạo &amp; giá vừa nhập vào Kho hàng khi in</span>
                </label>
                {tagNotice && <p className="text-xs font-medium text-teal-700">{tagNotice}</p>}
              </div>
              <div className="flex items-center justify-end gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setTagModalOpen(false);
                    setTagNotice('');
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={tagProducts.length === 0}
                  onClick={() => {
                    syncModifiedTagFieldsToCatalog();
                    const filename = onSaveTagsPdf(tagProducts, tagCodeType, tagOptions);
                    setTagNotice(`Đã tải xuống tệp PDF ${localTagKind === 'shelf' ? 'tem giá kệ' : 'tem mã hàng'} (${resolvedTagDims.label}): ${filename}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" />
                  Lưu PDF ({tagProducts.length} tem)
                </button>
                <button
                  type="button"
                  disabled={tagProducts.length === 0}
                  onClick={async () => {
                    syncModifiedTagFieldsToCatalog();
                    const outcome = await onPrintTags(tagProducts, tagCodeType, tagOptions);
                    if (outcome.mode === 'tspl' || outcome.mode === 'escpos') {
                      setTagNotice(
                        `Đã gửi lệnh in ${tagProducts.length} tem (${outcome.mode.toUpperCase()} · ${resolvedTagDims.label}) tới máy in tem.`
                      );
                    } else if (outcome.mode === 'pdf') {
                      setTagNotice(
                        `Chưa kết nối máy in tem — đã tự động lưu tệp PDF (${resolvedTagDims.label}): ${outcome.filename ?? 'Tem-gia.pdf'}`
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-45"
                >
                  <Printer className="w-3.5 h-3.5" />
                  In {localTagKind === 'shelf' ? 'tem kệ' : 'tem mã'} ({tagProducts.length})
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
