import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LABEL_SIZE_PRESETS,
  computeA4LabelGrid,
  resolveLabelDimensionsMm,
} from './labelConfig';
import { buildTsplLabelBytes } from './escposPrinter';
import { Product, StoreSettings } from '../types/store';

test('resolveLabelDimensionsMm returns accurate dimensions for product and shelf presets + custom sizes', () => {
  assert.equal(LABEL_SIZE_PRESETS.length >= 8, true);

  const small = resolveLabelDimensionsMm('35x22');
  assert.equal(small.widthMm, 35);
  assert.equal(small.heightMm, 22);

  const shelfLarge = resolveLabelDimensionsMm('100x40');
  assert.equal(shelfLarge.widthMm, 100);
  assert.equal(shelfLarge.heightMm, 40);

  const customClamped = resolveLabelDimensionsMm('custom', 240, 10);
  assert.equal(customClamped.widthMm, 180);
  assert.equal(customClamped.heightMm, 15);
});

test('computeA4LabelGrid fits labels cleanly within A4 boundaries', () => {
  const grid35 = computeA4LabelGrid(35, 22);
  assert.equal(grid35.cols, 5);
  assert.ok(grid35.rows >= 9);
  assert.ok(grid35.cols * grid35.cardWidthMm <= 210);
  assert.ok(grid35.rows * grid35.cardHeightMm + grid35.marginYMm <= 297);

  const grid100 = computeA4LabelGrid(100, 40);
  assert.equal(grid100.cols, 1);
  assert.ok(grid100.rows >= 5);
  assert.equal(grid100.perPage, grid100.cols * grid100.rows);
});

test('buildTsplLabelBytes outputs accurate SIZE and layout commands for shelf tags vs product tags', () => {
  const sample: Product = {
    id: 'p1',
    sku: '8934563138165',
    name: 'Mì Hảo Hảo Tôm Chua Cay',
    category: 'Thực phẩm khô',
    unit: 'Gói',
    costPrice: 3500,
    sellPrice: 4500,
    stock: 100,
    minStock: 10,
    packUnit: 'Thùng',
    packSize: 30,
    packPrice: 128000,
  };
  const settings: StoreSettings = {
    storeName: 'Tạp Hoá Minh Tâm',
    phone: '0901234567',
    address: 'Hà Nội',
    bankName: 'Vietcombank',
    bankAccount: '123456',
    bankOwner: 'MINH TAM',
    openingCash: 500000,
  };

  const shelfText = new TextDecoder().decode(
    buildTsplLabelBytes({
      products: [sample],
      settings,
      labelSize: '80x35',
      tagKind: 'shelf',
      codeType: 'barcode',
    })
  );
  assert.ok(shelfText.includes('SIZE 80 mm, 35 mm'));
  assert.ok(shelfText.includes('BAR 0,0,640'));
  assert.ok(shelfText.includes('Thung: 128.000 d'));

  const customProductQr = new TextDecoder().decode(
    buildTsplLabelBytes({
      products: [sample],
      settings,
      labelSize: 'custom',
      tagKind: 'product',
      customWidthMm: 62,
      customHeightMm: 42,
      codeType: 'qr',
    })
  );
  assert.ok(customProductQr.includes('SIZE 62 mm, 42 mm'));
  assert.ok(customProductQr.includes('QRCODE'));
});
