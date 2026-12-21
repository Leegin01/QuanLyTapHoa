import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearProviderCredentials,
  getProviderEnvStatus,
  PROVIDERS,
  saveProviderCredentials,
} from './einvoice.ts';
import {
  clearPayOSField,
  getPayOSStatus,
  savePayOSCredentials,
} from './payos.ts';
import {
  clearBankWebhookSecret,
  hasBankWebhookSecret,
  saveBankWebhookSecret,
} from './bankPayment.ts';
import {
  clearSpeakerSecret,
  hasSpeakerSecret,
  saveSpeakerSecret,
} from './hardware.ts';

export type SystemEnvGroupId = 'github' | 'payment' | 'einvoice';

export interface SystemEnvFieldStatus {
  key: string;
  group: SystemEnvGroupId;
  groupLabel: string;
  label: string;
  type: 'text' | 'password' | 'url';
  isSecret: boolean;
  placeholder: string;
  help?: string;
  configured: boolean;
  source: 'ui' | 'env' | 'none';
  value: string;
  maskedPreview: string;
}

const SYSTEM_ENV_FILENAME = '.system-env.json';
const MANAGED_SYSTEM_KEYS = ['GITHUB_REPO', 'GITHUB_TOKEN', 'UPDATE_FEED_URL'] as const;
type ManagedSystemKey = (typeof MANAGED_SYSTEM_KEYS)[number];

let systemEnvPath = '';
const HOST_ENV_BASELINE: Partial<Record<ManagedSystemKey, string>> = {};
let savedSystemVars: Partial<Record<ManagedSystemKey, string>> = {};

export function maskEnvPreview(secret: string): string {
  const clean = secret.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

function readSystemEnvFile(filePath: string): Partial<Record<ManagedSystemKey, string>> {
  if (!filePath || !fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<Record<ManagedSystemKey, string>> = {};
    for (const key of MANAGED_SYSTEM_KEYS) {
      const val = (parsed as Record<string, unknown>)[key];
      if (typeof val === 'string' && val.trim()) {
        out[key] = val.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeSystemEnvFile(
  filePath: string,
  data: Partial<Record<ManagedSystemKey, string>>
) {
  if (!filePath) return;
  const entries = Object.entries(data).filter(([, v]) => Boolean(v && v.trim()));
  if (entries.length === 0) {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return;
  }
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(Object.fromEntries(entries), null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, filePath);
}

export function initSystemEnvStore(dataDir: string) {
  systemEnvPath = path.join(dataDir, SYSTEM_ENV_FILENAME);
  for (const key of MANAGED_SYSTEM_KEYS) {
    HOST_ENV_BASELINE[key] = process.env[key]?.trim() || '';
  }
  savedSystemVars = readSystemEnvFile(systemEnvPath);
  for (const key of MANAGED_SYSTEM_KEYS) {
    if (savedSystemVars[key]) {
      process.env[key] = savedSystemVars[key];
    } else if (HOST_ENV_BASELINE[key]) {
      process.env[key] = HOST_ENV_BASELINE[key];
    }
  }
}

export function validateSystemEnvValue(key: string, rawValue: string): string {
  const trimmed = rawValue.trim();
  if (/[\r\n\0]/.test(trimmed)) {
    throw new Error(`Biến môi trường ${key} chứa ký tự xuống dòng không hợp lệ.`);
  }
  return trimmed;
}

export function getAllSystemEnvVars(): SystemEnvFieldStatus[] {
  const fields: SystemEnvFieldStatus[] = [];

  // 1. GitHub & Update vars
  const githubRepoVal = process.env.GITHUB_REPO?.trim() || '';
  fields.push({
    key: 'GITHUB_REPO',
    group: 'github',
    groupLabel: 'Cập nhật hệ thống & GitHub',
    label: 'Kho GitHub mặc định (GITHUB_REPO)',
    type: 'text',
    isSecret: false,
    placeholder: 'VD: Leegin01/QuanLyTapHoa',
    help: 'Định dạng chu-so-huu/ten-repo hoặc URL https://github.com/...',
    configured: Boolean(githubRepoVal),
    source: !githubRepoVal ? 'none' : savedSystemVars.GITHUB_REPO ? 'ui' : 'env',
    value: githubRepoVal,
    maskedPreview: '',
  });

  const githubTokenVal = process.env.GITHUB_TOKEN?.trim() || '';
  fields.push({
    key: 'GITHUB_TOKEN',
    group: 'github',
    groupLabel: 'Cập nhật hệ thống & GitHub',
    label: 'GitHub Personal Access Token (GITHUB_TOKEN)',
    type: 'password',
    isSecret: true,
    placeholder: 'ghp_... hoặc github_pat_...',
    help: 'Dùng để kiểm tra repo Private hoặc đẩy mã nguồn tự động tạo Windows (.exe).',
    configured: Boolean(githubTokenVal),
    source: !githubTokenVal ? 'none' : savedSystemVars.GITHUB_TOKEN ? 'ui' : 'env',
    value: '',
    maskedPreview: githubTokenVal ? maskEnvPreview(githubTokenVal) : '',
  });

  const updateFeedUrlVal = process.env.UPDATE_FEED_URL?.trim() || '';
  fields.push({
    key: 'UPDATE_FEED_URL',
    group: 'github',
    groupLabel: 'Cập nhật hệ thống & GitHub',
    label: 'Server cập nhật Windows .exe riêng (UPDATE_FEED_URL — tuỳ chọn)',
    type: 'url',
    isSecret: false,
    placeholder: 'https://updates.tenmien.vn/win',
    help: 'Địa chỉ HTTPS chứa tệp latest.yml và bộ cài .exe (Cloudflare R2, S3 hoặc VPS riêng).',
    configured: Boolean(updateFeedUrlVal),
    source: !updateFeedUrlVal ? 'none' : savedSystemVars.UPDATE_FEED_URL ? 'ui' : 'env',
    value: updateFeedUrlVal,
    maskedPreview: '',
  });

  // 2. PayOS + Bank Webhook + Payment Speaker vars
  const payos = getPayOSStatus();
  const payosSource: 'ui' | 'env' | 'none' =
    payos.source === 'env'
      ? 'env'
      : payos.source === 'saved' || payos.source === 'mixed'
        ? 'ui'
        : 'none';

  fields.push(
    {
      key: 'PAYOS_CLIENT_ID',
      group: 'payment',
      groupLabel: 'PayOS, Webhook Ngân hàng & Loa Wi-Fi',
      label: 'PayOS Client ID (PAYOS_CLIENT_ID)',
      type: 'password',
      isSecret: true,
      placeholder: 'Dán x-client-id từ my.payos.vn',
      help: 'Mã Client ID ứng dụng PayOS.',
      configured: payos.hasClientId,
      source: payos.hasClientId ? payosSource : 'none',
      value: '',
      maskedPreview: payos.clientIdPreview || (payos.hasClientId ? '••••' : ''),
    },
    {
      key: 'PAYOS_API_KEY',
      group: 'payment',
      groupLabel: 'PayOS, Webhook Ngân hàng & Loa Wi-Fi',
      label: 'PayOS API Key (PAYOS_API_KEY)',
      type: 'password',
      isSecret: true,
      placeholder: 'Dán x-api-key từ my.payos.vn',
      help: 'Khoá API tạo mã VietQR động PayOS.',
      configured: payos.hasApiKey,
      source: payos.hasApiKey ? payosSource : 'none',
      value: '',
      maskedPreview: payos.hasApiKey ? '••••(đã lưu)' : '',
    },
    {
      key: 'PAYOS_CHECKSUM_KEY',
      group: 'payment',
      groupLabel: 'PayOS, Webhook Ngân hàng & Loa Wi-Fi',
      label: 'PayOS Checksum Key (PAYOS_CHECKSUM_KEY)',
      type: 'password',
      isSecret: true,
      placeholder: 'Dán Checksum Key từ my.payos.vn',
      help: 'Dùng xác minh chữ ký HMAC-SHA256 khi PayOS báo tiền về.',
      configured: payos.hasChecksumKey,
      source: payos.hasChecksumKey ? payosSource : 'none',
      value: '',
      maskedPreview: payos.hasChecksumKey ? '••••(đã lưu)' : '',
    },
    {
      key: 'BANK_WEBHOOK_SECRET',
      group: 'payment',
      groupLabel: 'PayOS, Webhook Ngân hàng & Loa Wi-Fi',
      label: 'Mã bí mật Webhook ngân hàng (BANK_WEBHOOK_SECRET)',
      type: 'password',
      isSecret: true,
      placeholder: 'Token xác thực SePay / Casso / SMS Forwarder',
      help: 'Dùng bảo vệ cổng /api/payments/bank-webhook.',
      configured: hasBankWebhookSecret(),
      source: hasBankWebhookSecret()
        ? process.env.BANK_WEBHOOK_SECRET?.trim()
          ? 'env'
          : 'ui'
        : 'none',
      value: '',
      maskedPreview: hasBankWebhookSecret() ? '••••(đã lưu)' : '',
    },
    {
      key: 'PAYMENT_SPEAKER_TOKEN',
      group: 'payment',
      groupLabel: 'PayOS, Webhook Ngân hàng & Loa Wi-Fi',
      label: 'Token loa thông báo Wi-Fi / Webhook (PAYMENT_SPEAKER_TOKEN)',
      type: 'password',
      isSecret: true,
      placeholder: 'Bearer Token của loa thông báo ngoài',
      help: 'Gửi kèm Authorization Bearer khi gọi loa thông báo Wi-Fi/LAN.',
      configured: hasSpeakerSecret(),
      source: hasSpeakerSecret()
        ? process.env.PAYMENT_SPEAKER_TOKEN?.trim()
          ? 'env'
          : 'ui'
        : 'none',
      value: '',
      maskedPreview: hasSpeakerSecret() ? '••••(đã lưu)' : '',
    }
  );

  // 3. E-Invoice provider vars (single source of truth from einvoice.ts)
  const seenKeys = new Set<string>(fields.map((f) => f.key));
  for (const provider of PROVIDERS) {
    const envRows = getProviderEnvStatus(provider.id);
    for (const row of envRows) {
      if (seenKeys.has(row.key)) continue;
      seenKeys.add(row.key);
      fields.push({
        key: row.key,
        group: 'einvoice',
        groupLabel: `Hoá đơn điện tử · ${provider.name}`,
        label: row.label,
        type: row.type,
        isSecret: row.isSecret,
        placeholder: row.placeholder,
        help: row.help,
        configured: row.configured,
        source: row.source,
        value: row.value,
        maskedPreview: row.maskedPreview,
      });
    }
  }

  return fields;
}

export function saveAllSystemEnvVars(
  rawVars: Record<string, unknown>,
  clearKeys: string[] = []
): SystemEnvFieldStatus[] {
  const clearSet = new Set(clearKeys.filter((k) => typeof k === 'string'));

  // 1. Handle GitHub / System keys
  let systemDirty = false;
  const nextSystem = { ...savedSystemVars };
  for (const key of MANAGED_SYSTEM_KEYS) {
    if (clearSet.has(key)) {
      delete nextSystem[key];
      if (HOST_ENV_BASELINE[key]) {
        process.env[key] = HOST_ENV_BASELINE[key];
      } else {
        delete process.env[key];
      }
      systemDirty = true;
      continue;
    }
    if (!(key in rawVars)) continue;
    const rawVal = rawVars[key];
    if (rawVal === undefined || rawVal === null) continue;
    if (typeof rawVal !== 'string') {
      throw new Error(`Giá trị biến ${key} phải là chuỗi ký tự.`);
    }
    const clean = validateSystemEnvValue(key, rawVal);
    if (!clean) {
      if (key === 'GITHUB_TOKEN') {
        // Keep existing secret if left blank on save
        continue;
      }
      delete nextSystem[key];
      if (HOST_ENV_BASELINE[key]) {
        process.env[key] = HOST_ENV_BASELINE[key];
      } else {
        delete process.env[key];
      }
      systemDirty = true;
      continue;
    }
    nextSystem[key] = clean;
    process.env[key] = clean;
    systemDirty = true;
  }
  if (systemDirty) {
    savedSystemVars = nextSystem;
    writeSystemEnvFile(systemEnvPath, savedSystemVars);
  }

  // 2. Handle PayOS keys
  const payosPatch: { clientId?: string; apiKey?: string; checksumKey?: string } = {};
  if (clearSet.has('PAYOS_CLIENT_ID')) clearPayOSField('clientId');
  else if (typeof rawVars.PAYOS_CLIENT_ID === 'string') {
    const clean = validateSystemEnvValue('PAYOS_CLIENT_ID', rawVars.PAYOS_CLIENT_ID);
    if (clean) payosPatch.clientId = clean;
  }

  if (clearSet.has('PAYOS_API_KEY')) clearPayOSField('apiKey');
  else if (typeof rawVars.PAYOS_API_KEY === 'string') {
    const clean = validateSystemEnvValue('PAYOS_API_KEY', rawVars.PAYOS_API_KEY);
    if (clean) payosPatch.apiKey = clean;
  }

  if (clearSet.has('PAYOS_CHECKSUM_KEY')) clearPayOSField('checksumKey');
  else if (typeof rawVars.PAYOS_CHECKSUM_KEY === 'string') {
    const clean = validateSystemEnvValue('PAYOS_CHECKSUM_KEY', rawVars.PAYOS_CHECKSUM_KEY);
    if (clean) payosPatch.checksumKey = clean;
  }

  if (payosPatch.clientId || payosPatch.apiKey || payosPatch.checksumKey) {
    savePayOSCredentials(payosPatch);
  }

  // 3. Handle Bank Webhook Secret
  if (clearSet.has('BANK_WEBHOOK_SECRET')) {
    clearBankWebhookSecret();
  } else if (typeof rawVars.BANK_WEBHOOK_SECRET === 'string') {
    const clean = validateSystemEnvValue('BANK_WEBHOOK_SECRET', rawVars.BANK_WEBHOOK_SECRET);
    if (clean) {
      saveBankWebhookSecret(clean);
    }
  }

  // 4. Handle Payment Speaker Token
  if (clearSet.has('PAYMENT_SPEAKER_TOKEN')) {
    clearSpeakerSecret();
  } else if (typeof rawVars.PAYMENT_SPEAKER_TOKEN === 'string') {
    const clean = validateSystemEnvValue('PAYMENT_SPEAKER_TOKEN', rawVars.PAYMENT_SPEAKER_TOKEN);
    if (clean) {
      saveSpeakerSecret(clean);
    }
  }

  // 5. Handle E-Invoice vars grouped by provider
  for (const provider of PROVIDERS) {
    const allProviderKeys = [...provider.requiredEnvVars, ...provider.optionalEnvVars];
    const providerCreds: Record<string, string> = {};
    const providerClears: string[] = [];

    for (const k of allProviderKeys) {
      if (clearSet.has(k)) {
        providerClears.push(k);
      } else if (typeof rawVars[k] === 'string') {
        providerCreds[k] = rawVars[k];
      }
    }

    if (providerClears.length > 0 || Object.keys(providerCreds).length > 0) {
      saveProviderCredentials(provider.id, providerCreds, providerClears);
    }
  }

  return getAllSystemEnvVars();
}

export function clearSingleSystemEnvVar(key: string): SystemEnvFieldStatus[] {
  const known = getAllSystemEnvVars().find((f) => f.key === key);
  if (!known) {
    throw new Error(`Biến môi trường "${key}" không được hỗ trợ.`);
  }
  if (known.group === 'einvoice') {
    const provider = PROVIDERS.find(
      (p) => p.requiredEnvVars.includes(key) || p.optionalEnvVars.includes(key)
    );
    if (provider && provider.requiredEnvVars.length + provider.optionalEnvVars.length === 1) {
      clearProviderCredentials(provider.id);
      return getAllSystemEnvVars();
    }
  }
  return saveAllSystemEnvVars({}, [key]);
}
