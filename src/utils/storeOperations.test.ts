import assert from 'node:assert/strict';
import test from 'node:test';
import { Product } from '../types/store.ts';
import {
  VND_DENOMINATIONS,
  buildDebtReminderMessage,
  computeCashFromDenominations,
  computeNetCashflow,
  computeOperationalAlerts,
  computeReorderPlan,
  computeSmartCashSuggestions,
} from './storeOperations.ts';

const sampleProducts: Product[] = [
  {
    id: 'p1',
    sku: '111',
    name: 'Bột giặt',
    category: 'Hoá mỹ phẩm',
    unit: 'Túi',
    costPrice: 100000,
    sellPrice: 125000,
    stock: 0,
    minStock: 4,
  },
  {
    id: 'p2',
    sku: '222',
    name: 'Dầu ăn',
    category: 'Gia vị',
    unit: 'Chai',
    costPrice: 40000,
    sellPrice: 50000,
    stock: 5,
    minStock: 10,
  },
  {
    id: 'p3',
    sku: '333',
    name: 'Nước suối',
    category: 'Đồ uống',
    unit: 'Chai',
    costPrice: 3000,
    sellPrice: 5000,
    stock: 50,
    minStock: 12,
  },
];

test('computeReorderPlan prioritizes out-of-stock items and estimates total restock cost', () => {
  const plan = computeReorderPlan(sampleProducts);
  assert.equal(plan.outOfStockCount, 1);
  assert.equal(plan.lowStockCount, 1);
  assert.equal(plan.items.length, 2);
  assert.equal(plan.items[0].productId, 'p1');
  assert.equal(plan.items[0].suggestedQty, 10);
  assert.equal(plan.items[0].estimatedCost, 1000000);
  assert.equal(plan.items[1].productId, 'p2');
  assert.equal(plan.items[1].suggestedQty, 15);
  assert.equal(plan.items[1].estimatedCost, 600000);
  assert.equal(plan.totalUnitsToOrder, 25);
  assert.equal(plan.totalEstimatedCost, 1600000);
});

test('buildDebtReminderMessage includes store, customer, formatted balance, and bank info', () => {
  const msg = buildDebtReminderMessage({
    storeName: 'Tạp Hoá Minh Tâm',
    customerName: 'Cô Ba',
    balance: 265000,
    storePhone: '0908 412 639',
    bankAccount: {
      bankName: 'Vietcombank',
      accountNumber: '101488293310',
      accountOwner: 'NGUYEN MINH TAM',
    },
  });
  assert.equal(msg.includes('Cô Ba'), true);
  assert.equal(msg.includes('Tạp Hoá Minh Tâm'), true);
  assert.equal(msg.includes('265.000'), true);
  assert.equal(msg.includes('Vietcombank'), true);
  assert.equal(msg.includes('101488293310'), true);
  assert.equal(msg.includes('0908 412 639'), true);
});

test('computeSmartCashSuggestions returns sorted practical denominations above total', () => {
  assert.deepEqual(computeSmartCashSuggestions(0), [50000, 100000, 200000, 500000]);
  const s1 = computeSmartCashSuggestions(34000);
  assert.equal(s1.every((v) => v > 34000), true);
  assert.equal(s1[0], 40000);
  assert.equal(s1.length <= 4, true);

  const s2 = computeSmartCashSuggestions(132000);
  assert.equal(s2.every((v) => v > 132000), true);
  assert.equal(s2.includes(200000), true);
});

test('computeOperationalAlerts flags stock, expiry, negative profit, and high debt ratio', () => {
  const alerts = computeOperationalAlerts({
    summary: {
      period: 'all',
      invoiceCount: 6,
      revenue: 1000000,
      totalCost: 850000,
      grossProfit: 150000,
      grossMarginPct: 15,
      expenses: 400000,
      otherIncome: 0,
      netProfit: -250000,
      avgOrderValue: 166667,
      totalDiscount: 0,
      cashRevenue: 400000,
      transferRevenue: 300000,
      creditRevenue: 300000,
      previousRevenue: null,
      revenueDeltaPct: null,
      totalDebt: 350000,
      voidedCount: 0,
    },
    inventoryValuation: {
      totalSkus: 10,
      totalUnits: 100,
      totalCostValue: 5000000,
      totalRetailValue: 6000000,
      expectedGrossProfit: 1000000,
      avgMarginPct: 16.7,
      outOfStockCount: 1,
      lowStockCount: 2,
      expiringCount: 1,
      expiredCount: 0,
    },
  });

  const ids = alerts.map((a) => a.id);
  assert.equal(ids.includes('out-of-stock'), true);
  assert.equal(ids.includes('expiring'), true);
  assert.equal(ids.includes('low-stock'), true);
  assert.equal(ids.includes('negative-profit'), true);
  assert.equal(ids.includes('high-debt'), true);
});

test('computeCashFromDenominations sums valid VND bill counts accurately', () => {
  assert.equal(VND_DENOMINATIONS[0], 500000);
  assert.equal(VND_DENOMINATIONS[VND_DENOMINATIONS.length - 1], 1000);
  assert.equal(
    computeCashFromDenominations({
      500000: 2,
      200000: 3,
      50000: 4,
      10000: 5,
      5000: -2, // negative ignored
      1000: 3.9, // floored to 3
    }),
    1000000 + 600000 + 200000 + 50000 + 3000
  );
  assert.equal(computeCashFromDenominations({}), 0);
});

test('computeNetCashflow computes income, expense, and net delta safely', () => {
  const res = computeNetCashflow([
    { type: 'income', amount: 500000 },
    { type: 'expense', amount: 180000 },
    { type: 'expense', amount: 70000 },
    { type: 'income', amount: -50 },
  ]);
  assert.deepEqual(res, { income: 500000, expense: 250000, net: 250000 });
});

