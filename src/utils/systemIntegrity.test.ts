import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildTT91Xml, computeTaxBreakdown } from '../../server/einvoice.ts';
import { buildBankEventFromPayOSData, validatePublicWebhookUrl } from '../../server/payos.ts';
import { parseGitHubRepoInput } from '../../server/githubUpdate.ts';
import { initEInvoiceEnvStore } from '../../server/einvoice.ts';
import { initPayOSStore } from '../../server/payos.ts';
import { initBankWebhookStore } from '../../server/bankPayment.ts';
import { initHardwareSecretStore } from '../../server/hardware.ts';
import {
  clearSingleSystemEnvVar,
  getAllSystemEnvVars,
  initSystemEnvStore,
  saveAllSystemEnvVars,
} from '../../server/systemEnv.ts';
import { ensureBuildIcons } from '../../scripts/ensure-build-icons.mjs';
import { findMatchingBankPayment } from './bankPaymentMatch.ts';
import { formatCsvCodeCell } from './format.ts';
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  resolveSidebarDragState,
} from './sidebarLayout.ts';

test('ensureBuildIcons produces valid PNG and multi-frame Windows ICO', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qth-icon-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'public'), { recursive: true });
    fs.copyFileSync(
      path.resolve(process.cwd(), 'public/pwa-512x512.png'),
      path.join(tmpDir, 'public/pwa-512x512.png')
    );
    const out = ensureBuildIcons(tmpDir);
    assert.equal(out.frameCount, 6);
    assert.equal(fs.existsSync(out.iconPngPath), true);
    assert.equal(fs.existsSync(out.iconIcoPath), true);

    const pngHeader = fs.readFileSync(out.iconPngPath).subarray(0, 8);
    assert.deepEqual(
      [...pngHeader],
      [137, 80, 78, 71, 13, 10, 26, 10]
    );

    const icoBuf = fs.readFileSync(out.iconIcoPath);
    assert.equal(icoBuf.readUInt16LE(0), 0); // reserved
    assert.equal(icoBuf.readUInt16LE(2), 1); // ICO type
    assert.equal(icoBuf.readUInt16LE(4), 6); // 6 resolutions
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('computeTaxBreakdown & buildTT91Xml compute VAT-inclusive totals and escape XML safely', () => {
  const req = {
    provider: 'misa' as const,
    issuanceMode: 'cash_register' as const,
    invoiceId: 'HD-TEST-01',
    createdAt: '2026-04-01T10:00:00.000Z',
    sellerTaxCode: '0312345678',
    sellerName: 'Cửa hàng <A&B>',
    sellerAddress: '124 Lê Lợi',
    sellerPhone: '0908412639',
    templateCode: '1/001',
    invoiceSeries: '1C26MTT',
    vatRate: 8,
    priceIncludesVat: true,
    paymentMethodLabel: 'Chuyển khoản',
    buyerName: 'Công ty "Minh & Tâm"',
    buyerTaxCode: '0101234567',
    discount: 0,
    items: [
      {
        sku: '893458801201',
        name: 'Nước ngọt <Lon>',
        unit: 'Lon',
        quantity: 2,
        sellPrice: 10800,
      },
    ],
  };

  const calc = computeTaxBreakdown(req);
  assert.equal(calc.totalWithVat, 21600);
  assert.equal(calc.totalWithoutVat, 20000);
  assert.equal(calc.totalVatAmount, 1600);

  const xml = buildTT91Xml(req, '0000001');
  assert.equal(xml.includes('TT91/2026/TT-BTC'), true);
  assert.equal(xml.includes('&lt;A&amp;B&gt;'), true);
  assert.equal(xml.includes('&lt;Lon&gt;'), true);
  assert.equal(xml.includes('&quot;Minh &amp; Tâm&quot;'), true);
});

test('validatePublicWebhookUrl blocks local/private targets and accepts https public domain', () => {
  assert.throws(() => validatePublicWebhookUrl('http://localhost:3000/webhook'));
  assert.throws(() => validatePublicWebhookUrl('http://127.0.0.1:3000/webhook'));
  assert.throws(() => validatePublicWebhookUrl('https://192.168.1.50/webhook'));
  assert.throws(() => validatePublicWebhookUrl('https://169.254.169.254/latest'));
  assert.equal(
    validatePublicWebhookUrl('https://pos.example.vn/api/payments/payos-webhook'),
    'https://pos.example.vn/api/payments/payos-webhook'
  );
});

test('buildBankEventFromPayOSData and findMatchingBankPayment support PayOS orderCode and debt reference', () => {
  const nowMs = Date.now();
  const ev = buildBankEventFromPayOSData({
    orderCode: 987654321,
    amount: 265000,
    description: 'TRA NO HD TRA-NO-C-1 987654321',
    accountNumber: '101488293310',
    reference: 'FT260001',
    transactionDateTime: new Date(nowMs).toISOString(),
    currency: 'VND',
    paymentLinkId: 'pl-123',
    code: '00',
    desc: 'success',
    counterAccountBankId: '',
    counterAccountBankName: 'Vietcombank',
    counterAccountName: '',
    counterAccountNumber: '',
    virtualAccountName: '',
    virtualAccountNumber: '',
  });
  assert.ok(ev);
  assert.equal(ev.amount, 265000);
  assert.equal(ev.provider, 'payos');

  const sinceIso = new Date(nowMs - 60_000).toISOString();
  const hit = findMatchingBankPayment([ev], {
    amount: 265000,
    reference: '987654321',
    sinceIso,
  });
  assert.equal(hit?.id, ev.id);

  // Consumed filtering should exclude already used events
  const consumedSet = new Set([ev.id]);
  const unconsumed = [ev].filter((e) => !consumedSet.has(e.id));
  assert.equal(
    findMatchingBankPayment(unconsumed, {
      amount: 265000,
      reference: '987654321',
      sinceIso,
    }),
    null
  );
});

test('parseGitHubRepoInput validates repo URL and prevents path traversal', () => {
  const parsed = parseGitHubRepoInput('https://github.com/Leegin01/QuanLyTapHoa', 'main');
  assert.equal(parsed.slug, 'Leegin01/QuanLyTapHoa');
  assert.throws(() => parseGitHubRepoInput('https://evil.com/foo/bar', 'main'));
  assert.throws(() => parseGitHubRepoInput('owner/repo', '../hack'));
});

test('formatCsvCodeCell preserves long SKU and phone strings without Excel scientific notation', () => {
  const cell = formatCsvCodeCell('893458801201');
  assert.equal(cell.includes('893458801201'), true);
});

test('sidebarLayout clamps drag widths and collapses cleanly below threshold', () => {
  assert.equal(clampSidebarWidth(100), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(500), SIDEBAR_MAX_WIDTH);
  assert.equal(clampSidebarWidth(295.6), 296);

  const collapsed = resolveSidebarDragState(100, 280);
  assert.equal(collapsed.collapsed, true);
  assert.equal(collapsed.effectiveWidth, SIDEBAR_COLLAPSED_WIDTH);
  assert.equal(collapsed.expandedWidth, 280);

  const expanded = resolveSidebarDragState(320, 240);
  assert.equal(expanded.collapsed, false);
  assert.equal(expanded.effectiveWidth, 320);
  assert.equal(expanded.expandedWidth, 320);
});

test('systemEnv persists in-app env vars, masks secrets in API output, and clears cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qth-sysenv-test-'));
  const prevRepo = process.env.GITHUB_REPO;
  const prevToken = process.env.GITHUB_TOKEN;
  const prevMisaId = process.env.MISA_APP_ID;
  const prevMisaTok = process.env.MISA_ACCESS_TOKEN;

  try {
    delete process.env.GITHUB_REPO;
    delete process.env.GITHUB_TOKEN;
    delete process.env.MISA_APP_ID;
    delete process.env.MISA_ACCESS_TOKEN;

    initEInvoiceEnvStore(tmpDir);
    initHardwareSecretStore(tmpDir);
    initBankWebhookStore(tmpDir);
    initPayOSStore(tmpDir);
    initSystemEnvStore(tmpDir);

    const saved = saveAllSystemEnvVars({
      GITHUB_REPO: 'Leegin01/QuanLyTapHoa',
      GITHUB_TOKEN: 'ghp_super_secret_token_9876',
      MISA_APP_ID: 'app-id-123',
      MISA_ACCESS_TOKEN: 'misa-secret-abcd',
      PAYOS_CLIENT_ID: 'client-1234',
    });

    const ghRepoRow = saved.find((f) => f.key === 'GITHUB_REPO');
    const ghTokenRow = saved.find((f) => f.key === 'GITHUB_TOKEN');
    const misaTokRow = saved.find((f) => f.key === 'MISA_ACCESS_TOKEN');
    const payosClientRow = saved.find((f) => f.key === 'PAYOS_CLIENT_ID');

    assert.equal(ghRepoRow?.configured, true);
    assert.equal(ghRepoRow?.value, 'Leegin01/QuanLyTapHoa');

    // Secret must never be leaked back in plaintext
    assert.equal(ghTokenRow?.configured, true);
    assert.equal(ghTokenRow?.value, '');
    assert.equal(ghTokenRow?.maskedPreview, '••••9876');
    assert.equal(process.env.GITHUB_TOKEN, 'ghp_super_secret_token_9876');

    assert.equal(misaTokRow?.configured, true);
    assert.equal(misaTokRow?.value, '');
    assert.equal(payosClientRow?.configured, true);

    assert.throws(() =>
      saveAllSystemEnvVars({ GITHUB_TOKEN: 'bad\nline' })
    );

    const afterClear = clearSingleSystemEnvVar('GITHUB_TOKEN');
    assert.equal(afterClear.find((f) => f.key === 'GITHUB_TOKEN')?.configured, false);
    assert.equal(process.env.GITHUB_TOKEN, undefined);

    const reloadCheck = getAllSystemEnvVars();
    assert.equal(reloadCheck.find((f) => f.key === 'MISA_APP_ID')?.value, 'app-id-123');
  } finally {
    if (prevRepo !== undefined) process.env.GITHUB_REPO = prevRepo;
    else delete process.env.GITHUB_REPO;
    if (prevToken !== undefined) process.env.GITHUB_TOKEN = prevToken;
    else delete process.env.GITHUB_TOKEN;
    if (prevMisaId !== undefined) process.env.MISA_APP_ID = prevMisaId;
    else delete process.env.MISA_APP_ID;
    if (prevMisaTok !== undefined) process.env.MISA_ACCESS_TOKEN = prevMisaTok;
    else delete process.env.MISA_ACCESS_TOKEN;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
