import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeScannedProductCode,
  classifyFromTextKeywords,
  parseStructuredQrMetadata,
} from './barcodeClassifier';

test('parseStructuredQrMetadata parses JSON, pipe-delimited, key-value, URL, and GS1 (17) expiry', () => {
  const jsonMeta = parseStructuredQrMetadata(
    '{"sku":"8934588012018","name":"Coca Cola 330ml","category":"Đồ uống","unit":"Lon","sellPrice":10000}'
  );
  assert.equal(jsonMeta?.sku, '8934588012018');
  assert.equal(jsonMeta?.name, 'Coca Cola 330ml');
  assert.equal(jsonMeta?.category, 'Đồ uống');
  assert.equal(jsonMeta?.unit, 'Lon');
  assert.equal(jsonMeta?.sellPrice, 10000);

  const pipeMeta = parseStructuredQrMetadata('SP-CUSTOM-01|Khô gà lá chanh|Đồ ăn vặt|Gói|35000|24000');
  assert.equal(pipeMeta?.sku, 'SP-CUSTOM-01');
  assert.equal(pipeMeta?.name, 'Khô gà lá chanh');
  assert.equal(pipeMeta?.category, 'Đồ ăn vặt');
  assert.equal(pipeMeta?.unit, 'Gói');
  assert.equal(pipeMeta?.sellPrice, 35000);
  assert.equal(pipeMeta?.costPrice, 24000);

  const gs1Meta = parseStructuredQrMetadata(']C1(01)08934563138165(17)271231');
  assert.equal(gs1Meta?.expiryDate, '2027-12-31');
});

test('analyzeScannedProductCode auto-recognizes Vietnamese GS1 manufacturer prefixes & OpenFoodFacts lookup', () => {
  const vinamilk = analyzeScannedProductCode('8934563138165');
  assert.equal(vinamilk.recognized, true);
  assert.equal(vinamilk.category, 'Đồ uống');
  assert.equal(vinamilk.unit, 'Hộp');

  const acecook = analyzeScannedProductCode('8934673901234');
  assert.equal(acecook.recognized, true);
  assert.equal(acecook.category, 'Thực phẩm khô');
  assert.equal(acecook.unit, 'Gói');

  const unilever = analyzeScannedProductCode('8934868123456');
  assert.equal(unilever.recognized, true);
  assert.equal(unilever.category, 'Hoá mỹ phẩm');

  const isbn = analyzeScannedProductCode('9786041234567');
  assert.equal(isbn.recognized, true);
  assert.equal(isbn.category, 'Sách & Văn phòng phẩm');
  assert.equal(isbn.unit, 'Cuốn');

  const offClassified = analyzeScannedProductCode('3017620422003', {
    found: true,
    code: '3017620422003',
    name: 'Nước tương Nam Dương 500ml',
    brand: 'Nam Dương',
    quantity: '500ml',
    categoriesTags: ['en:sauces', 'en:condiments'],
  });
  assert.equal(offClassified.recognized, true);
  assert.equal(offClassified.category, 'Gia vị');
  assert.equal(offClassified.unit, 'Chai');
  assert.ok(offClassified.name.includes('Nước tương'));
});

test('analyzeScannedProductCode returns recognized=false and blank category for unknown codes so UI prompts manual entry', () => {
  const unknown = analyzeScannedProductCode('9998887776661');
  assert.equal(unknown.recognized, false);
  assert.equal(unknown.confidence, 'none');
  assert.equal(unknown.category, '');
  assert.equal(unknown.name, '');
  assert.ok(unknown.warningMessage && unknown.warningMessage.includes('nhập tay'));
  assert.equal(classifyFromTextKeywords('9998887776661'), null);
});
