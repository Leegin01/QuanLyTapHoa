import { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Download,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  Product,
  ProductCategory,
  StockAdjustmentReason,
  StockAdjustmentRecord,
  StockInRecord,
  StoreSettings,
} from '../types/store';
import {
  downloadCsv,
  formatCsvCodeCell,
  formatDateTime,
  formatVND,
  getExpiryStatus,
  getStockStatus,
} from '../utils/format';
import { PriceTagCodeType } from '../utils/pdfPrinter';
import { BarcodeSvg } from './BarcodeSvg';
import { QrCodeSvg } from './QrCodeSvg';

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
    codeType: PriceTagCodeType
  ) => { mode: 'pdf' | 'browser'; filename?: string };
  onSaveTagsPdf: (products: Product[], codeType: PriceTagCodeType) => string;
}

interface ProductFormState {
  sku: string;
  name: string;
  category: ProductCategory;
  unit: string;
  costPrice: string;
  sellPrice: string;
  stock: string;
  minStock: string;
  expiryDate: string;
  packUnit: string;
  packSize: string;
  packPrice: string;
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
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<'products' | 'history' | 'adjustments'>('products');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [alertFilter, setAlertFilter] = useState<'all' | 'lowStock' | 'expiring'>('all');

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');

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
  const [tagNotice, setTagNotice] = useState('');

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (alertFilter === 'lowStock' && p.stock > p.minStock) return false;
      if (alertFilter === 'expiring') {
        const exp = getExpiryStatus(p.expiryDate);
        if (exp.tone !== 'warning' && exp.tone !== 'danger') return false;
      }
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    });
  }, [products, search, categoryFilter, alertFilter]);

  const summary = useMemo(() => {
    const totalSkus = products.length;
    const totalUnits = products.reduce((s, p) => s + p.stock, 0);
    const inventoryValue = products.reduce((s, p) => s + p.costPrice * p.stock, 0);
    const lowCount = products.filter((p) => p.stock <= p.minStock).length;
    const expiringCount = products.filter((p) => {
      const exp = getExpiryStatus(p.expiryDate);
      return exp.tone === 'warning' || exp.tone === 'danger';
    }).length;
    return { totalSkus, totalUnits, inventoryValue, lowCount, expiringCount };
  }, [products]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setForm({
      ...EMPTY_FORM,
      sku: `893${Math.floor(100000000 + Math.random() * 899999999)}`,
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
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
      wholesaleMinQty: product.wholesaleMinQty ? String(product.wholesaleMinQty) : '',
      wholesalePrice: product.wholesalePrice ? String(product.wholesalePrice) : '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const openRestockModal = (product: Product) => {
    setRestockTarget(product);
    setRestockQty(product.packSize ? String(product.packSize) : '12');
    setRestockCost(String(product.costPrice));
    setRestockSupplier('');
    setRestockNote('');
    setRestockExpiry(product.expiryDate ?? '');
    setRestockError('');
  };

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

    if (!form.name.trim() || !form.sku.trim() || !form.unit.trim()) {
      setFormError('Vui lòng nhập đầy đủ mã SKU, tên sản phẩm và đơn vị tính.');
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

    const duplicateSku = products.find(
      (p) =>
        p.sku.toLowerCase() === form.sku.trim().toLowerCase() &&
        p.id !== editingProduct?.id
    );
    if (duplicateSku) {
      setFormError(`Mã SKU "${form.sku.trim()}" đã tồn tại cho sản phẩm ${duplicateSku.name}.`);
      return;
    }

    const packSizeNum = Math.floor(Number(form.packSize) || 0);
    const packPriceNum = Number(form.packPrice) || 0;
    if ((form.packSize.trim() || form.packPrice.trim()) && !form.packUnit.trim()) {
      setFormError('Vui lòng nhập tên Đơn vị lớn (VD: Thùng, Lốc) khi khai báo quy đổi.');
      return;
    }
    if (form.packUnit.trim() && packSizeNum < 2) {
      setFormError('Nếu khai báo đơn vị Thùng/Lốc, số lượng quy đổi phải >= 2.');
      return;
    }
    const wholesaleMinNum = Math.floor(Number(form.wholesaleMinQty) || 0);
    const wholesalePriceNum = Number(form.wholesalePrice) || 0;
    if ((form.wholesaleMinQty.trim() || form.wholesalePrice.trim()) && (wholesaleMinNum < 2 || wholesalePriceNum <= 0)) {
      setFormError('Nếu khai báo giá bán sỉ, cần nhập số lượng từ >= 2 và đơn giá sỉ > 0 đ.');
      return;
    }

    const payload: Omit<Product, 'id'> = {
      sku: form.sku.trim(),
      name: form.name.trim(),
      category: form.category,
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
        ],
      ],
    });
  };

  const openTagModal = () => {
    const validIds = selectedTagIds.filter((id) => products.some((p) => p.id === id));
    if (validIds.length === 0) {
      setSelectedTagIds(filteredProducts.slice(0, 8).map((p) => p.id));
    } else if (validIds.length !== selectedTagIds.length) {
      setSelectedTagIds(validIds);
    }
    setTagModalOpen(true);
  };

  const toggleTagProduct = (id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const tagProducts = useMemo(
    () => products.filter((p) => selectedTagIds.includes(p.id)),
    [products, selectedTagIds]
  );

  const formCost = Number(form.costPrice) || 0;
  const formSell = Number(form.sellPrice) || 0;
  const formMarginPct =
    formSell > 0 ? Math.round(((formSell - formCost) / formSell) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Tổng mặt hàng</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {summary.totalSkus} SKU · {summary.totalUnits} đv
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Giá trị vốn tồn kho</p>
          <p className="font-mono-tabular text-xl font-bold text-slate-900 mt-1">
            {formatVND(summary.inventoryValue)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Sắp hết / Hết hàng</p>
          <p
            className={`font-mono-tabular text-xl font-bold mt-1 ${
              summary.lowCount > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            {summary.lowCount} SKU
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Sắp hết hạn (&le;30 ngày)</p>
          <p
            className={`font-mono-tabular text-xl font-bold mt-1 ${
              summary.expiringCount > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            {summary.expiringCount} SKU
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
              onClick={openCreateModal}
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
                  placeholder="Tìm tên hàng hoặc SKU..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | ProductCategory)}
                className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="all">Tất cả danh mục</option>
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'lowStock', label: 'Sắp hết hàng' },
                    { id: 'expiring', label: 'Cận / Hết hạn' },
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

          {/* Product Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-2.5 px-4">Mã SKU</th>
                    <th className="py-2.5 px-4">Tên sản phẩm</th>
                    <th className="py-2.5 px-4">Danh mục</th>
                    <th className="py-2.5 px-4">ĐVT / Quy đổi</th>
                    <th className="py-2.5 px-4 text-right">Giá nhập</th>
                    <th className="py-2.5 px-4 text-right">Giá bán</th>
                    <th className="py-2.5 px-4 text-right">Tồn kho</th>
                    <th className="py-2.5 px-4">Hạn sử dụng</th>
                    <th className="py-2.5 px-4">Trạng thái</th>
                    <th className="py-2.5 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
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
                          <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                            {product.sku}
                          </td>
                          <td className="py-2.5 px-4">
                            <p className="font-medium text-slate-900">{product.name}</p>
                            {product.wholesaleMinQty && product.wholesalePrice && (
                              <p className="text-[11px] text-slate-500 font-mono-tabular">
                                Sỉ &ge;{product.wholesaleMinQty} {product.unit}:{' '}
                                {formatVND(product.wholesalePrice)}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                            {product.category}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                            <span>{product.unit}</span>
                            {product.packUnit && product.packSize && (
                              <p className="text-[11px] text-teal-700 font-mono-tabular">
                                1 {product.packUnit} = {product.packSize} {product.unit}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                            {formatVND(product.costPrice)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                            <p className="font-semibold text-slate-900">
                              {formatVND(product.sellPrice)}
                            </p>
                            {product.packPrice && product.packUnit && (
                              <p className="text-[11px] text-slate-500">
                                {formatVND(product.packPrice)}/{product.packUnit}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                            {product.stock}
                          </td>
                          <td className="py-2.5 px-4 font-mono-tabular text-xs whitespace-nowrap">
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
                          <td className="py-2.5 px-4 whitespace-nowrap">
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
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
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
                              <div className="inline-flex items-center gap-1">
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
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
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
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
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

            <form onSubmit={handleSaveForm} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mã SKU</label>
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Danh mục</label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value as ProductCategory })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {PRODUCT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tên sản phẩm
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ví dụ: Sữa đặc Ông Thọ 380g"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Đơn vị lẻ
                  </label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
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

              {formError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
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
                  Tồn hiện tại: {restockTarget.stock} {restockTarget.unit}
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
      {tagModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0 gap-3 flex-wrap">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  In tem giá kệ hàng &amp; mã hàng ({tagProducts.length} sản phẩm)
                </h3>
                <p className="text-xs text-slate-500">
                  Chọn loại mã in (Mã vạch 1D hoặc Mã QR) và mặt hàng muốn in
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-200/80 rounded-md">
                  <button
                    type="button"
                    onClick={() => {
                      setTagCodeType('barcode');
                      setTagNotice('');
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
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
                    className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                      tagCodeType === 'qr'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mã QR
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setTagModalOpen(false)}
                  className="p-1 text-slate-500 hover:text-slate-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-4 space-y-2 border-r border-slate-100 pr-2 max-h-[58vh] overflow-y-auto">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <span className="text-xs font-semibold text-slate-700">Chọn sản phẩm</span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTagIds(
                        selectedTagIds.length === products.length
                          ? []
                          : products.map((p) => p.id)
                      )
                    }
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    {selectedTagIds.length === products.length ? 'Bỏ chọn hết' : 'Chọn tất cả'}
                  </button>
                </div>
                {products.map((p) => (
                  <label
                    key={p.id}
                    className="flex items-center gap-2 py-1 text-xs text-slate-800 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedTagIds.includes(p.id)}
                      onChange={() => toggleTagProduct(p.id)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span className="truncate flex-1">{p.name}</span>
                    <span className="font-mono-tabular text-slate-500 shrink-0">
                      {formatVND(p.sellPrice)}
                    </span>
                  </label>
                ))}
              </div>

              <div className="lg:col-span-8">
                {tagProducts.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-12">
                    Chọn ít nhất 1 sản phẩm bên trái để xem trước tem giá.
                  </p>
                ) : (
                  <div
                    id="printable-receipt"
                    data-paper="a4"
                    className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-white"
                  >
                    {tagProducts.map((p) => (
                      <div
                        key={p.id}
                        className="border border-slate-300 rounded p-3 flex flex-col justify-between gap-2 break-inside-avoid bg-white"
                      >
                        <div>
                          <p className="text-[10px] text-slate-500 truncate">
                            {settings.storeName}
                          </p>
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
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-medium text-teal-700">{tagNotice}</span>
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
                    const filename = onSaveTagsPdf(tagProducts, tagCodeType);
                    setTagNotice(`Đã tải xuống tệp PDF tem giá: ${filename}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" />
                  Lưu PDF ({tagProducts.length} tem)
                </button>
                <button
                  type="button"
                  disabled={tagProducts.length === 0}
                  onClick={() => {
                    const outcome = onPrintTags(tagProducts, tagCodeType);
                    if (outcome.mode === 'pdf') {
                      setTagNotice(
                        `Chưa kết nối máy in — đã tự động lưu tệp PDF: ${outcome.filename ?? 'Tem-gia.pdf'}`
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-45"
                >
                  <Printer className="w-3.5 h-3.5" />
                  In tem {tagCodeType === 'barcode' ? 'Mã vạch' : 'QR'} ({tagProducts.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
