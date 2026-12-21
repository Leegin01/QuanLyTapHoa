import { Product, StoreBankAccount } from '../types/store';
import { InventoryValuation, PeriodSummary } from './analytics';
import { formatVND } from './format';

export interface ReorderItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  currentStock: number;
  minStock: number;
  suggestedQty: number;
  unitCost: number;
  estimatedCost: number;
  urgency: 'out' | 'low';
}

export interface ReorderPlan {
  items: ReorderItem[];
  outOfStockCount: number;
  lowStockCount: number;
  totalUnitsToOrder: number;
  totalEstimatedCost: number;
}

export function computeReorderPlan(products: Product[]): ReorderPlan {
  const items: ReorderItem[] = [];
  let outOfStockCount = 0;
  let lowStockCount = 0;

  for (const p of products) {
    const min = Math.max(0, p.minStock);
    const stock = Math.max(0, p.stock);
    if (p.stock > 0 && p.stock > p.minStock) continue;

    const urgency: 'out' | 'low' = p.stock <= 0 ? 'out' : 'low';
    if (urgency === 'out') outOfStockCount += 1;
    else lowStockCount += 1;

    const targetStock = Math.max(min * 2, min + 5, 10);
    const suggestedQty = Math.max(1, targetStock - stock);
    const unitCost = Math.max(0, p.costPrice);

    items.push({
      productId: p.id,
      sku: p.sku,
      name: p.name,
      unit: p.unit,
      currentStock: p.stock,
      minStock: min,
      suggestedQty,
      unitCost,
      estimatedCost: suggestedQty * unitCost,
      urgency,
    });
  }

  items.sort((a, b) => {
    if (a.urgency !== b.urgency) return a.urgency === 'out' ? -1 : 1;
    const ratioA = a.minStock > 0 ? a.currentStock / a.minStock : a.currentStock;
    const ratioB = b.minStock > 0 ? b.currentStock / b.minStock : b.currentStock;
    return ratioA - ratioB;
  });

  return {
    items,
    outOfStockCount,
    lowStockCount,
    totalUnitsToOrder: items.reduce((s, i) => s + i.suggestedQty, 0),
    totalEstimatedCost: items.reduce((s, i) => s + i.estimatedCost, 0),
  };
}

export function buildDebtReminderMessage(params: {
  storeName: string;
  customerName: string;
  balance: number;
  storePhone?: string;
  bankAccount?: Pick<StoreBankAccount, 'bankName' | 'accountNumber' | 'accountOwner'> | null;
}): string {
  const safeBalance = Math.max(0, Math.round(params.balance));
  const lines = [
    `Dạ chào ${params.customerName},`,
    `${params.storeName} xin phép nhắc nhẹ khoản ghi nợ hiện tại là ${formatVND(safeBalance)}.`,
  ];
  if (params.bankAccount?.accountNumber) {
    lines.push(
      `Anh/chị có thể thanh toán trực tiếp tại cửa hàng hoặc chuyển khoản ${params.bankAccount.bankName} - STK ${params.bankAccount.accountNumber}${
        params.bankAccount.accountOwner ? ` (${params.bankAccount.accountOwner})` : ''
      }.`
    );
  }
  if (params.storePhone?.trim()) {
    lines.push(`Liên hệ cửa hàng: ${params.storePhone.trim()}.`);
  }
  lines.push('Cảm ơn anh/chị đã luôn ủng hộ cửa hàng ạ!');
  return lines.join(' ');
}

export function computeSmartCashSuggestions(totalAmount: number): number[] {
  const defaultBills = [50000, 100000, 200000, 500000];
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    return defaultBills;
  }

  const rounded = Math.ceil(totalAmount);
  const candidates = new Set<number>();

  const steps = [10000, 20000, 50000, 100000, 200000, 500000];
  for (const step of steps) {
    const next = Math.ceil(rounded / step) * step;
    if (next > rounded) candidates.add(next);
  }
  for (const bill of [50000, 100000, 200000, 500000, 1000000]) {
    if (bill > rounded) candidates.add(bill);
  }

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

export interface OperationalAlert {
  id: string;
  tone: 'danger' | 'warning' | 'info';
  title: string;
  action?: 'outOfStock' | 'lowStock' | 'expiring' | 'credit';
  actionLabel?: string;
}

export function computeOperationalAlerts(params: {
  summary: PeriodSummary;
  inventoryValuation: InventoryValuation;
}): OperationalAlert[] {
  const { summary, inventoryValuation } = params;
  const alerts: OperationalAlert[] = [];

  if (inventoryValuation.outOfStockCount > 0) {
    alerts.push({
      id: 'out-of-stock',
      tone: 'danger',
      title: `${inventoryValuation.outOfStockCount} mặt hàng đã hết tồn kho — cần nhập bổ sung ngay để không mất khách.`,
      action: 'outOfStock',
      actionLabel: 'Xem hàng hết',
    });
  }

  if (inventoryValuation.expiredCount > 0 || inventoryValuation.expiringCount > 0) {
    const total = inventoryValuation.expiredCount + inventoryValuation.expiringCount;
    alerts.push({
      id: 'expiring',
      tone: inventoryValuation.expiredCount > 0 ? 'danger' : 'warning',
      title: `${total} mặt hàng đã hết hạn hoặc cận hạn (≤30 ngày) — ưu tiên đẩy bán hoặc kiểm huỷ.`,
      action: 'expiring',
      actionLabel: 'Kiểm tra hạn dùng',
    });
  }

  if (inventoryValuation.lowStockCount > 0) {
    alerts.push({
      id: 'low-stock',
      tone: 'warning',
      title: `${inventoryValuation.lowStockCount} mặt hàng sắp chạm ngưỡng tồn tối thiểu.`,
      action: 'lowStock',
      actionLabel: 'Lập đơn nhập',
    });
  }

  if (summary.netProfit < 0) {
    alerts.push({
      id: 'negative-profit',
      tone: 'warning',
      title: `Lợi nhuận ròng kỳ này đang âm ${formatVND(Math.abs(summary.netProfit))} do chi phí (${formatVND(summary.expenses)}) cao hơn lãi gộp.`,
    });
  }

  if (summary.revenue > 0 && summary.totalDebt / summary.revenue >= 0.3) {
    const pct = Math.round((summary.totalDebt / summary.revenue) * 100);
    alerts.push({
      id: 'high-debt',
      tone: 'info',
      title: `Công nợ phải thu (${formatVND(summary.totalDebt)}) đang bằng ~${pct}% doanh thu kỳ — nên theo dõi thu hồi nợ.`,
      action: 'credit',
      actionLabel: 'Mở sổ ghi nợ',
    });
  }

  return alerts;
}

export const VND_DENOMINATIONS = [
  500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000,
] as const;

export function computeCashFromDenominations(
  counts: Partial<Record<number, number>>
): number {
  let total = 0;
  for (const denom of VND_DENOMINATIONS) {
    const rawQty = Number(counts[denom] ?? 0);
    if (!Number.isFinite(rawQty) || rawQty <= 0) continue;
    total += denom * Math.floor(rawQty);
  }
  return total;
}

export function computeNetCashflow(
  entries: Array<{ type: 'income' | 'expense'; amount: number }>
): { income: number; expense: number; net: number } {
  let income = 0;
  let expense = 0;
  for (const entry of entries) {
    const amt = Number.isFinite(entry.amount) ? Math.max(0, entry.amount) : 0;
    if (entry.type === 'income') income += amt;
    else expense += amt;
  }
  return { income, expense, net: income - expense };
}

