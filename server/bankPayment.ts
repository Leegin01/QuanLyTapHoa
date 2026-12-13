import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';

export interface BankPaymentEvent {
  id: string;
  amount: number;
  content: string;
  reference: string;
  bankName: string;
  accountNumber: string;
  provider: string;
  receivedAt: string;
  simulated?: boolean;
}

const MAX_RECENT_EVENTS = 50;
const recentEvents: BankPaymentEvent[] = [];
const sseClients = new Set<Response>();

let secretFilePath = '';
let cachedWebhookSecret = '';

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

export function initBankWebhookStore(dataDir: string) {
  secretFilePath = path.join(dataDir, '.hardware-secrets.json');
  cachedWebhookSecret = process.env.BANK_WEBHOOK_SECRET?.trim() || '';
  const stored = readSecretsJson();
  if (
    !cachedWebhookSecret &&
    typeof stored.bankWebhookSecret === 'string' &&
    stored.bankWebhookSecret.trim()
  ) {
    cachedWebhookSecret = stored.bankWebhookSecret.trim();
  }
}

export function hasBankWebhookSecret(): boolean {
  return Boolean(cachedWebhookSecret || process.env.BANK_WEBHOOK_SECRET?.trim());
}

export function saveBankWebhookSecret(secret: string): boolean {
  const clean = secret.trim();
  if (!clean) {
    throw new Error('Mã bí mật Webhook ngân hàng không được để trống.');
  }
  cachedWebhookSecret = clean;
  const existing = readSecretsJson();
  writeSecretsJson({
    ...existing,
    bankWebhookSecret: clean,
  });
  return true;
}

export function clearBankWebhookSecret(): boolean {
  cachedWebhookSecret = process.env.BANK_WEBHOOK_SECRET?.trim() || '';
  const existing = readSecretsJson();
  if ('bankWebhookSecret' in existing) {
    delete existing.bankWebhookSecret;
    if (Object.keys(existing).length === 0 && secretFilePath && fs.existsSync(secretFilePath)) {
      fs.unlinkSync(secretFilePath);
    } else {
      writeSecretsJson(existing);
    }
  }
  return hasBankWebhookSecret();
}

function timingSafeMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyWebhookAuth(req: Request, body: unknown): boolean {
  const expected = cachedWebhookSecret || process.env.BANK_WEBHOOK_SECRET?.trim() || '';
  if (!expected) return true;

  const candidates: string[] = [];
  const xSecret = req.headers['x-webhook-secret'];
  if (typeof xSecret === 'string' && xSecret.trim()) candidates.push(xSecret.trim());

  const secureToken = req.headers['secure-token'];
  if (typeof secureToken === 'string' && secureToken.trim()) {
    candidates.push(secureToken.trim());
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.trim()) {
    const trimmed = authHeader.trim();
    if (/^(?:Bearer|Apikey|Token)\s+/i.test(trimmed)) {
      candidates.push(trimmed.replace(/^(?:Bearer|Apikey|Token)\s+/i, '').trim());
    } else {
      candidates.push(trimmed);
    }
  }

  if (typeof req.query?.secret === 'string' && req.query.secret.trim()) {
    candidates.push(req.query.secret.trim());
  }

  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const rawSecret = (body as Record<string, unknown>).secret;
    if (typeof rawSecret === 'string' && rawSecret.trim()) {
      candidates.push(rawSecret.trim());
    }
  }

  return candidates.some((c) => timingSafeMatch(expected, c));
}

export function extractTransferReference(text: string): string {
  if (!text) return '';
  const match = text.match(/\b((?:TT|HD)-\d{3,10}|TRA-NO-[A-Z0-9-]+)\b/i);
  return match ? match[1].toUpperCase() : '';
}

function parseMoneyNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw) : 0;
  }
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const isNeg = trimmed.startsWith('-');
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const val = Number(digits);
  if (!Number.isFinite(val)) return 0;
  return isNeg ? -val : Math.round(val);
}

function parseAmountFromNotificationText(text: string): number {
  if (!text) return 0;
  // Reject explicit outgoing / debit alerts
  if (/(?:^|\s)-\s*[\d.,]+\s*(?:vnd|đ|d\b)|bi\s*tru|thanh\s*toan\s*di|chuyen\s*di|rut\s*tien/i.test(text)) {
    return 0;
  }
  // Prefer explicitly signed +50,000 VND / +50.000đ / nhận 50,000 VND
  const plusMatch = text.match(
    /(?:\+|nhan\s*(?:duoc)?|cong)\s*([\d.,]{3,15})\s*(?:vnd|vnđ|đ|d)?\b/i
  );
  if (plusMatch?.[1]) {
    return parseMoneyNumber(plusMatch[1]);
  }
  const currencyMatch = text.match(/([\d.,]{4,15})\s*(?:vnd|vnđ|đ)\b/i);
  if (currencyMatch?.[1]) {
    return parseMoneyNumber(currencyMatch[1]);
  }
  return 0;
}

function buildNormalizedEvent(params: {
  id?: unknown;
  amount: number;
  content?: unknown;
  reference?: unknown;
  bankName?: unknown;
  accountNumber?: unknown;
  provider?: unknown;
  receivedAt?: unknown;
  simulated?: boolean;
}): BankPaymentEvent | null {
  const amount = Math.round(params.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const content = typeof params.content === 'string' ? params.content.trim() : '';
  const explicitRef =
    typeof params.reference === 'string' && params.reference.trim()
      ? params.reference.trim().toUpperCase()
      : '';
  const reference = explicitRef || extractTransferReference(content);
  const rawId =
    typeof params.id === 'string' || typeof params.id === 'number'
      ? String(params.id).trim()
      : '';
  const id =
    rawId ||
    `bank-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  return {
    id,
    amount,
    content,
    reference,
    bankName:
      typeof params.bankName === 'string' && params.bankName.trim()
        ? params.bankName.trim()
        : 'Ngân hàng',
    accountNumber:
      typeof params.accountNumber === 'string'
        ? params.accountNumber.trim()
        : typeof params.accountNumber === 'number'
          ? String(params.accountNumber)
          : '',
    provider:
      typeof params.provider === 'string' && params.provider.trim()
        ? params.provider.trim()
        : 'webhook',
    receivedAt:
      typeof params.receivedAt === 'string' && params.receivedAt.trim()
        ? params.receivedAt.trim()
        : new Date().toISOString(),
    simulated: params.simulated,
  };
}

export function parseBankWebhookPayload(payload: unknown): BankPaymentEvent[] {
  if (!payload || typeof payload !== 'object') return [];
  const root = payload as Record<string, unknown>;

  // 1. Casso array wrapper: { error: 0, data: [...] }
  if (Array.isArray(root.data)) {
    const events: BankPaymentEvent[] = [];
    for (const item of root.data) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const amt = parseMoneyNumber(row.amount ?? row.transferAmount);
      if (amt <= 0) continue;
      const ev = buildNormalizedEvent({
        id: row.tid ?? row.id,
        amount: amt,
        content: row.description ?? row.content ?? '',
        reference: row.referenceCode ?? row.orderCode,
        bankName: row.bankName ?? row.bank_name ?? 'Casso',
        accountNumber: row.bankSubAccId ?? row.accountNumber ?? '',
        provider: 'casso',
        receivedAt: row.when ?? row.transactionDate,
      });
      if (ev) events.push(ev);
    }
    return events;
  }

  // 2. PayOS wrapper: { code, data: { orderCode, amount, description, accountNumber, reference, ... } }
  if (root.data && typeof root.data === 'object' && !Array.isArray(root.data)) {
    const inner = root.data as Record<string, unknown>;
    const amt = parseMoneyNumber(inner.amount ?? inner.transferAmount);
    const ev = buildNormalizedEvent({
      id: inner.paymentLinkId ?? inner.reference ?? inner.orderCode,
      amount: amt,
      content: inner.description ?? inner.content ?? '',
      reference:
        typeof inner.orderCode === 'number' || typeof inner.orderCode === 'string'
          ? String(inner.orderCode)
          : inner.reference,
      bankName: inner.counterAccountBankName ?? inner.bankName ?? 'PayOS',
      accountNumber: inner.accountNumber ?? '',
      provider: 'payos',
      receivedAt: inner.transactionDateTime,
    });
    return ev ? [ev] : [];
  }

  // 3. SePay payload: { id, gateway, transactionDate, accountNumber, content, transferType, transferAmount, referenceCode }
  if ('transferType' in root || 'transferAmount' in root || 'gateway' in root) {
    if (
      typeof root.transferType === 'string' &&
      root.transferType.toLowerCase() !== 'in'
    ) {
      return [];
    }
    const amt = parseMoneyNumber(root.transferAmount ?? root.amount);
    const ev = buildNormalizedEvent({
      id: root.id ?? root.referenceCode,
      amount: amt,
      content: root.content ?? root.description ?? '',
      reference: root.code ?? root.referenceCode,
      bankName: root.gateway ?? root.bankName ?? 'SePay',
      accountNumber: root.accountNumber ?? '',
      provider: 'sepay',
      receivedAt: root.transactionDate,
    });
    return ev ? [ev] : [];
  }

  // 4. Android SMS / Bank Notification Forwarder OR Generic JSON
  const rawContent = [root.title, root.content, root.description, root.message, root.text, root.body]
    .filter((v): v is string => typeof v === 'string' && Boolean(v.trim()))
    .join(' · ');

  let amt = parseMoneyNumber(root.amount ?? root.money ?? root.value);
  if (amt <= 0 && rawContent) {
    amt = parseAmountFromNotificationText(rawContent);
  }

  if (amt <= 0) return [];

  const ev = buildNormalizedEvent({
    id: root.id ?? root.transactionId ?? root.tid,
    amount: amt,
    content: rawContent || (typeof root.reference === 'string' ? root.reference : ''),
    reference: root.reference ?? root.orderId ?? root.invoiceId,
    bankName:
      root.bankName ??
      root.bank ??
      (typeof root.title === 'string' && root.title.trim() ? root.title.trim() : 'Ngân hàng'),
    accountNumber: root.accountNumber ?? root.account ?? '',
    provider: root.provider ?? 'generic',
    receivedAt: root.receivedAt ?? root.timestamp,
    simulated: root.simulated === true,
  });

  return ev ? [ev] : [];
}

export function publishBankPaymentEvents(events: BankPaymentEvent[]): BankPaymentEvent[] {
  const accepted: BankPaymentEvent[] = [];
  for (const ev of events) {
    const duplicate = recentEvents.some((existing) => existing.id === ev.id);
    if (duplicate) continue;
    recentEvents.unshift(ev);
    if (recentEvents.length > MAX_RECENT_EVENTS) {
      recentEvents.length = MAX_RECENT_EVENTS;
    }
    accepted.push(ev);

    const payload = `event: bank_payment\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  }
  return accepted;
}

export function getRecentBankPayments(): BankPaymentEvent[] {
  return [...recentEvents];
}

export function registerPaymentSseClient(req: Request, res: Response) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, count: recentEvents.length })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
}
