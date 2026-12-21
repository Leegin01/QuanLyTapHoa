import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCafeOrderLineKey,
  computeCafeFullTotals,
  computeCafeLinePricing,
  computeCafeOrderTotals,
  computeCafeTableSummary,
  computeTodayCafeStats,
  formatCafeElapsed,
  formatCafeInvoiceItems,
  formatCafeLineOptions,
  getCafeAreas,
  getCafeUnsentDelta,
  isCafeInvoice,
  markCafeLinesAsSent,
  mergeCafeOrderLines,
  mergeCafeTableLines,
  splitCafeOrderLines,
} from './cafeHelpers';
import { CafeMenuItem, CafeOrderLine, CafeTable, CafeTopping, Invoice } from '../types/store';

const sampleDrink: CafeMenuItem = {
  id: 'cf-2',
  name: 'Cà phê sữa đá',
  category: 'Cà phê',
  basePrice: 22000,
  costPrice: 7500,
  sizeMExtra: 4000,
  sizeLExtra: 8000,
  available: true,
};

const sampleToppings: CafeTopping[] = [
  { id: 'top-1', name: 'Trân châu đen', price: 5000, costPrice: 1500 },
  { id: 'top-2', name: 'Kem phô mai', price: 8000, costPrice: 3000 },
];

test('computeCafeLinePricing applies size surcharge and topping prices accurately', () => {
  assert.deepEqual(computeCafeLinePricing(sampleDrink, 'S', []), {
    unitPrice: 22000,
    unitCost: 7500,
  });
  assert.deepEqual(computeCafeLinePricing(sampleDrink, 'L', sampleToppings), {
    unitPrice: 43000,
    unitCost: 12000,
  });
});

test('buildCafeOrderLineKey normalizes topping order and note casing', () => {
  const k1 = buildCafeOrderLineKey({
    itemId: 'cf-2',
    size: 'M',
    sugar: '70%',
    ice: 'Ít đá',
    toppingIds: ['top-2', 'top-1'],
    note: '  Ít ngọt ',
  });
  const k2 = buildCafeOrderLineKey({
    itemId: 'cf-2',
    size: 'M',
    sugar: '70%',
    ice: 'Ít đá',
    toppingIds: ['top-1', 'top-2'],
    note: 'ít ngọt',
  });
  assert.equal(k1, k2);
});

test('mergeCafeOrderLines and mergeCafeTableLines combine identical drink options', () => {
  const lineA: CafeOrderLine = {
    key: 'k1',
    itemId: 'cf-2',
    name: 'Cà phê sữa đá',
    size: 'M',
    sugar: '70%',
    ice: 'Ít đá',
    toppings: [{ id: 'top-1', name: 'Trân châu đen', price: 5000, costPrice: 1500 }],
    note: '',
    quantity: 1,
    unitPrice: 31000,
    unitCost: 9000,
  };
  const merged = mergeCafeOrderLines([lineA], { ...lineA, quantity: 2 });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].quantity, 3);

  const tableMerged = mergeCafeTableLines(merged, [
    { ...lineA, key: 'k2', size: 'L', unitPrice: 35000, quantity: 1 },
  ]);
  assert.equal(tableMerged.length, 2);
  assert.equal(computeCafeOrderTotals(tableMerged, 5000).totalAmount, 123000);
});

test('formatCafeInvoiceItems prefixes productId with cafe- and appends optional service/shipping lines', () => {
  const line: CafeOrderLine = {
    key: 'k1',
    itemId: 'cf-2',
    name: 'Cà phê sữa đá',
    size: 'L',
    sugar: '50%',
    ice: 'Đá riêng',
    toppings: [{ id: 'top-2', name: 'Kem phô mai', price: 8000, costPrice: 3000 }],
    note: 'Mang đi',
    quantity: 2,
    unitPrice: 38000,
    unitCost: 10500,
  };
  const items = formatCafeInvoiceItems([line], { serviceCharge: 5000, shippingFee: 15000 });
  assert.equal(items.length, 3);
  assert.equal(items[0].productId, 'cafe-cf-2');
  assert.equal(items[0].sku, 'CAFE-CF-2');
  assert.equal(items[1].productId, 'cafe-service-fee');
  assert.equal(items[2].productId, 'cafe-shipping-fee');
  assert.match(formatCafeLineOptions(line), /Size L · 50% đường · Đá riêng · \+Kem phô mai/);
});

test('computeCafeTableSummary computes occupied, reserved, free tables and pending revenue', () => {
  const tables: CafeTable[] = [
    { id: 't1', name: 'Bàn 01', area: 'Trong nhà' },
    {
      id: 't2',
      name: 'Bàn 02',
      area: 'Trong nhà',
      reservation: {
        guestName: 'Chị Mai',
        guestPhone: '0901234567',
        guestCount: 4,
        reservedFor: '19:30',
        note: '',
        createdAt: '2026-12-21T08:00:00.000Z',
      },
    },
    { id: 't3', name: 'Bàn 03', area: 'Sân vườn' },
  ];
  const summary = computeCafeTableSummary(tables, {
    t1: {
      tableId: 't1',
      lines: [
        {
          key: 'k1',
          itemId: 'cf-1',
          name: 'Cà phê đen đá',
          size: 'S',
          sugar: '100%',
          ice: 'Đá chung',
          toppings: [],
          note: '',
          quantity: 2,
          unitPrice: 18000,
          unitCost: 6000,
        },
      ],
      discount: 6000,
      serviceChargePct: 10,
      shippingFee: 10000,
      customerId: '',
      note: '',
      openedAt: '2026-12-21T08:00:00.000Z',
    },
  });
  assert.deepEqual(summary, {
    occupiedCount: 1,
    reservedCount: 1,
    freeCount: 1,
    pendingRevenue: 43000,
  });
});

test('computeCafeFullTotals calculates discount, service charge and shipping fee cleanly', () => {
  const line: CafeOrderLine = {
    key: 'k1',
    itemId: 'cf-1',
    name: 'Cà phê đen đá',
    size: 'S',
    sugar: '100%',
    ice: 'Đá chung',
    toppings: [],
    note: '',
    quantity: 2,
    unitPrice: 20000,
    unitCost: 6000,
  };
  const totals = computeCafeFullTotals([line], 10000, 10, 15000);
  assert.deepEqual(totals, {
    itemCount: 2,
    subtotal: 40000,
    safeDiscount: 10000,
    serviceCharge: 3000,
    shippingFee: 15000,
    totalAmount: 48000,
    totalCost: 12000,
  });
});

test('getCafeUnsentDelta, markCafeLinesAsSent, and splitCafeOrderLines manage KDS and bill splits', () => {
  const lines: CafeOrderLine[] = [
    {
      key: 'a',
      itemId: 'cf-1',
      name: 'Cà phê đen đá',
      size: 'S',
      sugar: '100%',
      ice: 'Đá chung',
      toppings: [],
      note: '',
      quantity: 3,
      sentQty: 1,
      unitPrice: 18000,
      unitCost: 6000,
    },
    {
      key: 'b',
      itemId: 'cf-2',
      name: 'Cà phê sữa đá',
      size: 'M',
      sugar: '70%',
      ice: 'Ít đá',
      toppings: [],
      note: '',
      quantity: 1,
      sentQty: 1,
      unitPrice: 26000,
      unitCost: 7500,
    },
  ];
  const unsent = getCafeUnsentDelta(lines);
  assert.equal(unsent.unsentCount, 2);
  assert.equal(unsent.items.length, 1);
  assert.equal(unsent.items[0].quantity, 2);

  const sent = markCafeLinesAsSent(lines);
  assert.equal(getCafeUnsentDelta(sent).unsentCount, 0);

  const split = splitCafeOrderLines(lines, { a: 2, b: 1 });
  assert.equal(split.moved.length, 2);
  assert.equal(split.moved[0].quantity, 2);
  assert.equal(split.moved[0].sentQty, 1);
  assert.equal(split.remaining.length, 1);
  assert.equal(split.remaining[0].quantity, 1);
  assert.equal(split.remaining[0].sentQty, 0);
});

test('formatCafeElapsed and computeTodayCafeStats return crisp durations and top drinks', () => {
  const base = Date.parse('2026-12-21T08:00:00.000Z');
  assert.equal(formatCafeElapsed('2026-12-21T08:00:00.000Z', base + 20 * 1000), 'Vừa mở');
  assert.equal(formatCafeElapsed('2026-12-21T08:00:00.000Z', base + 24 * 60000), '24p');
  assert.equal(formatCafeElapsed('2026-12-21T08:00:00.000Z', base + 75 * 60000), '1g15p');

  const todayIso = new Date(base).toISOString();
  const invs: Invoice[] = [
    {
      id: 'HD-1',
      createdAt: todayIso,
      items: [
        {
          productId: 'cafe-cf-1',
          sku: 'CAFE-CF-1',
          name: 'Cà phê đen đá (Size S · 100% đường)',
          unit: 'Ly',
          quantity: 3,
          costPrice: 6000,
          sellPrice: 18000,
        },
        {
          productId: 'cafe-service-fee',
          sku: 'CAFE-FEE',
          name: 'Phí phục vụ / Phụ thu',
          unit: 'Lần',
          quantity: 1,
          costPrice: 0,
          sellPrice: 5000,
        },
      ],
      subtotal: 59000,
      discount: 0,
      totalAmount: 59000,
      totalCost: 18000,
      paymentMethod: 'cash',
      customerId: null,
      customerName: 'Khách lẻ',
      amountPaid: 59000,
      note: 'Quán cà phê (Bàn 01)',
      status: 'completed',
    },
    {
      id: 'HD-2',
      createdAt: todayIso,
      items: [
        {
          productId: 'p-1',
          sku: 'SKU-1',
          name: 'Coca-Cola',
          unit: 'Lon',
          quantity: 2,
          costPrice: 8000,
          sellPrice: 10000,
        },
      ],
      subtotal: 20000,
      discount: 0,
      totalAmount: 20000,
      totalCost: 16000,
      paymentMethod: 'cash',
      customerId: null,
      customerName: 'Khách lẻ',
      amountPaid: 20000,
      note: '',
      status: 'completed',
    },
  ];
  const stats = computeTodayCafeStats(invs, base + 3600000);
  assert.equal(stats.orderCount, 1);
  assert.equal(stats.cupsSold, 3);
  assert.equal(stats.revenue, 59000);
  assert.equal(stats.profit, 41000);
  assert.deepEqual(stats.topDrinks, [{ name: 'Cà phê đen đá', qty: 3, revenue: 54000 }]);
});

test('isCafeInvoice detects café invoices and getCafeAreas deduplicates areas case-insensitively', () => {
  assert.equal(isCafeInvoice({ items: [{ productId: 'cafe-cf-1' }] }), true);
  assert.equal(isCafeInvoice({ items: [{ productId: 'p-1' }] }), false);
  assert.deepEqual(
    getCafeAreas([
      { id: '1', name: 'Mang đi', area: 'Quầy' },
      { id: '2', name: 'Bàn 01', area: 'Trong nhà' },
      { id: '3', name: 'Bàn 02', area: 'trong nhà' },
      { id: '4', name: 'Bàn 03', area: 'Sân vườn' },
    ]),
    ['Quầy', 'Trong nhà', 'Sân vườn']
  );
});
