import {
  CashbookEntry,
  Customer,
  Invoice,
  Product,
  mergeProductCategories,
} from '../types/store';
import { formatShortDate, getExpiryStatus } from './format';

export type ReportPeriod = 'today' | '7days' | '30days' | 'month' | 'all';

export interface PeriodSummary {
  period: ReportPeriod;
  invoiceCount: number;
  revenue: number;
  totalCost: number;
  grossProfit: number;
  grossMarginPct: number;
  expenses: number;
  otherIncome: number;
  netProfit: number;
  avgOrderValue: number;
  totalDiscount: number;
  cashRevenue: number;
  transferRevenue: number;
  creditRevenue: number;
  previousRevenue: number | null;
  revenueDeltaPct: number | null;
  totalDebt: number;
  voidedCount: number;
}

export interface DailyRevenuePoint {
  key: string;
  label: string;
  revenue: number;
  profit: number;
  orders: number;
}

export interface CategoryPerformanceRow {
  category: string;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number;
  sharePct: number;
  widthPct: number;
}

export interface TopProductRow {
  key: string;
  name: string;
  sku: string;
  quantity: number;
  revenue: number;
  profit: number;
  marginPct: number;
}

export interface PeakHourRow {
  hour: number;
  label: string;
  orders: number;
  revenue: number;
  widthPct: number;
}

export interface InventoryValuation {
  totalSkus: number;
  totalUnits: number;
  totalCostValue: number;
  totalRetailValue: number;
  expectedGrossProfit: number;
  avgMarginPct: number;
  outOfStockCount: number;
  lowStockCount: number;
  expiringCount: number;
  expiredCount: number;
}

function startOfDay(d: Date): Date {
  const copy = new Date(d.getTime());
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function getPeriodBounds(
  period: ReportPeriod,
  now: Date = new Date()
): { start: Date | null; end: Date; prevStart: Date | null; prevEnd: Date | null } {
  const todayStart = startOfDay(now);
  const end = new Date(now.getTime());
  end.setHours(23, 59, 59, 999);

  if (period === 'today') {
    const prevStart = new Date(todayStart.getTime());
    prevStart.setDate(prevStart.getDate() - 1);
    const prevEnd = new Date(todayStart.getTime() - 1);
    return { start: todayStart, end, prevStart, prevEnd };
  }

  if (period === '7days') {
    const start = new Date(todayStart.getTime());
    start.setDate(start.getDate() - 6);
    const prevEnd = new Date(start.getTime() - 1);
    const prevStart = new Date(start.getTime());
    prevStart.setDate(prevStart.getDate() - 7);
    return { start, end, prevStart, prevEnd };
  }

  if (period === '30days') {
    const start = new Date(todayStart.getTime());
    start.setDate(start.getDate() - 29);
    const prevEnd = new Date(start.getTime() - 1);
    const prevStart = new Date(start.getTime());
    prevStart.setDate(prevStart.getDate() - 30);
    return { start, end, prevStart, prevEnd };
  }

  if (period === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const prevEnd = new Date(start.getTime() - 1);
    return { start, end, prevStart, prevEnd };
  }

  return { start: null, end, prevStart: null, prevEnd: null };
}

function isWithinBounds(iso: string, start: Date | null, end: Date): boolean {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  if (start && t < start.getTime()) return false;
  return t <= end.getTime();
}

export function filterInvoicesByPeriod(
  invoices: Invoice[],
  period: ReportPeriod,
  now: Date = new Date()
): Invoice[] {
  const { start, end } = getPeriodBounds(period, now);
  return invoices.filter((inv) => isWithinBounds(inv.createdAt, start, end));
}

export function computePeriodSummary(params: {
  invoices: Invoice[];
  cashbookEntries: CashbookEntry[];
  customers: Customer[];
  period: ReportPeriod;
  now?: Date;
}): PeriodSummary {
  const { invoices, cashbookEntries, customers, period } = params;
  const now = params.now ?? new Date();
  const { start, end, prevStart, prevEnd } = getPeriodBounds(period, now);

  const periodInvoices = invoices.filter((inv) => isWithinBounds(inv.createdAt, start, end));
  const activeInvoices = periodInvoices.filter((inv) => inv.status !== 'voided');
  const voidedCount = periodInvoices.length - activeInvoices.length;

  const revenue = activeInvoices.reduce((s, i) => s + i.totalAmount, 0);
  const totalCost = activeInvoices.reduce((s, i) => s + i.totalCost, 0);
  const grossProfit = revenue - totalCost;
  const grossMarginPct = revenue > 0 ? Math.round((grossProfit / revenue) * 1000) / 10 : 0;
  const avgOrderValue = activeInvoices.length > 0 ? Math.round(revenue / activeInvoices.length) : 0;
  const totalDiscount = activeInvoices.reduce((s, i) => s + (i.discount || 0), 0);

  const cashRevenue = activeInvoices
    .filter((i) => i.paymentMethod === 'cash')
    .reduce((s, i) => s + i.totalAmount, 0);
  const transferRevenue = activeInvoices
    .filter((i) => i.paymentMethod === 'transfer')
    .reduce((s, i) => s + i.totalAmount, 0);
  const creditRevenue = activeInvoices
    .filter((i) => i.paymentMethod === 'credit')
    .reduce((s, i) => s + i.totalAmount, 0);

  const periodCashbook = cashbookEntries.filter((e) => isWithinBounds(e.createdAt, start, end));
  const expenses = periodCashbook
    .filter((e) => e.type === 'expense')
    .reduce((s, e) => s + e.amount, 0);
  const otherIncome = periodCashbook
    .filter((e) => e.type === 'income')
    .reduce((s, e) => s + e.amount, 0);
  const netProfit = grossProfit - expenses + otherIncome;

  let previousRevenue: number | null = null;
  let revenueDeltaPct: number | null = null;
  if (prevStart && prevEnd) {
    const prevActive = invoices.filter(
      (inv) => inv.status !== 'voided' && isWithinBounds(inv.createdAt, prevStart, prevEnd)
    );
    previousRevenue = prevActive.reduce((s, i) => s + i.totalAmount, 0);
    if (previousRevenue > 0) {
      revenueDeltaPct = Math.round(((revenue - previousRevenue) / previousRevenue) * 1000) / 10;
    } else if (revenue > 0) {
      revenueDeltaPct = null;
    } else {
      revenueDeltaPct = 0;
    }
  }

  const totalDebt = customers.reduce((s, c) => s + c.balance, 0);

  return {
    period,
    invoiceCount: activeInvoices.length,
    revenue,
    totalCost,
    grossProfit,
    grossMarginPct,
    expenses,
    otherIncome,
    netProfit,
    avgOrderValue,
    totalDiscount,
    cashRevenue,
    transferRevenue,
    creditRevenue,
    previousRevenue,
    revenueDeltaPct,
    totalDebt,
    voidedCount,
  };
}

export function computeDailyRevenueSeries(
  invoices: Invoice[],
  daysCount: number = 7,
  now: Date = new Date()
): DailyRevenuePoint[] {
  const safeDays = Math.max(1, Math.min(31, Math.floor(daysCount)));
  const active = invoices.filter((i) => i.status !== 'voided');
  const buckets = new Map<string, DailyRevenuePoint>();
  const series: DailyRevenuePoint[] = [];

  for (let offset = safeDays - 1; offset >= 0; offset -= 1) {
    const d = startOfDay(now);
    d.setDate(d.getDate() - offset);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const point: DailyRevenuePoint = {
      key,
      label: formatShortDate(d.toISOString()),
      revenue: 0,
      profit: 0,
      orders: 0,
    };
    buckets.set(key, point);
    series.push(point);
  }

  for (const inv of active) {
    const d = new Date(inv.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.revenue += inv.totalAmount;
    bucket.profit += inv.totalAmount - inv.totalCost;
    bucket.orders += 1;
  }

  return series;
}

export function computeCategoryPerformance(
  invoices: Invoice[],
  products: Product[]
): CategoryPerformanceRow[] {
  const active = invoices.filter((i) => i.status !== 'voided');
  const productCategoryMap = new Map<string, string>();
  for (const p of products) {
    productCategoryMap.set(p.id, p.category);
  }

  const totals = new Map<string, { revenue: number; cost: number }>();
  for (const cat of mergeProductCategories(products)) {
    totals.set(cat, { revenue: 0, cost: 0 });
  }

  for (const inv of active) {
    if (inv.items.length === 0) continue;
    const lineGrosses = inv.items.map((item) => item.sellPrice * item.quantity);
    const lineGrossSum = lineGrosses.reduce((s, v) => s + v, 0);
    const targetDiscount = Math.min(lineGrossSum, Math.max(0, inv.discount || 0));

    let allocatedDiscount = 0;
    const lineDiscounts = lineGrosses.map((gross, idx) => {
      if (targetDiscount === 0 || lineGrossSum === 0) return 0;
      if (idx === lineGrosses.length - 1) {
        return Math.max(0, targetDiscount - allocatedDiscount);
      }
      const share = Math.round((targetDiscount * gross) / lineGrossSum);
      allocatedDiscount += share;
      return share;
    });

    inv.items.forEach((item, idx) => {
      const cat = item.productId.startsWith('cafe-')
        ? 'Quán cà phê'
        : productCategoryMap.get(item.productId) ?? 'Khác';
      const cur = totals.get(cat) ?? { revenue: 0, cost: 0 };
      const rev = Math.max(0, lineGrosses[idx] - lineDiscounts[idx]);
      const cost = item.costPrice * item.quantity;
      totals.set(cat, { revenue: cur.revenue + rev, cost: cur.cost + cost });
    });
  }

  const totalRevenue = Array.from(totals.values()).reduce((s, v) => s + v.revenue, 0);
  const maxRev = Math.max(1, ...Array.from(totals.values()).map((v) => v.revenue));

  return Array.from(totals.entries())
    .map(([category, vals]) => {
      const profit = vals.revenue - vals.cost;
      const marginPct = vals.revenue > 0 ? Math.round((profit / vals.revenue) * 1000) / 10 : 0;
      const sharePct =
        totalRevenue > 0 ? Math.round((vals.revenue / totalRevenue) * 1000) / 10 : 0;
      return {
        category,
        revenue: vals.revenue,
        cost: vals.cost,
        profit,
        marginPct,
        sharePct,
        widthPct: vals.revenue > 0 ? Math.max(4, Math.round((vals.revenue / maxRev) * 100)) : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export function computeTopProducts(
  invoices: Invoice[],
  sortBy: 'revenue' | 'quantity' = 'revenue',
  limit: number = 8
): TopProductRow[] {
  const active = invoices.filter((i) => i.status !== 'voided');
  const map = new Map<
    string,
    { key: string; name: string; sku: string; quantity: number; revenue: number; cost: number }
  >();

  for (const inv of active) {
    if (inv.items.length === 0) continue;
    const lineGrosses = inv.items.map((item) => item.sellPrice * item.quantity);
    const lineGrossSum = lineGrosses.reduce((s, v) => s + v, 0);
    const targetDiscount = Math.min(lineGrossSum, Math.max(0, inv.discount || 0));
    let allocated = 0;

    inv.items.forEach((item, idx) => {
      const gross = lineGrosses[idx];
      let disc = 0;
      if (targetDiscount > 0 && lineGrossSum > 0) {
        if (idx === inv.items.length - 1) {
          disc = Math.max(0, targetDiscount - allocated);
        } else {
          disc = Math.round((targetDiscount * gross) / lineGrossSum);
          allocated += disc;
        }
      }
      const key = item.productId.startsWith('custom-') ? `custom:${item.name}` : item.productId;
      const existing = map.get(key) ?? {
        key,
        name: item.name,
        sku: item.sku || '',
        quantity: 0,
        revenue: 0,
        cost: 0,
      };
      existing.quantity += item.baseQuantity ?? item.quantity;
      existing.revenue += Math.max(0, gross - disc);
      existing.cost += item.costPrice * item.quantity;
      map.set(key, existing);
    });
  }

  return Array.from(map.values())
    .map((item) => {
      const profit = item.revenue - item.cost;
      const marginPct = item.revenue > 0 ? Math.round((profit / item.revenue) * 1000) / 10 : 0;
      return {
        key: item.key,
        name: item.name,
        sku: item.sku,
        quantity: item.quantity,
        revenue: item.revenue,
        profit,
        marginPct,
      };
    })
    .sort((a, b) =>
      sortBy === 'quantity' ? b.quantity - a.quantity : b.revenue - a.revenue
    )
    .slice(0, Math.max(1, limit));
}

export function computePeakHours(invoices: Invoice[]): PeakHourRow[] {
  const active = invoices.filter((i) => i.status !== 'voided');
  const buckets = new Map<number, { orders: number; revenue: number }>();

  for (const inv of active) {
    const d = new Date(inv.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const h = d.getHours();
    const cur = buckets.get(h) ?? { orders: 0, revenue: 0 };
    cur.orders += 1;
    cur.revenue += inv.totalAmount;
    buckets.set(h, cur);
  }

  const maxRev = Math.max(1, ...Array.from(buckets.values()).map((b) => b.revenue));
  return Array.from(buckets.entries())
    .map(([hour, data]) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      orders: data.orders,
      revenue: data.revenue,
      widthPct: data.revenue > 0 ? Math.max(6, Math.round((data.revenue / maxRev) * 100)) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);
}

export function computeInventoryValuation(products: Product[]): InventoryValuation {
  let totalUnits = 0;
  let totalCostValue = 0;
  let totalRetailValue = 0;
  let outOfStockCount = 0;
  let lowStockCount = 0;
  let expiringCount = 0;
  let expiredCount = 0;

  for (const p of products) {
    const safeStock = Math.max(0, p.stock);
    totalUnits += safeStock;
    totalCostValue += safeStock * Math.max(0, p.costPrice);
    totalRetailValue += safeStock * Math.max(0, p.sellPrice);

    if (p.stock <= 0) {
      outOfStockCount += 1;
    } else if (p.stock <= p.minStock) {
      lowStockCount += 1;
    }

    const exp = getExpiryStatus(p.expiryDate);
    if (exp.tone === 'danger') {
      expiredCount += 1;
    } else if (exp.tone === 'warning') {
      expiringCount += 1;
    }
  }

  const expectedGrossProfit = totalRetailValue - totalCostValue;
  const avgMarginPct =
    totalRetailValue > 0 ? Math.round((expectedGrossProfit / totalRetailValue) * 1000) / 10 : 0;

  return {
    totalSkus: products.length,
    totalUnits,
    totalCostValue,
    totalRetailValue,
    expectedGrossProfit,
    avgMarginPct,
    outOfStockCount,
    lowStockCount,
    expiringCount,
    expiredCount,
  };
}

export function computeProductMarginPct(costPrice: number, sellPrice: number): number {
  if (!Number.isFinite(sellPrice) || sellPrice <= 0) return 0;
  const profit = sellPrice - (Number.isFinite(costPrice) ? costPrice : 0);
  return Math.round((profit / sellPrice) * 1000) / 10;
}
