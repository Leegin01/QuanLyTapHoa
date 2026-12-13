import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type EInvoiceIssueRequest,
  type EInvoiceProviderId,
  PROVIDERS,
  buildProviderPayload,
  buildTT78Xml,
  dispatchToProvider,
  getProviderEnvStatus,
  getProviderMeta,
  isProviderConfigured,
} from './server/einvoice.ts';
import {
  applyGitHubUpdate,
  checkGitHubUpdate,
  pushSourceToGitHub,
} from './server/githubUpdate.ts';
import { createProjectSourceZip } from './server/sourceZip.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isValidProvider(id: unknown): id is EInvoiceProviderId {
  return (
    typeof id === 'string' &&
    PROVIDERS.some((p) => p.id === id)
  );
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
          ? '1C26MTT'
          : '1C26TMT',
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

  app.get('/api/einvoice/providers', (_req, res) => {
    const list = PROVIDERS.map((p) => ({
      ...p,
      serverConfigured: isProviderConfigured(p.id),
      envStatus: getProviderEnvStatus(p.id),
    }));
    res.json({ providers: list });
  });

  app.post('/api/einvoice/test-connection', (req, res) => {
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

    const meta = getProviderMeta(body.provider)!;
    const configured = isProviderConfigured(body.provider);
    const envStatus = getProviderEnvStatus(body.provider);
    const missingVars = envStatus.filter((e) => !e.configured).map((e) => e.key);
    res.json({
      ok: true,
      mode: configured ? 'live' : 'xml',
      provider: meta.id,
      providerName: meta.name,
      serverConfigured: configured,
      envStatus,
      missingVars,
      message: configured
        ? `Máy chủ đã kết nối trực tiếp tới cổng ${meta.name} cho MST ${taxCode}.`
        : `Đã xác nhận cấu hình xuất hoá đơn chuẩn Thông tư 78 (${meta.name}) cho MST ${taxCode}. Thiếu biến API (${missingVars.join(', ')}) nên hệ thống đang tạo tệp XML/JSON chuẩn TT78; thêm các biến này vào Secrets / .env để truyền trực tiếp.`,
    });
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
        invoiceNumber: previewNumber,
        xmlPayload: buildTT78Xml(validated, previewNumber),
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

  const projectRoot = process.env.APP_ROOT_DIR || __dirname;

  app.post('/api/system/github-check', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const repo =
        typeof body.repo === 'string' && body.repo.trim()
          ? body.repo.trim()
          : process.env.GITHUB_REPO?.trim() || '';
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
          : process.env.GITHUB_REPO?.trim() || '';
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
    res.json({
      hasToken: Boolean(process.env.GITHUB_TOKEN?.trim()),
      configuredRepo: process.env.GITHUB_REPO?.trim() || '',
    });
  });

  app.post('/api/system/github-push', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const repo =
        typeof body.repo === 'string' && body.repo.trim()
          ? body.repo.trim()
          : process.env.GITHUB_REPO?.trim() || '';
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

  let useStatic = isProductionLike;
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
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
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
