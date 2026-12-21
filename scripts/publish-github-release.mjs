import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_REPO = 'Leegin01/QuanLyTapHoa';
const GITHUB_API_VERSION = '2022-11-28';

export function parseRepoSlug(rawRepo) {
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

export function normalizeTag(rawTag, version) {
  const clean = String(rawTag || '').trim();
  if (clean) {
    if (/[\r\n\0\s]/.test(clean)) {
      throw new Error(`Tag "${clean}" chứa ký tự không hợp lệ.`);
    }
    return clean;
  }
  const cleanVer = String(version || '').trim().replace(/^v/i, '');
  if (!cleanVer) {
    throw new Error('Không đọc được phiên bản (version) từ package.json.');
  }
  return `v${cleanVer}`;
}

export function computeFileHashes(filePath) {
  const sha256 = crypto.createHash('sha256');
  const sha512 = crypto.createHash('sha512');
  const buf = fs.readFileSync(filePath);
  sha256.update(buf);
  sha512.update(buf);
  return {
    size: buf.length,
    sha256Hex: sha256.digest('hex'),
    sha512Base64: sha512.digest('base64'),
  };
}

/**
 * Rebuilds SHA256SUMS.txt and updates/creates release/latest.yml so sha512 & size
 * always match the FINAL (post-signing) Windows .exe binaries on disk.
 */
export function refreshReleaseChecksums({ releaseDir, version, releaseDateIso }) {
  if (!fs.existsSync(releaseDir)) {
    throw new Error(`Không tìm thấy thư mục phát hành: ${releaseDir}`);
  }

  const exeFiles = fs
    .readdirSync(releaseDir)
    .filter((f) => /\.exe$/i.test(f) && fs.statSync(path.join(releaseDir, f)).isFile())
    .sort((a, b) => a.localeCompare(b));

  if (exeFiles.length === 0) {
    throw new Error(`Chưa có tệp .exe nào trong thư mục ${releaseDir}. Hãy chạy build trước.`);
  }

  const hashesByName = new Map();
  const sha256Lines = [];
  for (const name of exeFiles) {
    const info = computeFileHashes(path.join(releaseDir, name));
    hashesByName.set(name, info);
    sha256Lines.push(`${info.sha256Hex}  ${name}`);
  }

  const sha256SumsPath = path.join(releaseDir, 'SHA256SUMS.txt');
  fs.writeFileSync(sha256SumsPath, `${sha256Lines.join('\n')}\n`, 'utf8');

  const setupName = exeFiles.find((n) => /setup/i.test(n)) || exeFiles[0];
  const setupInfo = hashesByName.get(setupName);
  const latestYmlPath = path.join(releaseDir, 'latest.yml');
  const cleanVersion = String(version || '').trim().replace(/^v/i, '') || '1.0.0';
  const effectiveDate = releaseDateIso || new Date().toISOString();

  // Preserve releaseDate if latest.yml already existed and caller didn't override it
  let preservedDate = effectiveDate;
  if (!releaseDateIso && fs.existsSync(latestYmlPath)) {
    const existing = fs.readFileSync(latestYmlPath, 'utf8');
    const dateMatch = /^releaseDate:\s*['"]?([^'"\r\n]+)['"]?/m.exec(existing);
    if (dateMatch && dateMatch[1].trim()) {
      preservedDate = dateMatch[1].trim();
    }
  }

  const ymlLines = [
    `version: ${cleanVersion}`,
    'files:',
    `  - url: ${setupName}`,
    `    sha512: ${setupInfo.sha512Base64}`,
    `    size: ${setupInfo.size}`,
    `path: ${setupName}`,
    `sha512: ${setupInfo.sha512Base64}`,
    `releaseDate: '${preservedDate}'`,
  ];
  fs.writeFileSync(latestYmlPath, `${ymlLines.join('\n')}\n`, 'utf8');

  return {
    exeFiles,
    setupName,
    setupInfo,
    sha256SumsPath,
    latestYmlPath,
  };
}

export function collectReleaseAssets(releaseDir) {
  if (!fs.existsSync(releaseDir)) return [];
  const allowed = fs.readdirSync(releaseDir).filter((name) => {
    const full = path.join(releaseDir, name);
    if (!fs.statSync(full).isFile()) return false;
    return (
      /\.exe$/i.test(name) ||
      /\.cer$/i.test(name) ||
      /\.blockmap$/i.test(name) ||
      name.toLowerCase() === 'latest.yml' ||
      name.toLowerCase() === 'sha256sums.txt'
    );
  });
  return allowed.sort((a, b) => a.localeCompare(b));
}

function getContentTypeForAsset(filename) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'application/x-yaml';
  if (lower.endsWith('.txt')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function resolveGitHubToken() {
  const envToken = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
  if (envToken) return envToken;
  try {
    const out = execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out) return out;
  } catch {
    // GitHub CLI not installed or not authenticated
  }
  return '';
}

function parseArgs(argv) {
  const opts = {
    repo: process.env.GITHUB_REPO?.trim() || DEFAULT_REPO,
    tag: '',
    title: '',
    notes: '',
    releaseDir: path.join(DEFAULT_ROOT_DIR, 'release'),
    checksumsOnly: false,
    dryRun: false,
    draft: false,
    prerelease: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--checksums-only') opts.checksumsOnly = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--draft') opts.draft = true;
    else if (arg === '--prerelease') opts.prerelease = true;
    else if (arg === '--repo' && argv[i + 1]) opts.repo = argv[++i];
    else if (arg === '--tag' && argv[i + 1]) opts.tag = argv[++i];
    else if (arg === '--title' && argv[i + 1]) opts.title = argv[++i];
    else if (arg === '--notes' && argv[i + 1]) opts.notes = argv[++i];
    else if (arg === '--dir' && argv[i + 1]) opts.releaseDir = path.resolve(argv[++i]);
  }
  return opts;
}

async function githubApiJson(url, token, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'User-Agent': 'QuanLyTapHoa-Release-Publisher',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, text };
}

async function ensureRelease({ repoSlug, tag, title, notes, token, draft, prerelease }) {
  const baseUrl = `https://api.github.com/repos/${repoSlug}/releases`;
  const existing = await githubApiJson(`${baseUrl}/tags/${encodeURIComponent(tag)}`, token);
  if (existing.ok && existing.json?.id) {
    console.log(`Da tim thay Release hien co cho tag ${tag} — se cap nhat file dinh kem.`);
    return existing.json;
  }

  const created = await githubApiJson(baseUrl, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: tag,
      name: title,
      body: notes || `Ban phat hanh Windows (.exe) ${tag} — ho tro tu dong cap nhat qua latest.yml & SHA256SUMS.txt.`,
      draft,
      prerelease,
      make_latest: draft || prerelease ? 'false' : 'true',
      generate_release_notes: !notes,
    }),
  });
  if (!created.ok || !created.json?.id) {
    throw new Error(
      `Khong tao duoc GitHub Release (${created.status}): ${created.json?.message || created.text}`
    );
  }
  return created.json;
}

async function uploadReleaseAsset({ repoSlug, release, filePath, token }) {
  const fileName = path.basename(filePath);
  const existingAsset = Array.isArray(release.assets)
    ? release.assets.find((a) => a.name === fileName)
    : null;

  if (existingAsset?.id) {
    const del = await githubApiJson(
      `https://api.github.com/repos/${repoSlug}/releases/assets/${existingAsset.id}`,
      token,
      { method: 'DELETE' }
    );
    if (!del.ok && del.status !== 404) {
      throw new Error(`Khong xoa duoc asset cu "${fileName}" (${del.status}).`);
    }
  }

  const uploadBase = String(release.upload_url || '').replace(/\{.*$/, '');
  const uploadUrl = `${uploadBase}?name=${encodeURIComponent(fileName)}`;
  const body = fs.readFileSync(filePath);
  const sizeMb = (body.length / (1024 * 1024)).toFixed(2);
  console.log(`  -> Dang tai len ${fileName} (${sizeMb} MB)...`);

  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'User-Agent': 'QuanLyTapHoa-Release-Publisher',
      'Content-Type': getContentTypeForAsset(fileName),
      'Content-Length': String(body.length),
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Tai len "${fileName}" that bai (HTTP ${res.status}): ${errText}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pkgPath = path.join(DEFAULT_ROOT_DIR, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = String(pkg.version || '1.0.0').trim();

  const refreshed = refreshReleaseChecksums({
    releaseDir: opts.releaseDir,
    version,
  });
  console.log(
    `Da cap nhat latest.yml (${refreshed.setupName}, SHA-512) & SHA256SUMS.txt (${refreshed.exeFiles.length} file .exe).`
  );

  if (opts.checksumsOnly) return;

  const repoSlug = parseRepoSlug(opts.repo);
  if (!repoSlug) {
    throw new Error(`Kho GitHub khong hop le: "${opts.repo}". Dinh dang dung: owner/repo.`);
  }
  const tag = normalizeTag(opts.tag, version);
  const title = opts.title.trim() || `Quản Lý Tạp Hoá Windows (.exe) ${tag}`;
  const assets = collectReleaseAssets(opts.releaseDir);

  if (opts.dryRun) {
    console.log(`[DRY-RUN] Repo: ${repoSlug} | Tag: ${tag} | Title: ${title}`);
    console.log(`[DRY-RUN] Se tai len ${assets.length} file:`);
    for (const name of assets) {
      const sz = fs.statSync(path.join(opts.releaseDir, name)).size;
      console.log(`  - ${name} (${(sz / (1024 * 1024)).toFixed(2)} MB)`);
    }
    return;
  }

  const token = resolveGitHubToken();
  if (!token) {
    throw new Error(
      'Thieu quyen truy cap GitHub. Hay chay "gh auth login" HOAC dat bien moi truong GITHUB_TOKEN (co quyen Contents: Read & Write) truoc khi chay lenh nay.'
    );
  }

  console.log(`Dang tao/cap nhat GitHub Release "${tag}" tren ${repoSlug}...`);
  const release = await ensureRelease({
    repoSlug,
    tag,
    title,
    notes: opts.notes,
    token,
    draft: opts.draft,
    prerelease: opts.prerelease,
  });

  for (const name of assets) {
    await uploadReleaseAsset({
      repoSlug,
      release,
      filePath: path.join(opts.releaseDir, name),
      token,
    });
  }

  console.log(`HOAN TAT! Da day ${assets.length} file len GitHub Release:`);
  console.log(`  ${release.html_url}`);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error(`[LOI] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
