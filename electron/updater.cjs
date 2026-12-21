const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { spawn } = require('node:child_process');

const DEFAULT_GITHUB_REPO = 'Leegin01/QuanLyTapHoa';
const MAX_REDIRECTS = 5;
const MAX_BACKUPS_TO_KEEP = 5;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_INSTALLER_BYTES = 500 * 1024 * 1024;
const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const AUTO_CHECK_STARTUP_DELAY_MS = 8000;

function normalizeVersionString(raw) {
  return String(raw || '')
    .trim()
    .replace(/^v(?=\d)/i, '');
}

function parseSemver(raw) {
  const cleaned = normalizeVersionString(raw).split('+')[0].trim();
  if (!cleaned) return null;
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = match[2] !== undefined ? Number(match[2]) : 0;
  const patch = match[3] !== undefined ? Number(match[3]) : 0;
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }
  const prerelease = match[4] ? match[4].split('.').filter((part) => part.length > 0) : [];
  return { major, minor, patch, prerelease, raw: cleaned };
}

function comparePrereleaseIdentifiers(a, b) {
  const aNum = /^\d+$/.test(a);
  const bNum = /^\d+$/.test(b);
  if (aNum && bNum) {
    const diff = Number(a) - Number(b);
    return diff === 0 ? 0 : diff > 0 ? 1 : -1;
  }
  if (aNum && !bNum) return -1;
  if (!aNum && bNum) return 1;
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= pa.prerelease.length) return -1;
    if (i >= pb.prerelease.length) return 1;
    const cmp = comparePrereleaseIdentifiers(pa.prerelease[i], pb.prerelease[i]);
    if (cmp !== 0) return cmp;
  }
  return 0;
}

function extractWinBuildNumber(version) {
  const parsed = parseSemver(version);
  if (!parsed) return null;
  if (parsed.prerelease.length === 2 && parsed.prerelease[0].toLowerCase() === 'win') {
    const num = Number(parsed.prerelease[1]);
    return Number.isSafeInteger(num) ? num : null;
  }
  return null;
}

function isRemoteReleaseNewer({ currentVersion, remoteVersion, localBuildNumber }) {
  const current = parseSemver(currentVersion);
  const remote = parseSemver(remoteVersion);
  if (!current || !remote) return false;

  if (remote.major !== current.major) return remote.major > current.major;
  if (remote.minor !== current.minor) return remote.minor > current.minor;
  if (remote.patch !== current.patch) return remote.patch > current.patch;

  const remoteBuild = extractWinBuildNumber(remoteVersion);
  const localBuild =
    typeof localBuildNumber === 'number' && Number.isSafeInteger(localBuildNumber)
      ? localBuildNumber
      : extractWinBuildNumber(currentVersion);

  if (remoteBuild !== null && localBuild !== null) {
    return remoteBuild > localBuild;
  }
  if (remoteBuild !== null && localBuild === null && current.prerelease.length === 0) {
    return false;
  }
  return compareSemver(remoteVersion, currentVersion) > 0;
}

function unquoteYamlScalar(raw) {
  const trimmed = String(raw || '').trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isSafeRelativeAssetName(name) {
  if (!name || typeof name !== 'string' || name.length > 260) return false;
  if (/[\r\n\0\\]/.test(name)) return false;
  if (name.startsWith('/') || name.startsWith('.')) return false;
  if (name.includes('..')) return false;
  return true;
}

function parseLatestYml(ymlText) {
  if (typeof ymlText !== 'string' || !ymlText.trim()) return null;
  const clean = ymlText.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);

  let version = '';
  let mainPath = '';
  let mainSha512 = '';
  let releaseDate;
  let releaseNotes;
  const files = [];

  let inFiles = false;
  let inReleaseNotes = false;
  const notesLines = [];
  let currentFile = null;

  const flushFile = () => {
    if (
      currentFile &&
      currentFile.url &&
      currentFile.sha512 &&
      isSafeRelativeAssetName(currentFile.url)
    ) {
      files.push({
        url: currentFile.url,
        sha512: currentFile.sha512,
        ...(typeof currentFile.size === 'number' && Number.isFinite(currentFile.size)
          ? { size: currentFile.size }
          : {}),
      });
    }
    currentFile = null;
  };

  for (const rawLine of lines) {
    if (inReleaseNotes) {
      if (/^\s+/.test(rawLine) || rawLine.trim() === '') {
        notesLines.push(rawLine.replace(/^ {2}/, ''));
        continue;
      }
      releaseNotes = notesLines.join('\n').trim() || undefined;
      inReleaseNotes = false;
    }

    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;

    if (inFiles) {
      const listMatch = /^\s+-\s*(url|sha512|size):\s*(.*)$/.exec(rawLine);
      if (listMatch) {
        flushFile();
        currentFile = {};
        const key = listMatch[1];
        const val = unquoteYamlScalar(listMatch[2]);
        if (key === 'url') currentFile.url = val;
        else if (key === 'sha512') currentFile.sha512 = val;
        else if (key === 'size') {
          const parsedSize = Number(val);
          if (Number.isFinite(parsedSize) && parsedSize >= 0) currentFile.size = parsedSize;
        }
        continue;
      }
      const propMatch = /^\s{2,}(url|sha512|size):\s*(.*)$/.exec(rawLine);
      if (propMatch && currentFile) {
        const key = propMatch[1];
        const val = unquoteYamlScalar(propMatch[2]);
        if (key === 'url') currentFile.url = val;
        else if (key === 'sha512') currentFile.sha512 = val;
        else if (key === 'size') {
          const parsedSize = Number(val);
          if (Number.isFinite(parsedSize) && parsedSize >= 0) currentFile.size = parsedSize;
        }
        continue;
      }
      if (/^\S/.test(rawLine)) {
        flushFile();
        inFiles = false;
      } else {
        continue;
      }
    }

    const topMatch = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(rawLine);
    if (!topMatch) continue;
    const key = topMatch[1];
    const value = topMatch[2];

    if (key === 'files') {
      inFiles = true;
      continue;
    }
    if (key === 'version') version = unquoteYamlScalar(value);
    else if (key === 'path') mainPath = unquoteYamlScalar(value);
    else if (key === 'sha512') mainSha512 = unquoteYamlScalar(value);
    else if (key === 'releaseDate') releaseDate = unquoteYamlScalar(value);
    else if (key === 'releaseNotes') {
      const trimmedVal = value.trim();
      if (trimmedVal === '|' || trimmedVal === '|-' || trimmedVal === '>' || trimmedVal === '>-') {
        inReleaseNotes = true;
      } else if (trimmedVal) {
        releaseNotes = unquoteYamlScalar(trimmedVal);
      }
    }
  }

  flushFile();
  if (inReleaseNotes && notesLines.length > 0) {
    releaseNotes = notesLines.join('\n').trim() || undefined;
  }

  if (!version || !parseSemver(version)) return null;
  const effectivePath = mainPath || files[0]?.url || '';
  const effectiveSha =
    mainSha512 || files.find((f) => f.url === effectivePath)?.sha512 || files[0]?.sha512 || '';
  if (!effectivePath || !isSafeRelativeAssetName(effectivePath) || !effectiveSha) return null;

  const matchedFile = files.find((f) => f.url === effectivePath) || files[0];
  return {
    version: normalizeVersionString(version),
    path: effectivePath,
    sha512: effectiveSha,
    ...(matchedFile && matchedFile.size !== undefined ? { size: matchedFile.size } : {}),
    ...(releaseDate ? { releaseDate } : {}),
    ...(releaseNotes ? { releaseNotes } : {}),
    files,
  };
}

function parseSha256Sums(text) {
  const out = {};
  if (typeof text !== 'string' || !text.trim()) return out;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const line of lines) {
    const match = /^([A-Fa-f0-9]{64})\s+[* ]?(.+)$/.exec(line.trim());
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const filename = match[2].trim();
    if (isSafeRelativeAssetName(filename)) {
      out[filename] = hash;
    }
  }
  return out;
}

function isDisallowedHostname(hostname) {
  const lower = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (/^(fc|fd|fe80)/i.test(lower)) return true;
  return false;
}

function validateUpdateFeedUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Chưa nhập địa chỉ server cập nhật (HTTPS).' };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { ok: false, error: 'Địa chỉ cập nhật chứa ký tự không hợp lệ.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Địa chỉ server cập nhật không đúng định dạng URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Server cập nhật bắt buộc phải dùng giao thức HTTPS bảo mật.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Không được chèn tài khoản/mật khẩu trực tiếp vào URL cập nhật.' };
  }
  if (!parsed.hostname || isDisallowedHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'Không chấp nhận địa chỉ localhost hoặc mạng nội bộ làm server cập nhật.',
    };
  }
  parsed.hash = '';
  return { ok: true, normalizedUrl: parsed.toString().replace(/\/+$/, '') };
}

function normalizeGitHubRepoSlug(rawRepo) {
  const trimmed = String(rawRepo || '').trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;
  const fromUrl = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i.exec(
    trimmed
  );
  if (fromUrl) return `${fromUrl[1]}/${fromUrl[2]}`;
  const slugMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(trimmed);
  if (slugMatch) return `${slugMatch[1]}/${slugMatch[2]}`;
  return null;
}

function selectWindowsInstallerAsset(assets, preferPortable = false) {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const exeAssets = assets.filter((a) => typeof a?.name === 'string' && /\.exe$/i.test(a.name));
  if (exeAssets.length === 0) return null;

  const setupMatch = exeAssets.find((a) => /setup/i.test(a.name));
  const portableMatch = exeAssets.find((a) => /portable/i.test(a.name));

  if (preferPortable) {
    return portableMatch || setupMatch || exeAssets[0];
  }
  return setupMatch || portableMatch || exeAssets[0];
}

function httpsRequestFollowRedirects(rawUrl, options = {}, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > MAX_REDIRECTS) {
      reject(new Error('Quá nhiều lần chuyển hướng (redirect) khi tải bản cập nhật.'));
      return;
    }
    const validation = validateUpdateFeedUrl(rawUrl);
    if (!validation.ok) {
      reject(new Error(validation.error));
      return;
    }
    const targetUrl = new URL(validation.normalizedUrl);
    const headers = {
      'User-Agent': 'QuanLyTapHoa-Desktop-Updater',
      ...(options.headers || {}),
    };

    const req = https.request(
      targetUrl,
      {
        method: 'GET',
        headers,
        timeout: options.timeoutMs || 20000,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          let nextUrl;
          try {
            nextUrl = new URL(res.headers.location, targetUrl).toString();
          } catch {
            reject(new Error('Địa chỉ chuyển hướng không hợp lệ.'));
            return;
          }
          const nextParsed = new URL(nextUrl);
          const nextHeaders = { ...headers };
          // Never forward Authorization bearer tokens to a different host (e.g. CDN/S3)
          if (nextParsed.origin !== targetUrl.origin) {
            delete nextHeaders.Authorization;
            delete nextHeaders.authorization;
          }
          httpsRequestFollowRedirects(
            nextUrl,
            { ...options, headers: nextHeaders },
            redirectCount + 1
          ).then(resolve, reject);
          return;
        }
        resolve({ res, finalUrl: targetUrl.toString() });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Hết thời gian kết nối tới server cập nhật.'));
    });
    req.on('error', (err) => {
      reject(err);
    });
    req.end();
  });
}

async function fetchUtf8Text(url, headers = {}, maxBytes = MAX_MANIFEST_BYTES) {
  const { res } = await httpsRequestFollowRedirects(url, { headers, timeoutMs: 20000 });
  if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
    res.resume();
    const err = new Error(`Máy chủ cập nhật trả về mã lỗi HTTP ${res.statusCode}.`);
    err.statusCode = res.statusCode;
    throw err;
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    res.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        res.destroy(new Error('Tệp thông tin cập nhật vượt quá dung lượng cho phép.'));
        return;
      }
      chunks.push(chunk);
    });
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    res.on('error', reject);
  });
}

function sanitizeFileNameForDisk(name) {
  const base = path.basename(String(name || '')).replace(/[^A-Za-z0-9._-]/g, '_');
  if (!base || base === '.' || base === '..') return 'QuanLyTapHoa-Setup-update.exe';
  return base.toLowerCase().endsWith('.exe') ? base : `${base}.exe`;
}

function sanitizeVersionForFile(ver) {
  return String(ver || 'unknown').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 40) || 'unknown';
}

function createDesktopUpdater({ app, shell, safeStorage, getMainWindow, getLocalStorePaths }) {
  const userDataDir = app.getPath('userData');
  const configPath = path.join(userDataDir, 'updater-config.json');
  const updatesDir = path.join(userDataDir, 'updates');
  const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  const currentVersion = normalizeVersionString(app.getVersion() || '1.1.0');

  let state = {
    status: 'idle',
    currentVersion,
    isPortable,
    platform: process.platform,
    source: 'github',
    availableVersion: null,
    releaseTag: null,
    releaseName: null,
    releaseDate: null,
    releaseNotes: null,
    assetName: null,
    assetSize: null,
    checksumType: null,
    downloadedFilePath: null,
    lastBackupPath: null,
    progress: null,
    lastCheckedAt: null,
    message: null,
    error: null,
  };

  let pendingAsset = null;
  let activeCheckPromise = null;
  let activeDownloadPromise = null;
  let startupTimer = null;
  let intervalTimer = null;

  function loadRawConfig() {
    let fileCfg = {};
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          fileCfg = parsed;
        }
      }
    } catch {
      fileCfg = {};
    }

    const envFeedUrl = process.env.UPDATE_FEED_URL?.trim() || '';
    const envRepo = process.env.GITHUB_REPO?.trim() || '';

    const source =
      fileCfg.source === 'generic' || fileCfg.source === 'github'
        ? fileCfg.source
        : envFeedUrl
          ? 'generic'
          : 'github';

    return {
      source,
      githubRepo:
        typeof fileCfg.githubRepo === 'string' && fileCfg.githubRepo.trim()
          ? fileCfg.githubRepo.trim()
          : envRepo || DEFAULT_GITHUB_REPO,
      feedUrl:
        typeof fileCfg.feedUrl === 'string' && fileCfg.feedUrl.trim()
          ? fileCfg.feedUrl.trim()
          : envFeedUrl,
      autoCheckOnStart:
        typeof fileCfg.autoCheckOnStart === 'boolean' ? fileCfg.autoCheckOnStart : true,
      silentInstall:
        typeof fileCfg.silentInstall === 'boolean' ? fileCfg.silentInstall : true,
      encryptedToken:
        typeof fileCfg.encryptedToken === 'string' ? fileCfg.encryptedToken : '',
    };
  }

  function resolveAuthToken(rawCfg) {
    if (rawCfg.encryptedToken && safeStorage && safeStorage.isEncryptionAvailable()) {
      try {
        const buf = Buffer.from(rawCfg.encryptedToken, 'base64');
        const decrypted = safeStorage.decryptString(buf).trim();
        if (decrypted) return decrypted;
      } catch {
        // Ignore corrupted encrypted token
      }
    }
    return process.env.GITHUB_TOKEN?.trim() || '';
  }

  function getPublicConfig() {
    const rawCfg = loadRawConfig();
    const hasLocalToken = Boolean(rawCfg.encryptedToken);
    const hasEnvToken = Boolean(process.env.GITHUB_TOKEN?.trim());
    return {
      source: rawCfg.source,
      githubRepo: rawCfg.githubRepo,
      feedUrl: rawCfg.feedUrl,
      autoCheckOnStart: rawCfg.autoCheckOnStart,
      silentInstall: rawCfg.silentInstall,
      hasToken: hasLocalToken || hasEnvToken,
      tokenSource: hasLocalToken ? 'local' : hasEnvToken ? 'env' : 'none',
      canEncryptLocalToken: Boolean(safeStorage && safeStorage.isEncryptionAvailable()),
      isPortable,
      currentVersion,
    };
  }

  function saveConfig(patch) {
    if (!patch || typeof patch !== 'object') {
      return { ok: false, error: 'Dữ liệu cấu hình cập nhật không hợp lệ.' };
    }
    const existing = loadRawConfig();
    const next = { ...existing };

    if (patch.source === 'github' || patch.source === 'generic') {
      next.source = patch.source;
    }
    if (typeof patch.githubRepo === 'string') {
      const cleanSlug = normalizeGitHubRepoSlug(patch.githubRepo);
      if (!cleanSlug) {
        return {
          ok: false,
          error: 'Kho GitHub không hợp lệ. Định dạng đúng: chu-so-huu/ten-repo.',
        };
      }
      next.githubRepo = cleanSlug;
    }
    if (typeof patch.feedUrl === 'string') {
      const trimmed = patch.feedUrl.trim();
      if (!trimmed) {
        next.feedUrl = '';
      } else {
        const check = validateUpdateFeedUrl(trimmed);
        if (!check.ok) {
          return { ok: false, error: check.error };
        }
        next.feedUrl = check.normalizedUrl;
      }
    }
    if (typeof patch.autoCheckOnStart === 'boolean') {
      next.autoCheckOnStart = patch.autoCheckOnStart;
    }
    if (typeof patch.silentInstall === 'boolean') {
      next.silentInstall = patch.silentInstall;
    }

    if (patch.clearToken === true) {
      next.encryptedToken = '';
    } else if (typeof patch.authToken === 'string' && patch.authToken.trim()) {
      const cleanToken = patch.authToken.trim();
      if (/[\r\n\0]/.test(cleanToken)) {
        return { ok: false, error: 'Token chứa ký tự không hợp lệ.' };
      }
      if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
        return {
          ok: false,
          error:
            'Máy tính này chưa hỗ trợ mã hoá token cục bộ. Vui lòng nhập GITHUB_TOKEN trong mục Biến môi trường hệ thống.',
        };
      }
      next.encryptedToken = safeStorage.encryptString(cleanToken).toString('base64');
    }

    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      const tmp = `${configPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, configPath);
      return { ok: true, config: getPublicConfig() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Không lưu được cấu hình cập nhật.',
      };
    }
  }

  function emitState(patch) {
    state = { ...state, ...patch };
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('exe-updater:state', state);
      } catch {
        // Ignore IPC send errors during shutdown
      }
    }
    return state;
  }

  function getBackupsDir() {
    const storePaths = getLocalStorePaths();
    const backupsDir = path.join(storePaths.dataDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    return { backupsDir, storeFilePath: storePaths.storeFilePath };
  }

  function listBackups() {
    try {
      const { backupsDir } = getBackupsDir();
      const files = fs
        .readdirSync(backupsDir)
        .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp'))
        .map((name) => {
          const fullPath = path.join(backupsDir, name);
          const stat = fs.statSync(fullPath);
          return {
            name,
            size: stat.size,
            createdAt: stat.mtime.toISOString(),
          };
        })
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return { ok: true, backupsDir, backups: files };
    } catch (err) {
      return {
        ok: false,
        backupsDir: '',
        backups: [],
        error: err instanceof Error ? err.message : 'Không đọc được danh sách bản sao lưu.',
      };
    }
  }

  function createPreUpdateBackup(targetVersion) {
    try {
      const { backupsDir, storeFilePath } = getBackupsDir();
      if (!fs.existsSync(storeFilePath)) {
        return { ok: true, backupPath: null };
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safeVer = sanitizeVersionForFile(targetVersion);
      const backupFileName = `store-before-v${safeVer}-${stamp}.json`;
      const backupPath = path.join(backupsDir, backupFileName);
      fs.copyFileSync(storeFilePath, backupPath);

      // Keep only the most recent backups
      const all = fs
        .readdirSync(backupsDir)
        .filter((f) => f.startsWith('store-before-') && f.endsWith('.json'))
        .map((name) => ({ name, mtime: fs.statSync(path.join(backupsDir, name)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const old of all.slice(MAX_BACKUPS_TO_KEEP)) {
        try {
          fs.unlinkSync(path.join(backupsDir, old.name));
        } catch {
          // ignore cleanup failure
        }
      }
      return { ok: true, backupPath };
    } catch (err) {
      return {
        ok: false,
        backupPath: null,
        error: err instanceof Error ? err.message : 'Không tạo được bản sao lưu trước khi cập nhật.',
      };
    }
  }

  async function checkGenericFeed(rawCfg, token) {
    const check = validateUpdateFeedUrl(rawCfg.feedUrl);
    if (!check.ok) {
      throw new Error(check.error);
    }
    const baseFeed = check.normalizedUrl;
    const manifestUrl = baseFeed.toLowerCase().endsWith('.yml')
      ? baseFeed
      : `${baseFeed}/latest.yml`;
    const baseDirUrl = baseFeed.toLowerCase().endsWith('.yml')
      ? baseFeed.slice(0, baseFeed.lastIndexOf('/'))
      : baseFeed;

    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const ymlText = await fetchUtf8Text(manifestUrl, headers);
    const manifest = parseLatestYml(ymlText);
    if (!manifest) {
      throw new Error('Tệp latest.yml trên server cập nhật không hợp lệ hoặc thiếu mã SHA-512.');
    }

    const downloadUrl = `${baseDirUrl}/${encodeURIComponent(manifest.path).replace(/%2F/g, '/')}`;
    const hasNewer = isRemoteReleaseNewer({
      currentVersion,
      remoteVersion: manifest.version,
    });

    if (!hasNewer) {
      pendingAsset = null;
      return emitState({
        status: 'up-to-date',
        source: 'generic',
        availableVersion: manifest.version,
        releaseTag: `v${manifest.version}`,
        releaseName: `Phiên bản v${manifest.version}`,
        releaseDate: manifest.releaseDate || null,
        releaseNotes: manifest.releaseNotes || null,
        assetName: manifest.path,
        assetSize: manifest.size || null,
        checksumType: 'sha512',
        downloadedFilePath: null,
        progress: null,
        lastCheckedAt: new Date().toISOString(),
        message: `Phần mềm đang ở phiên bản mới nhất (v${currentVersion}).`,
        error: null,
      });
    }

    pendingAsset = {
      url: downloadUrl,
      name: manifest.path,
      size: manifest.size || null,
      expectedSha512: manifest.sha512,
      expectedSha256: null,
      authToken: token || null,
      isGitHubApiAsset: false,
      version: manifest.version,
    };

    return emitState({
      status: 'available',
      source: 'generic',
      availableVersion: manifest.version,
      releaseTag: `v${manifest.version}`,
      releaseName: `Bản cập nhật v${manifest.version}`,
      releaseDate: manifest.releaseDate || null,
      releaseNotes: manifest.releaseNotes || null,
      assetName: manifest.path,
      assetSize: manifest.size || null,
      checksumType: 'sha512',
      downloadedFilePath: null,
      progress: null,
      lastCheckedAt: new Date().toISOString(),
      message: `Đã tìm thấy bản cập nhật mới v${manifest.version} (hiện tại v${currentVersion}).`,
      error: null,
    });
  }

  async function checkGitHubRelease(rawCfg, token) {
    const repoSlug = normalizeGitHubRepoSlug(rawCfg.githubRepo);
    if (!repoSlug) {
      throw new Error('Kho GitHub không hợp lệ. Định dạng đúng: chu-so-huu/ten-repo.');
    }
    const headers = {
      Accept: 'application/vnd.github+json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const baseApi = `https://api.github.com/repos/${repoSlug}`;
    const apiUrl = `${baseApi}/releases/latest`;
    let releaseJson = null;
    try {
      const body = await fetchUtf8Text(apiUrl, headers);
      releaseJson = JSON.parse(body);
    } catch (err) {
      if (err && err.statusCode === 404) {
        // Fallback: check /releases list in case the newest .exe was published as a pre-release
        try {
          const listBody = await fetchUtf8Text(`${baseApi}/releases?per_page=10`, headers);
          const list = JSON.parse(listBody);
          if (Array.isArray(list)) {
            releaseJson =
              list.find(
                (r) =>
                  r &&
                  !r.draft &&
                  Array.isArray(r.assets) &&
                  r.assets.some((a) => typeof a?.name === 'string' && /\.exe$/i.test(a.name))
              ) || null;
          }
          if (!releaseJson) {
            throw new Error(
              `Kho ${repoSlug}/releases hiện chưa có bản phát hành (Release) nào đính kèm tệp .exe.`
            );
          }
        } catch (fallbackErr) {
          if (fallbackErr && fallbackErr.statusCode === 404) {
            throw new Error(
              token
                ? `Không tìm thấy kho ${repoSlug} hoặc token không có quyền đọc Releases.`
                : `Không tìm thấy kho ${repoSlug} (nếu repo là Private, vui lòng nhập GITHUB_TOKEN).`
            );
          }
          throw fallbackErr;
        }
      } else if (err && err.statusCode === 401) {
        throw new Error('GITHUB_TOKEN không hợp lệ hoặc đã hết hạn.');
      } else if (err && err.statusCode === 403) {
        throw new Error('Vượt hạn mức API GitHub hoặc token thiếu quyền đọc Releases.');
      } else {
        throw err;
      }
    }

    const assets = Array.isArray(releaseJson.assets) ? releaseJson.assets : [];
    const latestYmlAsset = assets.find(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase() === 'latest.yml'
    );
    const sha256Asset = assets.find(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase() === 'sha256sums.txt'
    );

    const fetchAssetText = async (asset) => {
      const useApiUrl = Boolean(token && asset.url);
      const assetUrl = useApiUrl ? asset.url : asset.browser_download_url || asset.url;
      const assetHeaders = useApiUrl
        ? {
            Accept: 'application/octet-stream',
            Authorization: `Bearer ${token}`,
          }
        : {};
      return fetchUtf8Text(assetUrl, assetHeaders);
    };

    let manifest = null;
    if (latestYmlAsset) {
      try {
        manifest = parseLatestYml(await fetchAssetText(latestYmlAsset));
      } catch {
        manifest = null;
      }
    }

    let sha256Map = {};
    if (sha256Asset) {
      try {
        sha256Map = parseSha256Sums(await fetchAssetText(sha256Asset));
      } catch {
        sha256Map = {};
      }
    }

    const releaseTag = String(releaseJson.tag_name || '').trim();
    const remoteVersion = normalizeVersionString(
      (manifest && manifest.version) || releaseTag || ''
    );
    if (!parseSemver(remoteVersion)) {
      throw new Error(`Không đọc được số phiên bản từ bản phát hành "${releaseTag}".`);
    }

    const preferredAsset =
      (manifest && !isPortable
        ? assets.find((a) => a.name === manifest.path)
        : null) || selectWindowsInstallerAsset(assets, isPortable);

    if (!preferredAsset) {
      throw new Error('Bản phát hành mới nhất chưa đính kèm tệp cài đặt Windows (.exe).');
    }

    const hasNewer = isRemoteReleaseNewer({
      currentVersion,
      remoteVersion,
    });

    const expectedSha512 =
      manifest && manifest.path === preferredAsset.name ? manifest.sha512 : null;
    const expectedSha256 = sha256Map[preferredAsset.name] || null;
    const checksumType = expectedSha512 ? 'sha512' : expectedSha256 ? 'sha256' : null;

    if (!hasNewer) {
      pendingAsset = null;
      return emitState({
        status: 'up-to-date',
        source: 'github',
        availableVersion: remoteVersion,
        releaseTag: releaseTag || `v${remoteVersion}`,
        releaseName: releaseJson.name || releaseTag || `v${remoteVersion}`,
        releaseDate: releaseJson.published_at || (manifest && manifest.releaseDate) || null,
        releaseNotes:
          (typeof releaseJson.body === 'string' && releaseJson.body.trim()) ||
          (manifest && manifest.releaseNotes) ||
          null,
        assetName: preferredAsset.name,
        assetSize: preferredAsset.size || (manifest && manifest.size) || null,
        checksumType,
        downloadedFilePath: null,
        progress: null,
        lastCheckedAt: new Date().toISOString(),
        message: `Phần mềm đang ở phiên bản mới nhất (v${currentVersion}).`,
        error: null,
      });
    }

    if (!checksumType) {
      throw new Error(
        'Bản phát hành thiếu tệp kiểm tra toàn vẹn (latest.yml hoặc SHA256SUMS.txt). Hệ thống từ chối tự động cài tệp chưa xác minh.'
      );
    }

    const useApiDownload = Boolean(token && preferredAsset.url);
    pendingAsset = {
      url: useApiDownload
        ? preferredAsset.url
        : preferredAsset.browser_download_url || preferredAsset.url,
      name: preferredAsset.name,
      size: preferredAsset.size || (manifest && manifest.size) || null,
      expectedSha512,
      expectedSha256,
      authToken: token || null,
      isGitHubApiAsset: useApiDownload,
      version: remoteVersion,
    };

    return emitState({
      status: 'available',
      source: 'github',
      availableVersion: remoteVersion,
      releaseTag: releaseTag || `v${remoteVersion}`,
      releaseName: releaseJson.name || `Bản cập nhật v${remoteVersion}`,
      releaseDate: releaseJson.published_at || (manifest && manifest.releaseDate) || null,
      releaseNotes:
        (typeof releaseJson.body === 'string' && releaseJson.body.trim()) ||
        (manifest && manifest.releaseNotes) ||
        null,
      assetName: preferredAsset.name,
      assetSize: preferredAsset.size || (manifest && manifest.size) || null,
      checksumType,
      downloadedFilePath: null,
      progress: null,
      lastCheckedAt: new Date().toISOString(),
      message: `Đã có bản cập nhật mới v${remoteVersion} (hiện tại v${currentVersion}).`,
      error: null,
    });
  }

  async function checkForUpdates({ silent = false } = {}) {
    if (activeCheckPromise) return activeCheckPromise;
    if (activeDownloadPromise) return state;

    const rawCfg = loadRawConfig();
    const token = resolveAuthToken(rawCfg);

    if (!silent) {
      emitState({
        status: 'checking',
        source: rawCfg.source,
        message: 'Đang kiểm tra bản cập nhật mới...',
        error: null,
      });
    }

    activeCheckPromise = (async () => {
      try {
        if (rawCfg.source === 'generic') {
          return await checkGenericFeed(rawCfg, token);
        }
        return await checkGitHubRelease(rawCfg, token);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không kiểm tra được bản cập nhật.';
        if (silent) {
          return emitState({
            lastCheckedAt: new Date().toISOString(),
            error: null,
          });
        }
        return emitState({
          status: 'error',
          source: rawCfg.source,
          lastCheckedAt: new Date().toISOString(),
          message: null,
          error: msg,
        });
      } finally {
        activeCheckPromise = null;
      }
    })();

    return activeCheckPromise;
  }

  async function downloadUpdate() {
    if (activeDownloadPromise) return activeDownloadPromise;
    if (!pendingAsset) {
      return emitState({
        status: 'error',
        error: 'Chưa có thông tin bản cập nhật mới. Vui lòng bấm Kiểm tra bản mới trước.',
      });
    }

    const asset = { ...pendingAsset };
    const safeDiskName = sanitizeFileNameForDisk(asset.name);
    fs.mkdirSync(updatesDir, { recursive: true });
    const finalPath = path.join(updatesDir, safeDiskName);
    const partPath = `${finalPath}.part`;

    emitState({
      status: 'downloading',
      progress: {
        percent: 0,
        transferred: 0,
        total: asset.size || 0,
        speedBytesPerSec: 0,
      },
      message: `Đang tải ${asset.name}...`,
      error: null,
    });

    activeDownloadPromise = (async () => {
      const headers = {};
      if (asset.authToken) {
        headers.Authorization = `Bearer ${asset.authToken}`;
      }
      if (asset.isGitHubApiAsset) {
        headers.Accept = 'application/octet-stream';
      }

      try {
        const { res } = await httpsRequestFollowRedirects(asset.url, {
          headers,
          timeoutMs: 120000,
        });
        if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
          res.resume();
          throw new Error(`Không tải được tệp cài đặt (HTTP ${res.statusCode}).`);
        }

        const headerLen = Number(res.headers['content-length'] || 0);
        const total = asset.size || (Number.isFinite(headerLen) && headerLen > 0 ? headerLen : 0);
        if (total > MAX_INSTALLER_BYTES) {
          res.resume();
          throw new Error('Dung lượng tệp cập nhật vượt quá giới hạn an toàn (500 MB).');
        }

        if (fs.existsSync(partPath)) {
          fs.unlinkSync(partPath);
        }

        const hashAlgo = asset.expectedSha512 ? 'sha512' : 'sha256';
        const hasher = crypto.createHash(hashAlgo);
        const writeStream = fs.createWriteStream(partPath);
        let transferred = 0;
        let lastEmitAt = Date.now();
        let lastBytes = 0;

        await new Promise((resolve, reject) => {
          res.on('data', (chunk) => {
            transferred += chunk.length;
            if (transferred > MAX_INSTALLER_BYTES) {
              res.destroy(new Error('Tệp tải về vượt quá giới hạn an toàn (500 MB).'));
              return;
            }
            hasher.update(chunk);
            const now = Date.now();
            if (now - lastEmitAt >= 150) {
              const dtSec = Math.max(0.15, (now - lastEmitAt) / 1000);
              const speedBytesPerSec = Math.round((transferred - lastBytes) / dtSec);
              const percent = total > 0 ? Math.min(99, Math.round((transferred / total) * 100)) : 0;
              emitState({
                status: 'downloading',
                progress: {
                  percent,
                  transferred,
                  total,
                  speedBytesPerSec,
                },
              });
              lastEmitAt = now;
              lastBytes = transferred;
            }
          });
          writeStream.on('finish', resolve);
          writeStream.on('error', reject);
          res.on('error', reject);
          res.pipe(writeStream);
        });

        // Verify cryptographic integrity before allowing execution
        if (asset.expectedSha512) {
          const actualB64 = hasher.digest('base64');
          const expectedBuf = Buffer.from(asset.expectedSha512, 'base64');
          const actualBuf = Buffer.from(actualB64, 'base64');
          if (
            expectedBuf.length !== actualBuf.length ||
            !crypto.timingSafeEqual(expectedBuf, actualBuf)
          ) {
            throw new Error(
              'Mã kiểm tra SHA-512 không khớp. Tệp tải về có thể bị lỗi mạng hoặc bị thay đổi nên đã bị huỷ.'
            );
          }
        } else if (asset.expectedSha256) {
          const actualHex = hasher.digest('hex').toLowerCase();
          const expectedHex = asset.expectedSha256.toLowerCase();
          const expectedBuf = Buffer.from(expectedHex, 'hex');
          const actualBuf = Buffer.from(actualHex, 'hex');
          if (
            expectedBuf.length !== actualBuf.length ||
            !crypto.timingSafeEqual(expectedBuf, actualBuf)
          ) {
            throw new Error(
              'Mã kiểm tra SHA-256 không khớp. Tệp tải về có thể bị lỗi mạng hoặc bị thay đổi nên đã bị huỷ.'
            );
          }
        } else {
          throw new Error('Thiếu mã băm xác minh tệp cài đặt.');
        }

        if (fs.existsSync(finalPath)) {
          fs.unlinkSync(finalPath);
        }
        fs.renameSync(partPath, finalPath);

        return emitState({
          status: 'ready',
          downloadedFilePath: finalPath,
          progress: {
            percent: 100,
            transferred,
            total: total || transferred,
            speedBytesPerSec: 0,
          },
          message: `Đã tải & xác minh an toàn (${hashAlgo.toUpperCase()}) bản v${asset.version}. Sẵn sàng cài đặt.`,
          error: null,
        });
      } catch (err) {
        try {
          if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        } catch {
          // ignore cleanup failure
        }
        return emitState({
          status: 'error',
          progress: null,
          downloadedFilePath: null,
          message: null,
          error: err instanceof Error ? err.message : 'Tải bản cập nhật thất bại.',
        });
      } finally {
        activeDownloadPromise = null;
      }
    })();

    return activeDownloadPromise;
  }

  async function installAndRestart() {
    if (process.platform !== 'win32') {
      return {
        ok: false,
        error: 'Chức năng cài đặt tự động .exe chỉ hoạt động trên máy tính Windows.',
      };
    }
    const installerPath = state.downloadedFilePath;
    if (!installerPath || !fs.existsSync(installerPath)) {
      return {
        ok: false,
        error: 'Không tìm thấy tệp cài đặt đã tải. Vui lòng tải lại bản cập nhật.',
      };
    }
    const resolvedInstaller = path.resolve(installerPath);
    const resolvedUpdatesDir = path.resolve(updatesDir);
    if (!resolvedInstaller.startsWith(resolvedUpdatesDir + path.sep)) {
      return {
        ok: false,
        error: 'Đường dẫn tệp cài đặt không nằm trong thư mục cập nhật an toàn.',
      };
    }

    const backup = createPreUpdateBackup(state.availableVersion || 'next');
    if (!backup.ok) {
      return {
        ok: false,
        error: `Đã tạm dừng cập nhật để bảo vệ dữ liệu: ${backup.error}`,
      };
    }

    emitState({
      lastBackupPath: backup.backupPath,
    });

    if (isPortable) {
      try {
        shell.showItemInFolder(resolvedInstaller);
      } catch {
        // ignore folder open error
      }
      return {
        ok: true,
        portable: true,
        backupPath: backup.backupPath,
        installerPath: resolvedInstaller,
        message:
          'Bạn đang chạy bản Portable. Đã sao lưu dữ liệu và mở thư mục chứa tệp .exe mới — hãy đóng phần mềm và thay thế tệp cũ bằng tệp vừa tải.',
      };
    }

    const rawCfg = loadRawConfig();
    const args = rawCfg.silentInstall ? ['/S', '--updated'] : ['--updated'];

    emitState({
      status: 'installing',
      message: 'Đang khởi chạy bộ cài bản mới và khởi động lại phần mềm...',
      error: null,
    });

    try {
      const child = spawn(resolvedInstaller, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      setTimeout(() => {
        app.quit();
      }, 600);
      return {
        ok: true,
        portable: false,
        backupPath: backup.backupPath,
        message: 'Đã sao lưu dữ liệu và bắt đầu cài đặt bản mới. Phần mềm sẽ tự đóng và mở lại.',
      };
    } catch (err) {
      emitState({
        status: 'ready',
        error: err instanceof Error ? err.message : 'Không khởi chạy được bộ cài cập nhật.',
      });
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Không khởi chạy được bộ cài cập nhật.',
      };
    }
  }

  async function openBackupsFolder() {
    try {
      const { backupsDir } = getBackupsDir();
      const errMsg = await shell.openPath(backupsDir);
      return !errMsg;
    } catch {
      return false;
    }
  }

  function scheduleAutoChecks() {
    const rawCfg = loadRawConfig();
    if (!rawCfg.autoCheckOnStart) return;
    if (startupTimer) clearTimeout(startupTimer);
    if (intervalTimer) clearInterval(intervalTimer);

    startupTimer = setTimeout(() => {
      void checkForUpdates({ silent: true });
    }, AUTO_CHECK_STARTUP_DELAY_MS);
    if (typeof startupTimer.unref === 'function') startupTimer.unref();

    intervalTimer = setInterval(() => {
      void checkForUpdates({ silent: true });
    }, AUTO_CHECK_INTERVAL_MS);
    if (typeof intervalTimer.unref === 'function') intervalTimer.unref();
  }

  function stopAutoChecks() {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    if (intervalTimer) {
      clearInterval(intervalTimer);
      intervalTimer = null;
    }
  }

  function registerIpc(ipcMain) {
    ipcMain.handle('exe-updater:get-state', () => state);
    ipcMain.handle('exe-updater:get-config', () => getPublicConfig());
    ipcMain.handle('exe-updater:save-config', (_event, patch) => {
      const res = saveConfig(patch);
      if (res.ok) {
        if (res.config.autoCheckOnStart) scheduleAutoChecks();
        else stopAutoChecks();
      }
      return res;
    });
    ipcMain.handle('exe-updater:check', () => checkForUpdates({ silent: false }));
    ipcMain.handle('exe-updater:download', () => downloadUpdate());
    ipcMain.handle('exe-updater:install', () => installAndRestart());
    ipcMain.handle('exe-updater:list-backups', () => listBackups());
    ipcMain.handle('exe-updater:open-backups-folder', () => openBackupsFolder());
  }

  return {
    getState: () => state,
    registerIpc,
    scheduleAutoChecks,
    stopAutoChecks,
  };
}

module.exports = {
  createDesktopUpdater,
  // Export pure helpers so unit tests can verify runtime .cjs parity directly
  __helpers: {
    parseSemver,
    compareSemver,
    isRemoteReleaseNewer,
    parseLatestYml,
    parseSha256Sums,
    validateUpdateFeedUrl,
    normalizeGitHubRepoSlug,
    selectWindowsInstallerAsset,
  },
};
