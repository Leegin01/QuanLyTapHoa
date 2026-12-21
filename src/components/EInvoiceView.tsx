import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  EInvoiceConfig,
  EInvoiceEnvFieldStatus,
  EInvoiceProviderId,
  EInvoiceProviderInfo,
  EInvoiceResult,
  Invoice,
  StoreSettings,
} from '../types/store';
import {
  downloadCsv,
  formatCsvCodeCell,
  formatDateOnly,
  formatDateTime,
  formatTimeOnly,
  formatVND,
  getPaymentMethodLabel,
} from '../utils/format';

interface EInvoiceViewProps {
  config: EInvoiceConfig;
  settings: StoreSettings;
  invoices: Invoice[];
  onUpdateConfig: (config: EInvoiceConfig) => void;
  onIssueEInvoice: (
    invoice: Invoice,
    providerOverride?: EInvoiceProviderId
  ) => Promise<{ ok: true; result: EInvoiceResult } | { ok: false; message: string }>;
}

const TAX_STANDARD_LABEL = 'Thông tư 91/2026/TT-BTC · NĐ 254/2026/NĐ-CP';

function makeFallbackField(
  key: string,
  label: string,
  type: 'text' | 'password' | 'url',
  required: boolean,
  placeholder: string,
  help?: string
): EInvoiceEnvFieldStatus {
  return {
    key,
    label,
    type,
    required,
    isSecret: type === 'password',
    placeholder,
    help,
    configured: false,
    source: 'none',
    value: '',
    maskedPreview: '',
  };
}

const FALLBACK_PROVIDERS: EInvoiceProviderInfo[] = [
  {
    id: 'misa',
    name: 'MISA meInvoice',
    vendor: 'Công ty Cổ phần MISA',
    protocol: 'REST JSON API v3',
    standard: TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://api.meinvoice.vn/api/v3/itg/invoicepublishing',
    requiredEnvVars: ['MISA_APP_ID', 'MISA_ACCESS_TOKEN'],
    optionalEnvVars: [],
    envStatus: [
      makeFallbackField('MISA_APP_ID', 'AppID kết nối (MISA_APP_ID)', 'text', true, 'VD: 8f2d1c40-xxxx-xxxx-xxxx'),
      makeFallbackField('MISA_ACCESS_TOKEN', 'Access Token bảo mật (MISA_ACCESS_TOKEN)', 'password', true, 'Dán Access Token từ meInvoice.vn'),
    ],
    notes: 'Hỗ trợ ký số HSM / USB Token và hoá đơn khởi tạo từ máy tính tiền qua cổng MISA meInvoice.',
    serverConfigured: false,
  },
  {
    id: 'viettel',
    name: 'Viettel S-Invoice',
    vendor: 'Tập đoàn Viettel',
    protocol: 'REST JSON API v2',
    standard: TAX_STANDARD_LABEL,
    defaultEndpoint:
      'https://api-vinvoice.viettel.vn/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice',
    requiredEnvVars: ['VIETTEL_USERNAME', 'VIETTEL_PASSWORD'],
    optionalEnvVars: [],
    envStatus: [
      makeFallbackField('VIETTEL_USERNAME', 'Tài khoản API (VIETTEL_USERNAME)', 'text', true, 'VD: 0312345678'),
      makeFallbackField('VIETTEL_PASSWORD', 'Mật khẩu API (VIETTEL_PASSWORD)', 'password', true, 'Mật khẩu người dùng API S-Invoice'),
    ],
    notes: 'Kết nối trực tiếp S-Invoice, hỗ trợ tạo và phát hành hoá đơn khởi tạo từ máy tính tiền.',
    serverConfigured: false,
  },
  {
    id: 'vnpt',
    name: 'VNPT E-Invoice',
    vendor: 'Tập đoàn VNPT',
    protocol: 'SOAP / XML ImportAndPublish',
    standard: TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://<donvi>.vnpt-invoice.com.vn/PublishService.asmx',
    requiredEnvVars: [
      'VNPT_SERVICE_URL',
      'VNPT_ACCOUNT',
      'VNPT_AC_PASS',
      'VNPT_USERNAME',
      'VNPT_PASSWORD',
    ],
    optionalEnvVars: [],
    envStatus: [
      makeFallbackField('VNPT_SERVICE_URL', 'URL PublishService (VNPT_SERVICE_URL)', 'url', true, 'https://<donvi>.vnpt-invoice.com.vn/PublishService.asmx'),
      makeFallbackField('VNPT_ACCOUNT', 'Account tích hợp (VNPT_ACCOUNT)', 'text', true, 'Tài khoản Account do VNPT cấp'),
      makeFallbackField('VNPT_AC_PASS', 'Mật khẩu Account (VNPT_AC_PASS)', 'password', true, 'Mật khẩu ACpass'),
      makeFallbackField('VNPT_USERNAME', 'Username phát hành (VNPT_USERNAME)', 'text', true, 'Tài khoản ServiceRole phát hành'),
      makeFallbackField('VNPT_PASSWORD', 'Password phát hành (VNPT_PASSWORD)', 'password', true, 'Mật khẩu ServiceRole'),
    ],
    notes: 'Chuẩn hoá dữ liệu XML theo định dạng PublishService của VNPT và thông tư mới.',
    serverConfigured: false,
  },
  {
    id: 'bkav',
    name: 'BKAV eHoadon',
    vendor: 'Tập đoàn Công nghệ BKAV',
    protocol: 'Partner REST / ExecCommand',
    standard: TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://ws.ehoadon.vn/WSPublic/ExecCommand',
    requiredEnvVars: ['BKAV_PARTNER_GUID', 'BKAV_PARTNER_TOKEN'],
    optionalEnvVars: [],
    envStatus: [
      makeFallbackField('BKAV_PARTNER_GUID', 'Partner GUID (BKAV_PARTNER_GUID)', 'text', true, 'Mã PartnerGUID do BKAV cấp'),
      makeFallbackField('BKAV_PARTNER_TOKEN', 'Partner Token (BKAV_PARTNER_TOKEN)', 'password', true, 'Mã PartnerToken bảo mật'),
    ],
    notes: 'Tương thích lệnh CmdType 100 (tạo mới & phát hành hoá đơn điện tử máy tính tiền / có mã).',
    serverConfigured: false,
  },
  {
    id: 'easyinvoice',
    name: 'EasyInvoice',
    vendor: 'Softdreams',
    protocol: 'REST JSON / XML',
    standard: TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://api.easyinvoice.vn/api/publish/importAndIssueInvoice',
    requiredEnvVars: ['EASYINVOICE_USERNAME', 'EASYINVOICE_PASSWORD'],
    optionalEnvVars: ['EASYINVOICE_API_URL'],
    envStatus: [
      makeFallbackField('EASYINVOICE_USERNAME', 'Username API (EASYINVOICE_USERNAME)', 'text', true, 'Tài khoản tích hợp EasyInvoice'),
      makeFallbackField('EASYINVOICE_PASSWORD', 'Password API (EASYINVOICE_PASSWORD)', 'password', true, 'Mật khẩu tích hợp EasyInvoice'),
      makeFallbackField(
        'EASYINVOICE_API_URL',
        'URL cổng riêng (EASYINVOICE_API_URL · tuỳ chọn)',
        'url',
        false,
        'https://api.easyinvoice.vn/api/publish/importAndIssueInvoice',
        'Để trống nếu dùng cổng mặc định của Softdreams.'
      ),
    ],
    notes: 'Phù hợp hộ kinh doanh và cửa hàng bán lẻ phát hành hoá đơn khởi tạo từ máy tính tiền.',
    serverConfigured: false,
  },
  {
    id: 'fpt',
    name: 'FPT.eInvoice',
    vendor: 'FPT Information System',
    protocol: 'REST JSON API',
    standard: TAX_STANDARD_LABEL,
    defaultEndpoint: 'https://api.einvoice.fpt.com.vn/create-icr',
    requiredEnvVars: ['FPT_USERNAME', 'FPT_PASSWORD'],
    optionalEnvVars: [],
    envStatus: [
      makeFallbackField('FPT_USERNAME', 'Username API (FPT_USERNAME)', 'text', true, 'Tài khoản tích hợp FPT.eInvoice'),
      makeFallbackField('FPT_PASSWORD', 'Password API (FPT_PASSWORD)', 'password', true, 'Mật khẩu tích hợp FPT.eInvoice'),
    ],
    notes: 'Kết nối qua API create-icr chuẩn Thông tư 91/2026/TT-BTC của FPT.',
    serverConfigured: false,
  },
  {
    id: 'custom',
    name: 'Webhook / Cổng khác',
    vendor: 'Tuỳ chỉnh (KiotViet, Sapo, MobiFone, CyberBill...)',
    protocol: 'Universal JSON + XML TT91/2026',
    standard: TAX_STANDARD_LABEL,
    defaultEndpoint: 'Cấu hình qua EINVOICE_CUSTOM_ENDPOINT',
    requiredEnvVars: ['EINVOICE_CUSTOM_ENDPOINT'],
    optionalEnvVars: ['EINVOICE_CUSTOM_BEARER_TOKEN'],
    envStatus: [
      makeFallbackField('EINVOICE_CUSTOM_ENDPOINT', 'URL Webhook / API HTTPS (EINVOICE_CUSTOM_ENDPOINT)', 'url', true, 'https://api.nha-cung-cap.vn/einvoice/issue'),
      makeFallbackField('EINVOICE_CUSTOM_BEARER_TOKEN', 'Bearer Token xác thực (EINVOICE_CUSTOM_BEARER_TOKEN · tuỳ chọn)', 'password', false, 'Token xác thực nếu cổng yêu cầu'),
    ],
    notes: 'Gửi gói dữ liệu JSON và XML chuẩn Thông tư 91/2026/TT-BTC tới bất kỳ cổng trung gian nào.',
    serverConfigured: false,
  },
];

const VENDOR_GUIDES: Record<EInvoiceProviderId, string[]> = {
  misa: [
    'Đăng nhập meInvoice.vn → Kết nối phần mềm khác → lấy AppID (MISA_APP_ID) và Access Token (MISA_ACCESS_TOKEN), rồi nhập trực tiếp vào ô bên dưới.',
    'Khai báo đúng Mẫu số (VD: 1/001) và Ký hiệu khớp với tờ khai đã duyệt trên MISA theo Thông tư 91/2026/TT-BTC.',
  ],
  viettel: [
    'Đăng nhập vinvoice.viettel.vn → Quản lý người dùng API → lấy Tài khoản (VIETTEL_USERNAME) và Mật khẩu (VIETTEL_PASSWORD) nhập trực tiếp vào hệ thống.',
    'Nhập đúng Mã số thuế của hộ kinh doanh/công ty ở ô bên trái để tạo đường dẫn xuất hoá đơn Viettel.',
  ],
  vnpt: [
    'Lấy đường dẫn PublishService.asmx của tỉnh/đơn vị (VNPT_SERVICE_URL) kèm Account/ACpass và User/Pass tích hợp nhập trực tiếp vào biểu mẫu bên dưới.',
    'Phần mềm tự đóng gói SOAP XML chuẩn ImportAndPublishInv theo Thông tư 91/2026 để ký và phát hành sang VNPT.',
  ],
  bkav: [
    'Mở quản trị BKAV eHoadon → Tích hợp API → lấy PartnerGUID và PartnerToken, sau đó điền trực tiếp vào 2 ô bên dưới và bấm Lưu.',
    'Hệ thống tự gửi lệnh CmdType 100 tạo mới và phát hành hoá đơn điện tử khởi tạo từ máy tính tiền.',
  ],
  easyinvoice: [
    'Mở cổng quản trị EasyInvoice → Tài khoản tích hợp API → lấy EASYINVOICE_USERNAME và EASYINVOICE_PASSWORD nhập trực tiếp bên dưới.',
    'Nếu dùng tên miền riêng do Softdreams cấp, điền thêm URL vào ô EASYINVOICE_API_URL.',
  ],
  fpt: [
    'Mở cổng FPT.eInvoice → Cấu hình tích hợp API → lấy FPT_USERNAME và FPT_PASSWORD nhập vào khung cấu hình kết nối.',
    'Mẫu số & Ký hiệu điền theo dải số phát hành máy tính tiền đã đăng ký với Cơ quan Thuế.',
  ],
  custom: [
    'Nhập URL HTTPS nhận Webhook của cổng trung gian vào ô EINVOICE_CUSTOM_ENDPOINT.',
    'Nếu cổng yêu cầu xác thực Bearer Token, nhập thêm vào ô EINVOICE_CUSTOM_BEARER_TOKEN.',
  ],
};

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function isValidTaxCode(code: string): boolean {
  return /^\d{10}(-\d{3})?$/.test(code.trim());
}

function buildInitialEnvDraft(fields: EInvoiceEnvFieldStatus[]): Record<string, string> {
  const draft: Record<string, string> = {};
  for (const field of fields) {
    draft[field.key] = field.isSecret ? '' : field.value || '';
  }
  return draft;
}

export function EInvoiceView({
  config,
  settings,
  invoices,
  onUpdateConfig,
  onIssueEInvoice,
}: EInvoiceViewProps) {
  const yearShort = String(new Date().getFullYear()).slice(-2);
  const suggestedCashRegisterSeries = `1C${yearShort}MTT`;
  const suggestedStandardSeries = `1C${yearShort}TMT`;

  const [standardLabel, setStandardLabel] = useState(TAX_STANDARD_LABEL);
  const [providers, setProviders] = useState<EInvoiceProviderInfo[]>(FALLBACK_PROVIDERS);
  const [serverReachable, setServerReachable] = useState(true);
  const [refreshingProviders, setRefreshingProviders] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  const [form, setForm] = useState<EInvoiceConfig>(config);
  const [saveNotice, setSaveNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const [envDraft, setEnvDraft] = useState<Record<string, string>>({});
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>({});
  const [savingEnv, setSavingEnv] = useState(false);
  const [clearingEnv, setClearingEnv] = useState(false);
  const [envNotice, setEnvNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [batchIssuing, setBatchIssuing] = useState(false);
  const [issueFeedback, setIssueFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [queueSearch, setQueueSearch] = useState('');
  const deferredQueueSearch = useDeferredValue(queueSearch);
  const [queueFilter, setQueueFilter] = useState<'all' | 'pending' | 'issued'>('all');

  const [inspectData, setInspectData] = useState<{
    title: string;
    filenamePrefix: string;
    provider: EInvoiceProviderId;
    xmlPayload: string;
    providerPayload: unknown;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    setForm(config);
  }, [config]);

  const fetchProvidersStatus = useCallback(async () => {
    setRefreshingProviders(true);
    try {
      const res = await fetch('/api/einvoice/providers');
      if (!res.ok) throw new Error('HTTP error');
      const data = (await res.json()) as {
        standard?: string;
        providers?: EInvoiceProviderInfo[];
      };
      if (data.standard) {
        setStandardLabel(data.standard);
      }
      if (Array.isArray(data.providers) && data.providers.length > 0) {
        setProviders(data.providers);
        setServerReachable(true);
      }
    } catch {
      setServerReachable(false);
    } finally {
      setRefreshingProviders(false);
    }
  }, []);

  useEffect(() => {
    void fetchProvidersStatus();
  }, [fetchProvidersStatus]);

  const activeProviderMeta = useMemo(() => {
    const found = providers.find((p) => p.id === form.provider);
    if (found) return found;
    return FALLBACK_PROVIDERS.find((p) => p.id === form.provider) ?? FALLBACK_PROVIDERS[0];
  }, [providers, form.provider]);

  const activeEnvFields = useMemo<EInvoiceEnvFieldStatus[]>(() => {
    if (activeProviderMeta.envStatus && activeProviderMeta.envStatus.length > 0) {
      return activeProviderMeta.envStatus;
    }
    const fallback = FALLBACK_PROVIDERS.find((p) => p.id === activeProviderMeta.id);
    if (fallback?.envStatus) return fallback.envStatus;
    return activeProviderMeta.requiredEnvVars.map((key) =>
      makeFallbackField(key, key, key.includes('TOKEN') || key.includes('PASS') ? 'password' : 'text', true, '')
    );
  }, [activeProviderMeta]);

  useEffect(() => {
    setEnvDraft(buildInitialEnvDraft(activeEnvFields));
    setVisibleSecrets({});
  }, [activeProviderMeta.id, activeEnvFields]);

  const hasSavedUiCredentials = useMemo(
    () => activeEnvFields.some((f) => f.source === 'ui'),
    [activeEnvFields]
  );

  const completedInvoices = useMemo(
    () => invoices.filter((inv) => inv.status !== 'voided'),
    [invoices]
  );

  const pendingInvoices = useMemo(
    () => completedInvoices.filter((inv) => !inv.eInvoice),
    [completedInvoices]
  );

  const filteredQueue = useMemo(() => {
    const q = deferredQueueSearch.trim().toLowerCase();
    return completedInvoices.filter((inv) => {
      if (queueFilter === 'pending' && inv.eInvoice) return false;
      if (queueFilter === 'issued' && !inv.eInvoice) return false;
      if (!q) return true;
      return (
        inv.id.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        (inv.buyerCompany ?? '').toLowerCase().includes(q) ||
        (inv.buyerTaxCode ?? '').toLowerCase().includes(q) ||
        (inv.eInvoice?.invoiceNumber ?? '').toLowerCase().includes(q) ||
        (inv.eInvoice?.lookupCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [completedInvoices, deferredQueueSearch, queueFilter]);

  const handleSelectProvider = (providerId: EInvoiceProviderId) => {
    const next = { ...form, provider: providerId };
    setForm(next);
    onUpdateConfig(next);
    setTestResult(null);
    setEnvNotice(null);
    setSaveNotice({
      ok: true,
      text: `Đã chuyển sang ${providers.find((p) => p.id === providerId)?.name ?? providerId}.`,
    });
  };

  const applyModePreset = (mode: 'cash_register' | 'standard') => {
    const nextSeries =
      mode === 'cash_register' ? suggestedCashRegisterSeries : suggestedStandardSeries;
    setForm((prev) => ({
      ...prev,
      issuanceMode: mode,
      templateCode: '1/001',
      invoiceSeries: nextSeries,
    }));
    setSaveNotice(null);
  };

  const sanitizeAndValidateForm = (): EInvoiceConfig | null => {
    const taxCode = form.sellerTaxCode.trim();
    if (!isValidTaxCode(taxCode)) {
      setSaveNotice({
        ok: false,
        text: 'Mã số thuế phải gồm 10 hoặc 13 chữ số (VD: 0312345678 hoặc 0312345678-001).',
      });
      return null;
    }

    const templateCode = form.templateCode.trim() || '1/001';
    const defaultSeries =
      form.issuanceMode === 'cash_register'
        ? suggestedCashRegisterSeries
        : suggestedStandardSeries;
    const invoiceSeries = form.invoiceSeries.trim().toUpperCase() || defaultSeries;
    const startingNumber = Math.max(1, Math.floor(Number(form.startingNumber) || 1));

    const cleanConfig: EInvoiceConfig = {
      ...form,
      sellerTaxCode: taxCode,
      templateCode,
      invoiceSeries,
      startingNumber,
      branchCode: form.branchCode?.trim() || '',
      taxAuthorityCode: form.taxAuthorityCode?.trim() || '',
    };
    return cleanConfig;
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeAndValidateForm();
    if (!clean) return;
    setForm(clean);
    onUpdateConfig(clean);
    setSaveNotice({ ok: true, text: 'Đã lưu toàn bộ cấu hình hoá đơn điện tử.' });
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEnv(true);
    setEnvNotice(null);
    try {
      const res = await fetch('/api/einvoice/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: form.provider,
          credentials: envDraft,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        serverConfigured?: boolean;
        envStatus?: EInvoiceEnvFieldStatus[];
      };
      if (!res.ok || !data.ok) {
        setEnvNotice({
          ok: false,
          text: data.message || 'Không thể lưu biến kết nối vào máy chủ.',
        });
        return;
      }

      if (Array.isArray(data.envStatus)) {
        setProviders((prev) =>
          prev.map((p) =>
            p.id === form.provider
              ? {
                  ...p,
                  serverConfigured: Boolean(data.serverConfigured),
                  envStatus: data.envStatus,
                }
              : p
          )
        );
        setEnvDraft(buildInitialEnvDraft(data.envStatus));
      } else {
        await fetchProvidersStatus();
      }

      setServerReachable(true);
      setTestResult(null);
      setEnvNotice({
        ok: true,
        text: data.message || 'Đã lưu biến kết nối hoá đơn điện tử vào hệ thống.',
      });
    } catch {
      setServerReachable(false);
      setEnvNotice({
        ok: false,
        text: 'Không thể kết nối máy chủ nội bộ (/api/einvoice/credentials) để lưu biến môi trường.',
      });
    } finally {
      setSavingEnv(false);
    }
  };

  const handleClearCredentials = async () => {
    setClearingEnv(true);
    setEnvNotice(null);
    try {
      const res = await fetch(`/api/einvoice/credentials/${encodeURIComponent(form.provider)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        serverConfigured?: boolean;
        envStatus?: EInvoiceEnvFieldStatus[];
      };
      if (!res.ok || !data.ok) {
        setEnvNotice({
          ok: false,
          text: data.message || 'Không thể xoá biến kết nối đã lưu.',
        });
        return;
      }
      if (Array.isArray(data.envStatus)) {
        setProviders((prev) =>
          prev.map((p) =>
            p.id === form.provider
              ? {
                  ...p,
                  serverConfigured: Boolean(data.serverConfigured),
                  envStatus: data.envStatus,
                }
              : p
          )
        );
        setEnvDraft(buildInitialEnvDraft(data.envStatus));
      } else {
        await fetchProvidersStatus();
      }
      setTestResult(null);
      setEnvNotice({
        ok: true,
        text: data.message || 'Đã xoá biến kết nối đã lưu trong hệ thống.',
      });
    } catch {
      setEnvNotice({
        ok: false,
        text: 'Không thể liên hệ máy chủ nội bộ để xoá biến kết nối.',
      });
    } finally {
      setClearingEnv(false);
    }
  };

  const handleTestConnection = async () => {
    const clean = sanitizeAndValidateForm();
    if (!clean) return;
    onUpdateConfig(clean);

    setTesting(true);
    setTestResult(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch('/api/einvoice/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          provider: clean.provider,
          sellerTaxCode: clean.sellerTaxCode,
          verifyNetwork: true,
        }),
      });
      let data: { ok?: boolean; message?: string } = {};
      try {
        data = (await res.json()) as typeof data;
      } catch {
        setTestResult({
          ok: false,
          message: 'Máy chủ phản hồi không hợp lệ khi kiểm tra kết nối.',
        });
        return;
      }
      setTestResult({
        ok: Boolean(data.ok),
        message: data.message || 'Không thể kiểm tra kết nối.',
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Quá thời gian kiểm tra kết nối (12 giây).'
            : 'Không thể liên hệ cổng máy chủ nội bộ (/api/einvoice).',
      });
    } finally {
      window.clearTimeout(timeoutId);
      setTesting(false);
    }
  };

  const handlePreviewXml = async () => {
    const clean = sanitizeAndValidateForm();
    if (!clean) return;
    onUpdateConfig(clean);

    setPreviewLoading(true);
    setTestResult(null);
    const sampleInv = completedInvoices[0];
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch('/api/einvoice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          provider: clean.provider,
          issuanceMode: clean.issuanceMode,
          invoiceId: sampleInv?.id ?? 'MAU-0001',
          invoiceNumber: String(clean.startingNumber).padStart(7, '0'),
          createdAt: sampleInv?.createdAt ?? new Date().toISOString(),
          sellerTaxCode: clean.sellerTaxCode,
          sellerName: settings.storeName,
          sellerAddress: settings.address,
          sellerPhone: settings.phone,
          branchCode: clean.branchCode ?? '',
          taxAuthorityCode: clean.taxAuthorityCode ?? '',
          templateCode: clean.templateCode,
          invoiceSeries: clean.invoiceSeries,
          vatRate: clean.vatRate,
          priceIncludesVat: clean.priceIncludesVat,
          startingNumber: clean.startingNumber,
          paymentMethodLabel: sampleInv
            ? getPaymentMethodLabel(sampleInv.paymentMethod)
            : 'Tiền mặt',
          buyerName: sampleInv?.customerName ?? 'Khách lẻ',
          buyerCompany: sampleInv?.buyerCompany ?? '',
          buyerTaxCode: sampleInv?.buyerTaxCode ?? '',
          buyerAddress: sampleInv?.buyerAddress ?? '',
          buyerEmail: sampleInv?.buyerEmail ?? '',
          discount: sampleInv?.discount ?? 0,
          items: sampleInv?.items.length
            ? sampleInv.items.map((i) => ({
                sku: i.sku,
                name: i.name,
                unit: i.unit,
                quantity: i.quantity,
                sellPrice: i.sellPrice,
              }))
            : [
                {
                  sku: '893458801201',
                  name: 'Coca-Cola lon 320ml',
                  unit: 'Lon',
                  quantity: 2,
                  sellPrice: 10000,
                },
              ],
        }),
      });
      let data: {
        ok?: boolean;
        message?: string;
        invoiceNumber?: string;
        xmlPayload?: string;
        providerPayload?: unknown;
      } = {};
      try {
        data = (await res.json()) as typeof data;
      } catch {
        setTestResult({
          ok: false,
          message: 'Máy chủ phản hồi dữ liệu XML không hợp lệ.',
        });
        return;
      }
      if (!res.ok || !data.ok) {
        setTestResult({
          ok: false,
          message: data.message || 'Không thể tạo bản xem trước XML.',
        });
        return;
      }
      setInspectData({
        title: `Xem trước mẫu HĐĐT số ${data.invoiceNumber ?? ''} (${activeProviderMeta.name})`,
        filenamePrefix: `MAU-${clean.invoiceSeries}-${data.invoiceNumber ?? '0000001'}`,
        provider: clean.provider,
        xmlPayload: data.xmlPayload ?? '',
        providerPayload: data.providerPayload ?? {},
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Quá thời gian tạo bản xem trước XML (12 giây).'
            : 'Không thể kết nối máy chủ để tạo bản xem trước.',
      });
    } finally {
      window.clearTimeout(timeoutId);
      setPreviewLoading(false);
    }
  };

  const handleIssue = async (invoice: Invoice) => {
    const clean = sanitizeAndValidateForm();
    if (!clean) return;
    onUpdateConfig(clean);

    setIssuingId(invoice.id);
    setIssueFeedback(null);
    const res = await onIssueEInvoice(invoice, clean.provider);
    setIssuingId(null);
    if (res.ok) {
      setIssueFeedback({
        ok: true,
        message: `${invoice.id}: ${res.result.message}`,
      });
    } else {
      setIssueFeedback({
        ok: false,
        message: `${invoice.id}: ${res.message}`,
      });
    }
  };

  const handleBatchIssuePending = async () => {
    const clean = sanitizeAndValidateForm();
    if (!clean || pendingInvoices.length === 0) return;
    onUpdateConfig(clean);

    setBatchIssuing(true);
    setIssueFeedback(null);
    let successCount = 0;
    let failCount = 0;
    for (const inv of pendingInvoices) {
      const res = await onIssueEInvoice(inv, clean.provider);
      if (res.ok) successCount += 1;
      else failCount += 1;
    }
    setBatchIssuing(false);
    setIssueFeedback({
      ok: failCount === 0,
      message:
        failCount === 0
          ? `Đã phát hành thành công ${successCount} hoá đơn điện tử.`
          : `Phát hành xong ${successCount} đơn, thất bại ${failCount} đơn.`,
    });
  };

  const handleExportEInvoicesCsv = () => {
    if (filteredQueue.length === 0) return;
    const headers = [
      'STT',
      'Mã hoá đơn',
      'Ngày',
      'Giờ',
      'Khách hàng / Đơn vị',
      'MST',
      'Hình thức TT',
      'Tổng tiền (đ)',
      'Trạng thái HĐĐT',
      'Nhà cung cấp',
      'Mẫu số',
      'Ký hiệu',
      'Số HĐĐT',
      'Mã tra cứu',
      'Mã CQT',
    ];
    const rows = filteredQueue.map((inv, idx) => {
      const eInv = inv.eInvoice;
      return [
        idx + 1,
        inv.id,
        formatDateOnly(inv.createdAt),
        formatTimeOnly(inv.createdAt),
        inv.buyerCompany || inv.customerName,
        formatCsvCodeCell(inv.buyerTaxCode),
        getPaymentMethodLabel(inv.paymentMethod),
        inv.totalAmount,
        eInv ? 'Đã phát hành' : 'Chưa phát hành',
        eInv ? eInv.provider.toUpperCase() : '',
        eInv?.templateCode || '',
        eInv?.invoiceSeries || '',
        eInv ? formatCsvCodeCell(eInv.invoiceNumber) : '',
        eInv?.lookupCode || '',
        eInv?.cqtCode || '',
      ];
    });
    const totalAmount = filteredQueue.reduce((s, inv) => s + inv.totalAmount, 0);
    const issuedCount = filteredQueue.filter((inv) => Boolean(inv.eInvoice)).length;
    const pendingCount = filteredQueue.length - issuedCount;
    downloadCsv(`bang-ke-hddt-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, {
      summaryRows: [
        [
          '',
          'TỔNG CỘNG',
          `${filteredQueue.length} đơn`,
          '',
          '',
          '',
          '',
          totalAmount,
          `Đã phát hành: ${issuedCount} · Chờ xuất: ${pendingCount}`,
          '',
          '',
          '',
          '',
          '',
          '',
        ],
      ],
    });
  };

  const allProviderEnvKeys = useMemo(() => {
    const optional = activeProviderMeta.optionalEnvVars ?? [];
    return [...activeProviderMeta.requiredEnvVars, ...optional];
  }, [activeProviderMeta]);

  return (
    <div className="space-y-6">
      {/* Provider Directory */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              1. Chọn nhà cung cấp phần mềm xuất hoá đơn điện tử ({standardLabel})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Bấm chọn nhà cung cấp để thiết lập Mẫu số, Ký hiệu và nhập trực tiếp biến môi trường kết nối API
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono-tabular">
            {providers.filter((p) => p.serverConfigured).length}/{providers.length} cổng truyền API
            trực tiếp · {providers.length}/{providers.length} cổng xuất XML chuẩn TT91/2026
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {providers.map((provider) => {
            const selected = form.provider === provider.id;
            return (
              <button
                key={provider.id}
                type="button"
                onClick={() => handleSelectProvider(provider.id)}
                className={`text-left bg-white border rounded-lg p-4 transition-colors flex flex-col justify-between gap-2.5 ${
                  selected
                    ? 'border-teal-700 ring-1 ring-teal-700 bg-teal-50/20'
                    : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{provider.name}</span>
                    {selected && <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{provider.vendor}</p>
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <p className="text-xs text-slate-500 font-mono-tabular truncate">
                    {provider.protocol}
                  </p>
                  <p
                    className={`text-xs font-medium ${
                      provider.serverConfigured ? 'text-emerald-700' : 'text-teal-700'
                    }`}
                  >
                    {provider.serverConfigured
                      ? 'Đã kết nối API trực tiếp'
                      : 'Sẵn sàng xuất XML/JSON TT91/2026'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Config + In-App Environment Variables */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveConfig}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="border-b border-slate-200 pb-3 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                2. Cấu hình phát hành tại quầy · {activeProviderMeta.name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Chỉnh sửa thông số hộ kinh doanh / doanh nghiệp theo {standardLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handlePreviewXml()}
              disabled={previewLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 transition-colors whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              {previewLoading ? 'Đang tạo mẫu...' : 'Xem trước XML TT91/2026'}
            </button>
          </div>

          {/* Issuance Mode */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Hình thức hoá đơn điện tử ({standardLabel})
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => applyModePreset('cash_register')}
                className={`text-left p-3 rounded-md border transition-colors ${
                  form.issuanceMode !== 'standard'
                    ? 'border-teal-700 bg-teal-50/40 ring-1 ring-teal-700'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-semibold text-slate-900">
                  Khởi tạo từ máy tính tiền (MTT)
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Phù hợp tạp hoá / bán lẻ · Ký hiệu gợi ý{' '}
                  <span className="font-mono-tabular">{suggestedCashRegisterSeries}</span>
                </p>
              </button>
              <button
                type="button"
                onClick={() => applyModePreset('standard')}
                className={`text-left p-3 rounded-md border transition-colors ${
                  form.issuanceMode === 'standard'
                    ? 'border-teal-700 bg-teal-50/40 ring-1 ring-teal-700'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-semibold text-slate-900">
                  HĐĐT có mã CQT thông thường
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Xuất cho công ty / đại lý · Ký hiệu gợi ý{' '}
                  <span className="font-mono-tabular">{suggestedStandardSeries}</span>
                </p>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="einv-taxcode" className="block text-xs font-medium text-slate-700 mb-1">
                Mã số thuế người bán (10 hoặc 13 số)
              </label>
              <input
                id="einv-taxcode"
                type="text"
                value={form.sellerTaxCode}
                onChange={(e) => {
                  setForm({ ...form, sellerTaxCode: e.target.value });
                  setSaveNotice(null);
                }}
                placeholder="0312345678"
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label htmlFor="einv-vat" className="block text-xs font-medium text-slate-700 mb-1">
                Thuế suất GTGT mặc định
              </label>
              <select
                id="einv-vat"
                value={form.vatRate}
                onChange={(e) => {
                  setForm({ ...form, vatRate: Number(e.target.value) });
                  setSaveNotice(null);
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value={8}>8% (Giảm thuế GTGT)</option>
                <option value={10}>10% (Chuẩn GTGT)</option>
                <option value={5}>5%</option>
                <option value={0}>0%</option>
                <option value={-1}>Không chịu thuế (KCT)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="einv-template" className="block text-xs font-medium text-slate-700 mb-1">
                Mẫu số hoá đơn
              </label>
              <input
                id="einv-template"
                type="text"
                value={form.templateCode}
                onChange={(e) => {
                  setForm({ ...form, templateCode: e.target.value });
                  setSaveNotice(null);
                }}
                placeholder="1/001"
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label htmlFor="einv-series" className="block text-xs font-medium text-slate-700 mb-1">
                Ký hiệu hoá đơn
              </label>
              <input
                id="einv-series"
                type="text"
                value={form.invoiceSeries}
                onChange={(e) => {
                  setForm({ ...form, invoiceSeries: e.target.value.toUpperCase() });
                  setSaveNotice(null);
                }}
                placeholder={suggestedCashRegisterSeries}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label htmlFor="einv-startnum" className="block text-xs font-medium text-slate-700 mb-1">
                Số hoá đơn bắt đầu
              </label>
              <input
                id="einv-startnum"
                type="number"
                min={1}
                value={form.startingNumber}
                onChange={(e) => {
                  setForm({
                    ...form,
                    startingNumber: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                  });
                  setSaveNotice(null);
                }}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="einv-branch" className="block text-xs font-medium text-slate-700 mb-1">
                Mã cửa hàng / Quầy tính tiền (tuỳ chọn)
              </label>
              <input
                id="einv-branch"
                type="text"
                value={form.branchCode ?? ''}
                onChange={(e) => {
                  setForm({ ...form, branchCode: e.target.value });
                  setSaveNotice(null);
                }}
                placeholder="VD: CH-01 hoặc MTT-QUAY1"
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label htmlFor="einv-cqt" className="block text-xs font-medium text-slate-700 mb-1">
                Mã cơ quan thuế quản lý / Mã CQT (tuỳ chọn)
              </label>
              <input
                id="einv-cqt"
                type="text"
                value={form.taxAuthorityCode ?? ''}
                onChange={(e) => {
                  setForm({ ...form, taxAuthorityCode: e.target.value.toUpperCase() });
                  setSaveNotice(null);
                }}
                placeholder={`VD: M1-${yearShort}-12345`}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer p-2.5 bg-slate-50 border border-slate-200 rounded-md">
              <input
                type="checkbox"
                checked={form.priceIncludesVat}
                onChange={(e) => {
                  setForm({ ...form, priceIncludesVat: e.target.checked });
                  setSaveNotice(null);
                }}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0"
              />
              <span>
                <strong className="block text-slate-900">Giá bán lẻ đã bao gồm VAT</strong>
                <span className="text-slate-500">
                  Tắt mục này nếu muốn hệ thống cộng thêm % VAT vào tổng hoá đơn điện tử
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer p-2.5 bg-slate-50 border border-slate-200 rounded-md">
              <input
                type="checkbox"
                checked={form.autoIssueOnCheckout}
                onChange={(e) => {
                  setForm({ ...form, autoIssueOnCheckout: e.target.checked });
                  setSaveNotice(null);
                }}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0"
              />
              <span>
                <strong className="block text-slate-900">Tự động phát hành khi thanh toán</strong>
                <span className="text-slate-500">
                  Tự gửi tạo HĐĐT ngay sau khi bấm Hoàn tất đơn tại quầy bán hàng
                </span>
              </span>
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 flex-wrap">
            <span
              className={`text-xs font-medium ${
                saveNotice?.ok === false ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {saveNotice?.text ?? ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                Kiểm tra kết nối
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap"
              >
                Lưu cấu hình
              </button>
            </div>
          </div>

          {testResult && (
            <p
              className={`text-xs rounded-md px-3 py-2 border ${
                testResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {testResult.message}
            </p>
          )}
        </form>

        {/* Direct In-App Environment Variables & Connection Status */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3 gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Kết nối API &amp; Biến môi trường máy chủ
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`text-xs font-semibold whitespace-nowrap ${
                  activeProviderMeta.serverConfigured ? 'text-emerald-700' : 'text-teal-700'
                }`}
              >
                {activeProviderMeta.serverConfigured ? 'API Trực tiếp' : 'Chuẩn XML TT91/2026'}
              </span>
              <button
                type="button"
                onClick={() => void fetchProvidersStatus()}
                disabled={refreshingProviders}
                title="Kiểm tra lại biến kết nối API trên máy chủ"
                className="p-1 text-slate-500 hover:text-teal-700 border border-slate-200 rounded hover:bg-slate-50"
                aria-label="Làm mới trạng thái API"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingProviders ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div
            className={`rounded-md p-3 border text-xs space-y-1 ${
              activeProviderMeta.serverConfigured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <p className="font-semibold">
              {activeProviderMeta.serverConfigured
                ? `Đã sẵn sàng truyền trực tiếp tới ${activeProviderMeta.name}`
                : `Chế độ xuất XML/JSON chuẩn ${standardLabel} (${activeProviderMeta.name})`}
            </p>
            <p className="leading-relaxed">
              {activeProviderMeta.serverConfigured
                ? 'Máy chủ đã có đủ mã xác thực API. Khi bấm Phát hành HĐĐT, đơn sẽ được gửi thẳng sang cổng nhà cung cấp.'
                : 'Bạn có thể nhập trực tiếp các biến kết nối API ngay bên dưới để kích hoạt phát hành trực tiếp, hoặc xuất tệp XML/JSON chuẩn TT91/2026.'}
            </p>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">{activeProviderMeta.notes}</p>

          <div className="space-y-1.5 text-xs">
            <p className="text-slate-500">Điểm cuối kết nối ({activeProviderMeta.standard})</p>
            <p className="font-mono-tabular text-slate-800 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 break-all">
              {activeProviderMeta.defaultEndpoint}
            </p>
          </div>

          {/* Interactive Environment Variable Form */}
          <form
            onSubmit={handleSaveCredentials}
            className="space-y-3 text-xs border-t border-slate-200 pt-3"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-slate-800 font-semibold inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                <span>Nhập biến kết nối ({activeProviderMeta.name})</span>
              </p>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const envLines = allProviderEnvKeys.map((k) => `${k}=`).join('\n');
                    void navigator.clipboard?.writeText(envLines).then(() => {
                      setCopiedEnv(true);
                      window.setTimeout(() => setCopiedEnv(false), 2000);
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 whitespace-nowrap"
                >
                  {copiedEnv ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedEnv ? 'Đã sao chép' : 'Sao chép biến'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const envLines = [
                      `# Cau hinh ket noi ${activeProviderMeta.name} (${standardLabel})`,
                      ...allProviderEnvKeys.map((k) => `${k}=`),
                    ].join('\n');
                    downloadTextFile(
                      `einvoice-${activeProviderMeta.id}.env`,
                      envLines,
                      'text/plain;charset=utf-8'
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded hover:bg-slate-200 whitespace-nowrap"
                >
                  <Download className="w-3 h-3" />
                  Tải .env mẫu
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {activeEnvFields.map((field) => {
                const isVisible = Boolean(visibleSecrets[field.key]);
                const inputType =
                  field.isSecret && !isVisible
                    ? 'password'
                    : field.type === 'url'
                      ? 'url'
                      : 'text';
                const statusBadge =
                  field.source === 'ui'
                    ? { text: 'Đã lưu trên máy', cls: 'text-emerald-700' }
                    : field.source === 'env'
                      ? { text: 'Từ .env / Secrets', cls: 'text-teal-700' }
                      : field.required
                        ? { text: 'Chưa khai báo', cls: 'text-amber-700' }
                        : { text: 'Tuỳ chọn', cls: 'text-slate-500' };

                const placeholderText =
                  field.isSecret && field.configured && field.maskedPreview
                    ? `Đã lưu (${field.maskedPreview}) — để trống nếu giữ nguyên`
                    : field.placeholder;

                return (
                  <div
                    key={field.key}
                    className="bg-slate-50 border border-slate-200 rounded-md p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`env-${field.key}`}
                        className="text-[11px] font-semibold text-slate-800"
                      >
                        {field.label}
                      </label>
                      <span className={`text-[11px] font-semibold whitespace-nowrap ${statusBadge.cls}`}>
                        {statusBadge.text}
                      </span>
                    </div>

                    <div className="relative flex items-center">
                      <input
                        id={`env-${field.key}`}
                        type={inputType}
                        value={envDraft[field.key] ?? ''}
                        onChange={(e) => {
                          setEnvDraft((prev) => ({ ...prev, [field.key]: e.target.value }));
                          setEnvNotice(null);
                        }}
                        autoComplete="off"
                        placeholder={placeholderText}
                        className={`w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                          field.isSecret ? 'pr-8' : ''
                        }`}
                      />
                      {field.isSecret && (
                        <button
                          type="button"
                          onClick={() =>
                            setVisibleSecrets((prev) => ({
                              ...prev,
                              [field.key]: !prev[field.key],
                            }))
                          }
                          aria-label={isVisible ? 'Ẩn giá trị' : 'Hiện giá trị'}
                          className="absolute right-2 text-slate-400 hover:text-slate-700"
                        >
                          {isVisible ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {field.help && <p className="text-[11px] text-slate-500">{field.help}</p>}
                  </div>
                );
              })}
            </div>

            {envNotice && (
              <p
                className={`text-xs rounded-md px-2.5 py-2 border ${
                  envNotice.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {envNotice.text}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 flex-wrap">
              {hasSavedUiCredentials ? (
                <button
                  type="button"
                  disabled={clearingEnv || savingEnv}
                  onClick={() => void handleClearCredentials()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {clearingEnv ? 'Đang xoá...' : 'Xoá biến đã lưu'}
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">
                  Mật khẩu/Token được ẩn sau khi lưu
                </span>
              )}

              <button
                type="submit"
                disabled={savingEnv || clearingEnv}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {savingEnv ? 'Đang lưu...' : 'Lưu biến kết nối'}
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded p-2.5 space-y-1">
              <p className="text-[11px] font-semibold text-slate-800">
                Cách lấy mã kết nối {activeProviderMeta.name}:
              </p>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-600 leading-relaxed">
                {VENDOR_GUIDES[activeProviderMeta.id].map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Các biến môi trường lưu trực tiếp vào tệp cấu hình riêng trên máy chủ (không lưu
              trong trình duyệt và tự động loại khỏi tệp sao lưu mã nguồn).
            </p>
          </form>

          {!serverReachable && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              Không kết nối được tới API máy chủ nội bộ. Vui lòng kiểm tra máy chủ đang chạy cổng
              3000 để lưu biến kết nối và phát hành HĐĐT.
            </p>
          )}
        </div>
      </div>

      {/* Invoices E-Invoice Queue */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              3. Danh sách hoá đơn cần xuất / đã phát hành HĐĐT
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
              Chờ xuất: {pendingInvoices.length} đơn · Đã phát hành:{' '}
              {completedInvoices.length - pendingInvoices.length} đơn
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="Tìm mã HĐ, khách, MST..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'pending', label: 'Chưa xuất' },
                  { id: 'issued', label: 'Đã phát hành' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    queueFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportEInvoicesCsv}
              disabled={filteredQueue.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất CSV
            </button>

            {pendingInvoices.length > 0 && (
              <button
                type="button"
                disabled={batchIssuing}
                onClick={() => void handleBatchIssuePending()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Send className="w-3 h-3" />
                {batchIssuing
                  ? 'Đang phát hành...'
                  : `Phát hành tất cả (${pendingInvoices.length})`}
              </button>
            )}
          </div>
        </div>

        {issueFeedback && (
          <div
            className={`px-5 py-2.5 border-b text-xs font-medium ${
              issueFeedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {issueFeedback.message}
          </div>
        )}

        <div className="overflow-x-auto overflow-y-auto max-h-[48vh]">
          <table className="w-full min-w-[800px] text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_0_#e2e8f0]">
              <tr className="text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4">Mã HĐ</th>
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Khách hàng / MST</th>
                <th className="py-2.5 px-4 text-right">Tổng tiền</th>
                <th className="py-2.5 px-4">Trạng thái HĐĐT</th>
                <th className="py-2.5 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredQueue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500 text-sm">
                    Không có hoá đơn nào phù hợp bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredQueue.map((inv) => {
                  const eInv = inv.eInvoice;
                  const isIssuing = issuingId === inv.id;

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {inv.id}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(inv.createdAt)}
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-900">
                          {inv.buyerCompany || inv.customerName}
                        </p>
                        {inv.buyerTaxCode && (
                          <p className="text-xs font-mono-tabular text-slate-500">
                            MST: {inv.buyerTaxCode}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                        {formatVND(inv.totalAmount)}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {eInv ? (
                          <div>
                            <p className="font-medium text-emerald-700">
                              Đã phát hành · {eInv.provider.toUpperCase()} · Số {eInv.invoiceNumber}
                            </p>
                            <p className="font-mono-tabular text-slate-500 mt-0.5">
                              {eInv.invoiceSeries} · Tra cứu: {eInv.lookupCode}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-500">Chưa phát hành</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isIssuing || batchIssuing}
                            onClick={() => void handleIssue(inv)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded hover:bg-teal-800 disabled:opacity-50 transition-colors"
                          >
                            <Send className="w-3 h-3" />
                            {isIssuing
                              ? 'Đang gửi...'
                              : eInv
                                ? 'Gửi lại'
                                : 'Phát hành HĐĐT'}
                          </button>

                          {eInv && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadTextFile(
                                    `${inv.id}-TT91-2026.xml`,
                                    eInv.xmlPayload,
                                    'application/xml;charset=utf-8'
                                  )
                                }
                                title="Tải XML chuẩn Thông tư 91/2026/TT-BTC"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                                XML
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setInspectData({
                                    title: `Dữ liệu HĐĐT · ${inv.id} (${eInv.provider.toUpperCase()})`,
                                    filenamePrefix: `${inv.id}-${eInv.provider}`,
                                    provider: eInv.provider,
                                    xmlPayload: eInv.xmlPayload,
                                    providerPayload: eInv.providerPayload,
                                  })
                                }
                                title="Xem Payload API & XML"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                              >
                                <Code2 className="w-3.5 h-3.5" />
                                Dữ liệu
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payload / XML Inspector Modal */}
      {inspectData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-teal-700" />
                <h3 className="text-sm font-semibold text-slate-900">{inspectData.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectData(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    Gói JSON theo chuẩn API {inspectData.provider.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${inspectData.filenamePrefix}.json`,
                        JSON.stringify(inspectData.providerPayload, null, 2),
                        'application/json;charset=utf-8'
                      )
                    }
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Tải JSON
                  </button>
                </div>
                <pre className="text-xs font-mono-tabular bg-slate-900 text-slate-100 rounded-md p-3.5 overflow-x-auto max-h-60">
                  {JSON.stringify(inspectData.providerPayload, null, 2)}
                </pre>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    XML chuẩn {standardLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${inspectData.filenamePrefix}-TT91-2026.xml`,
                        inspectData.xmlPayload,
                        'application/xml;charset=utf-8'
                      )
                    }
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Tải XML
                  </button>
                </div>
                <pre className="text-xs font-mono-tabular bg-slate-900 text-slate-100 rounded-md p-3.5 overflow-x-auto max-h-60">
                  {inspectData.xmlPayload}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
