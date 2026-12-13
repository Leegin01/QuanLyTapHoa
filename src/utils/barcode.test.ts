import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doesSkuMatchScan,
  extractCandidateCodesFromScan,
  findProductMatchByScannedCode,
  normalizeScannedCode,
} from './barcode';
import { createScannerBurstTracker } from './scannerBurst';

test('normalizeScannedCode strips control chars and all modern AIM symbology prefixes', () => {
  assert.equal(normalizeScannedCode('\x02]E08934563138165\r\n\x03'), '8934563138165');
  assert.equal(normalizeScannedCode(']C1010893456313816517261231'), '010893456313816517261231');
  assert.equal(normalizeScannedCode(']Q1https://shop.vn/p/SP001'), 'https://shop.vn/p/SP001');
  assert.equal(normalizeScannedCode(']d2(01)08934563138165'), '(01)08934563138165');
  assert.equal(normalizeScannedCode(']A0CODE39-TEST'), 'CODE39-TEST');
  assert.equal(normalizeScannedCode(']I11234567890'), '1234567890');
  assert.equal(normalizeScannedCode(']L0PDF417DATA'), 'PDF417DATA');
  assert.equal(normalizeScannedCode(']z0AZTECDATA'), 'AZTECDATA');
});

test('extractCandidateCodesFromScan extracts codes from JSON QR, URL QR, GS1, and key-value QR', () => {
  const jsonCandidates = extractCandidateCodesFromScan('{"sku":"8934563138165","name":"Nuoc ngot"}');
  assert.ok(jsonCandidates.includes('8934563138165'));

  const singleQuoteJson = extractCandidateCodesFromScan("{'sku':'SP-CAFE','price':25000}");
  assert.ok(singleQuoteJson.includes('SP-CAFE'));

  const urlCandidates = extractCandidateCodesFromScan('https://taphoa.vn/san-pham?sku=8938501234561');
  assert.ok(urlCandidates.includes('8938501234561'));

  const pathUrlCandidates = extractCandidateCodesFromScan('https://taphoa.vn/p/8934588012018');
  assert.ok(pathUrlCandidates.includes('8934588012018'));

  const gs1Candidates = extractCandidateCodesFromScan(']C1(01)08934563138165(17)261231');
  assert.ok(gs1Candidates.includes('8934563138165'));

  const kvCandidates = extractCandidateCodesFromScan('SKU:BIA-333-LON');
  assert.ok(kvCandidates.includes('BIA-333-LON'));
});

test('findProductMatchByScannedCode matches UPC-A/EAN-13/GTIN-14, packSku, and 2D QR payloads', () => {
  const products = [
    {
      sku: '8934563138165',
      packSku: '8934563138172',
      packUnit: 'Thùng',
      packSize: 24,
      name: 'Nước khoáng',
    },
    {
      sku: '049000028904',
      name: 'Coca Cola UPC-A',
    },
  ];

  // Scan retail unit via QR JSON
  const retailMatch = findProductMatchByScannedCode(products, '{\x22sku\x22:\x228934563138165\x22}');
  assert.equal(retailMatch?.product.name, 'Nước khoáng');
  assert.equal(retailMatch?.unitMode, 'unit');

  // Scan case barcode with AIM prefix
  const packMatch = findProductMatchByScannedCode(products, ']E08934563138172');
  assert.equal(packMatch?.product.name, 'Nước khoáng');
  assert.equal(packMatch?.unitMode, 'pack');

  // Scan UPC-A stored SKU via EAN-13 leading zero scanner output
  assert.equal(doesSkuMatchScan('049000028904', '0049000028904'), true);
  const upcMatch = findProductMatchByScannedCode(products, '0049000028904');
  assert.equal(upcMatch?.product.name, 'Coca Cola UPC-A');
});

test('createScannerBurstTracker commits suffix-less fast bursts without Enter/Tab', () => {
  const tracker = createScannerBurstTracker();
  const code = '8934563138165';
  let t = 1000;
  let lastAction;

  for (const ch of code) {
    lastAction = tracker.handleKey({ key: ch, timestampMs: t });
    t += 12; // Typical USB HID / 2.4GHz / Bluetooth scan speed (~12ms/char)
  }

  assert.equal(lastAction?.type, 'buffering');
  if (lastAction?.type === 'buffering') {
    assert.equal(lastAction.isFastBurst, true);
    assert.equal(lastAction.scheduleAutoFlush, true);
  }

  const flushed = tracker.flushOnIdle();
  assert.deepEqual(flushed, {
    type: 'commit',
    code: '8934563138165',
    source: 'idle-burst',
    wasFastBurst: true,
  });
});

test('createScannerBurstTracker supports shorter 4-char SKU suffix-less burst & ignores Shift key', () => {
  const tracker = createScannerBurstTracker();
  let t = 2000;
  tracker.handleKey({ key: 'Shift', timestampMs: t });
  t += 5;
  tracker.handleKey({ key: 'S', timestampMs: t });
  t += 10;
  tracker.handleKey({ key: 'P', timestampMs: t });
  t += 10;
  tracker.handleKey({ key: '0', timestampMs: t });
  t += 10;
  const action = tracker.handleKey({ key: '1', timestampMs: t });

  assert.equal(action.type, 'buffering');
  if (action.type === 'buffering') {
    assert.equal(action.scheduleAutoFlush, true);
  }
  assert.deepEqual(tracker.flushOnIdle(), {
    type: 'commit',
    code: 'SP01',
    source: 'idle-burst',
    wasFastBurst: true,
  });
});

test('createScannerBurstTracker does not falsely flush slow human typing without Enter', () => {
  const tracker = createScannerBurstTracker();
  let t = 5000;
  for (const ch of 'banhmi') {
    const res = tracker.handleKey({ key: ch, timestampMs: t });
    t += 150; // Human typing ~150ms per key
    assert.equal(res.type, 'buffering');
    if (res.type === 'buffering') {
      assert.equal(res.scheduleAutoFlush, false);
    }
  }
  assert.deepEqual(tracker.flushOnIdle(), { type: 'reset' });
});

test('createScannerBurstTracker commits Enter/Tab terminated scans and strips AIM prefix', () => {
  const tracker = createScannerBurstTracker();
  let t = 8000;
  for (const ch of ']E08934563138165') {
    tracker.handleKey({ key: ch, timestampMs: t });
    t += 10;
  }
  const done = tracker.handleKey({ key: 'Enter', timestampMs: t + 10 });
  assert.deepEqual(done, {
    type: 'commit',
    code: '8934563138165',
    source: 'terminator',
    wasFastBurst: true,
  });
});
