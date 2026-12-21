import { useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Coffee,
  Edit3,
  Minus,
  Plus,
  Search,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { CAFE_CATEGORIES, CAFE_ICE_LEVELS, CAFE_SUGAR_LEVELS } from '../data/seed';
import {
  CafeCategory,
  CafeMenuItem,
  CafeOrderLine,
  CafeSize,
  CafeTable,
  CafeTableOrder,
  CafeTopping,
  Customer,
  Invoice,
  PaymentMethod,
} from '../types/store';
import {
  buildCafeOrderLineKey,
  computeCafeLinePricing,
  computeCafeOrderTotals,
  computeCafeTableSummary,
  formatCafeLineOptions,
  getCafeAreas,
  mergeCafeOrderLines,
} from '../utils/cafeHelpers';
import { formatVND } from '../utils/format';
import { computeSmartCashSuggestions } from '../utils/storeOperations';

interface CafeViewProps {
  menu: CafeMenuItem[];
  toppings: CafeTopping[];
  tables: CafeTable[];
  orders: Record<string, CafeTableOrder>;
  customers: Customer[];
  onAddMenuItem: (item: Omit<CafeMenuItem, 'id'>) => void;
  onUpdateMenuItem: (item: CafeMenuItem) => void;
  onDeleteMenuItem: (id: string) => void;
  onAddTopping: (topping: Omit<CafeTopping, 'id'>) => void;
  onDeleteTopping: (id: string) => void;
  onAddTable: (name: string, area: string) => void;
  onRemoveTable: (id: string) => { ok: boolean; message?: string };
  onUpsertOrder: (
    tableId: string,
    updater: (prev: CafeTableOrder) => {
      lines: CafeOrderLine[];
      discount?: number;
      customerId?: string;
      note?: string;
    }
  ) => void;
  onClearOrder: (tableId: string) => void;
  onMoveOrMergeTable: (fromTableId: string, toTableId: string) => boolean;
  onCheckout: (params: {
    tableId: string;
    paymentMethod: PaymentMethod;
    customerId: string | null;
    amountPaid: number;
    discount: number;
    note: string;
  }) => Invoice | null;
  onReceiptCreated: (invoice: Invoice) => void;
}

type CafeSubTab = 'serve' | 'menu' | 'tables';

export function CafeView({
  menu,
  toppings,
  tables,
  orders,
  customers,
  onAddMenuItem,
  onUpdateMenuItem,
  onDeleteMenuItem,
  onAddTopping,
  onDeleteTopping,
  onAddTable,
  onRemoveTable,
  onUpsertOrder,
  onClearOrder,
  onMoveOrMergeTable,
  onCheckout,
  onReceiptCreated,
}: CafeViewProps) {
  const [subTab, setSubTab] = useState<CafeSubTab>('serve');
  const [selectedTableId, setSelectedTableId] = useState<string>(
    () => tables[0]?.id || 'tb-takeaway'
  );
  const [categoryFilter, setCategoryFilter] = useState<'all' | CafeCategory>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const orderPanelRef = useRef<HTMLDivElement | null>(null);

  // Drink customization modal
  const [customizingItem, setCustomizingItem] = useState<CafeMenuItem | null>(null);
  const [optSize, setOptSize] = useState<CafeSize>('M');
  const [optSugar, setOptSugar] = useState<string>(CAFE_SUGAR_LEVELS[1]);
  const [optIce, setOptIce] = useState<string>(CAFE_ICE_LEVELS[0]);
  const [optToppingIds, setOptToppingIds] = useState<string[]>([]);
  const [optNote, setOptNote] = useState('');
  const [optQty, setOptQty] = useState(1);

  // Move / Merge table modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState('');

  // Checkout controls
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [discountMode, setDiscountMode] = useState<'amount' | 'percent'>('amount');
  const [discountInput, setDiscountInput] = useState('');
  const [cashInput, setCashInput] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [confirmClearTable, setConfirmClearTable] = useState(false);

  // Menu management state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [menuName, setMenuName] = useState('');
  const [menuCategory, setMenuCategory] = useState<CafeCategory>('Cà phê');
  const [menuBasePrice, setMenuBasePrice] = useState('');
  const [menuCostPrice, setMenuCostPrice] = useState('');
  const [menuSizeM, setMenuSizeM] = useState('4000');
  const [menuSizeL, setMenuSizeL] = useState('8000');
  const [menuFormError, setMenuFormError] = useState('');

  const [newTopName, setNewTopName] = useState('');
  const [newTopPrice, setNewTopPrice] = useState('');
  const [newTopCost, setNewTopCost] = useState('');

  // Table management state
  const [newTableName, setNewTableName] = useState('');
  const [newTableArea, setNewTableArea] = useState('Trong nhà');
  const [tableMsg, setTableMsg] = useState('');

  const activeTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? tables[0],
    [tables, selectedTableId]
  );
  const activeTableId = activeTable?.id ?? '';
  const activeOrder = activeTableId ? orders[activeTableId] : undefined;
  const activeLines = activeOrder?.lines ?? [];

  const tableSummary = useMemo(
    () => computeCafeTableSummary(tables, orders),
    [tables, orders]
  );

  const tableAreas = useMemo(() => getCafeAreas(tables), [tables]);
  const visibleTables = useMemo(() => {
    if (areaFilter === 'all') return tables;
    return tables.filter((t) => t.area.trim().toLowerCase() === areaFilter.toLowerCase());
  }, [tables, areaFilter]);

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menu.filter((m) => {
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (q && !m.name.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [menu, categoryFilter, searchQuery]);

  const rawDiscountNum = Math.max(0, Number(discountInput.replace(/[^\d.]/g, '')) || 0);
  const rawTotals = computeCafeOrderTotals(activeLines, 0);
  const computedDiscount =
    discountMode === 'percent'
      ? Math.round((rawTotals.subtotal * Math.min(100, rawDiscountNum)) / 100)
      : Math.round(rawDiscountNum);
  const orderTotals = computeCafeOrderTotals(activeLines, computedDiscount);

  const cashSuggestions = useMemo(
    () => computeSmartCashSuggestions(orderTotals.totalAmount),
    [orderTotals.totalAmount]
  );
  const cashPaidNum =
    cashInput.trim() === ''
      ? orderTotals.totalAmount
      : Math.max(0, Number(cashInput.replace(/[^\d]/g, '')) || 0);
  const changeAmount = Math.max(0, cashPaidNum - orderTotals.totalAmount);

  const openCustomizeModal = (item: CafeMenuItem) => {
    if (!item.available) return;
    setCustomizingItem(item);
    const isPastry = item.category === 'Bánh ngọt';
    setOptSize(isPastry ? 'S' : item.sizeMExtra > 0 ? 'M' : 'S');
    setOptSugar(isPastry ? '' : CAFE_SUGAR_LEVELS[0]);
    setOptIce(isPastry ? '' : CAFE_ICE_LEVELS[0]);
    setOptToppingIds([]);
    setOptNote('');
    setOptQty(1);
  };

  const quickAddDefault = (item: CafeMenuItem) => {
    if (!item.available || !activeTableId) return;
    const isPastry = item.category === 'Bánh ngọt';
    const pricing = computeCafeLinePricing(item, 'S', []);
    const line: CafeOrderLine = {
      key: buildCafeOrderLineKey({
        itemId: item.id,
        size: 'S',
        sugar: isPastry ? '' : '100%',
        ice: isPastry ? '' : 'Đá chung',
        toppingIds: [],
        note: '',
      }),
      itemId: item.id,
      name: item.name,
      size: 'S',
      sugar: isPastry ? '' : '100%',
      ice: isPastry ? '' : 'Đá chung',
      toppings: [],
      note: '',
      quantity: 1,
      unitPrice: pricing.unitPrice,
      unitCost: pricing.unitCost,
    };
    onUpsertOrder(activeTableId, (prev) => ({
      lines: mergeCafeOrderLines(prev.lines, line),
    }));
  };

  const handleConfirmAddCustomized = () => {
    if (!customizingItem || !activeTableId) return;
    const selectedToppings = toppings.filter((t) => optToppingIds.includes(t.id));
    const pricing = computeCafeLinePricing(customizingItem, optSize, selectedToppings);
    const isPastry = customizingItem.category === 'Bánh ngọt';
    const line: CafeOrderLine = {
      key: buildCafeOrderLineKey({
        itemId: customizingItem.id,
        size: isPastry ? 'S' : optSize,
        sugar: isPastry ? '' : optSugar,
        ice: isPastry ? '' : optIce,
        toppingIds: selectedToppings.map((t) => t.id),
        note: optNote,
      }),
      itemId: customizingItem.id,
      name: customizingItem.name,
      size: isPastry ? 'S' : optSize,
      sugar: isPastry ? '' : optSugar,
      ice: isPastry ? '' : optIce,
      toppings: selectedToppings.map((t) => ({
        id: t.id,
        name: t.name,
        price: t.price,
        costPrice: t.costPrice,
      })),
      note: optNote.trim(),
      quantity: Math.max(1, optQty),
      unitPrice: pricing.unitPrice,
      unitCost: pricing.unitCost,
    };
    onUpsertOrder(activeTableId, (prev) => ({
      lines: mergeCafeOrderLines(prev.lines, line),
    }));
    setCustomizingItem(null);
  };

  const handleUpdateLineQty = (lineKey: string, delta: number) => {
    if (!activeTableId) return;
    onUpsertOrder(activeTableId, (prev) => ({
      lines: prev.lines
        .map((l) => (l.key === lineKey ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    }));
  };

  const handleRemoveLine = (lineKey: string) => {
    if (!activeTableId) return;
    onUpsertOrder(activeTableId, (prev) => ({
      lines: prev.lines.filter((l) => l.key !== lineKey),
    }));
  };

  const handleCheckout = () => {
    if (!activeTableId || activeLines.length === 0) return;
    setCheckoutError('');
    const customerId = activeOrder?.customerId || null;
    if (paymentMethod === 'credit' && !customerId) {
      setCheckoutError('Vui lòng chọn khách hàng để ghi nợ.');
      return;
    }
    if (paymentMethod === 'cash' && cashInput.trim() !== '' && cashPaidNum < orderTotals.totalAmount) {
      setCheckoutError('Tiền khách đưa đang nhỏ hơn tổng thanh toán.');
      return;
    }
    const invoice = onCheckout({
      tableId: activeTableId,
      paymentMethod,
      customerId,
      amountPaid:
        paymentMethod === 'cash' ? cashPaidNum : paymentMethod === 'transfer' ? orderTotals.totalAmount : 0,
      discount: orderTotals.safeDiscount,
      note: activeOrder?.note ?? '',
    });
    if (invoice) {
      setDiscountInput('');
      setCashInput('');
      setPaymentMethod('cash');
      setConfirmClearTable(false);
      onReceiptCreated(invoice);
    }
  };

  const handleSaveMenuItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = menuName.trim();
    const price = Number(menuBasePrice.replace(/[^\d]/g, ''));
    const cost = Number(menuCostPrice.replace(/[^\d]/g, '')) || 0;
    const extraM = Number(menuSizeM.replace(/[^\d]/g, '')) || 0;
    const extraL = Number(menuSizeL.replace(/[^\d]/g, '')) || 0;
    if (!cleanName) {
      setMenuFormError('Vui lòng nhập tên món.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setMenuFormError('Giá bán phải lớn hơn 0 đ.');
      return;
    }
    setMenuFormError('');
    if (editingItemId) {
      const existing = menu.find((m) => m.id === editingItemId);
      if (existing) {
        onUpdateMenuItem({
          ...existing,
          name: cleanName,
          category: menuCategory,
          basePrice: price,
          costPrice: cost,
          sizeMExtra: extraM,
          sizeLExtra: extraL,
        });
      }
      setEditingItemId(null);
    } else {
      onAddMenuItem({
        name: cleanName,
        category: menuCategory,
        basePrice: price,
        costPrice: cost,
        sizeMExtra: extraM,
        sizeLExtra: extraL,
        available: true,
      });
    }
    setMenuName('');
    setMenuBasePrice('');
    setMenuCostPrice('');
    setMenuSizeM('4000');
    setMenuSizeL('8000');
  };

  const handleEditMenuItem = (item: CafeMenuItem) => {
    setEditingItemId(item.id);
    setMenuName(item.name);
    setMenuCategory(item.category);
    setMenuBasePrice(String(item.basePrice));
    setMenuCostPrice(String(item.costPrice));
    setMenuSizeM(String(item.sizeMExtra));
    setMenuSizeL(String(item.sizeLExtra));
    setMenuFormError('');
  };

  const handleAddToppingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTopName.trim();
    const price = Number(newTopPrice.replace(/[^\d]/g, ''));
    const cost = Number(newTopCost.replace(/[^\d]/g, '')) || 0;
    if (!clean || !price) return;
    onAddTopping({ name: clean, price, costPrice: cost });
    setNewTopName('');
    setNewTopPrice('');
    setNewTopCost('');
  };

  const handleAddTableSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTableName.trim()) return;
    onAddTable(newTableName, newTableArea);
    setNewTableName('');
    setTableMsg('Đã thêm bàn mới.');
  };

  const handleConfirmTransfer = () => {
    if (!activeTableId || !transferTargetId) return;
    const ok = onMoveOrMergeTable(activeTableId, transferTargetId);
    if (ok) {
      setSelectedTableId(transferTargetId);
      setTransferOpen(false);
      setTransferTargetId('');
    }
  };

  const customizingPricing = useMemo(() => {
    if (!customizingItem) return { unitPrice: 0, unitCost: 0 };
    const selectedToppings = toppings.filter((t) => optToppingIds.includes(t.id));
    return computeCafeLinePricing(customizingItem, optSize, selectedToppings);
  }, [customizingItem, optSize, optToppingIds, toppings]);

  return (
    <div className="space-y-5">
      {/* Compact Header Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="grid grid-cols-3 sm:flex items-center gap-1 p-1 bg-slate-100 rounded-md w-full sm:w-fit max-w-full">
          {(
            [
              { id: 'serve', label: 'Phục vụ & Gọi món', shortLabel: 'Gọi món' },
              { id: 'menu', label: `Thực đơn (${menu.length})`, shortLabel: `Menu (${menu.length})` },
              { id: 'tables', label: `Quản lý bàn (${tables.length})`, shortLabel: `Bàn (${tables.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-2 sm:px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 text-xs font-medium rounded transition-colors whitespace-nowrap text-center ${
                subTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="sm:hidden">{tab.shortLabel}</span>
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600 font-mono-tabular flex-wrap">
          <span>
            Đang phục vụ:{' '}
            <strong className="text-teal-700">
              {tableSummary.occupiedCount}/{tables.length}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Bàn trống: <strong className="text-slate-900">{tableSummary.freeCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Tạm tính tại bàn:{' '}
            <strong className="text-slate-900">{formatVND(tableSummary.pendingRevenue)}</strong>
          </span>
        </div>
      </div>

      {/* TAB 1: Serve & Order */}
      {subTab === 'serve' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Table selector + Drink menu */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            {/* Tables Grid */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <UtensilsCrossed className="w-3.5 h-3.5 text-teal-700" />
                  Chọn bàn / Mang đi
                </h2>
                <span className="text-[11px] text-slate-500">
                  Màu vàng = đang có khách gọi món
                </span>
              </div>
              {tableAreas.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setAreaFilter('all')}
                    className={`px-2.5 py-1.5 min-h-[32px] text-[11px] font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
                      areaFilter === 'all'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Tất cả ({tables.length})
                  </button>
                  {tableAreas.map((area) => (
                    <button
                      key={area}
                      type="button"
                      onClick={() => setAreaFilter(area)}
                      className={`px-2.5 py-1.5 min-h-[32px] text-[11px] font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
                        areaFilter.toLowerCase() === area.toLowerCase()
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {area}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2">
                {visibleTables.map((tb) => {
                  const ord = orders[tb.id];
                  const hasOrder = Boolean(ord && ord.lines.length > 0);
                  const tbTotal = hasOrder
                    ? computeCafeOrderTotals(ord!.lines, ord!.discount)
                    : null;
                  const isSelected = tb.id === activeTableId;
                  return (
                    <button
                      key={tb.id}
                      type="button"
                      onClick={() => {
                        setSelectedTableId(tb.id);
                        setCheckoutError('');
                        setConfirmClearTable(false);
                      }}
                      className={`text-left p-2.5 min-h-[54px] rounded-md border transition-colors ${
                        isSelected
                          ? 'border-teal-700 ring-1 ring-teal-700 bg-teal-50/70'
                          : hasOrder
                            ? 'border-amber-300 bg-amber-50/60 hover:bg-amber-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {tb.name}
                        </span>
                        {hasOrder && (
                          <span className="text-[10px] font-mono-tabular font-semibold text-teal-800 shrink-0">
                            {tbTotal!.itemCount} ly
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono-tabular mt-0.5 text-slate-500 truncate">
                        {hasOrder ? formatVND(tbTotal!.totalAmount) : tb.area}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drink Filter + Grid */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 justify-between">
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                      categoryFilter === 'all'
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Tất cả
                  </button>
                  {CAFE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-52 shrink-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm món nước, bánh..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {filteredMenu.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  Không có món nào khớp bộ lọc hiện tại.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {filteredMenu.map((item) => (
                    <div
                      key={item.id}
                      className={`border rounded-md p-3 flex flex-col justify-between gap-2 transition-colors ${
                        item.available
                          ? 'border-slate-200 bg-white hover:border-teal-400'
                          : 'border-slate-200 bg-slate-50 opacity-60'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!item.available}
                        onClick={() => openCustomizeModal(item)}
                        className="text-left space-y-1 disabled:cursor-not-allowed"
                      >
                        <p className="text-[11px] text-slate-500">{item.category}</p>
                        <p className="text-sm font-semibold text-slate-900 leading-snug">
                          {item.name}
                        </p>
                        <div className="flex items-baseline justify-between gap-2 pt-0.5">
                          <span className="font-mono-tabular text-sm font-bold text-teal-700">
                            {formatVND(item.basePrice)}
                          </span>
                          {item.available ? (
                            <span className="text-[11px] text-slate-400">
                              {item.sizeMExtra > 0 ? 'Size S/M/L' : 'Chọn số lượng'}
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-red-600">Tạm hết</span>
                          )}
                        </div>
                      </button>

                      {item.available && (
                        <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => quickAddDefault(item)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-[32px] text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Thêm nhanh
                          </button>
                          <button
                            type="button"
                            onClick={() => openCustomizeModal(item)}
                            className="px-2.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-[32px] text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
                          >
                            Tuỳ chọn
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Active Table Order & Checkout */}
          <div
            ref={orderPanelRef}
            className="lg:col-span-5 xl:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden lg:sticky lg:top-[72px] scroll-mt-16"
          >
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5 min-w-0">
                  <Coffee className="w-4 h-4 text-teal-700 shrink-0" />
                  <span className="truncate">{activeTable?.name || 'Mang đi'}</span>
                </h2>
                <p className="text-[11px] text-slate-500 font-mono-tabular truncate">
                  {orderTotals.itemCount > 0
                    ? `${orderTotals.itemCount} món · ${activeTable?.area || ''}`
                    : 'Chưa gọi món nào'}
                </p>
              </div>
              {activeLines.length > 0 && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const fallbackTarget = tables.find((t) => t.id !== activeTableId)?.id ?? '';
                      setTransferTargetId(fallbackTarget);
                      setTransferOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ArrowRightLeft className="w-3 h-3" />
                    Chuyển/Gộp
                  </button>
                  {confirmClearTable ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClearOrder(activeTableId);
                        setConfirmClearTable(false);
                      }}
                      className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700"
                    >
                      Xoá bàn
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearTable(true)}
                      aria-label="Xoá món tại bàn"
                      className="p-1 text-slate-400 hover:text-red-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Order Lines */}
            <div className="p-4 space-y-2.5 max-h-[300px] overflow-y-auto divide-y divide-slate-100">
              {activeLines.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Chọn món bên trái để bắt đầu order cho {activeTable?.name || 'bàn này'}.
                </p>
              ) : (
                activeLines.map((line) => (
                  <div key={line.key} className="pt-2.5 first:pt-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900">{line.name}</p>
                        <p className="text-[11px] text-slate-500 leading-snug">
                          {formatCafeLineOptions(line)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.key)}
                        aria-label="Xoá món"
                        className="text-slate-400 hover:text-red-600 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1 border border-slate-200 rounded">
                        <button
                          type="button"
                          onClick={() => handleUpdateLineQty(line.key, -1)}
                          aria-label="Giảm số lượng"
                          className="p-1 text-slate-600 hover:bg-slate-100"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2 text-xs font-mono-tabular font-semibold">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUpdateLineQty(line.key, 1)}
                          aria-label="Tăng số lượng"
                          className="p-1 text-slate-600 hover:bg-slate-100"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="font-mono-tabular text-xs font-semibold text-slate-900">
                        {formatVND(line.unitPrice * line.quantity)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Checkout Section */}
            <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Khách hàng
                  </label>
                  <select
                    value={activeOrder?.customerId ?? ''}
                    onChange={(e) => {
                      if (!activeTableId) return;
                      onUpsertOrder(activeTableId, (prev) => ({
                        lines: prev.lines,
                        customerId: e.target.value,
                      }));
                    }}
                    disabled={activeLines.length === 0}
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-50"
                  >
                    <option value="">Khách lẻ</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-medium text-slate-600">Giảm giá</label>
                    <div className="inline-flex border border-slate-200 rounded overflow-hidden text-[10px]">
                      <button
                        type="button"
                        onClick={() => setDiscountMode('amount')}
                        className={`px-1.5 py-0.5 ${
                          discountMode === 'amount' ? 'bg-teal-700 text-white' : 'bg-white text-slate-600'
                        }`}
                      >
                        đ
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountMode('percent')}
                        className={`px-1.5 py-0.5 ${
                          discountMode === 'percent' ? 'bg-teal-700 text-white' : 'bg-white text-slate-600'
                        }`}
                      >
                        %
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder={discountMode === 'percent' ? '0 %' : '0 đ'}
                    className="w-full px-2 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'cash', label: 'Tiền mặt' },
                    { id: 'transfer', label: 'Chuyển khoản' },
                    { id: 'credit', label: 'Ghi nợ' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(m.id);
                      setCheckoutError('');
                    }}
                    className={`px-1 py-2 min-h-[38px] text-xs font-medium rounded border transition-colors leading-tight text-center ${
                      paymentMethod === m.id
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {paymentMethod === 'cash' && activeLines.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-600">Khách đưa</span>
                    <input
                      type="text"
                      value={cashInput}
                      onChange={(e) => setCashInput(e.target.value)}
                      placeholder={String(orderTotals.totalAmount)}
                      className="w-32 text-right px-2 py-1 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {cashSuggestions.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashInput(String(amt))}
                        className="px-2 py-0.5 text-[11px] font-mono-tabular bg-white border border-slate-200 rounded hover:bg-slate-100"
                      >
                        {amt >= 1000 ? `${amt / 1000}k` : amt}
                      </button>
                    ))}
                  </div>
                  {cashInput.trim() !== '' && cashPaidNum >= orderTotals.totalAmount && (
                    <p className="text-[11px] font-mono-tabular text-emerald-700 text-right font-medium">
                      Tiền thối: {formatVND(changeAmount)}
                    </p>
                  )}
                </div>
              )}

              {checkoutError && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                  {checkoutError}
                </p>
              )}

              <div className="pt-2 border-t border-slate-200 space-y-2">
                {orderTotals.safeDiscount > 0 && (
                  <div className="flex justify-between text-xs text-slate-500 font-mono-tabular">
                    <span>Tạm tính / Giảm</span>
                    <span>
                      {formatVND(orderTotals.subtotal)} / -{formatVND(orderTotals.safeDiscount)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Tổng thanh toán</span>
                  <span className="font-mono-tabular text-lg font-bold text-teal-700">
                    {formatVND(orderTotals.totalAmount)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={activeLines.length === 0}
                  onClick={handleCheckout}
                  className="w-full py-3 sm:py-2.5 min-h-[44px] text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-40 transition-colors"
                >
                  Thanh toán &amp; Xuất hoá đơn
                </button>
              </div>
            </div>
          </div>

          {activeLines.length > 0 && (
            <div className="lg:hidden fixed bottom-3 left-3 right-3 z-20 safe-pb pointer-events-none">
              <button
                type="button"
                onClick={() =>
                  orderPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
                className="pointer-events-auto w-full flex items-center justify-between gap-3 px-4 py-3 min-h-[48px] bg-teal-700 hover:bg-teal-800 text-white rounded-lg shadow-lg border border-teal-800/30 text-xs font-semibold"
              >
                <span className="truncate">
                  {activeTable?.name || 'Mang đi'} · {orderTotals.itemCount} món
                </span>
                <span className="font-mono-tabular whitespace-nowrap shrink-0">
                  {formatVND(orderTotals.totalAmount)} · Xem đơn
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Menu & Toppings Management */}
      {subTab === 'menu' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-sm font-semibold text-slate-900">Danh sách món nước &amp; bánh</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-600">
                    <th className="py-2.5 px-4">Tên món</th>
                    <th className="py-2.5 px-4">Nhóm</th>
                    <th className="py-2.5 px-4 text-right">Giá S / Vốn</th>
                    <th className="py-2.5 px-4 text-right">Cộng M / L</th>
                    <th className="py-2.5 px-4 text-center">Trạng thái</th>
                    <th className="py-2.5 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {menu.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{item.name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{item.category}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {formatVND(item.basePrice)}
                        </span>
                        <span className="text-slate-400"> / {formatVND(item.costPrice)}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                        +{item.sizeMExtra / 1000}k / +{item.sizeLExtra / 1000}k
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMenuItem({ ...item, available: !item.available })
                          }
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            item.available
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {item.available ? 'Còn bán' : 'Tạm hết'}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditMenuItem(item)}
                            aria-label="Sửa món"
                            className="p-1 text-slate-500 hover:text-teal-700"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMenuItem(item.id)}
                            aria-label="Xoá món"
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-5">
            <form
              onSubmit={handleSaveMenuItem}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                {editingItemId ? 'Cập nhật món' : 'Thêm món mới'}
              </h3>
              <input
                type="text"
                value={menuName}
                onChange={(e) => setMenuName(e.target.value)}
                placeholder="Tên món (VD: Trà sen vàng)"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <select
                value={menuCategory}
                onChange={(e) => setMenuCategory(e.target.value as CafeCategory)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {CAFE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Giá bán S (đ)</span>
                  <input
                    type="number"
                    min={0}
                    value={menuBasePrice}
                    onChange={(e) => setMenuBasePrice(e.target.value)}
                    placeholder="VD: 25000"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Giá vốn (đ)</span>
                  <input
                    type="number"
                    min={0}
                    value={menuCostPrice}
                    onChange={(e) => setMenuCostPrice(e.target.value)}
                    placeholder="VD: 8000"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Cộng Size M (đ)</span>
                  <input
                    type="number"
                    min={0}
                    value={menuSizeM}
                    onChange={(e) => setMenuSizeM(e.target.value)}
                    placeholder="VD: 4000"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600">Cộng Size L (đ)</span>
                  <input
                    type="number"
                    min={0}
                    value={menuSizeL}
                    onChange={(e) => setMenuSizeL(e.target.value)}
                    placeholder="VD: 8000"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </label>
              </div>
              {menuFormError && <p className="text-xs text-red-600">{menuFormError}</p>}
              <div className="flex gap-2">
                {editingItemId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItemId(null);
                      setMenuName('');
                      setMenuBasePrice('');
                      setMenuCostPrice('');
                    }}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md"
                  >
                    Huỷ
                  </button>
                )}
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  {editingItemId ? 'Lưu cập nhật' : 'Thêm món'}
                </button>
              </div>
            </form>

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Topping thêm ({toppings.length})</h3>
              <div className="divide-y divide-slate-100 text-xs max-h-48 overflow-y-auto">
                {toppings.map((t) => (
                  <div key={t.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-800 font-medium">{t.name}</span>
                    <div className="flex items-center gap-2 font-mono-tabular">
                      <span className="text-teal-700 font-semibold">+{formatVND(t.price)}</span>
                      <button
                        type="button"
                        onClick={() => onDeleteTopping(t.id)}
                        aria-label="Xoá topping"
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={handleAddToppingSubmit} className="space-y-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={newTopName}
                  onChange={(e) => setNewTopName(e.target.value)}
                  placeholder="Tên topping (VD: Pudding trứng)"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600">Giá bán (đ)</span>
                    <input
                      type="number"
                      min={0}
                      value={newTopPrice}
                      onChange={(e) => setNewTopPrice(e.target.value)}
                      placeholder="VD: 5000"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600">Giá vốn (đ)</span>
                    <input
                      type="number"
                      min={0}
                      value={newTopCost}
                      onChange={(e) => setNewTopCost(e.target.value)}
                      placeholder="VD: 2000"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="w-full py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                >
                  Thêm topping
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Tables Management */}
      {subTab === 'tables' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Danh sách bàn &amp; khu vực</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {tables.map((tb) => {
                const occupied = Boolean(orders[tb.id]?.lines.length);
                return (
                  <div
                    key={tb.id}
                    className="border border-slate-200 rounded-md p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">{tb.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {tb.area} · {occupied ? 'Đang có khách' : 'Trống'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const res = onRemoveTable(tb.id);
                        setTableMsg(res.ok ? `Đã xoá ${tb.name}.` : res.message || '');
                      }}
                      aria-label={`Xoá ${tb.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
            {tableMsg && <p className="text-xs text-slate-700 font-medium">{tableMsg}</p>}
          </div>

          <form
            onSubmit={handleAddTableSubmit}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Thêm bàn mới</h3>
            <input
              type="text"
              value={newTableName}
              onChange={(e) => setNewTableName(e.target.value)}
              placeholder="VD: Bàn 09 hoặc Sân thượng 1"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
            />
            <input
              type="text"
              value={newTableArea}
              onChange={(e) => setNewTableArea(e.target.value)}
              placeholder="Khu vực (VD: Trong nhà, Sân vườn)"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
            />
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
            >
              Thêm bàn
            </button>
          </form>
        </div>
      )}

      {/* Drink Customization Modal */}
      {customizingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{customizingItem.name}</h3>
                <p className="text-[11px] text-slate-500">
                  Thêm cho {activeTable?.name || 'Mang đi'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              {customizingItem.category !== 'Bánh ngọt' && (
                <>
                  <div>
                    <p className="font-semibold text-slate-700 mb-1.5">Chọn Size</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['S', 'M', 'L'] as const).map((sz) => {
                        const extra =
                          sz === 'M'
                            ? customizingItem.sizeMExtra
                            : sz === 'L'
                              ? customizingItem.sizeLExtra
                              : 0;
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setOptSize(sz)}
                            className={`py-2 px-2 rounded border font-medium transition-colors ${
                              optSize === sz
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            Size {sz}
                            <span className="block text-[10px] font-mono-tabular opacity-90">
                              {formatVND(customizingItem.basePrice + extra)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="font-semibold text-slate-700 mb-1.5">Mức đường</p>
                    <div className="flex flex-wrap gap-1.5">
                      {CAFE_SUGAR_LEVELS.map((sg) => (
                        <button
                          key={sg}
                          type="button"
                          onClick={() => setOptSugar(sg)}
                          className={`px-2.5 py-1 rounded border font-medium ${
                            optSugar === sg
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          {sg}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="font-semibold text-slate-700 mb-1.5">Mức đá</p>
                    <div className="flex flex-wrap gap-1.5">
                      {CAFE_ICE_LEVELS.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setOptIce(ic)}
                          className={`px-2.5 py-1 rounded border font-medium ${
                            optIce === ic
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          {ic}
                        </button>
                      ))}
                    </div>
                  </div>

                  {toppings.length > 0 && (
                    <div>
                      <p className="font-semibold text-slate-700 mb-1.5">Topping thêm</p>
                      <div className="grid grid-cols-1 gap-1.5">
                        {toppings.map((t) => {
                          const checked = optToppingIds.includes(t.id);
                          return (
                            <label
                              key={t.id}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 border border-slate-200 rounded cursor-pointer hover:bg-slate-50"
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setOptToppingIds((prev) =>
                                      checked ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                                    )
                                  }
                                />
                                <span className="text-slate-800">{t.name}</span>
                              </span>
                              <span className="font-mono-tabular font-semibold text-teal-700">
                                +{formatVND(t.price)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ghi chú pha chế</label>
                <input
                  type="text"
                  value={optNote}
                  onChange={(e) => setOptNote(e.target.value)}
                  placeholder="VD: Ít sữa, ly giấy, mang lên trước..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <div className="inline-flex items-center gap-2 border border-slate-200 rounded-md px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => Math.max(1, q - 1))}
                    className="p-1.5 hover:bg-slate-100 rounded"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-6 text-center font-mono-tabular font-bold">{optQty}</span>
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => q + 1)}
                    className="p-1.5 hover:bg-slate-100 rounded"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmAddCustomized}
                  className="px-4 py-2 font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 font-mono-tabular"
                >
                  Thêm · {formatVND(customizingPricing.unitPrice * optQty)}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Move / Merge Table Modal */}
      {transferOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Chuyển / Gộp bàn từ {activeTable?.name}
              </h3>
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-600">
                Chọn bàn đích. Nếu bàn đích đã có món, hệ thống sẽ tự động gộp chung đơn.
              </p>
              <select
                value={transferTargetId}
                onChange={(e) => setTransferTargetId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md"
              >
                {tables
                  .filter((t) => t.id !== activeTableId)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({orders[t.id]?.lines.length ? 'Đang có khách — sẽ gộp' : 'Trống'})
                    </option>
                  ))}
              </select>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTransferOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded"
                >
                  Huỷ
                </button>
                <button
                  type="button"
                  onClick={handleConfirmTransfer}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800"
                >
                  Xác nhận
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
