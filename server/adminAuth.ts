import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ADMIN_AUTH_FILENAME = '.admin-env-auth.json';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const MIN_PASSWORD_LENGTH = 6;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

interface StoredAdminHash {
  saltHex: string;
  hashHex: string;
  updatedAt: string;
}

interface AdminSessionRecord {
  expiresAtMs: number;
}

export type AdminAuthMode = 'env' | 'claimed' | 'unclaimed';

export interface AdminAuthStatus {
  mode: AdminAuthMode;
  configured: boolean;
  sessionTtlSec: number;
}

let adminAuthFilePath = '';
let storedAdminHash: StoredAdminHash | null = null;
const activeSessions = new Map<string, AdminSessionRecord>();
const failedAttempts = new Map<string, { count: number; resetAtMs: number }>();

function getEnvPasscode(): string {
  return process.env.ADMIN_ENV_PASSCODE?.trim() ?? '';
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function readStoredHash(filePath: string): StoredAdminHash | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminHash>;
    if (
      typeof parsed?.saltHex === 'string' &&
      /^[0-9a-f]{32,}$/i.test(parsed.saltHex) &&
      typeof parsed?.hashHex === 'string' &&
      /^[0-9a-f]{64,}$/i.test(parsed.hashHex)
    ) {
      return {
        saltHex: parsed.saltHex,
        hashHex: parsed.hashHex,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredHashExclusive(filePath: string, data: StoredAdminHash): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const serialized = JSON.stringify(data, null, 2);
  fs.writeFileSync(filePath, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
}

function pruneExpiredSessions(nowMs: number = Date.now()): void {
  for (const [token, rec] of activeSessions.entries()) {
    if (rec.expiresAtMs <= nowMs) {
      activeSessions.delete(token);
    }
  }
}

function issueSessionToken(nowMs: number = Date.now()): { token: string; expiresAt: string } {
  pruneExpiredSessions(nowMs);
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAtMs = nowMs + SESSION_TTL_MS;
  activeSessions.set(token, { expiresAtMs });
  return { token, expiresAt: new Date(expiresAtMs).toISOString() };
}

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+([0-9a-f]{64})$/i.exec(authHeader.trim());
  return match ? match[1].toLowerCase() : null;
}

function verifyPasswordAgainstHash(password: string, record: StoredAdminHash): boolean {
  const salt = Buffer.from(record.saltHex, 'hex');
  const expected = Buffer.from(record.hashHex, 'hex');
  const derived = crypto.scryptSync(password, salt, expected.length);
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function checkRateLimit(clientKey: string, nowMs: number = Date.now()): { allowed: boolean; retryAfterSec: number } {
  const entry = failedAttempts.get(clientKey);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (entry.resetAtMs <= nowMs) {
    failedAttempts.delete(clientKey);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAtMs - nowMs) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedAttempt(clientKey: string, nowMs: number = Date.now()): void {
  const existing = failedAttempts.get(clientKey);
  if (!existing || existing.resetAtMs <= nowMs) {
    failedAttempts.set(clientKey, { count: 1, resetAtMs: nowMs + RATE_WINDOW_MS });
    return;
  }
  existing.count += 1;
}

function clearFailedAttempts(clientKey: string): void {
  failedAttempts.delete(clientKey);
}

export function initAdminAuthStore(dataDir: string): void {
  adminAuthFilePath = path.join(dataDir, ADMIN_AUTH_FILENAME);
  storedAdminHash = readStoredHash(adminAuthFilePath);
  activeSessions.clear();
  failedAttempts.clear();
}

export function getAdminAuthStatus(): AdminAuthStatus {
  const envPass = getEnvPasscode();
  if (envPass) {
    return {
      mode: 'env',
      configured: true,
      sessionTtlSec: Math.round(SESSION_TTL_MS / 1000),
    };
  }
  if (storedAdminHash) {
    return {
      mode: 'claimed',
      configured: true,
      sessionTtlSec: Math.round(SESSION_TTL_MS / 1000),
    };
  }
  return {
    mode: 'unclaimed',
    configured: false,
    sessionTtlSec: Math.round(SESSION_TTL_MS / 1000),
  };
}

export function claimAdminPassword(password: string): {
  ok: true;
  token: string;
  expiresAt: string;
} {
  if (getEnvPasscode()) {
    throw new Error('Mật khẩu Admin đã được cấu hình qua biến môi trường ADMIN_ENV_PASSCODE.');
  }
  if (storedAdminHash) {
    throw new Error('Mật khẩu Admin đã được thiết lập trước đó. Vui lòng đăng nhập để mở khoá.');
  }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Mật khẩu Admin phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`);
  }
  if (password.length > 128) {
    throw new Error('Mật khẩu Admin tối đa 128 ký tự.');
  }

  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  const record: StoredAdminHash = {
    saltHex: salt.toString('hex'),
    hashHex: hash.toString('hex'),
    updatedAt: new Date().toISOString(),
  };

  if (adminAuthFilePath) {
    try {
      writeStoredHashExclusive(adminAuthFilePath, record);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
        storedAdminHash = readStoredHash(adminAuthFilePath);
        throw new Error('Mật khẩu Admin đã được thiết lập trước đó. Vui lòng đăng nhập để mở khoá.');
      }
      throw err;
    }
  }
  storedAdminHash = record;
  const session = issueSessionToken();
  return { ok: true, ...session };
}

export function verifyAdminPasswordAndCreateSession(
  password: string,
  clientKey: string = 'local'
):
  | { ok: true; token: string; expiresAt: string }
  | { ok: false; status: number; message: string } {
  const rate = checkRateLimit(clientKey);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      message: `Thử sai quá nhiều lần. Vui lòng đợi ${rate.retryAfterSec} giây rồi thử lại.`,
    };
  }

  if (typeof password !== 'string' || !password) {
    return {
      ok: false,
      status: 400,
      message: 'Vui lòng nhập mật khẩu Admin.',
    };
  }

  const envPass = getEnvPasscode();
  let matched = false;

  if (envPass) {
    matched = crypto.timingSafeEqual(sha256Buffer(password), sha256Buffer(envPass));
  } else if (storedAdminHash) {
    matched = verifyPasswordAgainstHash(password, storedAdminHash);
  } else {
    return {
      ok: false,
      status: 409,
      message: 'Chưa thiết lập mật khẩu Admin. Vui lòng tạo mật khẩu trước khi truy cập.',
    };
  }

  if (!matched) {
    recordFailedAttempt(clientKey);
    return {
      ok: false,
      status: 401,
      message: 'Mật khẩu Admin không chính xác.',
    };
  }

  clearFailedAttempts(clientKey);
  const session = issueSessionToken();
  return { ok: true, ...session };
}

export function verifyAdminSessionToken(authHeader: string | undefined): boolean {
  const token = extractBearerToken(authHeader);
  if (!token) return false;
  pruneExpiredSessions();
  const rec = activeSessions.get(token);
  if (!rec) return false;
  if (rec.expiresAtMs <= Date.now()) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

export function revokeAdminSessionToken(authHeader: string | undefined): boolean {
  const token = extractBearerToken(authHeader);
  if (!token) return false;
  return activeSessions.delete(token);
}
