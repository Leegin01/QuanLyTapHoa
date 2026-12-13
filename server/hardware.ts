import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface NetworkInterfaceSummary {
  name: string;
  ip: string;
  netmask: string;
  kind: 'wifi' | 'ethernet' | 'other';
  isPrivateLan: boolean;
  subnetPrefix: string | null;
  accessUrl: string;
}

export interface DiscoveredLanPrinter {
  host: string;
  port: number;
  latencyMs: number;
}

const SECRET_FILENAME = '.hardware-secrets.json';
let secretFilePath = '';
let cachedSpeakerToken = '';

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isBlockedIpv4ForWebhook(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function classifyInterfaceKind(name: string): 'wifi' | 'ethernet' | 'other' {
  const lower = name.toLowerCase();
  if (/wi-?fi|wlan|wl|airport|wireless/.test(lower)) return 'wifi';
  if (/eth|lan|en\d|ethernet|local area/.test(lower)) return 'ethernet';
  return 'other';
}

export function getNetworkSummary(serverPort = 3000): {
  hostname: string;
  interfaces: NetworkInterfaceSummary[];
} {
  const rawIfaces = os.networkInterfaces();
  const list: NetworkInterfaceSummary[] = [];

  for (const [name, addrs] of Object.entries(rawIfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // skip APIPA link-local
      const isPriv = isPrivateIpv4(addr.address);
      const octets = addr.address.split('.');
      list.push({
        name,
        ip: addr.address,
        netmask: addr.netmask || '255.255.255.0',
        kind: classifyInterfaceKind(name),
        isPrivateLan: isPriv,
        subnetPrefix: isPriv ? `${octets[0]}.${octets[1]}.${octets[2]}` : null,
        accessUrl: `http://${addr.address}:${serverPort}`,
      });
    }
  }

  // Sort private LAN / Wi-Fi interfaces first
  list.sort((a, b) => {
    if (a.isPrivateLan !== b.isPrivateLan) return a.isPrivateLan ? -1 : 1;
    if (a.kind !== b.kind) {
      if (a.kind === 'wifi') return -1;
      if (b.kind === 'wifi') return 1;
    }
    return a.name.localeCompare(b.name);
  });

  return {
    hostname: os.hostname(),
    interfaces: list,
  };
}

export function validateLanPrinterTarget(
  rawHost: unknown,
  rawPort: unknown = 9100
): { host: string; port: number } {
  if (typeof rawHost !== 'string' || !rawHost.trim()) {
    throw new Error('Vui lòng nhập địa chỉ IP máy in mạng LAN / Wi-Fi.');
  }
  const host = rawHost.trim();
  const isMdnsLocal = /^[a-z0-9-]{1,63}\.local$/i.test(host);
  const isLoopback = host === '127.0.0.1';
  const isAllowedIpv4 = net.isIPv4(host) && (isPrivateIpv4(host) || isLoopback);

  if (!isAllowedIpv4 && !isMdnsLocal) {
    throw new Error(
      'Địa chỉ máy in chỉ cho phép IP mạng nội bộ LAN/Wi-Fi (192.168.x.x, 10.x.x.x, 172.16-31.x.x) hoặc tên miền .local.'
    );
  }

  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Cổng kết nối (Port) máy in phải là số nguyên từ 1 đến 65535 (thường là 9100).');
  }

  return { host, port };
}

function validateSubnetPrefix(rawPrefix?: string): string {
  if (rawPrefix && rawPrefix.trim()) {
    const clean = rawPrefix.trim().replace(/\.$/, '');
    const parts = clean.split('.');
    // Allow user to enter either "192.168.1" or full IP "192.168.1.50"
    const normalized =
      parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}` : clean;
    const probeIp = `${normalized}.1`;
    if (!net.isIPv4(probeIp) || !isPrivateIpv4(probeIp)) {
      throw new Error(
        'Dải mạng dò tìm phải là dải mạng nội bộ LAN / Wi-Fi (VD: 192.168.1 hoặc 192.168.0).'
      );
    }
    return normalized;
  }

  const summary = getNetworkSummary();
  const firstPrivate = summary.interfaces.find((i) => i.isPrivateLan && i.subnetPrefix);
  if (firstPrivate?.subnetPrefix) {
    return firstPrivate.subnetPrefix;
  }
  return '192.168.1';
}

function probeTcpPort(host: string, port: number, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (latency: number | null) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(latency);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(Math.max(1, Date.now() - startedAt)));
    socket.once('timeout', () => finish(null));
    socket.once('error', () => finish(null));
  });
}

export async function scanLanPrinters(
  rawSubnet?: string,
  rawPort = 9100
): Promise<{
  subnet: string;
  port: number;
  scannedHosts: number;
  printers: DiscoveredLanPrinter[];
}> {
  const subnet = validateSubnetPrefix(rawSubnet);
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Cổng dò máy in phải là số nguyên từ 1 đến 65535 (mặc định 9100).');
  }

  const printers: DiscoveredLanPrinter[] = [];
  const batchSize = 32;
  for (let start = 1; start <= 254; start += batchSize) {
    const end = Math.min(254, start + batchSize - 1);
    const jobs: Array<Promise<void>> = [];
    for (let octet = start; octet <= end; octet += 1) {
      const host = `${subnet}.${octet}`;
      jobs.push(
        probeTcpPort(host, port, 260).then((latencyMs) => {
          if (latencyMs !== null) {
            printers.push({ host, port, latencyMs });
          }
        })
      );
    }
    await Promise.all(jobs);
  }

  printers.sort((a, b) => a.latencyMs - b.latencyMs);
  return {
    subnet,
    port,
    scannedHosts: 254,
    printers,
  };
}

export async function testLanPrinterConnection(
  rawHost: unknown,
  rawPort: unknown = 9100
): Promise<{
  ok: boolean;
  host: string;
  port: number;
  latencyMs?: number;
  message: string;
}> {
  const { host, port } = validateLanPrinterTarget(rawHost, rawPort);
  const latencyMs = await probeTcpPort(host, port, 2500);
  if (latencyMs === null) {
    return {
      ok: false,
      host,
      port,
      message: `Không thể kết nối tới máy in tại ${host}:${port}. Hãy kiểm tra máy in đã bật, cắm đúng cáp LAN/Wi-Fi và cùng lớp mạng với máy thu ngân.`,
    };
  }
  return {
    ok: true,
    host,
    port,
    latencyMs,
    message: `Kết nối máy in mạng ${host}:${port} thành công (${latencyMs} ms).`,
  };
}

export async function sendRawToLanPrinter(params: {
  host: unknown;
  port?: unknown;
  dataBase64: unknown;
}): Promise<{ ok: true; host: string; port: number; bytesSent: number }> {
  const { host, port } = validateLanPrinterTarget(params.host, params.port ?? 9100);
  if (typeof params.dataBase64 !== 'string' || !params.dataBase64.trim()) {
    throw new Error('Thiếu dữ liệu lệnh in gửi tới máy in.');
  }
  const buffer = Buffer.from(params.dataBase64.trim(), 'base64');
  if (buffer.length === 0 || buffer.length > 512 * 1024) {
    throw new Error('Kích thước lệnh in không hợp lệ (tối đa 512 KB mỗi lần).');
  }

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      reject(err);
    };

    socket.setTimeout(5000);
    socket.once('timeout', () => {
      fail(new Error(`Hết thời gian chờ khi gửi lệnh in tới ${host}:${port}.`));
    });
    socket.once('error', (err) => {
      fail(new Error(`Lỗi truyền dữ liệu tới máy in ${host}:${port}: ${err.message}`));
    });
    socket.once('connect', () => {
      socket.write(buffer, (writeErr) => {
        if (writeErr) {
          fail(new Error(`Không thể ghi dữ liệu tới máy in ${host}:${port}: ${writeErr.message}`));
          return;
        }
        socket.end(() => {
          if (settled) return;
          settled = true;
          socket.removeAllListeners();
          resolve({ ok: true, host, port, bytesSent: buffer.length });
        });
      });
    });
  });
}

// Server-side storage for optional LAN/Cloud Payment Speaker Auth Token
export function initHardwareSecretStore(dataDir: string) {
  secretFilePath = path.join(dataDir, SECRET_FILENAME);
  if (process.env.PAYMENT_SPEAKER_TOKEN?.trim()) {
    cachedSpeakerToken = process.env.PAYMENT_SPEAKER_TOKEN.trim();
  }
  try {
    if (fs.existsSync(secretFilePath)) {
      const raw = fs.readFileSync(secretFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { speakerToken?: unknown };
      if (!cachedSpeakerToken && typeof parsed.speakerToken === 'string' && parsed.speakerToken.trim()) {
        cachedSpeakerToken = parsed.speakerToken.trim();
      }
    }
  } catch {
    // Ignore malformed hardware secret file
  }
}

export function hasSpeakerSecret(): boolean {
  return Boolean(cachedSpeakerToken || process.env.PAYMENT_SPEAKER_TOKEN?.trim());
}

function readHardwareSecretsFile(): Record<string, unknown> {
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

function writeHardwareSecretsFile(data: Record<string, unknown>) {
  if (!secretFilePath) return;
  const tmpPath = `${secretFilePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, secretFilePath);
}

function persistSpeakerSecret(token: string) {
  cachedSpeakerToken = token;
  const existing = readHardwareSecretsFile();
  writeHardwareSecretsFile({
    ...existing,
    speakerToken: token,
  });
}

export function saveSpeakerSecret(token: string): boolean {
  const clean = token.trim();
  if (!clean) {
    throw new Error('Token xác thực loa thông báo không được để trống.');
  }
  persistSpeakerSecret(clean);
  return true;
}

export function clearSpeakerSecret(): boolean {
  cachedSpeakerToken = process.env.PAYMENT_SPEAKER_TOKEN?.trim() || '';
  const existing = readHardwareSecretsFile();
  if ('speakerToken' in existing) {
    delete existing.speakerToken;
    if (Object.keys(existing).length === 0 && secretFilePath && fs.existsSync(secretFilePath)) {
      fs.unlinkSync(secretFilePath);
    } else {
      writeHardwareSecretsFile(existing);
    }
  }
  return hasSpeakerSecret();
}

export async function fetchVietnameseTtsAudio(rawText: unknown): Promise<{
  ok: boolean;
  buffer?: Buffer;
  contentType?: string;
  message?: string;
}> {
  if (typeof rawText !== 'string') {
    return { ok: false, message: 'Thiếu nội dung đọc tiếng Việt.' };
  }
  const cleanText = rawText
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
  if (!cleanText) {
    return { ok: false, message: 'Nội dung đọc tiếng Việt không hợp lệ.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=vi&client=tw-ob&q=${encodeURIComponent(cleanText)}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'audio/mpeg, audio/*;q=0.8',
      },
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      return { ok: false, message: 'Dịch vụ giọng đọc trả về chuyển hướng không hợp lệ.' };
    }
    if (!response.ok) {
      return { ok: false, message: `Dịch vụ giọng đọc phản hồi HTTP ${response.status}.` };
    }
    const contentType = response.headers.get('content-type') || 'audio/mpeg';
    const arr = await response.arrayBuffer();
    if (arr.byteLength < 128) {
      return { ok: false, message: 'Dữ liệu âm thanh giọng đọc rỗng.' };
    }
    return {
      ok: true,
      buffer: Buffer.from(arr),
      contentType: contentType.startsWith('audio/') ? contentType : 'audio/mpeg',
    };
  } catch {
    return { ok: false, message: 'Không thể kết nối máy chủ giọng đọc tiếng Việt (đang dùng chế độ ngoại tuyến).' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function lookupBarcodeOnline(rawCode: unknown): Promise<{
  ok: true;
  found: boolean;
  code: string;
  name?: string;
  brand?: string;
  quantity?: string;
  categoriesTags?: string[];
  source?: string;
}> {
  if (typeof rawCode !== 'string' || !/^[A-Za-z0-9\-_.]{4,32}$/.test(rawCode.trim())) {
    throw new Error('Mã vạch tra cứu không hợp lệ.');
  }
  const code = rawCode.trim();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_vi,generic_name_vi,brands,quantity,categories,categories_tags`;
    const response = await Promise.race([
      fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'QuanLyTapHoa-POS/1.1',
          Accept: 'application/json',
        },
        redirect: 'manual',
        signal: controller.signal,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => {
          controller.abort();
          reject(new Error('timeout'));
        }, 2500)
      ),
    ]);
    if (!response.ok || (response.status >= 300 && response.status < 400)) {
      return { ok: true, found: false, code };
    }
    const data = (await response.json()) as {
      status?: number;
      product?: {
        product_name_vi?: string;
        generic_name_vi?: string;
        product_name?: string;
        brands?: string;
        quantity?: string;
        categories?: string;
        categories_tags?: string[];
      };
    };
    if (data.status !== 1 || !data.product) {
      return { ok: true, found: false, code };
    }
    const prod = data.product;
    const rawName = (
      prod.product_name_vi ||
      prod.generic_name_vi ||
      prod.product_name ||
      ''
    ).trim();
    const brand = (prod.brands || '').trim();
    const quantity = (prod.quantity || '').trim();
    const categoriesTags = [
      ...(Array.isArray(prod.categories_tags) ? prod.categories_tags : []),
      ...(typeof prod.categories === 'string' ? [prod.categories] : []),
    ];
    const displayName = [rawName, quantity && !rawName.toLowerCase().includes(quantity.toLowerCase()) ? quantity : '']
      .filter(Boolean)
      .join(' ')
      .trim();

    if (!displayName) {
      return { ok: true, found: false, code };
    }

    return {
      ok: true,
      found: true,
      code,
      name: displayName,
      brand: brand || undefined,
      quantity: quantity || undefined,
      categoriesTags,
      source: 'openfoodfacts',
    };
  } catch {
    return { ok: true, found: false, code };
  } finally {
    clearTimeout(timeout);
  }
}

export function validateSpeakerWebhookUrl(rawUrl: unknown): URL {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('Vui lòng nhập đường dẫn URL của loa Wi-Fi / LAN hoặc Webhook.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Đường dẫn URL loa thông báo không hợp lệ.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.startsWith('fe80:') ||
    hostname.startsWith('fc') ||
    hostname.startsWith('fd')
  ) {
    throw new Error('Không cho phép địa chỉ localhost hoặc link-local nội bộ máy chủ.');
  }

  if (parsed.protocol === 'http:') {
    const isLocalLanIp = net.isIPv4(hostname) && isPrivateIpv4(hostname) && !isBlockedIpv4ForWebhook(hostname);
    const isMdns = /^[a-z0-9-]{1,63}\.local$/i.test(hostname);
    if (!isLocalLanIp && !isMdns) {
      throw new Error(
        'Kết nối HTTP không mã hoá chỉ cho phép tới loa trong mạng nội bộ Wi-Fi/LAN (192.168.x.x, 10.x.x.x, .local). Nếu là loa/webhook đám mây bên ngoài, vui lòng dùng HTTPS.'
      );
    }
  } else if (parsed.protocol === 'https:') {
    if (net.isIPv4(hostname) && (isBlockedIpv4ForWebhook(hostname) || isPrivateIpv4(hostname))) {
      throw new Error('URL HTTPS bên ngoài không được trỏ tới địa chỉ IP nội bộ hoặc địa chỉ hệ thống.');
    }
  } else {
    throw new Error('URL loa thông báo chỉ hỗ trợ giao thức http:// (LAN/Wi-Fi) hoặc https://.');
  }

  return parsed;
}

export async function dispatchSpeakerWebhook(params: {
  url: unknown;
  method?: unknown;
  amount: number;
  amountWords: string;
  message: string;
  reference?: string;
  paymentMethod?: string;
  storeName?: string;
}): Promise<{ ok: boolean; status?: number; message: string }> {
  const parsedUrl = validateSpeakerWebhookUrl(params.url);
  const method = params.method === 'GET' ? 'GET' : 'POST';
  const amount = Math.max(0, Math.round(Number(params.amount) || 0));
  const message = String(params.message || '').trim();

  if (!message) {
    throw new Error('Thiếu nội dung thông báo gửi tới loa.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const token = cachedSpeakerToken || process.env.PAYMENT_SPEAKER_TOKEN?.trim() || '';
    const headers: Record<string, string> = {
      'User-Agent': 'QuanLyTapHoa-POS/1.1',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let targetUrl = parsedUrl.toString();
    let body: string | undefined;

    if (method === 'GET') {
      parsedUrl.searchParams.set('amount', String(amount));
      parsedUrl.searchParams.set('text', message);
      if (params.reference) parsedUrl.searchParams.set('reference', params.reference);
      targetUrl = parsedUrl.toString();
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify({
        event: 'payment_received',
        amount,
        amountWords: params.amountWords,
        message,
        text: message,
        reference: params.reference || '',
        paymentMethod: params.paymentMethod || 'transfer',
        storeName: params.storeName || '',
        timestamp: new Date().toISOString(),
      });
    }

    const response = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: controller.signal,
    });

    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        status: response.status,
        message: 'Loa Wi-Fi/Webhook trả về chuyển hướng (Redirect), đã chặn để bảo vệ kết nối.',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: `Loa Wi-Fi / Webhook phản hồi lỗi HTTP ${response.status}.`,
      };
    }

    return {
      ok: true,
      status: response.status,
      message: `Đã gửi thông báo nhận ${amount.toLocaleString('vi-VN')} đ tới loa Wi-Fi / LAN (${parsedUrl.hostname}).`,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `Hết thời gian kết nối tới loa (${parsedUrl.hostname}).`
        : err instanceof Error
          ? err.message
          : 'Không thể gửi tín hiệu tới loa Wi-Fi / LAN.';
    return { ok: false, message: msg };
  } finally {
    clearTimeout(timeout);
  }
}
