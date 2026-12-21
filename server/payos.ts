import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PayOS, type Webhook, type WebhookData } from '@payos/node';
import {
  type BankPaymentEvent,
  extractTransferReference,
  publishBankPaymentEvents,
} from './bankPayment.ts';

export interface PayOSAccountInfo {
  accountNumber: string;
  accountName: string;
  name: string;
  shortName: string;
}

export interface PayOSStatus {
  configured: boolean;
  hasClientId: boolean;
  hasApiKey: boolean;
  hasChecksumKey: boolean;
  clientIdPreview: string;
  source: 'env' | 'saved' | 'mixed' | 'none';
  webhookUrl: string;
  webhookConfirmedAt: string | null;
  lastWebhookAt: string | null;
  lastPingAt: string | null;
  accountInfo: PayOSAccountInfo | null;
}

interface StoredPayOSRecord {
  clientId?: string;
  apiKey?: string;
  checksumKey?: string;
  webhookUrl?: string;
  webhookConfirmedAt?: string;
  accountInfo?: PayOSAccountInfo;
}

let secretFilePath = '';

const ENV_BASELINE = {
  clientId: '',
  apiKey: '',
  checksumKey: '',
};

let cachedCreds = {
  clientId: '',
  apiKey: '',
  checksumKey: '',
};

let savedCreds: StoredPayOSRecord = {};
let lastWebhookAt: string | null = null;
let lastPingAt: string | null = null;

function readSecretsJson(): Record<string, unknown> {
  if (!secretFilePath || !fs.existsSync(secretFilePath)) return {};
  try {
    const raw = fs.readFileSync(secretFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeSecretsJson(data: Record<string, unknown>) {
  if (!secretFilePath) return;
  const tmpPath = `${secretFilePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, secretFilePath);
}

function maskPreview(val: string): string {
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function syncCachedCreds() {
  cachedCreds = {
    clientId: savedCreds.clientId?.trim() || ENV_BASELINE.clientId,
    apiKey: savedCreds.apiKey?.trim() || ENV_BASELINE.apiKey,
    checksumKey: savedCreds.checksumKey?.trim() || ENV_BASELINE.checksumKey,
  };
}

export function initPayOSStore(dataDir: string) {
  secretFilePath = path.join(dataDir, '.hardware-secrets.json');
  ENV_BASELINE.clientId = process.env.PAYOS_CLIENT_ID?.trim() || '';
  ENV_BASELINE.apiKey = process.env.PAYOS_API_KEY?.trim() || '';
  ENV_BASELINE.checksumKey = process.env.PAYOS_CHECKSUM_KEY?.trim() || '';

  const stored = readSecretsJson();
  const rawPayos = stored.payos;
  if (rawPayos && typeof rawPayos === 'object' && !Array.isArray(rawPayos)) {
    const rec = rawPayos as Record<string, unknown>;
    const rawAccount =
      rec.accountInfo && typeof rec.accountInfo === 'object' && !Array.isArray(rec.accountInfo)
        ? (rec.accountInfo as Record<string, unknown>)
        : null;
    savedCreds = {
      clientId: typeof rec.clientId === 'string' ? rec.clientId.trim() : undefined,
      apiKey: typeof rec.apiKey === 'string' ? rec.apiKey.trim() : undefined,
      checksumKey: typeof rec.checksumKey === 'string' ? rec.checksumKey.trim() : undefined,
      webhookUrl: typeof rec.webhookUrl === 'string' ? rec.webhookUrl.trim() : undefined,
      webhookConfirmedAt:
        typeof rec.webhookConfirmedAt === 'string' ? rec.webhookConfirmedAt.trim() : undefined,
      accountInfo: rawAccount
        ? {
            accountNumber:
              typeof rawAccount.accountNumber === 'string' ? rawAccount.accountNumber : '',
            accountName:
              typeof rawAccount.accountName === 'string' ? rawAccount.accountName : '',
            name: typeof rawAccount.name === 'string' ? rawAccount.name : '',
            shortName: typeof rawAccount.shortName === 'string' ? rawAccount.shortName : '',
          }
        : undefined,
    };
  } else {
    savedCreds = {};
  }

  syncCachedCreds();
}

export function hasPayOSChecksumKey(): boolean {
  return Boolean(cachedCreds.checksumKey);
}

export function isPayOSConfigured(): boolean {
  return Boolean(
    cachedCreds.clientId && cachedCreds.apiKey && cachedCreds.checksumKey
  );
}

export function getPayOSStatus(): PayOSStatus {
  const hasClientId = Boolean(cachedCreds.clientId);
  const hasApiKey = Boolean(cachedCreds.apiKey);
  const hasChecksumKey = Boolean(cachedCreds.checksumKey);

  const usedSaved = Boolean(
    savedCreds.clientId || savedCreds.apiKey || savedCreds.checksumKey
  );
  const usedEnv = Boolean(
    (!savedCreds.clientId && ENV_BASELINE.clientId) ||
      (!savedCreds.apiKey && ENV_BASELINE.apiKey) ||
      (!savedCreds.checksumKey && ENV_BASELINE.checksumKey)
  );

  let source: PayOSStatus['source'] = 'none';
  if (usedSaved && usedEnv) source = 'mixed';
  else if (usedSaved) source = 'saved';
  else if (usedEnv) source = 'env';

  return {
    configured: hasClientId && hasApiKey && hasChecksumKey,
    hasClientId,
    hasApiKey,
    hasChecksumKey,
    clientIdPreview: maskPreview(cachedCreds.clientId),
    source,
    webhookUrl: savedCreds.webhookUrl || '',
    webhookConfirmedAt: savedCreds.webhookConfirmedAt || null,
    lastWebhookAt,
    lastPingAt,
    accountInfo: savedCreds.accountInfo ?? null,
  };
}

function persistPayosRecord() {
  const existing = readSecretsJson();
  const nextRecord: StoredPayOSRecord = {};
  if (savedCreds.clientId) nextRecord.clientId = savedCreds.clientId;
  if (savedCreds.apiKey) nextRecord.apiKey = savedCreds.apiKey;
  if (savedCreds.checksumKey) nextRecord.checksumKey = savedCreds.checksumKey;
  if (savedCreds.webhookUrl) nextRecord.webhookUrl = savedCreds.webhookUrl;
  if (savedCreds.webhookConfirmedAt) nextRecord.webhookConfirmedAt = savedCreds.webhookConfirmedAt;
  if (savedCreds.accountInfo) nextRecord.accountInfo = savedCreds.accountInfo;

  if (Object.keys(nextRecord).length === 0) {
    if ('payos' in existing) {
      delete existing.payos;
      if (Object.keys(existing).length === 0 && secretFilePath && fs.existsSync(secretFilePath)) {
        fs.unlinkSync(secretFilePath);
      } else {
        writeSecretsJson(existing);
      }
    }
    return;
  }

  writeSecretsJson({
    ...existing,
    payos: nextRecord,
  });
}

export function savePayOSCredentials(input: {
  clientId?: unknown;
  apiKey?: unknown;
  checksumKey?: unknown;
}): PayOSStatus {
  const nextClientId =
    typeof input.clientId === 'string' && input.clientId.trim()
      ? input.clientId.trim()
      : undefined;
  const nextApiKey =
    typeof input.apiKey === 'string' && input.apiKey.trim()
      ? input.apiKey.trim()
      : undefined;
  const nextChecksumKey =
    typeof input.checksumKey === 'string' && input.checksumKey.trim()
      ? input.checksumKey.trim()
      : undefined;

  if (!nextClientId && !nextApiKey && !nextChecksumKey) {
    throw new Error('Vui lòng nhập ít nhất một thông tin kết nối PayOS (Client ID, API Key hoặc Checksum Key).');
  }

  if (nextClientId) savedCreds.clientId = nextClientId;
  if (nextApiKey) savedCreds.apiKey = nextApiKey;
  if (nextChecksumKey) savedCreds.checksumKey = nextChecksumKey;

  syncCachedCreds();
  persistPayosRecord();
  return getPayOSStatus();
}

export function clearPayOSCredentials(): PayOSStatus {
  savedCreds = {};
  syncCachedCreds();
  persistPayosRecord();
  return getPayOSStatus();
}

export function clearPayOSField(field: 'clientId' | 'apiKey' | 'checksumKey'): PayOSStatus {
  delete savedCreds[field];
  syncCachedCreds();
  persistPayosRecord();
  return getPayOSStatus();
}

function createPayOSClient(requireFull = true): PayOS {
  if (requireFull && !isPayOSConfigured()) {
    throw new Error(
      'Chưa cấu hình đủ 3 khoá PayOS (Client ID, API Key, Checksum Key). Vui lòng nhập trong phần Cài đặt PayOS.'
    );
  }
  if (!cachedCreds.checksumKey) {
    throw new Error('Chưa cấu hình PAYOS_CHECKSUM_KEY trên máy chủ.');
  }
  return new PayOS({
    clientId: cachedCreds.clientId || 'webhook-verify-only',
    apiKey: cachedCreds.apiKey || 'webhook-verify-only',
    checksumKey: cachedCreds.checksumKey,
  });
}

function isLocalOrPrivateHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h === '::1' || h === '::' || h === '0.0.0.0' || h.endsWith('.local')) {
    return true;
  }
  const normalizedV4 = h.startsWith('::ffff:') ? h.slice('::ffff:'.length) : h;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalizedV4)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalizedV4)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(normalizedV4)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(normalizedV4)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(normalizedV4)) return true;
  if (/^(fc|fd)[0-9a-f]{0,2}:/i.test(h) || /^fe[89ab][0-9a-f]:/i.test(h)) return true;
  return false;
}

export function validatePublicWebhookUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('Vui lòng nhập Webhook URL công khai.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Webhook URL không đúng định dạng.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL phải bắt đầu bằng https:// hoặc http://.');
  }
  if (isLocalOrPrivateHost(parsed.hostname)) {
    throw new Error(
      'PayOS cần URL công khai (HTTPS, VD: tên miền hoặc ngrok/Cloudflare Tunnel) để bắn Webhook về. Với máy nội bộ localhost, bạn vẫn có thể bật chế độ QR động PayOS để tự kiểm tra tiền về.'
    );
  }
  return parsed.toString();
}

export async function confirmPayOSWebhook(rawUrl: unknown): Promise<{
  ok: true;
  status: PayOSStatus;
  accountInfo: PayOSAccountInfo;
  webhookUrl: string;
}> {
  const webhookUrl = validatePublicWebhookUrl(rawUrl);
  const client = createPayOSClient(true);
  const res = await client.webhooks.confirm(webhookUrl);
  const accountInfo: PayOSAccountInfo = {
    accountNumber: res.accountNumber || '',
    accountName: res.accountName || '',
    name: res.name || '',
    shortName: res.shortName || '',
  };
  savedCreds.webhookUrl = res.webhookUrl || webhookUrl;
  savedCreds.webhookConfirmedAt = new Date().toISOString();
  savedCreds.accountInfo = accountInfo;
  persistPayosRecord();

  return {
    ok: true,
    status: getPayOSStatus(),
    accountInfo,
    webhookUrl: savedCreds.webhookUrl,
  };
}

export function isPayOSTestPing(data: WebhookData): boolean {
  return (
    Number(data.orderCode) === 123 &&
    (String(data.description || '').trim() === 'VQRIO123' ||
      String(data.reference || '').trim() === 'TF230204212323')
  );
}

export function buildBankEventFromPayOSData(
  data: WebhookData,
  simulated = false
): BankPaymentEvent | null {
  const amount = Math.round(Number(data.amount));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const description = typeof data.description === 'string' ? data.description.trim() : '';
  const extractedRef = extractTransferReference(description);
  const reference = extractedRef || String(data.orderCode || data.reference || '');
  const idPart = data.paymentLinkId || data.reference || String(data.orderCode || Date.now());

  return {
    id: `payos-${idPart}`,
    amount,
    content: description || `PayOS ${reference}`,
    reference,
    bankName: data.counterAccountBankName?.trim() || 'PayOS VietQR',
    accountNumber: data.accountNumber?.trim() || '',
    provider: 'payos',
    receivedAt: data.transactionDateTime?.trim() || new Date().toISOString(),
    simulated,
  };
}

export async function verifyAndProcessPayOSWebhook(
  body: unknown,
  opts?: { simulated?: boolean }
): Promise<{
  isTestPing: boolean;
  verifiedData: WebhookData;
  accepted: BankPaymentEvent[];
}> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Payload Webhook PayOS không hợp lệ.');
  }
  const client = createPayOSClient(false);
  const verifiedData = await client.webhooks.verify(body as Webhook);

  if (isPayOSTestPing(verifiedData)) {
    lastPingAt = new Date().toISOString();
    return {
      isTestPing: true,
      verifiedData,
      accepted: [],
    };
  }

  const root = body as Record<string, unknown>;
  const successFlag = root.success !== false;
  const codeOk =
    (typeof root.code === 'string' ? root.code === '00' : true) &&
    (typeof verifiedData.code === 'string' ? verifiedData.code === '00' : true);

  if (!successFlag || !codeOk) {
    lastWebhookAt = new Date().toISOString();
    return {
      isTestPing: false,
      verifiedData,
      accepted: [],
    };
  }

  lastWebhookAt = new Date().toISOString();
  const ev = buildBankEventFromPayOSData(verifiedData, Boolean(opts?.simulated));
  const accepted = ev ? publishBankPaymentEvents([ev]) : [];
  return {
    isTestPing: false,
    verifiedData,
    accepted,
  };
}

function sanitizePayOSDescription(raw: string, orderCode: number): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (ascii) return ascii.slice(0, 25);
  return `DH ${String(orderCode).slice(-8)}`;
}

export function generatePayOSOrderCode(): number {
  const timePart = String(Date.now()).slice(-9);
  const randPart = String(Math.floor(100 + Math.random() * 900));
  return Number(`${timePart}${randPart}`);
}

export async function createPayOSPaymentQr(params: {
  amount: number;
  reference?: string;
  description?: string;
  originUrl: string;
  items?: Array<{ name: string; quantity: number; price: number }>;
}): Promise<{
  orderCode: number;
  amount: number;
  description: string;
  qrCode: string;
  checkoutUrl: string;
  paymentLinkId: string;
  bin: string;
  accountNumber: string;
  accountName: string;
  status: string;
}> {
  const amount = Math.round(Number(params.amount));
  if (!Number.isFinite(amount) || amount < 1000 || amount > 500_000_000) {
    throw new Error('Số tiền tạo mã QR PayOS phải từ 1.000 đ đến 500.000.000 đ.');
  }

  const client = createPayOSClient(true);
  const orderCode = generatePayOSOrderCode();
  const description = sanitizePayOSDescription(
    params.description || params.reference || `TT ${orderCode}`,
    orderCode
  );

  let baseOrigin = 'https://localhost:3000';
  try {
    const u = new URL(params.originUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      baseOrigin = u.origin;
    }
  } catch {
    // Use safe default
  }

  const cleanItems = Array.isArray(params.items)
    ? params.items
        .filter(
          (i) =>
            i &&
            typeof i.name === 'string' &&
            i.name.trim() &&
            Number(i.quantity) > 0 &&
            Number(i.price) >= 0
        )
        .slice(0, 20)
        .map((i) => ({
          name: i.name.trim().slice(0, 50),
          quantity: Math.max(1, Math.round(Number(i.quantity))),
          price: Math.max(0, Math.round(Number(i.price))),
        }))
    : undefined;

  const res = await client.paymentRequests.create({
    orderCode,
    amount,
    description,
    cancelUrl: `${baseOrigin}/?payos=cancel&orderCode=${orderCode}`,
    returnUrl: `${baseOrigin}/?payos=return&orderCode=${orderCode}`,
    ...(cleanItems && cleanItems.length > 0 ? { items: cleanItems } : {}),
  });

  return {
    orderCode: res.orderCode,
    amount: res.amount,
    description: res.description,
    qrCode: res.qrCode,
    checkoutUrl: res.checkoutUrl,
    paymentLinkId: res.paymentLinkId,
    bin: res.bin,
    accountNumber: res.accountNumber,
    accountName: res.accountName,
    status: res.status,
  };
}

export async function checkPayOSPaymentStatus(orderCodeInput: number): Promise<{
  orderCode: number;
  status: string;
  amount: number;
  amountPaid: number;
  amountRemaining: number;
  publishedEvents: BankPaymentEvent[];
  event: BankPaymentEvent | null;
}> {
  const orderCode = Math.floor(Number(orderCodeInput));
  if (!Number.isFinite(orderCode) || orderCode <= 0) {
    throw new Error('Mã đơn PayOS không hợp lệ.');
  }

  const client = createPayOSClient(true);
  const link = await client.paymentRequests.get(orderCode);
  const publishedEvents: BankPaymentEvent[] = [];
  let latestEvent: BankPaymentEvent | null = null;

  if (link.status === 'PAID' && link.amountPaid > 0) {
    const latestTx = Array.isArray(link.transactions) ? link.transactions[0] : undefined;
    const rawDesc = latestTx?.description?.trim() || `TT-${orderCode}`;
    const desc = rawDesc.includes(String(orderCode)) ? rawDesc : `${rawDesc} ${orderCode}`;
    const extractedRef = extractTransferReference(rawDesc);
    const ev: BankPaymentEvent = {
      id: `payos-${link.id || latestTx?.reference || orderCode}`,
      amount: Math.round(latestTx?.amount || link.amountPaid),
      content: desc,
      reference: extractedRef || String(orderCode),
      bankName: latestTx?.counterAccountBankName?.trim() || 'PayOS VietQR',
      accountNumber: latestTx?.accountNumber?.trim() || '',
      provider: 'payos',
      receivedAt: latestTx?.transactionDateTime?.trim() || new Date().toISOString(),
    };
    latestEvent = ev;
    const accepted = publishBankPaymentEvents([ev]);
    publishedEvents.push(...accepted);
  }

  return {
    orderCode: link.orderCode,
    status: link.status,
    amount: link.amount,
    amountPaid: link.amountPaid,
    amountRemaining: link.amountRemaining,
    publishedEvents,
    event: latestEvent,
  };
}

export async function simulateSignedPayOSWebhook(params: {
  amount: number;
  reference?: string;
}): Promise<{
  ok: true;
  accepted: BankPaymentEvent[];
  verifiedData: WebhookData;
}> {
  const amount = Math.round(Number(params.amount) || 0);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 500_000_000) {
    throw new Error('Số tiền kiểm tra phải từ 1 đ đến 500.000.000 đ.');
  }

  const client = createPayOSClient(false);
  const orderCode = generatePayOSOrderCode();
  const ref =
    typeof params.reference === 'string' && params.reference.trim()
      ? params.reference.trim().toUpperCase()
      : `TT-${String(orderCode).slice(-4)}`;

  const data: WebhookData = {
    orderCode,
    amount,
    description: `THANH TOAN ${ref}`,
    accountNumber: savedCreds.accountInfo?.accountNumber || '0000123456',
    reference: `FT${String(Date.now()).slice(-10)}`,
    transactionDateTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
    currency: 'VND',
    paymentLinkId: `test-${crypto.randomBytes(6).toString('hex')}`,
    code: '00',
    desc: 'success',
    counterAccountBankId: '',
    counterAccountBankName: 'PayOS Test',
    counterAccountName: '',
    counterAccountNumber: '',
    virtualAccountName: '',
    virtualAccountNumber: '',
  };

  const signature = await client.crypto.createSignatureFromObj(data, client.checksumKey);
  if (!signature) {
    throw new Error('Không thể tạo chữ ký thử nghiệm PayOS.');
  }

  const payload: Webhook = {
    code: '00',
    desc: 'success',
    success: true,
    data,
    signature,
  };

  const result = await verifyAndProcessPayOSWebhook(payload, { simulated: true });
  return {
    ok: true,
    accepted: result.accepted,
    verifiedData: result.verifiedData,
  };
}
