import {
  CafeBarTicketItem,
  CafeDeliveryChannel,
  CafeMenuItem,
  CafeOrderLine,
  CafeOrderType,
  CafeSize,
  CafeTable,
  CafeTableOrder,
  CafeTopping,
  Invoice,
  InvoiceItem,
} from '../types/store';

export function computeCafeLinePricing(
  item: CafeMenuItem,
  size: CafeSize,
  toppings: CafeTopping[]
): { unitPrice: number; unitCost: number } {
  const sizeExtra =
    size === 'M' ? Math.max(0, item.sizeMExtra) : size === 'L' ? Math.max(0, item.sizeLExtra) : 0;
  const toppingPrice = toppings.reduce((s, t) => s + Math.max(0, t.price), 0);
  const toppingCost = toppings.reduce((s, t) => s + Math.max(0, t.costPrice), 0);
  return {
    unitPrice: Math.max(0, Math.round(item.basePrice + sizeExtra + toppingPrice)),
    unitCost: Math.max(0, Math.round(item.costPrice + toppingCost)),
  };
}

export function buildCafeOrderLineKey(params: {
  itemId: string;
  size: CafeSize;
  sugar: string;
  ice: string;
  toppingIds: string[];
  note: string;
}): string {
  const sortedToppings = [...params.toppingIds].sort().join(',');
  const cleanNote = params.note.trim().toLowerCase();
  return `${params.itemId}|${params.size}|${params.sugar}|${params.ice}|${sortedToppings}|${cleanNote}`;
}

export function formatCafeLineOptions(
  line: Pick<CafeOrderLine, 'size' | 'sugar' | 'ice' | 'toppings' | 'note'>,
  includeSize = true
): string {
  const parts: string[] = [];
  if (includeSize) parts.push(`Size ${line.size}`);
  if (line.sugar) parts.push(`${line.sugar} đường`);
  if (line.ice) parts.push(line.ice);
  if (line.toppings.length > 0) {
    parts.push(`+${line.toppings.map((t) => t.name).join(', ')}`);
  }
  if (line.note.trim()) {
    parts.push(`Ghi chú: ${line.note.trim()}`);
  }
  return parts.join(' · ');
}

export function computeCafeOrderTotals(
  lines: CafeOrderLine[],
  discount = 0
): {
  itemCount: number;
  subtotal: number;
  safeDiscount: number;
  totalAmount: number;
  totalCost: number;
} {
  let itemCount = 0;
  let subtotal = 0;
  let totalCost = 0;
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(line.quantity));
    itemCount += qty;
    subtotal += Math.max(0, line.unitPrice) * qty;
    totalCost += Math.max(0, line.unitCost) * qty;
  }
  const safeDiscount = Math.min(subtotal, Math.max(0, Math.round(discount)));
  return {
    itemCount,
    subtotal,
    safeDiscount,
    totalAmount: Math.max(0, subtotal - safeDiscount),
    totalCost,
  };
}

export function computeCafeFullTotals(
  lines: CafeOrderLine[],
  discount = 0,
  serviceChargePct = 0,
  shippingFee = 0
): {
  itemCount: number;
  subtotal: number;
  safeDiscount: number;
  serviceCharge: number;
  shippingFee: number;
  totalAmount: number;
  totalCost: number;
} {
  const base = computeCafeOrderTotals(lines, discount);
  const taxable = Math.max(0, base.subtotal - base.safeDiscount);
  const safePct = Math.min(50, Math.max(0, Number.isFinite(serviceChargePct) ? serviceChargePct : 0));
  const serviceCharge = Math.round((taxable * safePct) / 100);
  const safeShipping = Math.max(0, Math.round(Number.isFinite(shippingFee) ? shippingFee : 0));
  return {
    itemCount: base.itemCount,
    subtotal: base.subtotal,
    safeDiscount: base.safeDiscount,
    serviceCharge,
    shippingFee: safeShipping,
    totalAmount: taxable + serviceCharge + safeShipping,
    totalCost: base.totalCost,
  };
}

export function mergeCafeOrderLines(
  existing: CafeOrderLine[],
  incoming: CafeOrderLine
): CafeOrderLine[] {
  const idx = existing.findIndex((l) => l.key === incoming.key);
  if (idx === -1) {
    return [...existing, incoming];
  }
  return existing.map((l, i) =>
    i === idx ? { ...l, quantity: l.quantity + Math.max(1, incoming.quantity) } : l
  );
}

export function mergeCafeTableLines(
  targetLines: CafeOrderLine[],
  sourceLines: CafeOrderLine[]
): CafeOrderLine[] {
  let result = [...targetLines];
  for (const line of sourceLines) {
    result = mergeCafeOrderLines(result, line);
  }
  return result;
}

export function getCafeUnsentDelta(lines: CafeOrderLine[]): {
  unsentCount: number;
  items: CafeBarTicketItem[];
} {
  const items: CafeBarTicketItem[] = [];
  let unsentCount = 0;
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(line.quantity));
    const sent = Math.max(0, Math.floor(line.sentQty ?? 0));
    const diff = qty - sent;
    if (diff > 0) {
      unsentCount += diff;
      items.push({
        key: line.key,
        itemId: line.itemId,
        name: line.name,
        optionsText: formatCafeLineOptions(line, true),
        quantity: diff,
        done: false,
        action: 'add',
      });
    }
  }
  return { unsentCount, items };
}

export function markCafeLinesAsSent(lines: CafeOrderLine[]): CafeOrderLine[] {
  return lines.map((l) => ({
    ...l,
    sentQty: Math.max(0, Math.floor(l.quantity)),
  }));
}

export function splitCafeOrderLines(
  sourceLines: CafeOrderLine[],
  splitQuantities: Record<string, number>
): { remaining: CafeOrderLine[]; moved: CafeOrderLine[] } {
  const remaining: CafeOrderLine[] = [];
  const moved: CafeOrderLine[] = [];
  for (const line of sourceLines) {
    const maxQty = Math.max(0, Math.floor(line.quantity));
    const take = Math.min(maxQty, Math.max(0, Math.floor(splitQuantities[line.key] ?? 0)));
    const stay = maxQty - take;
    const prevSent = Math.max(0, Math.floor(line.sentQty ?? 0));
    const movedSent = Math.min(prevSent, take);
    const remainSent = Math.min(stay, Math.max(0, prevSent - movedSent));

    if (take > 0) {
      moved.push({ ...line, quantity: take, sentQty: movedSent });
    }
    if (stay > 0) {
      remaining.push({ ...line, quantity: stay, sentQty: remainSent });
    }
  }
  return { remaining, moved };
}

export function formatCafeInvoiceItems(
  lines: CafeOrderLine[],
  extras?: { serviceCharge?: number; shippingFee?: number }
): InvoiceItem[] {
  const items: InvoiceItem[] = lines.map((line) => {
    const opts = formatCafeLineOptions(line, true);
    return {
      productId: `cafe-${line.itemId}`,
      sku: `CAFE-${line.itemId.toUpperCase()}`,
      name: opts ? `${line.name} (${opts})` : line.name,
      unit: 'Ly',
      quantity: Math.max(1, Math.floor(line.quantity)),
      unitMode: 'unit',
      baseQuantity: Math.max(1, Math.floor(line.quantity)),
      costPrice: Math.max(0, line.unitCost),
      sellPrice: Math.max(0, line.unitPrice),
    };
  });
  const serviceCharge = Math.max(0, Math.round(extras?.serviceCharge ?? 0));
  if (serviceCharge > 0) {
    items.push({
      productId: 'cafe-service-fee',
      sku: 'CAFE-FEE',
      name: 'Phí phục vụ / Phụ thu',
      unit: 'Lần',
      quantity: 1,
      unitMode: 'unit',
      baseQuantity: 1,
      costPrice: 0,
      sellPrice: serviceCharge,
    });
  }
  const shippingFee = Math.max(0, Math.round(extras?.shippingFee ?? 0));
  if (shippingFee > 0) {
    items.push({
      productId: 'cafe-shipping-fee',
      sku: 'CAFE-SHIP',
      name: 'Phí giao hàng',
      unit: 'Chuyến',
      quantity: 1,
      unitMode: 'unit',
      baseQuantity: 1,
      costPrice: 0,
      sellPrice: shippingFee,
    });
  }
  return items;
}

export function computeCafeTableSummary(
  tables: CafeTable[],
  orders: Record<string, CafeTableOrder | undefined>
): { occupiedCount: number; reservedCount: number; freeCount: number; pendingRevenue: number } {
  let occupiedCount = 0;
  let reservedCount = 0;
  let pendingRevenue = 0;
  for (const tb of tables) {
    const order = orders[tb.id];
    if (order && order.lines.length > 0) {
      occupiedCount += 1;
      pendingRevenue += computeCafeFullTotals(
        order.lines,
        order.discount,
        order.serviceChargePct ?? 0,
        order.shippingFee ?? 0
      ).totalAmount;
    } else if (tb.reservation) {
      reservedCount += 1;
    }
  }
  return {
    occupiedCount,
    reservedCount,
    freeCount: Math.max(0, tables.length - occupiedCount - reservedCount),
    pendingRevenue,
  };
}

export function formatCafeElapsed(openedAtIso: string | undefined, nowMs = Date.now()): string {
  if (!openedAtIso) return '';
  const openedMs = Date.parse(openedAtIso);
  if (!Number.isFinite(openedMs)) return '';
  const diffMin = Math.max(0, Math.floor((nowMs - openedMs) / 60000));
  if (diffMin < 1) return 'Vừa mở';
  if (diffMin < 60) return `${diffMin}p`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins === 0 ? `${hours}g` : `${hours}g${String(mins).padStart(2, '0')}p`;
}

export function getCafeOrderTypeLabel(type: CafeOrderType | undefined): string {
  if (type === 'takeaway') return 'Mang đi';
  if (type === 'delivery') return 'Giao hàng';
  return 'Tại bàn';
}

export function getCafeDeliveryChannelLabel(channel: CafeDeliveryChannel | undefined): string {
  switch (channel) {
    case 'shopeefood':
      return 'ShopeeFood';
    case 'grabfood':
      return 'GrabFood';
    case 'befood':
      return 'BeFood';
    default:
      return 'Tự giao';
  }
}

export function isCafeInvoice(invoice: { items: Array<{ productId: string }> }): boolean {
  return invoice.items.some((item) => item.productId.startsWith('cafe-'));
}

export function getCafeAreas(tables: CafeTable[]): string[] {
  const seen = new Set<string>();
  const areas: string[] = [];
  for (const tb of tables) {
    const clean = tb.area.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    areas.push(clean);
  }
  return areas;
}

export function computeTodayCafeStats(
  invoices: Invoice[],
  nowMs = Date.now()
): {
  orderCount: number;
  cupsSold: number;
  revenue: number;
  profit: number;
  topDrinks: Array<{ name: string; qty: number; revenue: number }>;
} {
  const now = new Date(nowMs);
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const drinkMap = new Map<string, { name: string; qty: number; revenue: number }>();

  let orderCount = 0;
  let cupsSold = 0;
  let revenue = 0;
  let profit = 0;

  for (const inv of invoices) {
    if (inv.status === 'voided') continue;
    const createdMs = Date.parse(inv.createdAt);
    if (!Number.isFinite(createdMs) || createdMs < startOfDay) continue;
    if (!isCafeInvoice(inv)) continue;

    orderCount += 1;
    revenue += inv.totalAmount;
    profit += inv.totalAmount - inv.totalCost;

    for (const item of inv.items) {
      if (!item.productId.startsWith('cafe-')) continue;
      if (item.productId === 'cafe-service-fee' || item.productId === 'cafe-shipping-fee') continue;
      cupsSold += item.quantity;
      const baseName = item.name.split(' (')[0].trim() || item.name;
      const prev = drinkMap.get(baseName);
      if (prev) {
        prev.qty += item.quantity;
        prev.revenue += item.sellPrice * item.quantity;
      } else {
        drinkMap.set(baseName, {
          name: baseName,
          qty: item.quantity,
          revenue: item.sellPrice * item.quantity,
        });
      }
    }
  }

  const topDrinks = Array.from(drinkMap.values())
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 5);

  return { orderCount, cupsSold, revenue, profit, topDrinks };
}

