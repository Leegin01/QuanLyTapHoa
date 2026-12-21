import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type EInvoiceIssueRequest,
  type EInvoiceProviderId,
  CURRENT_TAX_STANDARD_LABEL,
  PROVIDERS,
  buildProviderPayload,
  buildTT91Xml,
  clearProviderCredentials,
  dispatchToProvider,
  getProviderEnvStatus,
  getProviderMeta,
  initEInvoiceEnvStore,
  isProviderConfigured,
  saveProviderCredentials,
  testProviderConnection,
} from './server/einvoice.ts';
import {
  DEFAULT_GITHUB_REPO,
  applyGitHubUpdate,
  checkGitHubUpdate,
  fetchGitHubReleaseExeResponse,
  getLatestWindowsExeRelease,
  pushSourceToGitHub,
} from './server/githubUpdate.ts';
import {
  clearBankWebhookSecret,
  getRecentBankPayments,
  hasBankWebhookSecret,
  initBankWebhookStore,
  parseBankWebhookPayload,
  publishBankPaymentEvents,
  registerPaymentSseClient,
  saveBankWebhookSecret,
  verifyWebhookAuth,
} from './server/bankPayment.ts';
import {
  clearSpeakerSecret,
  dispatchSpeakerWebhook,
  fetchVietnameseTtsAudio,
  getNetworkSummary,
  hasSpeakerSecret,
  initHardwareSecretStore,
  lookupBarcodeOnline,
  saveSpeakerSecret,
  scanLanPrinters,
  sendRawToLanPrinter,
  testLanPrinterConnection,
} from './server/hardware.ts';
import {
  checkPayOSPaymentStatus,
  clearPayOSCredentials,
  confirmPayOSWebhook,
  createPayOSPaymentQr,
  getPayOSStatus,
  hasPayOSChecksumKey,
  initPayOSStore,
  savePayOSCredentials,
  simulateSignedPayOSWebhook,
  verifyAndProcessPayOSWebhook,
} from './server/payos.ts';
import { createProjectSourceZip } from './server/sourceZip.ts';
import {
  clearSingleSystemEnvVar,
  getAllSystemEnvVars,
  initSystemEnvStore,
  saveAllSystemEnvVars,
} from './server/systemEnv.ts';
import {
  claimAdminPassword,
  getAdminAuthStatus,
  initAdminAuthStore,
  revokeAdminSessionToken,
  verifyAdminPasswordAndCreateSession,
  verifyAdminSessionToken,
} from './server/adminAuth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isValidProvider(id: unknown): id is EInvoiceProviderId {
  return (
    typeof id === 'string' &&
    PROVIDERS.some((p) => p.id === id)
  );
}

function resolveSafeRequestOrigin(req: express.Request, defaultProto: 'http' | 'https' = 'https'): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const rawProto =
    typeof protoHeader === 'string' && protoHeader.trim()
      ? protoHeader.split(',')[0].trim().toLowerCase()
      : (req.protocol || defaultProto).toLowerCase();
  const safeProto: 'http' | 'https' = rawProto === 'http' || rawProto === 'https' ? rawProto : defaultProto;

  const rawHost = (req.get('host') || '').trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  return `${safeProto}://${safeHost}`;
}

function validateIssueBody(body: unknown): EInvoiceIssueRequest {
  if (!body || typeof body !== 'object') {
    throw new Error('Dữ liệu hoá đơn không hợp lệ.');
  }
  const b = body as Record<string, unknown>;
  if (!isValidProvider(b.provider)) {
    throw new Error('Nhà cung cấp hoá đơn điện tử không hợp lệ.');
  }
  if (typeof b.invoiceId !== 'string' || !b.invoiceId.trim()) {
    throw new Error('Thiếu mã hoá đơn.');
  }
  if (typeof b.sellerTaxCode !== 'string' || !/^\d{10}(-\d{3})?$/.test(b.sellerTaxCode.trim())) {
    throw new Error('Mã số thuế người bán phải gồm 10 hoặc 13 chữ số (VD: 0312345678).');
  }
  if (!Array.isArray(b.items) || b.items.length === 0) {
    throw new Error('Hoá đơn phải có ít nhất một mặt hàng.');
  }

  const items = b.items.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new Error('Dòng sản phẩm không hợp lệ.');
    }
    const row = item as Record<string, unknown>;
    const quantity = Number(row.quantity);
    const sellPrice = Number(row.sellPrice);
    if (
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(sellPrice) ||
      sellPrice < 0
    ) {
      throw new Error('Thông tin mặt hàng hoặc đơn giá không hợp lệ.');
    }
    return {
      sku: typeof row.sku === 'string' ? row.sku : '',
      name: row.name.trim(),
      unit: typeof row.unit === 'string' && row.unit.trim() ? row.unit.trim() : 'Cái',
      quantity,
      sellPrice,
    };
  });

  const vatRate = Number(b.vatRate);
  if (![-1, 0, 5, 8, 10].includes(vatRate)) {
    throw new Error('Thuế suất GTGT phải là KCT (-1), 0%, 5%, 8% hoặc 10%.');
  }

  const issuanceMode =
    b.issuanceMode === 'standard' ? 'standard' : 'cash_register';
  const priceIncludesVat = b.priceIncludesVat !== false;
  const rawSeq =
    typeof b.invoiceNumber === 'string'
      ? b.invoiceNumber.replace(/[^\d]/g, '')
      : typeof b.startingNumber === 'number' && b.startingNumber > 0
        ? String(Math.floor(b.startingNumber))
        : '';

  const yearShort = String(new Date().getFullYear()).slice(-2);

  return {
    provider: b.provider,
    issuanceMode,
    invoiceId: b.invoiceId.trim(),
    invoiceNumber: rawSeq ? rawSeq.padStart(7, '0') : undefined,
    createdAt:
      typeof b.createdAt === 'string' && b.createdAt ? b.createdAt : new Date().toISOString(),
    sellerTaxCode: b.sellerTaxCode.trim(),
    sellerName:
      typeof b.sellerName === 'string' && b.sellerName.trim()
        ? b.sellerName.trim()
        : 'Cửa hàng tạp hoá',
    sellerAddress: typeof b.sellerAddress === 'string' ? b.sellerAddress.trim() : '',
    sellerPhone: typeof b.sellerPhone === 'string' ? b.sellerPhone.trim() : '',
    branchCode: typeof b.branchCode === 'string' ? b.branchCode.trim() : '',
    taxAuthorityCode: typeof b.taxAuthorityCode === 'string' ? b.taxAuthorityCode.trim() : '',
    templateCode:
      typeof b.templateCode === 'string' && b.templateCode.trim()
        ? b.templateCode.trim()
        : '1/001',
    invoiceSeries:
      typeof b.invoiceSeries === 'string' && b.invoiceSeries.trim()
        ? b.invoiceSeries.trim()
        : issuanceMode === 'cash_register'
          ? `1C${yearShort}MTT`
          : `1C${yearShort}TMT`,
    vatRate,
    priceIncludesVat,
    paymentMethodLabel:
      typeof b.paymentMethodLabel === 'string' ? b.paymentMethodLabel.trim() : 'Tiền mặt',
    buyerName:
      typeof b.buyerName === 'string' && b.buyerName.trim() ? b.buyerName.trim() : 'Khách lẻ',
    buyerCompany: typeof b.buyerCompany === 'string' ? b.buyerCompany.trim() : '',
    buyerTaxCode: typeof b.buyerTaxCode === 'string' ? b.buyerTaxCode.trim() : '',
    buyerAddress: typeof b.buyerAddress === 'string' ? b.buyerAddress.trim() : '',
    buyerEmail: typeof b.buyerEmail === 'string' ? b.buyerEmail.trim() : '',
    discount: Number.isFinite(Number(b.discount)) ? Math.max(0, Number(b.discount)) : 0,
    items,
  };
}

export interface StartServerOptions {
  port?: number;
  host?: string;
  staticDir?: string;
  allowPortFallback?: boolean;
}

export async function startServer(options: StartServerOptions = {}) {
  const fallbackRoot =
    path.basename(__dirname) === 'dist-electron'
      ? path.resolve(__dirname, '..')
      : __dirname;
  const projectRoot = process.env.APP_ROOT_DIR || fallbackRoot;
  const dataDir = process.env.APP_DATA_DIR || projectRoot;
  initEInvoiceEnvStore(dataDir);
  initHardwareSecretStore(dataDir);
  initBankWebhookStore(dataDir);
  initPayOSStore(dataDir);
  initSystemEnvStore(dataDir);
  initAdminAuthStore(dataDir);

  const requireAdminEnvAuth: express.RequestHandler = (req, res, next) => {
    if (!verifyAdminSessionToken(req.headers.authorization)) {
      res.status(401).json({
        ok: false,
        message: 'Chỉ Admin mới được phép xem hoặc chỉnh sửa biến môi trường hệ thống.',
      });
      return;
    }
    next();
  };

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof SyntaxError) {
        res.status(400).json({ ok: false, message: 'Dữ liệu JSON gửi lên không hợp lệ.' });
        return;
      }
      next(err);
    }
  );

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'quan-ly-tap-hoa',
      version: process.env.npm_package_version || '1.0.0',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/einvoice/providers', (_req, res) => {
    const list = PROVIDERS.map((p) => ({
      ...p,
      serverConfigured: isProviderConfigured(p.id),
      envStatus: getProviderEnvStatus(p.id),
    }));
    res.json({
      standard: CURRENT_TAX_STANDARD_LABEL,
      providers: list,
    });
  });

  app.post('/api/einvoice/credentials', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!isValidProvider(body.provider)) {
        res.status(400).json({ ok: false, message: 'Nhà cung cấp hoá đơn điện tử không hợp lệ.' });
        return;
      }
      const credentials = body.credentials;
      if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials)) {
        res.status(400).json({ ok: false, message: 'Thiếu dữ liệu biến môi trường cần lưu.' });
        return;
      }
      const clearKeys = Array.isArray(body.clearKeys)
        ? body.clearKeys.filter((k): k is string => typeof k === 'string')
        : [];
      const saved = saveProviderCredentials(
        body.provider,
        credentials as Record<string, unknown>,
        clearKeys
      );
      const meta = getProviderMeta(body.provider)!;
      res.json({
        ok: true,
        standard: CURRENT_TAX_STANDARD_LABEL,
        ...saved,
        message: saved.serverConfigured
          ? `Đã lưu biến kết nối ${meta.name} vào máy chủ. Sẵn sàng phát hành trực tiếp theo ${CURRENT_TAX_STANDARD_LABEL}.`
          : `Đã lưu thông tin ${meta.name}. Vui lòng bổ sung các biến bắt buộc còn thiếu để kích hoạt truyền API trực tiếp.`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể lưu biến kết nối hoá đơn điện tử.',
      });
    }
  });

  app.delete('/api/einvoice/credentials/:provider', (req, res) => {
    try {
      const providerParam = req.params.provider;
      if (!isValidProvider(providerParam)) {
        res.status(400).json({ ok: false, message: 'Nhà cung cấp hoá đơn điện tử không hợp lệ.' });
        return;
      }
      const cleared = clearProviderCredentials(providerParam);
      const meta = getProviderMeta(providerParam)!;
      res.json({
        ok: true,
        standard: CURRENT_TAX_STANDARD_LABEL,
        ...cleared,
        message: `Đã xoá các biến kết nối đã lưu trong hệ thống cho ${meta.name}.`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể xoá biến kết nối hoá đơn điện tử.',
      });
    }
  });

  app.post('/api/einvoice/test-connection', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || !isValidProvider(body.provider)) {
        res.status(400).json({ ok: false, message: 'Nhà cung cấp không hợp lệ.' });
        return;
      }
      const taxCode = typeof body.sellerTaxCode === 'string' ? body.sellerTaxCode.trim() : '';
      if (!/^\d{10}(-\d{3})?$/.test(taxCode)) {
        res.status(400).json({
          ok: false,
          message: 'Mã số thuế phải gồm 10 hoặc 13 chữ số trước khi kiểm tra kết nối.',
        });
        return;
      }

      const verifyNetwork = body.verifyNetwork !== false;
      const result = await testProviderConnection(body.provider, taxCode, verifyNetwork);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể kiểm tra kết nối cổng hoá đơn.',
      });
    }
  });

  app.post('/api/einvoice/preview', (req, res) => {
    try {
      const validated = validateIssueBody(req.body);
      const previewNumber =
        validated.invoiceNumber ||
        validated.invoiceId.replace(/[^\d]/g, '').padStart(7, '0') ||
        '0000001';
      res.json({
        ok: true,
        standard: CURRENT_TAX_STANDARD_LABEL,
        invoiceNumber: previewNumber,
        xmlPayload: buildTT91Xml(validated, previewNumber),
        providerPayload: buildProviderPayload(validated, previewNumber),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể tạo dữ liệu xem trước.',
      });
    }
  });

  app.post('/api/einvoice/issue', async (req, res) => {
    try {
      const validated = validateIssueBody(req.body);
      const numericPart =
        validated.invoiceNumber ||
        validated.invoiceId.replace(/[^\d]/g, '') ||
        String(Date.now()).slice(-7);
      const invoiceNumber = numericPart.padStart(7, '0');
      const result = await dispatchToProvider(validated, invoiceNumber);
      res.json({
        ok: true,
        standard: CURRENT_TAX_STANDARD_LABEL,
        provider: validated.provider,
        issuanceMode: validated.issuanceMode,
        templateCode: validated.templateCode,
        invoiceSeries: validated.invoiceSeries,
        issuedAt: new Date().toISOString(),
        ...result,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Phát hành hoá đơn điện tử thất bại.',
      });
    }
  });

  app.post('/api/system/github-check', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const repo =
        typeof body.repo === 'string' && body.repo.trim()
          ? body.repo.trim()
          : process.env.GITHUB_REPO?.trim() || DEFAULT_GITHUB_REPO;
      const branch =
        typeof body.branch === 'string' && body.branch.trim()
          ? body.branch.trim()
          : 'main';
      const result = await checkGitHubUpdate(projectRoot, repo, branch);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể kiểm tra cập nhật từ GitHub.',
      });
    }
  });

  app.post('/api/system/github-apply', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const repo =
        typeof body.repo === 'string' && body.repo.trim()
          ? body.repo.trim()
          : process.env.GITHUB_REPO?.trim() || DEFAULT_GITHUB_REPO;
      const branch =
        typeof body.branch === 'string' && body.branch.trim()
          ? body.branch.trim()
          : 'main';
      const result = await applyGitHubUpdate(projectRoot, repo, branch);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Cập nhật hệ thống từ GitHub thất bại.',
      });
    }
  });

  app.get('/api/system/github-status', (_req, res) => {
    const updateFeedUrl = process.env.UPDATE_FEED_URL?.trim() || '';
    res.json({
      hasToken: Boolean(process.env.GITHUB_TOKEN?.trim()),
      configuredRepo: process.env.GITHUB_REPO?.trim() || DEFAULT_GITHUB_REPO,
      defaultRepo: DEFAULT_GITHUB_REPO,
      hasUpdateFeedUrl: Boolean(updateFeedUrl),
      updateFeedUrl,
    });
  });

  app.post('/api/system/github-latest-exe', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const repo =
        typeof body.repo === 'string' && body.repo.trim()
          ? body.repo.trim()
          : process.env.GITHUB_REPO?.trim() || DEFAULT_GITHUB_REPO;
      const result = await getLatestWindowsExeRelease(projectRoot, repo);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Không tìm thấy tệp cài đặt Windows (.exe) trên GitHub.',
      });
    }
  });

  app.get('/api/system/github-download-exe', async (req, res) => {
    try {
      const rawRepo =
        typeof req.query.repo === 'string' && req.query.repo.trim()
          ? req.query.repo.trim()
          : process.env.GITHUB_REPO?.trim() || DEFAULT_GITHUB_REPO;
      const assetId = typeof req.query.assetId === 'string' ? req.query.assetId.trim() : '';
      const rawName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      const safeName = (() => {
        const cleaned = path.basename(rawName).replace(/[^A-Za-z0-9._-]/g, '_');
        if (!cleaned || cleaned === '.' || cleaned === '..') return 'QuanLyTapHoa-Setup.exe';
        return cleaned.toLowerCase().endsWith('.exe') ? cleaned : `${cleaned}.exe`;
      })();

      const { response: upstream } = await fetchGitHubReleaseExeResponse(rawRepo, assetId);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      const contentLen = upstream.headers.get('content-length');
      if (contentLen && /^\d+$/.test(contentLen)) {
        res.setHeader('Content-Length', contentLen);
      }
      if (!upstream.body) {
        res.status(502).json({ ok: false, message: 'Không nhận được dữ liệu tệp .exe.' });
        return;
      }
      const { Readable } = await import('node:stream');
      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(400).json({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Không tải được tệp .exe từ GitHub.',
        });
      }
    }
  });

  app.get('/api/system/env/auth-status', (_req, res) => {
    res.json({
      ok: true,
      ...getAdminAuthStatus(),
    });
  });

  app.post('/api/system/env/auth/setup', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const password = typeof body.password === 'string' ? body.password : '';
      const result = claimAdminPassword(password);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể thiết lập mật khẩu Admin.',
      });
    }
  });

  app.post('/api/system/env/auth/login', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    const clientKey = req.ip || 'local';
    const result = verifyAdminPasswordAndCreateSession(password, clientKey);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    res.json(result);
  });

  app.post('/api/system/env/auth/logout', (req, res) => {
    revokeAdminSessionToken(req.headers.authorization);
    res.json({ ok: true });
  });

  app.get('/api/system/env', requireAdminEnvAuth, (_req, res) => {
    res.json({
      ok: true,
      vars: getAllSystemEnvVars(),
    });
  });

  app.post('/api/system/env', requireAdminEnvAuth, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const vars = body.vars;
      if (!vars || typeof vars !== 'object' || Array.isArray(vars)) {
        res.status(400).json({ ok: false, message: 'Thiếu danh sách biến môi trường cần lưu.' });
        return;
      }
      const clearKeys = Array.isArray(body.clearKeys)
        ? body.clearKeys.filter((k): k is string => typeof k === 'string')
        : [];
      const updated = saveAllSystemEnvVars(vars as Record<string, unknown>, clearKeys);
      res.json({
        ok: true,
        vars: updated,
        message: 'Đã lưu cấu hình biến môi trường trực tiếp vào hệ thống.',
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể lưu cấu hình biến môi trường.',
      });
    }
  });

  app.delete('/api/system/env/:key', requireAdminEnvAuth, (req, res) => {
    try {
      const key = Array.isArray(req.params.key) ? req.params.key[0] : req.params.key;
      const updated = clearSingleSystemEnvVar(key);
      res.json({
        ok: true,
        vars: updated,
        message: `Đã xoá giá trị biến môi trường ${key} đã lưu trong hệ thống.`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể xoá biến môi trường này.',
      });
    }
  });

  app.post('/api/system/github-push', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const repo =
        typeof body.repo === 'string' && body.repo.trim()
          ? body.repo.trim()
          : process.env.GITHUB_REPO?.trim() || DEFAULT_GITHUB_REPO;
      const branch =
        typeof body.branch === 'string' && body.branch.trim()
          ? body.branch.trim()
          : 'main';
      const result = await pushSourceToGitHub(projectRoot, repo, branch);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể đẩy mã nguồn lên GitHub.',
      });
    }
  });

  app.get('/api/hardware/network', (req, res) => {
    try {
      const hostHeader = (req.headers.host || '').trim();
      const portFromHeader = Number(hostHeader.split(':')[1]);
      const activePort =
        Number.isInteger(portFromHeader) && portFromHeader > 0
          ? portFromHeader
          : options.port ?? Number(process.env.PORT || 3000);
      const boundHost = options.host ?? process.env.HOST ?? (process.env.ELECTRON_APP === '1' ? '127.0.0.1' : '0.0.0.0');
      res.json({
        ok: true,
        ...getNetworkSummary(activePort),
        localOnlyMode: boundHost === '127.0.0.1',
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể đọc thông tin mạng LAN / Wi-Fi.',
      });
    }
  });

  app.post('/api/hardware/lan-scan', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const subnetPrefix = typeof body.subnetPrefix === 'string' ? body.subnetPrefix : undefined;
      const port = body.port !== undefined ? Number(body.port) : 9100;
      const result = await scanLanPrinters(subnetPrefix, port);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể dò tìm máy in LAN / Wi-Fi.',
      });
    }
  });

  app.post('/api/hardware/lan-test', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await testLanPrinterConnection(body.host, body.port ?? 9100);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể kiểm tra máy in mạng.',
      });
    }
  });

  app.post('/api/hardware/lan-print', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await sendRawToLanPrinter({
        host: body.host,
        port: body.port ?? 9100,
        dataBase64: body.dataBase64,
      });
      res.json({
        ...result,
        message: `Đã gửi lệnh in (${result.bytesSent} bytes) tới máy in ${result.host}:${result.port}.`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Gửi lệnh in qua LAN / Wi-Fi thất bại.',
      });
    }
  });

  app.get('/api/hardware/speaker-config', (_req, res) => {
    res.json({
      ok: true,
      hasToken: hasSpeakerSecret(),
    });
  });

  app.post('/api/hardware/speaker-config', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.token !== 'string' || !body.token.trim()) {
        res.status(400).json({ ok: false, message: 'Vui lòng nhập Token xác thực loa thông báo.' });
        return;
      }
      saveSpeakerSecret(body.token);
      res.json({
        ok: true,
        hasToken: hasSpeakerSecret(),
        message: 'Đã lưu Token xác thực loa Wi-Fi / Webhook an toàn trên máy chủ.',
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể lưu Token loa thông báo.',
      });
    }
  });

  app.delete('/api/hardware/speaker-config', (_req, res) => {
    const hasToken = clearSpeakerSecret();
    res.json({
      ok: true,
      hasToken,
      message: 'Đã xoá Token xác thực loa thông báo đã lưu trên máy chủ.',
    });
  });

  app.post('/api/hardware/speaker-notify', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await dispatchSpeakerWebhook({
        url: body.url,
        method: body.method,
        amount: Number(body.amount || 0),
        amountWords: typeof body.amountWords === 'string' ? body.amountWords : '',
        message: typeof body.message === 'string' ? body.message : '',
        reference: typeof body.reference === 'string' ? body.reference : '',
        paymentMethod: typeof body.paymentMethod === 'string' ? body.paymentMethod : 'transfer',
        storeName: typeof body.storeName === 'string' ? body.storeName : '',
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể phát thông báo qua loa Wi-Fi / LAN.',
      });
    }
  });

  app.get('/api/hardware/tts', async (req, res) => {
    const text = typeof req.query.text === 'string' ? req.query.text : '';
    const result = await fetchVietnameseTtsAudio(text);
    if (!result.ok || !result.buffer) {
      res.status(503).json({
        ok: false,
        message: result.message || 'Không thể tải giọng đọc tiếng Việt.',
      });
      return;
    }
    res.setHeader('Content-Type', result.contentType || 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Content-Length', String(result.buffer.length));
    res.send(result.buffer);
  });

  app.get('/api/products/barcode-lookup/:code', async (req, res) => {
    try {
      const result = await lookupBarcodeOnline(req.params.code);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        found: false,
        message: err instanceof Error ? err.message : 'Mã vạch tra cứu không hợp lệ.',
      });
    }
  });

  app.get('/api/payments/events', (req, res) => {
    registerPaymentSseClient(req, res);
  });

  app.get('/api/payments/recent', (_req, res) => {
    res.json({
      ok: true,
      events: getRecentBankPayments(),
    });
  });

  app.get('/api/payments/webhook-config', (_req, res) => {
    res.json({
      ok: true,
      hasSecret: hasBankWebhookSecret(),
    });
  });

  app.post('/api/payments/webhook-config', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.secret !== 'string' || !body.secret.trim()) {
        res.status(400).json({ ok: false, message: 'Vui lòng nhập mã bí mật Webhook ngân hàng.' });
        return;
      }
      saveBankWebhookSecret(body.secret);
      res.json({
        ok: true,
        hasSecret: hasBankWebhookSecret(),
        message: 'Đã lưu mã bí mật Webhook ngân hàng trên máy chủ.',
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể lưu mã bí mật Webhook.',
      });
    }
  });

  app.delete('/api/payments/webhook-config', (_req, res) => {
    const hasSecret = clearBankWebhookSecret();
    res.json({
      ok: true,
      hasSecret,
      message: 'Đã xoá mã bí mật Webhook ngân hàng trên máy chủ.',
    });
  });

  app.post('/api/payments/bank-webhook', async (req, res) => {
    const rawBody = req.body as Record<string, unknown> | undefined;
    const looksLikePayos =
      rawBody &&
      typeof rawBody === 'object' &&
      !Array.isArray(rawBody) &&
      rawBody.data &&
      typeof rawBody.data === 'object' &&
      !Array.isArray(rawBody.data) &&
      typeof rawBody.signature === 'string';

    if (looksLikePayos && hasPayOSChecksumKey()) {
      try {
        const result = await verifyAndProcessPayOSWebhook(rawBody);
        res.json({
          ok: true,
          error: 0,
          message: 'Ok',
          testPing: result.isTestPing,
          received: result.accepted.length,
          events: result.accepted,
        });
      } catch (err) {
        res.status(401).json({
          ok: false,
          error: -1,
          message: err instanceof Error ? err.message : 'Chữ ký PayOS Webhook không hợp lệ.',
        });
      }
      return;
    }

    if (!verifyWebhookAuth(req, req.body)) {
      res.status(401).json({
        ok: false,
        message: 'Sai mã bí mật xác thực Webhook ngân hàng.',
      });
      return;
    }
    const parsed = parseBankWebhookPayload(req.body);
    if (parsed.length === 0) {
      res.json({
        ok: true,
        received: 0,
        events: [],
        message: 'Không có giao dịch nhận tiền hợp lệ trong payload (hoặc là giao dịch tiền ra).',
      });
      return;
    }
    const accepted = publishBankPaymentEvents(parsed);
    res.json({
      ok: true,
      received: accepted.length,
      events: accepted,
    });
  });

  app.get('/api/payments/payos-config', (_req, res) => {
    res.json({
      ok: true,
      status: getPayOSStatus(),
    });
  });

  app.post('/api/payments/payos-config', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const status = savePayOSCredentials({
        clientId: body.clientId,
        apiKey: body.apiKey,
        checksumKey: body.checksumKey,
      });
      res.json({
        ok: true,
        status,
        message: status.configured
          ? 'Đã lưu đủ 3 khoá PayOS (Client ID, API Key, Checksum Key) trên máy chủ.'
          : 'Đã lưu thông tin PayOS. Vui lòng bổ sung đủ cả 3 khoá để kích hoạt đầy đủ.',
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Không thể lưu cấu hình PayOS.',
      });
    }
  });

  app.delete('/api/payments/payos-config', (_req, res) => {
    const status = clearPayOSCredentials();
    res.json({
      ok: true,
      status,
      message: 'Đã xoá khoá PayOS đã lưu trên máy chủ.',
    });
  });

  app.post('/api/payments/payos-confirm-webhook', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const defaultWebhookUrl = `${resolveSafeRequestOrigin(req, 'https')}/api/payments/payos-webhook`;
      const targetUrl =
        typeof body.webhookUrl === 'string' && body.webhookUrl.trim()
          ? body.webhookUrl.trim()
          : defaultWebhookUrl;

      const result = await confirmPayOSWebhook(targetUrl);
      res.json({
        ...result,
        message: `Đã đăng ký & xác thực Webhook PayOS thành công (${result.accountInfo.shortName || result.accountInfo.name} · ${result.accountInfo.accountNumber}).`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Không thể đăng ký Webhook URL với PayOS.',
      });
    }
  });

  app.post('/api/payments/payos-webhook', async (req, res) => {
    try {
      const result = await verifyAndProcessPayOSWebhook(req.body);
      res.json({
        ok: true,
        error: 0,
        message: 'Ok',
        success: true,
        testPing: result.isTestPing,
        received: result.accepted.length,
        events: result.accepted,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Xác thực PayOS Webhook thất bại.';
      const statusCode = message.includes('PAYOS_CHECKSUM_KEY') ? 400 : 401;
      res.status(statusCode).json({
        ok: false,
        error: -1,
        success: false,
        message,
      });
    }
  });

  app.post('/api/payments/payos-test-webhook', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const amount = Math.round(Number(body.amount) || 50000);
      const reference =
        typeof body.reference === 'string' ? body.reference : undefined;
      const result = await simulateSignedPayOSWebhook({ amount, reference });
      res.json({
        ok: true,
        status: getPayOSStatus(),
        received: result.accepted.length,
        events: result.accepted,
        message: `Đã xác thực chữ ký HMAC-SHA256 PayOS và phát loa nhận ${amount.toLocaleString('vi-VN')} đ.`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể kiểm tra Webhook PayOS.',
      });
    }
  });

  app.post('/api/payments/payos-create-qr', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const originUrl = resolveSafeRequestOrigin(req, 'http');

      const result = await createPayOSPaymentQr({
        amount: Number(body.amount),
        reference: typeof body.reference === 'string' ? body.reference : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        originUrl,
        items: Array.isArray(body.items)
          ? (body.items as Array<{ name: string; quantity: number; price: number }>)
          : undefined,
      });
      res.json({
        ok: true,
        ...result,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Không thể tạo mã QR thanh toán qua PayOS.',
      });
    }
  });

  app.get('/api/payments/payos-status/:orderCode', async (req, res) => {
    try {
      const orderCode = Number(req.params.orderCode);
      const result = await checkPayOSPaymentStatus(orderCode);
      res.json({
        ok: true,
        ...result,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Không thể kiểm tra trạng thái đơn PayOS.',
      });
    }
  });

  app.get('/api/system/source-zip', (_req, res) => {
    try {
      const zipBuffer = createProjectSourceZip(projectRoot);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="quan-ly-tap-hoa-source.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể đóng gói tệp mã nguồn ZIP.',
      });
    }
  });

  const isElectron = process.env.ELECTRON_APP === '1';
  const isProductionLike =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE) ||
    process.env.npm_lifecycle_event === 'start' ||
    isElectron;
  const distDir =
    options.staticDir ||
    process.env.APP_DIST_DIR ||
    path.join(__dirname, 'dist');

  let useStatic = isProductionLike && fs.existsSync(distDir);
  if (!useStatic) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      useStatic = true;
    }
  }

  if (useStatic && fs.existsSync(distDir)) {
    const normalizedAssetsDir = path.resolve(distDir, 'assets') + path.sep;
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          const resolved = path.resolve(filePath);
          if (
            baseName === 'index.html' ||
            baseName === 'sw.js' ||
            baseName === 'registerSW.js' ||
            baseName === 'manifest.webmanifest' ||
            /^workbox-.*\.js$/i.test(baseName)
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (resolved.startsWith(normalizedAssetsDir)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, message: 'Không tìm thấy API.' });
        return;
      }
      if (
        req.path.startsWith('/assets/') ||
        /\.(js|mjs|cjs|css|png|jpe?g|gif|svg|ico|webp|woff2?|json|webmanifest|map|wasm)$/i.test(
          req.path
        )
      ) {
        res.status(404).type('text/plain').send('Not Found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const preferredPort = options.port ?? Number(process.env.PORT || 3000);
  const host = options.host ?? process.env.HOST ?? (isElectron ? '127.0.0.1' : '0.0.0.0');

  return new Promise<{ server: ReturnType<typeof app.listen>; port: number; host: string }>(
    (resolve, reject) => {
      const listenOn = (targetPort: number, allowFallback: boolean) => {
        const srv = app.listen(targetPort, host, () => {
          const address = srv.address();
          const actualPort =
            typeof address === 'object' && address ? address.port : targetPort;
          console.log(`Quản Lý Tạp Hoá server listening on http://${host}:${actualPort}`);
          resolve({ server: srv, port: actualPort, host });
        });
        srv.on('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'EADDRINUSE' && allowFallback) {
            listenOn(0, false);
            return;
          }
          reject(err);
        });
      };

      listenOn(preferredPort, Boolean(options.allowPortFallback));
    }
  );
}

if (process.env.EMBEDDED_SERVER !== '1') {
  void startServer();
}
