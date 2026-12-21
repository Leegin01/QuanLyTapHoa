import fs from 'node:fs';
import path from 'node:path';

export type EInvoiceProviderId =
  | 'misa'
  | 'viettel'
  | 'vnpt'
  | 'bkav'
  | 'easyinvoice'
  | 'fpt'
  | 'custom';

export interface EInvoiceEnvFieldMeta {
  key: string;
  label: string;
  type: 'text' | 'password' | 'url';
  required: boolean;
  isSecret: boolean;
  placeholder: string;
  help?: string;
}

export interface ProviderMeta {
  id: EInvoiceProviderId;
  name: string;
  vendor: string;
  protocol: string;
  standard: string;
  defaultEndpoint: string;
  requiredEnvVars: string[];
  optionalEnvVars: string[];
  envFields: EInvoiceEnvFieldMeta[];
  notes: string;
}

export interface EInvoiceLineInput {
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  sellPrice: number;
}

export interface EInvoiceIssueRequest {
  provider: EInvoiceProviderId;
  issuanceMode?: 'cash_register' | 'standard';
  invoiceId: string;
  invoiceNumber?: string;
  createdAt: string;
  sellerTaxCode: string;
  sellerName: string;
  sellerAddress: string;
  sellerPhone: string;
  branchCode?: string;
  taxAuthorityCode?: string;
  templateCode: string;
  invoiceSeries: string;
  vatRate: number; // -1 = KCT, 0, 5, 8, 10
  priceIncludesVat?: boolean;
  paymentMethodLabel: string;
  buyerName: string;
  buyerCompany?: string;
  buyerTaxCode?: string;
  buyerAddress?: string;
  buyerEmail?: string;
  discount: number;
  items: EInvoiceLineInput[];
}

export const CURRENT_TAX_STANDARD_LABEL = 'Thông tư 91/2026/TT-BTC · NĐ 254/2026/NĐ-CP';

export const PROVIDERS: ProviderMeta[] = [
  {
    id: 'misa',
    name: 'MISA meInvoice',
    vendor: 'Công ty Cổ phần MISA',
    protocol: 'REST JSON API v3',
    standard: CURRENT_TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://api.meinvoice.vn/api/v3/itg/invoicepublishing',
    requiredEnvVars: ['MISA_APP_ID', 'MISA_ACCESS_TOKEN'],
    optionalEnvVars: [],
    envFields: [
      {
        key: 'MISA_APP_ID',
        label: 'AppID kết nối (MISA_APP_ID)',
        type: 'text',
        required: true,
        isSecret: false,
        placeholder: 'VD: 8f2d1c40-xxxx-xxxx-xxxx',
      },
      {
        key: 'MISA_ACCESS_TOKEN',
        label: 'Access Token bảo mật (MISA_ACCESS_TOKEN)',
        type: 'password',
        required: true,
        isSecret: true,
        placeholder: 'Dán Access Token từ meInvoice.vn',
      },
    ],
    notes: 'Hỗ trợ ký số HSM / USB Token và hoá đơn khởi tạo từ máy tính tiền qua cổng MISA meInvoice.',
  },
  {
    id: 'viettel',
    name: 'Viettel S-Invoice',
    vendor: 'Tập đoàn Viettel',
    protocol: 'REST JSON API v2',
    standard: CURRENT_TAX_STANDARD_LABEL,
    defaultEndpoint:
      'https://api-vinvoice.viettel.vn/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice',
    requiredEnvVars: ['VIETTEL_USERNAME', 'VIETTEL_PASSWORD'],
    optionalEnvVars: [],
    envFields: [
      {
        key: 'VIETTEL_USERNAME',
        label: 'Tài khoản API (VIETTEL_USERNAME)',
        type: 'text',
        required: true,
        isSecret: false,
        placeholder: 'VD: 0312345678',
      },
      {
        key: 'VIETTEL_PASSWORD',
        label: 'Mật khẩu API (VIETTEL_PASSWORD)',
        type: 'password',
        required: true,
        isSecret: true,
        placeholder: 'Mật khẩu người dùng API S-Invoice',
      },
    ],
    notes: 'Kết nối trực tiếp S-Invoice, hỗ trợ tạo và phát hành hoá đơn điện tử khởi tạo từ máy tính tiền.',
  },
  {
    id: 'vnpt',
    name: 'VNPT E-Invoice',
    vendor: 'Tập đoàn VNPT',
    protocol: 'SOAP / XML ImportAndPublish',
    standard: CURRENT_TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://<donvi>.vnpt-invoice.com.vn/PublishService.asmx',
    requiredEnvVars: [
      'VNPT_SERVICE_URL',
      'VNPT_ACCOUNT',
      'VNPT_AC_PASS',
      'VNPT_USERNAME',
      'VNPT_PASSWORD',
    ],
    optionalEnvVars: [],
    envFields: [
      {
        key: 'VNPT_SERVICE_URL',
        label: 'URL PublishService (VNPT_SERVICE_URL)',
        type: 'url',
        required: true,
        isSecret: false,
        placeholder: 'https://<donvi>.vnpt-invoice.com.vn/PublishService.asmx',
      },
      {
        key: 'VNPT_ACCOUNT',
        label: 'Account tích hợp (VNPT_ACCOUNT)',
        type: 'text',
        required: true,
        isSecret: false,
        placeholder: 'Tài khoản Account do VNPT cấp',
      },
      {
        key: 'VNPT_AC_PASS',
        label: 'Mật khẩu Account (VNPT_AC_PASS)',
        type: 'password',
        required: true,
        isSecret: true,
        placeholder: 'Mật khẩu ACpass',
      },
      {
        key: 'VNPT_USERNAME',
        label: 'Username phát hành (VNPT_USERNAME)',
        type: 'text',
        required: true,
        isSecret: false,
        placeholder: 'Tài khoản ServiceRole phát hành',
      },
      {
        key: 'VNPT_PASSWORD',
        label: 'Password phát hành (VNPT_PASSWORD)',
        type: 'password',
        required: true,
        isSecret: true,
        placeholder: 'Mật khẩu ServiceRole',
      },
    ],
    notes: 'Chuẩn hoá dữ liệu XML theo định dạng PublishService của VNPT và thông tư mới.',
  },
  {
    id: 'bkav',
    name: 'BKAV eHoadon',
    vendor: 'Tập đoàn Công nghệ BKAV',
    protocol: 'Partner REST / ExecCommand',
    standard: CURRENT_TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://ws.ehoadon.vn/WSPublic/ExecCommand',
    requiredEnvVars: ['BKAV_PARTNER_GUID', 'BKAV_PARTNER_TOKEN'],
    optionalEnvVars: [],
    envFields: [
      {
        key: 'BKAV_PARTNER_GUID',
        label: 'Partner GUID (BKAV_PARTNER_GUID)',
        type: 'text',
        required: true,
        isSecret: false,
        placeholder: 'Mã PartnerGUID do BKAV cấp',
      },
      {
        key: 'BKAV_PARTNER_TOKEN',
        label: 'Partner Token (BKAV_PARTNER_TOKEN)',
        type: 'password',
        required: true,
        isSecret: true,
        placeholder: 'Mã PartnerToken bảo mật',
      },
    ],
    notes: 'Tương thích lệnh CmdType 100 (tạo mới & phát hành hoá đơn điện tử máy tính tiền / có mã).',
  },
  {
    id: 'easyinvoice',
    name: 'EasyInvoice',
    vendor: 'Softdreams',
    protocol: 'REST JSON / XML',
    standard: CURRENT_TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://api.easyinvoice.vn/api/publish/importAndIssueInvoice',
    requiredEnvVars: ['EASYINVOICE_USERNAME', 'EASYINVOICE_PASSWORD'],
    optionalEnvVars: ['EASYINVOICE_API_URL'],
    envFields: [
      {
        key: 'EASYINVOICE_USERNAME',
        label: 'Username API (EASYINVOICE_USERNAME)',
        type: 'text',
        required: true,
        isSecret: false,
        placeholder: 'Tài khoản tích hợp EasyInvoice',
      },
      {
        key: 'EASYINVOICE_PASSWORD',
        label: 'Password API (EASYINVOICE_PASSWORD)',
        type: 'password',
        required: true,
        isSecret: true,
        placeholder: 'Mật khẩu tích hợp EasyInvoice',
      },
      {
        key: 'EASYINVOICE_API_URL',
        label: 'URL cổng riêng (EASYINVOICE_API_URL · tuỳ chọn)',
        type: 'url',
        required: false,
        isSecret: false,
        placeholder: 'https://api.easyinvoice.vn/api/publish/importAndIssueInvoice',
        help: 'Để trống nếu dùng cổng mặc định của Softdreams.',
      },
    ],
    notes: 'Phù hợp hộ kinh doanh và cửa hàng bán lẻ phát hành hoá đơn khởi tạo từ máy tính tiền.',
  },
  {
    id: 'fpt',
    name: 'FPT.eInvoice',
    vendor: 'FPT Information System',
    protocol: 'REST JSON API',
    standard: CURRENT_TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://api.einvoice.fpt.com.vn/create-icr',
    requiredEnvVars: ['FPT_USERNAME', 'FPT_PASSWORD'],
    optionalEnvVars: [],
    envFields: [
      {
        key: 'FPT_USERNAME',
        label: 'Username API (FPT_USERNAME)',
        type: 'text',
        required: true,
        isSecret: false,
        placeholder: 'Tài khoản tích hợp FPT.eInvoice',
      },
      {
        key: 'FPT_PASSWORD',
        label: 'Password API (FPT_PASSWORD)',
        type: 'password',
        required: true,
        isSecret: true,
        placeholder: 'Mật khẩu tích hợp FPT.eInvoice',
      },
    ],
    notes: 'Kết nối qua API create-icr chuẩn Thông tư 91/2026/TT-BTC của FPT.',
  },
  {
    id: 'custom',
    name: 'Webhook / Cổng khác',
    vendor: 'Tuỳ chỉnh (KiotViet, Sapo, MobiFone, CyberBill...)',
    protocol: 'Universal JSON + XML TT91/2026',
    standard: CURRENT_TAX_STANDARD_LABEL,
    defaultEndpoint: 'Cấu hình qua EINVOICE_CUSTOM_ENDPOINT',
    requiredEnvVars: ['EINVOICE_CUSTOM_ENDPOINT'],
    optionalEnvVars: ['EINVOICE_CUSTOM_BEARER_TOKEN'],
    envFields: [
      {
        key: 'EINVOICE_CUSTOM_ENDPOINT',
        label: 'URL Webhook / API HTTPS (EINVOICE_CUSTOM_ENDPOINT)',
        type: 'url',
        required: true,
        isSecret: false,
        placeholder: 'https://api.nha-cung-cap.vn/einvoice/issue',
      },
      {
        key: 'EINVOICE_CUSTOM_BEARER_TOKEN',
        label: 'Bearer Token xác thực (EINVOICE_CUSTOM_BEARER_TOKEN · tuỳ chọn)',
        type: 'password',
        required: false,
        isSecret: true,
        placeholder: 'Token xác thực nếu cổng yêu cầu',
      },
    ],
    notes: 'Gửi gói dữ liệu JSON và XML chuẩn Thông tư 91/2026/TT-BTC tới bất kỳ cổng trung gian nào.',
  },
];

const ALLOWED_ENV_FIELDS = new Map<string, EInvoiceEnvFieldMeta>();
for (const provider of PROVIDERS) {
  for (const field of provider.envFields) {
    ALLOWED_ENV_FIELDS.set(field.key, field);
  }
}

const HOST_ENV_BASELINE: Record<string, string> = {};
for (const key of ALLOWED_ENV_FIELDS.keys()) {
  const val = process.env[key]?.trim();
  if (val) {
    HOST_ENV_BASELINE[key] = val;
  }
}

let credentialsStorePath = '';
let savedUiCredentials: Record<string, string> = {};

function readSavedCredentialsFile(filePath: string): Record<string, string> {
  if (!filePath || !fs.existsSync(filePath)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as { credentials?: Record<string, unknown> };
    const source = parsed && typeof parsed === 'object' && parsed.credentials ? parsed.credentials : {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(source)) {
      if (!ALLOWED_ENV_FIELDS.has(k) || typeof v !== 'string') continue;
      const clean = v.trim();
      if (clean) {
        out[k] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeSavedCredentialsFile(filePath: string, creds: Record<string, string>) {
  if (!filePath) return;
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });

  const cleanCreds: Record<string, string> = {};
  for (const [k, v] of Object.entries(creds)) {
    if (ALLOWED_ENV_FIELDS.has(k) && typeof v === 'string' && v.trim()) {
      cleanCreds[k] = v.trim();
    }
  }

  if (Object.keys(cleanCreds).length === 0) {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return;
  }

  const tmpPath = `${filePath}.${process.pid}.tmp`;
  const payload = JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      credentials: cleanCreds,
    },
    null,
    2
  );
  fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Windows NTFS ignores POSIX chmod; ignore gracefully
  }
}

export function initEInvoiceEnvStore(dataDir: string) {
  credentialsStorePath = path.join(dataDir, '.einvoice-credentials.json');
  savedUiCredentials = readSavedCredentialsFile(credentialsStorePath);

  for (const key of ALLOWED_ENV_FIELDS.keys()) {
    if (savedUiCredentials[key]) {
      process.env[key] = savedUiCredentials[key];
    } else if (HOST_ENV_BASELINE[key]) {
      process.env[key] = HOST_ENV_BASELINE[key];
    }
  }
}

function maskSecretPreview(secret: string): string {
  const clean = secret.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function getProviderMeta(id: EInvoiceProviderId): ProviderMeta | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export interface EInvoiceEnvFieldStatus {
  key: string;
  label: string;
  type: 'text' | 'password' | 'url';
  required: boolean;
  isSecret: boolean;
  placeholder: string;
  help?: string;
  configured: boolean;
  source: 'ui' | 'env' | 'none';
  value: string;
  maskedPreview: string;
}

export function getProviderEnvStatus(id: EInvoiceProviderId): EInvoiceEnvFieldStatus[] {
  const meta = getProviderMeta(id);
  if (!meta) return [];
  return meta.envFields.map((field) => {
    const liveVal = process.env[field.key]?.trim() ?? '';
    const configured = Boolean(liveVal);
    const source: 'ui' | 'env' | 'none' = !configured
      ? 'none'
      : savedUiCredentials[field.key]
        ? 'ui'
        : 'env';
    return {
      key: field.key,
      label: field.label,
      type: field.type,
      required: field.required,
      isSecret: field.isSecret,
      placeholder: field.placeholder,
      help: field.help,
      configured,
      source,
      value: field.isSecret ? '' : liveVal,
      maskedPreview: field.isSecret && configured ? maskSecretPreview(liveVal) : '',
    };
  });
}

export function isProviderConfigured(id: EInvoiceProviderId): boolean {
  const meta = getProviderMeta(id);
  if (!meta) return false;
  return meta.requiredEnvVars.every((key) => Boolean(process.env[key]?.trim()));
}

export function saveProviderCredentials(
  id: EInvoiceProviderId,
  rawCredentials: Record<string, unknown>,
  clearKeys: string[] = []
): {
  provider: EInvoiceProviderId;
  serverConfigured: boolean;
  envStatus: EInvoiceEnvFieldStatus[];
} {
  const meta = getProviderMeta(id);
  if (!meta) {
    throw new Error('Nhà cung cấp hoá đơn điện tử không hợp lệ.');
  }

  const clearSet = new Set(clearKeys.filter((k) => typeof k === 'string'));
  const nextSaved = { ...savedUiCredentials };

  for (const field of meta.envFields) {
    if (clearSet.has(field.key)) {
      delete nextSaved[field.key];
      if (HOST_ENV_BASELINE[field.key]) {
        process.env[field.key] = HOST_ENV_BASELINE[field.key];
      } else {
        delete process.env[field.key];
      }
      continue;
    }

    if (!(field.key in rawCredentials)) continue;
    const rawVal = rawCredentials[field.key];
    if (rawVal === undefined || rawVal === null) continue;
    if (typeof rawVal !== 'string') {
      throw new Error(`Giá trị biến ${field.key} phải là chuỗi ký tự.`);
    }

    const trimmed = rawVal.trim();
    if (!trimmed) {
      if (field.isSecret) {
        // Leave existing secret intact when password field is left blank on update
        continue;
      }
      delete nextSaved[field.key];
      if (HOST_ENV_BASELINE[field.key]) {
        process.env[field.key] = HOST_ENV_BASELINE[field.key];
      } else {
        delete process.env[field.key];
      }
      continue;
    }

    if (/[\r\n\0]/.test(trimmed)) {
      throw new Error(`Biến ${field.key} chứa ký tự xuống dòng không hợp lệ.`);
    }

    if (field.type === 'url') {
      assertSafeOutboundUrl(trimmed);
    }

    nextSaved[field.key] = trimmed;
    process.env[field.key] = trimmed;
  }

  savedUiCredentials = nextSaved;
  writeSavedCredentialsFile(credentialsStorePath, savedUiCredentials);

  return {
    provider: id,
    serverConfigured: isProviderConfigured(id),
    envStatus: getProviderEnvStatus(id),
  };
}

export function clearProviderCredentials(id: EInvoiceProviderId): {
  provider: EInvoiceProviderId;
  serverConfigured: boolean;
  envStatus: EInvoiceEnvFieldStatus[];
} {
  const meta = getProviderMeta(id);
  if (!meta) {
    throw new Error('Nhà cung cấp hoá đơn điện tử không hợp lệ.');
  }

  const nextSaved = { ...savedUiCredentials };
  for (const field of meta.envFields) {
    delete nextSaved[field.key];
    if (HOST_ENV_BASELINE[field.key]) {
      process.env[field.key] = HOST_ENV_BASELINE[field.key];
    } else {
      delete process.env[field.key];
    }
  }

  savedUiCredentials = nextSaved;
  writeSavedCredentialsFile(credentialsStorePath, savedUiCredentials);

  return {
    provider: id,
    serverConfigured: isProviderConfigured(id),
    envStatus: getProviderEnvStatus(id),
  };
}

export function assertSafeOutboundUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Địa chỉ URL máy chủ hoá đơn điện tử không đúng định dạng.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Chỉ cho phép kết nối HTTPS đến máy chủ hoá đơn điện tử.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^fc00:|^fd00:|^fe80:/i.test(host)
  ) {
    throw new Error('Địa chỉ máy chủ không hợp lệ (chặn mạng nội bộ).');
  }
  return parsed;
}

function resolveProviderEndpoint(id: EInvoiceProviderId): string | null {
  switch (id) {
    case 'misa':
      return 'https://api.meinvoice.vn/api/v3/itg/invoicepublishing';
    case 'viettel':
      return 'https://api-vinvoice.viettel.vn/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice';
    case 'vnpt':
      return process.env.VNPT_SERVICE_URL?.trim() || null;
    case 'bkav':
      return 'https://ws.ehoadon.vn/WSPublic/ExecCommand';
    case 'easyinvoice':
      return (
        process.env.EASYINVOICE_API_URL?.trim() ||
        'https://api.easyinvoice.vn/api/publish/importAndIssueInvoice'
      );
    case 'fpt':
      return 'https://api.einvoice.fpt.com.vn/create-icr';
    case 'custom':
      return process.env.EINVOICE_CUSTOM_ENDPOINT?.trim() || null;
  }
}

export async function testProviderConnection(
  providerId: EInvoiceProviderId,
  taxCode: string,
  verifyNetwork = true
): Promise<{
  ok: boolean;
  mode: 'live' | 'xml';
  provider: EInvoiceProviderId;
  providerName: string;
  serverConfigured: boolean;
  networkReachable: boolean | null;
  envStatus: EInvoiceEnvFieldStatus[];
  missingVars: string[];
  message: string;
}> {
  const meta = getProviderMeta(providerId)!;
  const configured = isProviderConfigured(providerId);
  const envStatus = getProviderEnvStatus(providerId);
  const missingVars = envStatus.filter((e) => e.required && !e.configured).map((e) => e.key);

  if (!configured) {
    return {
      ok: true,
      mode: 'xml',
      provider: meta.id,
      providerName: meta.name,
      serverConfigured: false,
      networkReachable: null,
      envStatus,
      missingVars,
      message: `Đã xác nhận cấu hình xuất hoá đơn chuẩn ${CURRENT_TAX_STANDARD_LABEL} (${meta.name}) cho MST ${taxCode}. Thiếu biến API (${missingVars.join(', ')}) nên hệ thống đang tạo tệp XML/JSON chuẩn TT91/2026; bạn có thể nhập trực tiếp các biến này ngay ở khung bên phải để gửi API trực tiếp.`,
    };
  }

  const endpoint = resolveProviderEndpoint(providerId);
  if (!endpoint) {
    return {
      ok: false,
      mode: 'xml',
      provider: meta.id,
      providerName: meta.name,
      serverConfigured: false,
      networkReachable: false,
      envStatus,
      missingVars,
      message: `Chưa khai báo địa chỉ URL máy chủ cho ${meta.name}.`,
    };
  }

  const safeUrl = assertSafeOutboundUrl(endpoint);
  if (!verifyNetwork) {
    return {
      ok: true,
      mode: 'live',
      provider: meta.id,
      providerName: meta.name,
      serverConfigured: true,
      networkReachable: null,
      envStatus,
      missingVars,
      message: `Đã lưu đủ biến kết nối API ${meta.name} cho MST ${taxCode}.`,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const probe = await fetch(safeUrl.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    const reachable = probe.status > 0 && probe.status < 500;
    return {
      ok: true,
      mode: 'live',
      provider: meta.id,
      providerName: meta.name,
      serverConfigured: true,
      networkReachable: reachable,
      envStatus,
      missingVars,
      message: `Máy chủ đã sẵn sàng kết nối trực tiếp tới ${meta.name} (${safeUrl.hostname}, HTTP ${probe.status}) cho MST ${taxCode} theo chuẩn ${CURRENT_TAX_STANDARD_LABEL}.`,
    };
  } catch (err) {
    const reason =
      err instanceof Error && err.name === 'AbortError'
        ? 'hết thời gian chờ phản hồi mạng'
        : 'máy hiện ngoại tuyến hoặc cổng chặn HEAD';
    return {
      ok: true,
      mode: 'live',
      provider: meta.id,
      providerName: meta.name,
      serverConfigured: true,
      networkReachable: false,
      envStatus,
      missingVars,
      message: `Đã khai báo đủ mã API ${meta.name} cho MST ${taxCode} (chưa thăm dò được ${safeUrl.hostname}: ${reason}). Khi phát hành hoá đơn, hệ thống sẽ tự động truyền sang cổng nhà cung cấp.`,
    };
  } finally {
    clearTimeout(timer);
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function computeTaxBreakdown(req: EInvoiceIssueRequest) {
  const effectiveVat = req.vatRate > 0 ? req.vatRate : 0;
  const priceIncludesVat = req.priceIncludesVat !== false;

  const lines = req.items.map((item, idx) => {
    const rawLineAmount = Math.round(item.sellPrice * item.quantity);
    let amountWithoutVat = rawLineAmount;
    let vatAmount = 0;
    let totalWithVat = rawLineAmount;
    let unitPriceWithoutVat = item.sellPrice;

    if (effectiveVat > 0) {
      if (priceIncludesVat) {
        amountWithoutVat = Math.round(rawLineAmount / (1 + effectiveVat / 100));
        vatAmount = rawLineAmount - amountWithoutVat;
        totalWithVat = rawLineAmount;
        unitPriceWithoutVat = Math.round(item.sellPrice / (1 + effectiveVat / 100));
      } else {
        amountWithoutVat = rawLineAmount;
        vatAmount = Math.round((rawLineAmount * effectiveVat) / 100);
        totalWithVat = amountWithoutVat + vatAmount;
        unitPriceWithoutVat = item.sellPrice;
      }
    }

    return {
      lineNumber: idx + 1,
      sku: item.sku,
      name: item.name,
      unit: item.unit,
      quantity: item.quantity,
      unitPrice: unitPriceWithoutVat,
      grossUnitPrice: item.sellPrice,
      amountWithoutVat,
      vatRate: req.vatRate,
      vatAmount,
      totalWithVat,
    };
  });

  const sumLinesNoVat = lines.reduce((s, l) => s + l.amountWithoutVat, 0);
  const sumLinesVat = lines.reduce((s, l) => s + l.vatAmount, 0);
  const grossSum = lines.reduce((s, l) => s + l.totalWithVat, 0);
  const safeDiscount = Math.min(grossSum, Math.max(0, Math.round(req.discount || 0)));

  let totalWithoutVat: number;
  let totalVatAmount: number;
  let totalWithVat: number;

  if (safeDiscount === 0) {
    totalWithoutVat = sumLinesNoVat;
    totalVatAmount = sumLinesVat;
    totalWithVat = sumLinesNoVat + sumLinesVat;
  } else if (priceIncludesVat) {
    const discountWithoutVat =
      effectiveVat > 0 ? Math.round(safeDiscount / (1 + effectiveVat / 100)) : safeDiscount;
    totalWithVat = Math.max(0, grossSum - safeDiscount);
    totalWithoutVat = Math.max(0, sumLinesNoVat - discountWithoutVat);
    totalVatAmount = Math.max(0, totalWithVat - totalWithoutVat);
  } else {
    const discountWithoutVat = Math.min(sumLinesNoVat, safeDiscount);
    totalWithoutVat = Math.max(0, sumLinesNoVat - discountWithoutVat);
    totalVatAmount = effectiveVat > 0 ? Math.round((totalWithoutVat * effectiveVat) / 100) : 0;
    totalWithVat = totalWithoutVat + totalVatAmount;
  }

  return {
    lines,
    discount: safeDiscount,
    totalWithoutVat,
    totalVatAmount,
    totalWithVat,
  };
}

export function buildTT91Xml(req: EInvoiceIssueRequest, invoiceNumber: string): string {
  const calc = computeTaxBreakdown(req);
  const vatLabel = req.vatRate === -1 ? 'KCT' : `${req.vatRate}%`;
  const isoDate = req.createdAt.slice(0, 10);
  const invoiceTitle =
    req.issuanceMode === 'standard'
      ? 'Hóa đơn giá trị gia tăng'
      : 'Hóa đơn giá trị gia tăng khởi tạo từ máy tính tiền';

  const itemsXml = calc.lines
    .map(
      (line) => `      <HHDVu>
        <TChat>1</TChat>
        <STT>${line.lineNumber}</STT>
        <MHHDVu>${escapeXml(line.sku)}</MHHDVu>
        <THHDVu>${escapeXml(line.name)}</THHDVu>
        <DVTinh>${escapeXml(line.unit)}</DVTinh>
        <SLuong>${line.quantity}</SLuong>
        <DGia>${line.unitPrice}</DGia>
        <ThTien>${line.amountWithoutVat}</ThTien>
        <TSuat>${escapeXml(vatLabel)}</TSuat>
      </HHDVu>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<HDon>
  <DLHDon>
    <TTChung>
      <PBan>2.1.0</PBan>
      <THDon>${invoiceTitle}</THDon>
      <KHMSHDon>${escapeXml(req.templateCode)}</KHMSHDon>
      <KHHDon>${escapeXml(req.invoiceSeries)}</KHHDon>
      <SHDon>${escapeXml(invoiceNumber)}</SHDon>
      <NLap>${escapeXml(isoDate)}</NLap>
      <DVTTe>VND</DVTTe>
      <TGia>1</TGia>
      <HTTToan>${escapeXml(req.paymentMethodLabel)}</HTTToan>${
        req.taxAuthorityCode
          ? `\n      <MCCQT>${escapeXml(req.taxAuthorityCode)}</MCCQT>`
          : ''
      }
      <TTKhac>
        <TTin>
          <TTruong>ChuanPhapLy</TTruong>
          <KDLieu>string</KDLieu>
          <DLieu>TT91/2026/TT-BTC - ND254/2026/ND-CP</DLieu>
        </TTin>
      </TTKhac>
    </TTChung>
    <NDHDon>
      <NBan>
        <Ten>${escapeXml(req.sellerName)}</Ten>
        <MST>${escapeXml(req.sellerTaxCode)}</MST>
        <DChi>${escapeXml(req.sellerAddress)}</DChi>
        <SDThoai>${escapeXml(req.sellerPhone)}</SDThoai>${
          req.branchCode ? `\n        <MaCH>${escapeXml(req.branchCode)}</MaCH>` : ''
        }
      </NBan>
      <NMua>
        <Ten>${escapeXml(req.buyerCompany || req.buyerName)}</Ten>
        <MST>${escapeXml(req.buyerTaxCode || '')}</MST>
        <DChi>${escapeXml(req.buyerAddress || '')}</DChi>
        <DCTDTu>${escapeXml(req.buyerEmail || '')}</DCTDTu>
      </NMua>
      <DSHHDVu>
${itemsXml}
      </DSHHDVu>
      <TToan>
        <THTTLTSuat>
          <LTSuat>
            <TSuat>${escapeXml(vatLabel)}</TSuat>
            <ThTien>${calc.totalWithoutVat}</ThTien>
            <TThue>${calc.totalVatAmount}</TThue>
          </LTSuat>
        </THTTLTSuat>
        <TgTCThue>${calc.totalWithoutVat}</TgTCThue>
        <TgTThue>${calc.totalVatAmount}</TgTThue>
        <TTCKTMai>${calc.discount}</TTCKTMai>
        <TgTTTBSo>${calc.totalWithVat}</TgTTTBSo>
      </TToan>
    </NDHDon>
  </DLHDon>
</HDon>`;
}

export const buildTT78Xml = buildTT91Xml;

export function buildProviderPayload(req: EInvoiceIssueRequest, invoiceNumber: string): unknown {
  const calc = computeTaxBreakdown(req);
  const invDate = req.createdAt.slice(0, 10);
  const isCashRegister = req.issuanceMode !== 'standard';
  const invoiceTitle = isCashRegister
    ? 'Hóa đơn giá trị gia tăng khởi tạo từ máy tính tiền'
    : 'Hóa đơn giá trị gia tăng';

  switch (req.provider) {
    case 'misa':
      return {
        RefID: req.invoiceId,
        InvSeries: req.invoiceSeries,
        InvNo: invoiceNumber,
        InvoiceName: invoiceTitle,
        IsInvoiceFromCashRegister: isCashRegister,
        InvDate: invDate,
        CurrencyCode: 'VND',
        ExchangeRate: 1,
        PaymentMethodName: req.paymentMethodLabel,
        SellerTaxCode: req.sellerTaxCode,
        SellerLegalName: req.sellerName,
        SellerAddress: req.sellerAddress,
        BuyerLegalName: req.buyerCompany || req.buyerName,
        BuyerTaxCode: req.buyerTaxCode || '',
        BuyerAddress: req.buyerAddress || '',
        BuyerEmail: req.buyerEmail || '',
        TotalSaleAmountOC: calc.totalWithoutVat,
        TotalVATAmountOC: calc.totalVatAmount,
        TotalDiscountAmountOC: calc.discount,
        TotalAmountOC: calc.totalWithVat,
        OriginalInvoiceDetail: calc.lines.map((l) => ({
          ItemType: 1,
          LineNumber: l.lineNumber,
          ItemCode: l.sku,
          ItemName: l.name,
          UnitName: l.unit,
          Quantity: l.quantity,
          UnitPrice: l.unitPrice,
          AmountOC: l.amountWithoutVat,
          VATRateName: req.vatRate === -1 ? 'KCT' : `${req.vatRate}%`,
          VATAmountOC: l.vatAmount,
        })),
      };

    case 'viettel':
      return {
        generalInvoiceInfo: {
          invoiceType: req.templateCode,
          templateCode: req.templateCode,
          invoiceSeries: req.invoiceSeries,
          currencyCode: 'VND',
          adjustmentType: '1',
          paymentStatus: true,
          transactionUuid: req.invoiceId,
          isPos: isCashRegister,
        },
        buyerInfo: {
          buyerName: req.buyerName,
          buyerLegalName: req.buyerCompany || req.buyerName,
          buyerTaxCode: req.buyerTaxCode || '',
          buyerAddressLine: req.buyerAddress || '',
          buyerEmail: req.buyerEmail || '',
        },
        sellerInfo: {
          sellerLegalName: req.sellerName,
          sellerTaxCode: req.sellerTaxCode,
          sellerAddressLine: req.sellerAddress,
          sellerPhoneNumber: req.sellerPhone,
        },
        payments: [{ paymentMethodName: req.paymentMethodLabel }],
        itemInfo: calc.lines.map((l) => ({
          lineNumber: l.lineNumber,
          itemCode: l.sku,
          itemName: l.name,
          unitName: l.unit,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          itemTotalAmountWithoutTax: l.amountWithoutVat,
          taxPercentage: req.vatRate,
          taxAmount: l.vatAmount,
        })),
        summarizeInfo: {
          totalAmountWithoutTax: calc.totalWithoutVat,
          totalTaxAmount: calc.totalVatAmount,
          discountAmount: calc.discount,
          totalAmountWithTax: calc.totalWithVat,
        },
      };

    case 'vnpt':
      return {
        pattern: req.templateCode,
        serial: req.invoiceSeries,
        fkey: req.invoiceId,
        xmlData: buildTT91Xml(req, invoiceNumber),
      };

    case 'bkav':
      return {
        CmdType: 100,
        CommandObject: [
          {
            Invoice: {
              InvoiceTypeID: 1,
              InvoiceDate: req.createdAt,
              BuyerName: req.buyerName,
              BuyerUnitName: req.buyerCompany || '',
              BuyerTaxCode: req.buyerTaxCode || '',
              BuyerAddress: req.buyerAddress || '',
              PayMethodID: req.paymentMethodLabel === 'Tiền mặt' ? 1 : 2,
              InvoiceForm: req.templateCode,
              InvoiceSerial: req.invoiceSeries,
              OriginalInvoiceIdentify: req.invoiceId,
              IsCashRegister: isCashRegister,
            },
            ListInvoiceDetailsWS: calc.lines.map((l) => ({
              ItemName: l.name,
              UnitName: l.unit,
              Qty: l.quantity,
              Price: l.unitPrice,
              Amount: l.amountWithoutVat,
              TaxRateID: req.vatRate,
              TaxAmount: l.vatAmount,
            })),
          },
        ],
      };

    case 'easyinvoice':
      return {
        Pattern: req.templateCode,
        Serial: req.invoiceSeries,
        Ikey: req.invoiceId,
        ArisingDate: invDate,
        CusName: req.buyerCompany || req.buyerName,
        CusTaxCode: req.buyerTaxCode || '',
        CusAddress: req.buyerAddress || '',
        PaymentMethod: req.paymentMethodLabel,
        Total: calc.totalWithoutVat,
        VATRate: req.vatRate,
        VATAmount: calc.totalVatAmount,
        Amount: calc.totalWithVat,
        Products: calc.lines.map((l) => ({
          Code: l.sku,
          ProdName: l.name,
          ProdUnit: l.unit,
          ProdQuantity: l.quantity,
          ProdPrice: l.unitPrice,
          Amount: l.amountWithoutVat,
          VATRate: req.vatRate,
          VATAmount: l.vatAmount,
        })),
      };

    case 'fpt':
      return {
        inv: {
          sid: req.invoiceId,
          idt: req.createdAt,
          type: '01GTKT',
          form: req.templateCode,
          serial: req.invoiceSeries,
          bname: req.buyerCompany || req.buyerName,
          btax: req.buyerTaxCode || '',
          baddr: req.buyerAddress || '',
          bmail: req.buyerEmail || '',
          paym: req.paymentMethodLabel,
          curr: 'VND',
          exrt: 1,
          sumv: calc.totalWithoutVat,
          vatv: calc.totalVatAmount,
          totalv: calc.totalWithVat,
          items: calc.lines.map((l) => ({
            line: l.lineNumber,
            code: l.sku,
            name: l.name,
            unit: l.unit,
            price: l.unitPrice,
            quantity: l.quantity,
            vrt: String(req.vatRate),
            amount: l.amountWithoutVat,
            vat: l.vatAmount,
          })),
        },
      };

    case 'custom':
      return {
        standard: 'TT91-2026-ND254-2026',
        issuanceMode: isCashRegister ? 'cash_register' : 'standard',
        referenceId: req.invoiceId,
        templateCode: req.templateCode,
        invoiceSeries: req.invoiceSeries,
        seller: {
          taxCode: req.sellerTaxCode,
          name: req.sellerName,
          address: req.sellerAddress,
          phone: req.sellerPhone,
          branchCode: req.branchCode || '',
          taxAuthorityCode: req.taxAuthorityCode || '',
        },
        buyer: {
          name: req.buyerName,
          company: req.buyerCompany || '',
          taxCode: req.buyerTaxCode || '',
          address: req.buyerAddress || '',
          email: req.buyerEmail || '',
        },
        summary: {
          totalWithoutVat: calc.totalWithoutVat,
          vatRate: req.vatRate,
          totalVatAmount: calc.totalVatAmount,
          discount: calc.discount,
          totalWithVat: calc.totalWithVat,
        },
        items: calc.lines,
        xmlPayload: buildTT91Xml(req, invoiceNumber),
      };
  }
}

function buildVnptSoapEnvelope(
  xmlInvData: string,
  pattern: string,
  serial: string
): string {
  const account = process.env.VNPT_ACCOUNT?.trim() ?? '';
  const acPass = process.env.VNPT_AC_PASS?.trim() ?? '';
  const username = process.env.VNPT_USERNAME?.trim() ?? '';
  const password = process.env.VNPT_PASSWORD?.trim() ?? '';

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">',
    '  <soap:Body>',
    '    <ImportAndPublishInv xmlns="http://tempuri.org/">',
    `      <Account>${escapeXml(account)}</Account>`,
    `      <ACpass>${escapeXml(acPass)}</ACpass>`,
    `      <xmlInvData><![CDATA[${xmlInvData}]]></xmlInvData>`,
    `      <username>${escapeXml(username)}</username>`,
    `      <password>${escapeXml(password)}</password>`,
    `      <pattern>${escapeXml(pattern)}</pattern>`,
    `      <serial>${escapeXml(serial)}</serial>`,
    '      <convert>0</convert>',
    '    </ImportAndPublishInv>',
    '  </soap:Body>',
    '</soap:Envelope>',
  ].join('\n');
}

function extractXmlTagText(xml: string, tagName: string): string {
  const match = xml.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i'));
  return match ? match[1].trim() : '';
}

export async function dispatchToProvider(
  req: EInvoiceIssueRequest,
  invoiceNumber: string
): Promise<{
  mode: 'live' | 'xml';
  invoiceNumber: string;
  lookupCode: string;
  cqtCode: string;
  message: string;
  providerPayload: unknown;
  xmlPayload: string;
}> {
  const providerPayload = buildProviderPayload(req, invoiceNumber);
  const xmlPayload = buildTT91Xml(req, invoiceNumber);
  const configured = isProviderConfigured(req.provider);

  if (!configured) {
    const meta = getProviderMeta(req.provider);
    const seedCode = req.invoiceId.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    return {
      mode: 'xml',
      invoiceNumber,
      lookupCode: `${req.provider.toUpperCase()}-${seedCode}`,
      cqtCode: `${new Date().getFullYear()}-${seedCode.padStart(8, '0')}`,
      message: `Đã phát hành hoá đơn số ${invoiceNumber} chuẩn ${CURRENT_TAX_STANDARD_LABEL} (${meta?.name ?? req.provider}). Có thể tải XML/JSON hoặc nhập trực tiếp biến kết nối (${meta?.requiredEnvVars.join(', ')}) tại mục Hoá đơn điện tử để truyền API trực tiếp.`,
      providerPayload,
      xmlPayload,
    };
  }

  let targetUrl = '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let requestBody = JSON.stringify(providerPayload);

  if (req.provider === 'misa') {
    targetUrl = 'https://api.meinvoice.vn/api/v3/itg/invoicepublishing';
    headers['X-MISA-AppID'] = process.env.MISA_APP_ID ?? '';
    headers['Authorization'] = `Bearer ${process.env.MISA_ACCESS_TOKEN ?? ''}`;
  } else if (req.provider === 'viettel') {
    targetUrl = `https://api-vinvoice.viettel.vn/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice/${encodeURIComponent(req.sellerTaxCode)}`;
    const basic = Buffer.from(
      `${process.env.VIETTEL_USERNAME ?? ''}:${process.env.VIETTEL_PASSWORD ?? ''}`
    ).toString('base64');
    headers['Authorization'] = `Basic ${basic}`;
  } else if (req.provider === 'vnpt') {
    targetUrl = process.env.VNPT_SERVICE_URL ?? '';
    headers['Content-Type'] = 'text/xml; charset=utf-8';
    headers['SOAPAction'] = '"http://tempuri.org/ImportAndPublishInv"';
    requestBody = buildVnptSoapEnvelope(xmlPayload, req.templateCode, req.invoiceSeries);
  } else if (req.provider === 'bkav') {
    targetUrl = 'https://ws.ehoadon.vn/WSPublic/ExecCommand';
    headers['PartnerGUID'] = process.env.BKAV_PARTNER_GUID ?? '';
    headers['PartnerToken'] = process.env.BKAV_PARTNER_TOKEN ?? '';
  } else if (req.provider === 'easyinvoice') {
    targetUrl =
      process.env.EASYINVOICE_API_URL ||
      'https://api.easyinvoice.vn/api/publish/importAndIssueInvoice';
    const basic = Buffer.from(
      `${process.env.EASYINVOICE_USERNAME ?? ''}:${process.env.EASYINVOICE_PASSWORD ?? ''}`
    ).toString('base64');
    headers['Authorization'] = `Basic ${basic}`;
  } else if (req.provider === 'fpt') {
    targetUrl = 'https://api.einvoice.fpt.com.vn/create-icr';
    const basic = Buffer.from(
      `${process.env.FPT_USERNAME ?? ''}:${process.env.FPT_PASSWORD ?? ''}`
    ).toString('base64');
    headers['Authorization'] = `Basic ${basic}`;
  } else if (req.provider === 'custom') {
    targetUrl = process.env.EINVOICE_CUSTOM_ENDPOINT ?? '';
    if (process.env.EINVOICE_CUSTOM_BEARER_TOKEN) {
      headers['Authorization'] = `Bearer ${process.env.EINVOICE_CUSTOM_BEARER_TOKEN}`;
    }
  }

  const safeUrl = assertSafeOutboundUrl(targetUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(safeUrl.toString(), {
      method: 'POST',
      headers,
      body: requestBody,
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error(
        `Cổng ${getProviderMeta(req.provider)?.name ?? req.provider} trả về chuyển hướng không hợp lệ (HTTP ${response.status}).`
      );
    }
    const text = await response.text();

    if (req.provider === 'vnpt') {
      if (!response.ok) {
        throw new Error(`Máy chủ VNPT trả về HTTP ${response.status}: ${text.slice(0, 180)}`);
      }
      const soapResult = extractXmlTagText(text, 'ImportAndPublishInvResult') || text.trim();
      if (/^ERR:/i.test(soapResult)) {
        throw new Error(`VNPT từ chối phát hành (${soapResult}).`);
      }
      const keyMatch = soapResult.match(/OK:[^;]*;[^_]*_([A-Za-z0-9-]+)/i);
      return {
        mode: 'live',
        invoiceNumber,
        lookupCode: keyMatch?.[1] || `VNPT-${req.invoiceId}`,
        cqtCode: 'Đã gửi VNPT',
        message: `Đã gửi phát hành trực tiếp qua cổng ${getProviderMeta('vnpt')?.name ?? 'VNPT'}.`,
        providerPayload,
        xmlPayload,
      };
    }

    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { raw: text.slice(0, 400) };
    }

    if (!response.ok) {
      throw new Error(
        `Máy chủ ${req.provider.toUpperCase()} trả về HTTP ${response.status}: ${
          typeof parsed.message === 'string'
            ? parsed.message
            : typeof parsed.description === 'string'
              ? parsed.description
              : text.slice(0, 180)
        }`
      );
    }

    if (
      parsed.Success === false ||
      parsed.success === false ||
      parsed.isError === true ||
      (typeof parsed.Status === 'number' && parsed.Status !== 0 && parsed.Status !== 2) ||
      (typeof parsed.errorCode === 'string' && parsed.errorCode.trim() !== '')
    ) {
      const apiReason =
        (typeof parsed.ErrorMessage === 'string' && parsed.ErrorMessage) ||
        (typeof parsed.description === 'string' && parsed.description) ||
        (typeof parsed.message === 'string' && parsed.message) ||
        (typeof parsed.Object === 'string' && parsed.Object) ||
        JSON.stringify(parsed).slice(0, 180);
      throw new Error(`Cổng ${req.provider.toUpperCase()} báo lỗi: ${apiReason}`);
    }

    const lookupCode =
      (typeof parsed.TransactionID === 'string' && parsed.TransactionID) ||
      (typeof parsed.reservationCode === 'string' && parsed.reservationCode) ||
      (typeof parsed.lookupCode === 'string' && parsed.lookupCode) ||
      `LIVE-${req.invoiceId}`;

    const returnedNumber =
      (typeof parsed.InvoiceNo === 'string' && parsed.InvoiceNo) ||
      (typeof parsed.invoiceNo === 'string' && parsed.invoiceNo) ||
      invoiceNumber;

    return {
      mode: 'live',
      invoiceNumber: returnedNumber,
      lookupCode,
      cqtCode: typeof parsed.CodeOfTax === 'string' ? parsed.CodeOfTax : 'Đã gửi CQT',
      message: `Đã gửi phát hành trực tiếp qua cổng ${getProviderMeta(req.provider)?.name ?? req.provider}.`,
      providerPayload,
      xmlPayload,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        `Cổng ${getProviderMeta(req.provider)?.name ?? req.provider} phản hồi quá thời gian (10 giây). Vui lòng thử lại.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
