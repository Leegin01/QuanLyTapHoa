export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  raw: string;
}

export interface LatestYmlFile {
  url: string;
  sha512: string;
  size?: number;
}

export interface LatestYmlManifest {
  version: string;
  path: string;
  sha512: string;
  size?: number;
  releaseDate?: string;
  releaseNotes?: string;
  files: LatestYmlFile[];
}

export interface GitHubReleaseAssetLike {
  name: string;
  url: string;
  browser_download_url?: string;
  size?: number;
}

export interface ExeUpdateValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
}

export function normalizeVersionString(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^v(?=\d)/i, '');
}

export function parseSemver(raw: string | null | undefined): ParsedSemver | null {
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
  const prerelease = match[4]
    ? match[4].split('.').filter((part) => part.length > 0)
    : [];
  return { major, minor, patch, prerelease, raw: cleaned };
}

function comparePrereleaseIdentifiers(a: string, b: string): number {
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

export function compareSemver(a: string | null | undefined, b: string | null | undefined): number {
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

function extractWinBuildNumber(version: string | null | undefined): number | null {
  const parsed = parseSemver(version);
  if (!parsed) return null;
  if (parsed.prerelease.length === 2 && parsed.prerelease[0].toLowerCase() === 'win') {
    const num = Number(parsed.prerelease[1]);
    return Number.isSafeInteger(num) ? num : null;
  }
  return null;
}

/**
 * Determines whether a remote release should be offered to an installed Windows .exe.
 * Handles CI tags like `v1.1.0-win.42` gracefully when package.json version is `1.1.0`.
 */
export function isRemoteReleaseNewer(params: {
  currentVersion: string;
  remoteVersion: string;
  localBuildNumber?: number | null;
}): boolean {
  const current = parseSemver(params.currentVersion);
  const remote = parseSemver(params.remoteVersion);
  if (!current || !remote) return false;

  const coreDiff = (() => {
    if (remote.major !== current.major) return remote.major > current.major ? 1 : -1;
    if (remote.minor !== current.minor) return remote.minor > current.minor ? 1 : -1;
    if (remote.patch !== current.patch) return remote.patch > current.patch ? 1 : -1;
    return 0;
  })();

  if (coreDiff > 0) return true;
  if (coreDiff < 0) return false;

  const remoteBuild = extractWinBuildNumber(params.remoteVersion);
  const localBuild =
    typeof params.localBuildNumber === 'number' && Number.isSafeInteger(params.localBuildNumber)
      ? params.localBuildNumber
      : extractWinBuildNumber(params.currentVersion);

  if (remoteBuild !== null && localBuild !== null) {
    return remoteBuild > localBuild;
  }

  // Avoid infinite update loops when installed app only carries base version (e.g. 1.1.0)
  // and remote tag is an automated CI build for the same base version (e.g. 1.1.0-win.42).
  if (remoteBuild !== null && localBuild === null && current.prerelease.length === 0) {
    return false;
  }

  return compareSemver(params.remoteVersion, params.currentVersion) > 0;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isSafeRelativeAssetName(name: string): boolean {
  if (!name || name.length > 260) return false;
  if (/[\r\n\0\\]/.test(name)) return false;
  if (name.startsWith('/') || name.startsWith('.')) return false;
  if (name.includes('..')) return false;
  return true;
}

/**
 * Parses standard electron-builder `latest.yml` output without external YAML dependencies.
 */
export function parseLatestYml(ymlText: string): LatestYmlManifest | null {
  if (typeof ymlText !== 'string' || !ymlText.trim()) return null;
  const clean = ymlText.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);

  let version = '';
  let mainPath = '';
  let mainSha512 = '';
  let releaseDate: string | undefined;
  let releaseNotes: string | undefined;
  const files: LatestYmlFile[] = [];

  let inFiles = false;
  let inReleaseNotes = false;
  const notesLines: string[] = [];
  let currentFile: Partial<LatestYmlFile> | null = null;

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
    if (key === 'version') {
      version = unquoteYamlScalar(value);
    } else if (key === 'path') {
      mainPath = unquoteYamlScalar(value);
    } else if (key === 'sha512') {
      mainSha512 = unquoteYamlScalar(value);
    } else if (key === 'releaseDate') {
      releaseDate = unquoteYamlScalar(value);
    } else if (key === 'releaseNotes') {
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
  const effectiveSha = mainSha512 || files.find((f) => f.url === effectivePath)?.sha512 || files[0]?.sha512 || '';
  if (!effectivePath || !isSafeRelativeAssetName(effectivePath) || !effectiveSha) return null;

  const matchedFile = files.find((f) => f.url === effectivePath) || files[0];
  return {
    version: normalizeVersionString(version),
    path: effectivePath,
    sha512: effectiveSha,
    ...(matchedFile?.size !== undefined ? { size: matchedFile.size } : {}),
    ...(releaseDate ? { releaseDate } : {}),
    ...(releaseNotes ? { releaseNotes } : {}),
    files,
  };
}

/**
 * Parses SHA256SUMS.txt output (`<64-hex>  <filename>`).
 */
export function parseSha256Sums(text: string): Record<string, string> {
  const out: Record<string, string> = {};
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

function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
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

/**
 * Validates that a remote update feed URL is strictly HTTPS and non-private (SSRF-safe).
 */
export function validateUpdateFeedUrl(rawUrl: string): ExeUpdateValidationResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Chưa nhập địa chỉ server cập nhật (HTTPS).' };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { ok: false, error: 'Địa chỉ cập nhật chứa ký tự không hợp lệ.' };
  }
  let parsed: URL;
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
    return { ok: false, error: 'Không chấp nhận địa chỉ localhost hoặc mạng nội bộ làm server cập nhật.' };
  }
  parsed.hash = '';
  const normalized = parsed.toString().replace(/\/+$/, '');
  return { ok: true, normalizedUrl: normalized };
}

export function normalizeGitHubRepoSlug(rawRepo: string | null | undefined): string | null {
  const trimmed = String(rawRepo || '').trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;
  const fromUrl = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i.exec(
    trimmed
  );
  if (fromUrl) {
    return `${fromUrl[1]}/${fromUrl[2]}`;
  }
  const slugMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(trimmed);
  if (slugMatch) {
    return `${slugMatch[1]}/${slugMatch[2]}`;
  }
  return null;
}

export function selectWindowsInstallerAsset<T extends GitHubReleaseAssetLike>(
  assets: T[],
  preferPortable = false
): T | null {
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

export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
