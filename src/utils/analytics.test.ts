import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCategoryPerformance,
  computeDailyRevenueSeries,
  computeInventoryValuation,
  computePeakHours,
  computePeriodSummary,
  computeProductMarginPct,
  computeTopProducts,
} from './analytics.ts';
import type { CashbookEntry, Customer, Invoice, Product } from '../types/store.ts';

const NOW = new Date('2026-12-20T15:00:00.000Z');

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'p1',
    sku: '893458801201',
    name: 'Coca-Cola lon 320ml',
    category: 'Đồ uống',
    unit: 'Lon',
    costPrice: 7000,
    sellPrice: 10000,
    stock: 20,
    minStock: 10,
  },
  {
    id: 'p2',
    sku: '893456313816',
    name: 'Mì Hảo Hảo',
    category: 'Thực phẩm khô',
    unit: 'Gói',
    costPrice: 3500,
    sellPrice: 4500,
    stock: 0,
    minStock: 15,
  },
  {
    id: 'p3',
    sku: '893504950141',
    name: 'Sữa tươi 1L',
    category: 'Đồ uống',
    unit: 'Hộp',
    costPrice: 28000,
    sellPrice: 34000,
    stock: 5,
    minStock: 8,
  },
];

const SAMPLE_INVOICES: Invoice[] = [
  {
    id: 'HD-1',
    createdAt: '2026-12-20T09:15:00.000Z',
    items: [
      {
        productId: 'p1',
        sku: '893458801201',
        name: 'Coca-Cola lon 320ml',
        unit: 'Lon',
        quantity: 10,
        costPrice: 7000,
        sellPrice: 10000,
      },
    ],
    subtotal: 100000,
    discount: 10000,
    totalAmount: 90000,
    totalCost: 70000,
    paymentMethod: 'cash',
    customerId: null,
    customerName: 'Khách lẻ',
    amountPaid: 100000,
    note: '',
    status: 'completed',
  },
  {
    id: 'HD-2',
    createdAt: '2026-12-20T09:45:00.000Z',
    items: [
      {
        productId: 'p3',
        sku: '893504950141',
        name: 'Sữa tươi 1L',
        unit: 'Hộp',
        quantity: 2,
        costPrice: 28000,
        sellPrice: 34000,
      },
    ],
    subtotal: 68000,
    discount: 0,
    totalAmount: 68000,
    totalCost: 56000,
    paymentMethod: 'transfer',
    customerId: null,
    customerName: 'Khách lẻ',
    amountPaid: 68000,
    note: '',
    status: 'completed',
  },
  {
    id: 'HD-3-VOID',
    createdAt: '2026-12-20T10:00:00.000Z',
    items: [],
    subtotal: 50000,
    discount: 0,
    totalAmount: 50000,
    totalCost: 30000,
    paymentMethod: 'cash',
    customerId: null,
    customerName: 'Khách lẻ',
    amountPaid: 50000,
    note: '',
    status: 'voided',
  },
  {
    id: 'HD-YESTERDAY',
    createdAt: '2026-12-19T11:00:00.000Z',
    items: [
      {
        productId: 'p2',
        sku: '893456313816',
        name: 'Mì Hảo Hảo',
        unit: 'Gói',
        quantity: 20,
        costPrice: 3500,
        sellPrice: 5000,
      },
    ],
    subtotal: 100000,
    discount: 0,
    totalAmount: 100000,
    totalCost: 70000,
    paymentMethod: 'credit',
    customerId: 'c1',
    customerName: 'Cô Ba',
    amountPaid: 0,
    note: '',
    status: 'completed',
  },
];

const SAMPLE_CASHBOOK: CashbookEntry[] = [
  {
    id: 'cb1',
    type: 'expense',
    category: 'Chi phí vận hành',
    amount: 12000,
    paymentMethod: 'cash',
    note: 'Mua túi nilon',
    createdAt: '2026-12-20T08:00:00.000Z',
  },
];

const SAMPLE_CUSTOMERS: Customer[] = [
  {
    id: 'c1',
    name: 'Cô Ba',
    phone: '0901234567',
    address: '',
    balance: 100000,
    updatedAt: '2026-12-19T11:00:00.000Z',
  },
];

test('computePeriodSummary calculates revenue, margin, expenses, net profit, and delta accurately', () => {
  const summary = computePeriodSummary({
    invoices: SAMPLE_INVOICES,
    cashbookEntries: SAMPLE_CASHBOOK,
    customers: SAMPLE_CUSTOMERS,
    period: 'today',
    now: NOW,
  });

  assert.equal(summary.invoiceCount, 2);
  assert.equal(summary.voidedCount, 1);
  assert.equal(summary.revenue, 158000);
  assert.equal(summary.totalCost, 126000);
  assert.equal(summary.grossProfit, 32000);
  assert.equal(summary.expenses, 12000);
  assert.equal(summary.netProfit, 20000);
  assert.equal(summary.cashRevenue, 90000);
  assert.equal(summary.transferRevenue, 68000);
  assert.equal(summary.previousRevenue, 100000);
  assert.equal(summary.revenueDeltaPct, 58);
  assert.equal(summary.totalDebt, 100000);
});

test('computeDailyRevenueSeries buckets revenue correctly across requested range', () => {
  const series = computeDailyRevenueSeries(SAMPLE_INVOICES, 7, NOW);
  assert.equal(series.length, 7);
  assert.equal(series[6].revenue, 158000);
  assert.equal(series[5].revenue, 100000);
  assert.equal(series[0].revenue, 0);
});

test('computeCategoryPerformance allocates invoice discount and skips voided orders', () => {
  const rows = computeCategoryPerformance(SAMPLE_INVOICES, SAMPLE_PRODUCTS);
  const drinks = rows.find((r) => r.category === 'Đồ uống');
  assert.ok(drinks);
  assert.equal(drinks.revenue, 158000);
  assert.equal(drinks.profit, 32000);
  assert.equal(drinks.cost, 126000);
});

test('computeTopProducts supports sorting by quantity and revenue', () => {
  const byQty = computeTopProducts(SAMPLE_INVOICES, 'quantity', 5);
  assert.equal(byQty[0].name, 'Mì Hảo Hảo');
  assert.equal(byQty[0].quantity, 20);

  const byRev = computeTopProducts(SAMPLE_INVOICES, 'revenue', 5);
  assert.equal(byRev[0].name, 'Mì Hảo Hảo');
  assert.equal(byRev[0].revenue, 100000);
});

test('computePeakHours ranks hours by revenue descending', () => {
  const peak = computePeakHours(SAMPLE_INVOICES);
  assert.equal(peak.length, 2);
  assert.equal(peak[0].revenue, 158000);
  assert.equal(peak[0].orders, 2);
});

test('computeInventoryValuation computes total cost, retail value, and stock alerts', () => {
  const val = computeInventoryValuation(SAMPLE_PRODUCTS);
  assert.equal(val.totalSkus, 3);
  assert.equal(val.totalUnits, 25);
  assert.equal(val.totalCostValue, 20 * 7000 + 5 * 28000);
  assert.equal(val.totalRetailValue, 20 * 10000 + 5 * 34000);
  assert.equal(val.expectedGrossProfit, 90000);
  assert.equal(val.outOfStockCount, 1);
  assert.equal(val.lowStockCount, 1);
});

test('computeProductMarginPct guards against zero sell price', () => {
  assert.equal(computeProductMarginPct(7000, 10000), 30);
  assert.equal(computeProductMarginPct(5000, 0), 0);
});

test('computeCategoryPerformance separates café revenue under Quán cà phê', () => {
  const withCafe: Invoice[] = [
    ...SAMPLE_INVOICES,
    {
      id: 'HD-CAFE-1',
      createdAt: '2026-12-20T12:00:00.000Z',
      items: [
        {
          productId: 'cafe-cf-1',
          sku: 'CAFE-CF-1',
          name: 'Cà phê sữa đá (Size M)',
          unit: 'Ly',
          quantity: 2,
          costPrice: 7500,
          sellPrice: 26000,
        },
      ],
      subtotal: 52000,
      discount: 2000,
      totalAmount: 50000,
      totalCost: 15000,
      paymentMethod: 'cash',
      customerId: null,
      customerName: 'Khách lẻ',
      amountPaid: 50000,
      note: 'Quán cà phê (Bàn 01)',
      status: 'completed',
    },
  ];
  const rows = computeCategoryPerformance(withCafe, SAMPLE_PRODUCTS);
  const cafeRow = rows.find((r) => r.category === 'Quán cà phê');
  assert.ok(cafeRow);
  assert.equal(cafeRow.revenue, 50000);
  assert.equal(cafeRow.cost, 15000);
  assert.equal(cafeRow.profit, 35000);
});
