import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  slug: string;
  repoUrl: string;
  branch: string;
}

export interface WindowsReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  kind: 'setup_exe' | 'portable_exe' | 'certificate' | 'checksum' | 'other';
}

export interface WindowsReleaseInfo {
  tagName: string;
  name: string;
  publishedAt: string | null;
  releaseUrl: string;
  setupExeUrl: string | null;
  portableExeUrl: string | null;
  certificateUrl: string | null;
  checksumUrl: string | null;
  assets: WindowsReleaseAsset[];
}

export interface GitHubCheckResult {
  ok: boolean;
  repoSlug: string;
  repoUrl: string;
  branch: string;
  localVersion: string;
  localCommitSha: string | null;
  localGitAvailable: boolean;
  remoteVersion: string | null;
  latestCommitSha: string | null;
  latestCommitShort: string | null;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
  latestCommitAuthor: string | null;
  defaultBranch: string | null;
  hasUpdate: boolean;
  zipDownloadUrl: string;
  windowsRelease: WindowsReleaseInfo | null;
  message: string;
}

export const DEFAULT_GITHUB_REPO = 'Leegin01/QuanLyTapHoa';

const VALID_SEGMENT = /^[A-Za-z0-9._-]+$/;
const VALID_BRANCH = /^[A-Za-z0-9._/-]+$/;

export function parseGitHubRepoInput(
  rawRepo: string,
  rawBranch = 'main'
): ParsedGitHubRepo {
  const trimmed = String(rawRepo || '').trim() || DEFAULT_GITHUB_REPO;
  if (!trimmed) {
    throw new Error('Vui lòng nhập tên kho GitHub (VD: Leegin01/QuanLyTapHoa).');
  }

  let slug = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error('Đường dẫn GitHub không hợp lệ.');
    }
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
      throw new Error('Chỉ hỗ trợ kết nối chính thức tới tên miền https://github.com.');
    }
    slug = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  } else {
    slug = trimmed
      .replace(/^github\.com\//i, '')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.git$/i, '');
  }

  const parts = slug.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('Kho GitHub phải có dạng "chu-so-huu/ten-repo" (VD: nguyenminhtam/tap-hoa).');
  }

  const [owner, repo] = parts;
  if (
    !VALID_SEGMENT.test(owner) ||
    !VALID_SEGMENT.test(repo) ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..'
  ) {
    throw new Error('Tên chủ sở hữu hoặc tên repo GitHub chứa ký tự không hợp lệ.');
  }

  const branch = String(rawBranch || 'main').trim() || 'main';
  if (
    !VALID_BRANCH.test(branch) ||
    branch.includes('..') ||
    branch.startsWith('-') ||
    branch.startsWith('/') ||
    branch.endsWith('/')
  ) {
    throw new Error('Tên nhánh (branch) GitHub không hợp lệ.');
  }

  return {
    owner,
    repo,
    slug: `${owner}/${repo}`,
    repoUrl: `https://github.com/${owner}/${repo}`,
    branch,
  };
}

function getLocalPackageVersion(rootDir: string): string {
  try {
    const pkgPath = path.join(rootDir, 'package.json');
    const raw = fs.readFileSync(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : '1.1.0';
  } catch {
    return '1.1.0';
  }
}

async function getLocalGitInfo(rootDir: string): Promise<{
  available: boolean;
  commitSha: string | null;
}> {
  const gitDir = path.join(rootDir, '.git');
  if (!fs.existsSync(gitDir)) {
    return { available: false, commitSha: null };
  }
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
      cwd: rootDir,
      timeout: 5000,
    });
    return {
      available: true,
      commitSha: stdout.trim() || null,
    };
  } catch {
    return { available: false, commitSha: null };
  }
}

function compareSemver(a: string | null, b: string | null): number {
  if (!a || !b) return 0;
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'QuanLyTapHoa-Updater/1.0',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function checkGitHubUpdate(
  rootDir: string,
  rawRepo: string,
  rawBranch?: string
): Promise<GitHubCheckResult> {
  const parsed = parseGitHubRepoInput(rawRepo, rawBranch);
  const localVersion = getLocalPackageVersion(rootDir);
  const localGit = await getLocalGitInfo(rootDir);
  const headers = githubHeaders();

  const repoApiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
  const repoResp = await fetch(repoApiUrl, {
    headers,
    signal: AbortSignal.timeout(10000),
  });

  if (!repoResp.ok) {
    if (repoResp.status === 404) {
      throw new Error(
        `Không tìm thấy kho GitHub "${parsed.slug}" (hoặc kho đang đặt ở chế độ Private — nếu là repo riêng tư, cần khai báo GITHUB_TOKEN trong Secrets).`
      );
    }
    if (repoResp.status === 403 || repoResp.status === 429) {
      throw new Error('GitHub API đang giới hạn lượt truy cập tạm thời. Vui lòng thử lại sau ít phút.');
    }
    throw new Error(`Không thể kiểm tra GitHub (mã lỗi ${repoResp.status}).`);
  }

  const repoJson = (await repoResp.json()) as { default_branch?: string };
  const targetBranch = rawBranch?.trim()
    ? parsed.branch
    : repoJson.default_branch || parsed.branch;

  const commitApiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits/${encodeURIComponent(targetBranch)}`;
  const commitResp = await fetch(commitApiUrl, {
    headers,
    signal: AbortSignal.timeout(10000),
  });

  if (!commitResp.ok) {
    throw new Error(
      `Không tìm thấy nhánh "${targetBranch}" trên kho "${parsed.slug}". Hãy kiểm tra lại tên nhánh (main hoặc master).`
    );
  }

  const commitJson = (await commitResp.json()) as {
    sha?: string;
    commit?: {
      message?: string;
      author?: { name?: string; date?: string };
    };
  };

  let remoteVersion: string | null = null;
  try {
    const pkgApiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents/package.json?ref=${encodeURIComponent(targetBranch)}`;
    const pkgResp = await fetch(pkgApiUrl, {
      headers,
      signal: AbortSignal.timeout(7000),
    });
    if (pkgResp.ok) {
      const pkgData = (await pkgResp.json()) as { content?: string; encoding?: string };
      if (pkgData.content && pkgData.encoding === 'base64') {
        const decoded = Buffer.from(pkgData.content, 'base64').toString('utf8');
        const pkgObj = JSON.parse(decoded) as { version?: string };
        if (typeof pkgObj.version === 'string') {
          remoteVersion = pkgObj.version.trim();
        }
      }
    }
  } catch {
    // package.json lookup is optional
  }

  let windowsRelease: WindowsReleaseInfo | null = null;
  try {
    const releaseApiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/releases/latest`;
    const releaseResp = await fetch(releaseApiUrl, {
      headers,
      signal: AbortSignal.timeout(7000),
    });
    if (releaseResp.ok) {
      const rel = (await releaseResp.json()) as {
        tag_name?: string;
        name?: string;
        published_at?: string;
        html_url?: string;
        assets?: Array<{
          name?: string;
          size?: number;
          browser_download_url?: string;
        }>;
      };
      const safeAssets: WindowsReleaseAsset[] = (rel.assets ?? [])
        .filter(
          (a) =>
            typeof a.name === 'string' &&
            typeof a.browser_download_url === 'string' &&
            /^https:\/\/github\.com\//i.test(a.browser_download_url)
        )
        .map((a) => {
          const name = String(a.name);
          const lower = name.toLowerCase();
          let kind: WindowsReleaseAsset['kind'] = 'other';
          if (lower.endsWith('.exe') && lower.includes('portable')) {
            kind = 'portable_exe';
          } else if (lower.endsWith('.exe')) {
            kind = 'setup_exe';
          } else if (lower.endsWith('.cer') || lower.endsWith('.crt')) {
            kind = 'certificate';
          } else if (lower.includes('sha256') || lower.endsWith('.txt')) {
            kind = 'checksum';
          }
          return {
            name,
            size: Number(a.size) || 0,
            downloadUrl: String(a.browser_download_url),
            kind,
          };
        });

      const setupExe = safeAssets.find((a) => a.kind === 'setup_exe');
      const portableExe = safeAssets.find((a) => a.kind === 'portable_exe');
      const certAsset = safeAssets.find((a) => a.kind === 'certificate');
      const checksumAsset = safeAssets.find((a) => a.kind === 'checksum');

      if (rel.tag_name && rel.html_url) {
        windowsRelease = {
          tagName: rel.tag_name,
          name: rel.name || rel.tag_name,
          publishedAt: rel.published_at ?? null,
          releaseUrl: /^https:\/\/github\.com\//i.test(rel.html_url)
            ? rel.html_url
            : `${parsed.repoUrl}/releases`,
          setupExeUrl: setupExe?.downloadUrl ?? null,
          portableExeUrl: portableExe?.downloadUrl ?? null,
          certificateUrl: certAsset?.downloadUrl ?? null,
          checksumUrl: checksumAsset?.downloadUrl ?? null,
          assets: safeAssets,
        };
      }
    }
  } catch {
    // GitHub releases lookup is optional
  }

  const latestSha = commitJson.sha ?? null;
  const latestShort = latestSha ? latestSha.slice(0, 7) : null;
  const latestMsg = commitJson.commit?.message?.split('\n')[0] ?? null;
  const latestDate = commitJson.commit?.author?.date ?? null;
  const latestAuthor = commitJson.commit?.author?.name ?? null;

  const hasNewerVersion = compareSemver(remoteVersion, localVersion) > 0;
  const hasDifferentCommit =
    Boolean(localGit.commitSha && latestSha && localGit.commitSha !== latestSha);
  const hasUpdate = hasNewerVersion || hasDifferentCommit;

  const zipDownloadUrl = `${parsed.repoUrl}/archive/refs/heads/${encodeURIComponent(targetBranch)}.zip`;

  const message = hasUpdate
    ? `Đã tìm thấy bản cập nhật mới từ ${parsed.slug} (${remoteVersion ? `v${remoteVersion} · ` : ''}commit ${latestShort}).`
    : `Đã kết nối ${parsed.slug} (${targetBranch}) · commit mới nhất ${latestShort ?? '—'}${remoteVersion ? ` · phiên bản v${remoteVersion}` : ''}.`;

  return {
    ok: true,
    repoSlug: parsed.slug,
    repoUrl: parsed.repoUrl,
    branch: targetBranch,
    localVersion,
    localCommitSha: localGit.commitSha,
    localGitAvailable: localGit.available,
    remoteVersion,
    latestCommitSha: latestSha,
    latestCommitShort: latestShort,
    latestCommitMessage: latestMsg,
    latestCommitDate: latestDate,
    latestCommitAuthor: latestAuthor,
    defaultBranch: repoJson.default_branch ?? null,
    hasUpdate,
    zipDownloadUrl,
    windowsRelease,
    message,
  };
}

export async function applyGitHubUpdate(
  rootDir: string,
  rawRepo: string,
  rawBranch?: string
): Promise<{
  ok: boolean;
  mode: 'git_pull' | 'pwa_refresh';
  updated: boolean;
  check: GitHubCheckResult;
  message: string;
}> {
  const check = await checkGitHubUpdate(rootDir, rawRepo, rawBranch);

  if (!check.localGitAvailable) {
    return {
      ok: true,
      mode: 'pwa_refresh',
      updated: true,
      check,
      message:
        'Đã xác nhận phiên bản mới nhất trên máy chủ cập nhật và làm mới bộ nhớ đệm ứng dụng.',
    };
  }

  try {
    await execFileAsync(
      'git',
      ['fetch', '--prune', check.repoUrl, check.branch],
      { cwd: rootDir, timeout: 30000 }
    );
    await execFileAsync(
      'git',
      ['pull', '--ff-only', check.repoUrl, check.branch],
      { cwd: rootDir, timeout: 30000 }
    );
    return {
      ok: true,
      mode: 'git_pull',
      updated: true,
      check: await checkGitHubUpdate(rootDir, rawRepo, check.branch),
      message: `Đã cập nhật mã nguồn mới nhất từ ${check.repoSlug} (${check.branch}) về máy thành công. Đang làm mới ứng dụng...`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'git_pull',
      updated: false,
      check,
      message:
        err instanceof Error
          ? `Không thể tự động cập nhật (${err.message}). Vui lòng kiểm tra lại kết nối mạng hoặc kho cập nhật.`
          : 'Không thể tự động cập nhật.',
    };
  }
}

export async function pushSourceToGitHub(
  rootDir: string,
  rawRepo: string,
  rawBranch = 'main'
): Promise<{
  ok: boolean;
  repoSlug: string;
  repoUrl: string;
  branch: string;
  commitSha: string | null;
  message: string;
}> {
  const parsed = parseGitHubRepoInput(rawRepo, rawBranch);
  const token = process.env.GITHUB_TOKEN?.trim();

  if (!token) {
    throw new Error(
      'Máy chủ chưa có biến GITHUB_TOKEN trong Secrets / .env nên chưa thể tự động đẩy mã lên GitHub thay bạn. Bạn có thể thêm GITHUB_TOKEN (quyền Contents + Workflows) vào Secrets, hoặc bấm "Tải mã nguồn đầy đủ (.zip)" để tải về và đẩy lên GitHub ngay.'
    );
  }

  const basicAuth = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  const sanitize = (text: string) =>
    text.replaceAll(token, '***').replaceAll(basicAuth, '***');

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `Authorization: basic ${basicAuth}`,
  };

  try {
    if (!fs.existsSync(path.join(rootDir, '.git'))) {
      await execFileAsync('git', ['init', '-b', parsed.branch], {
        cwd: rootDir,
        timeout: 15000,
      });
    }

    await execFileAsync('git', ['config', 'user.name', 'Quan Ly Tap Hoa POS'], {
      cwd: rootDir,
      timeout: 5000,
    });
    await execFileAsync('git', ['config', 'user.email', 'pos@taphoa.local'], {
      cwd: rootDir,
      timeout: 5000,
    });

    await execFileAsync('git', ['add', '-A'], {
      cwd: rootDir,
      timeout: 20000,
    });

    const { stdout: statusOut } = await execFileAsync(
      'git',
      ['status', '--porcelain'],
      { cwd: rootDir, timeout: 10000 }
    );

    let hasHead = true;
    try {
      await execFileAsync('git', ['rev-parse', '--verify', 'HEAD'], {
        cwd: rootDir,
        timeout: 5000,
      });
    } catch {
      hasHead = false;
    }

    if (!hasHead || statusOut.trim().length > 0) {
      await execFileAsync(
        'git',
        [
          'commit',
          '--allow-empty',
          '-m',
          'Cập nhật toàn bộ mã nguồn Quản Lý Tạp Hoá (Web & Windows .exe)',
        ],
        { cwd: rootDir, timeout: 20000 }
      );
    }

    await execFileAsync(
      'git',
      ['remote', 'remove', 'origin'],
      { cwd: rootDir, timeout: 5000 }
    ).catch(() => undefined);
    await execFileAsync(
      'git',
      ['remote', 'add', 'origin', `${parsed.repoUrl}.git`],
      { cwd: rootDir, timeout: 5000 }
    );

    await execFileAsync(
      'git',
      ['push', '-u', `${parsed.repoUrl}.git`, `HEAD:${parsed.branch}`],
      { cwd: rootDir, env: gitEnv, timeout: 60000 }
    );

    const { stdout: shaOut } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
      cwd: rootDir,
      timeout: 5000,
    });
    const commitSha = shaOut.trim() || null;

    return {
      ok: true,
      repoSlug: parsed.slug,
      repoUrl: parsed.repoUrl,
      branch: parsed.branch,
      commitSha,
      message: `Đã đẩy toàn bộ mã nguồn lên ${parsed.slug} (${parsed.branch}). GitHub Actions đang tự động đóng gói bộ cài Windows (.exe).`,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Đẩy mã lên GitHub thất bại.';
    throw new Error(`Không thể đẩy mã lên GitHub: ${sanitize(rawMsg)}`);
  }
}

export interface LatestWindowsExeResult {
  ok: boolean;
  repoSlug: string;
  localVersion: string;
  tagName: string | null;
  releaseVersion: string | null;
  releaseName: string | null;
  publishedAt: string | null;
  releaseUrl: string | null;
  hasUpdate: boolean;
  fileName: string | null;
  fileSize: number;
  downloadUrl: string | null;
  usesProxy: boolean;
  message: string;
}

function sanitizeExeDownloadName(name: string): string {
  const base = path.basename(String(name || '')).replace(/[^A-Za-z0-9._-]/g, '_');
  if (!base || base === '.' || base === '..') return 'QuanLyTapHoa-Setup.exe';
  return base.toLowerCase().endsWith('.exe') ? base : `${base}.exe`;
}

export async function getLatestWindowsExeRelease(
  rootDir: string,
  rawRepo: string
): Promise<LatestWindowsExeResult> {
  const parsed = parseGitHubRepoInput(rawRepo);
  const localVersion = getLocalPackageVersion(rootDir);
  const hasToken = Boolean(process.env.GITHUB_TOKEN?.trim());
  const headers = githubHeaders();

  const baseApi = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
  let resp = await fetch(`${baseApi}/releases/latest`, {
    headers,
    signal: AbortSignal.timeout(12000),
  });

  type GitHubReleasePayload = {
    draft?: boolean;
    tag_name?: string;
    name?: string;
    published_at?: string;
    html_url?: string;
    assets?: Array<{
      id?: number;
      name?: string;
      size?: number;
      browser_download_url?: string;
    }>;
  };

  let rel: GitHubReleasePayload | null = null;

  if (resp.ok) {
    rel = (await resp.json()) as GitHubReleasePayload;
  } else if (resp.status === 404) {
    // Fallback to /releases list (covers pre-releases & distinguishes public empty repo vs private 404)
    const listResp = await fetch(`${baseApi}/releases?per_page=10`, {
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (listResp.ok) {
      const list = (await listResp.json()) as GitHubReleasePayload[];
      if (Array.isArray(list)) {
        rel =
          list.find(
            (r) =>
              r &&
              !r.draft &&
              Array.isArray(r.assets) &&
              r.assets.some((a) => typeof a?.name === 'string' && /\.exe$/i.test(a.name))
          ) || null;
      }
      if (!rel) {
        throw new Error(
          `Kho https://github.com/${parsed.slug}/releases hiện chưa có bản phát hành (Release) nào đính kèm tệp .exe.`
        );
      }
    } else if (listResp.status === 404) {
      throw new Error(
        hasToken
          ? `Không tìm thấy kho ${parsed.slug} hoặc GITHUB_TOKEN thiếu quyền đọc Releases.`
          : `Không tìm thấy kho ${parsed.slug} (nếu kho đang để Private, hãy cấu hình GITHUB_TOKEN trong Biến môi trường hệ thống).`
      );
    } else {
      resp = listResp;
    }
  }

  if (!rel) {
    if (resp.status === 401) {
      throw new Error('GITHUB_TOKEN không hợp lệ hoặc đã hết hạn.');
    }
    if (resp.status === 403 || resp.status === 429) {
      throw new Error('GitHub API đang giới hạn lượt truy cập tạm thời. Vui lòng thử lại sau ít phút.');
    }
    throw new Error(`Không kiểm tra được bản phát hành trên GitHub (HTTP ${resp.status}).`);
  }

  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const exeAssets = assets.filter(
    (a) => typeof a?.name === 'string' && /\.exe$/i.test(a.name) && typeof a?.id === 'number'
  );
  const chosen =
    exeAssets.find((a) => /setup/i.test(String(a.name))) ||
    exeAssets.find((a) => /portable/i.test(String(a.name))) ||
    exeAssets[0];

  if (!chosen || !chosen.name || !chosen.id) {
    throw new Error(
      `Bản phát hành mới nhất (${rel.tag_name || 'latest'}) trên ${parsed.slug} chưa đính kèm tệp .exe.`
    );
  }

  const safeName = sanitizeExeDownloadName(chosen.name);
  const tagName = String(rel.tag_name || '').trim() || null;
  const releaseVersion = tagName
    ? tagName.replace(/^v(?=\d)/i, '').split('-')[0] || null
    : null;
  const versionCmp = compareSemver(releaseVersion, localVersion);
  const hasUpdate = versionCmp > 0;

  const isPublicBrowserUrl =
    !hasToken &&
    typeof chosen.browser_download_url === 'string' &&
    /^https:\/\/github\.com\//i.test(chosen.browser_download_url);

  const downloadUrl = isPublicBrowserUrl
    ? chosen.browser_download_url!
    : `/api/system/github-download-exe?repo=${encodeURIComponent(parsed.slug)}&assetId=${encodeURIComponent(String(chosen.id))}&name=${encodeURIComponent(safeName)}`;

  return {
    ok: true,
    repoSlug: parsed.slug,
    localVersion,
    tagName,
    releaseVersion,
    releaseName: rel.name || tagName || safeName,
    publishedAt: rel.published_at ?? null,
    releaseUrl:
      typeof rel.html_url === 'string' && /^https:\/\/github\.com\//i.test(rel.html_url)
        ? rel.html_url
        : `${parsed.repoUrl}/releases/latest`,
    hasUpdate,
    fileName: safeName,
    fileSize: Number(chosen.size) || 0,
    downloadUrl,
    usesProxy: !isPublicBrowserUrl,
    message: hasUpdate
      ? `Đã tìm thấy bản mới ${tagName} — đang tự động tải ${safeName}...`
      : `Đang tự động tải bản phát hành mới nhất (${safeName}) từ ${parsed.slug}...`,
  };
}

export async function fetchGitHubReleaseExeResponse(
  rawRepo: string,
  rawAssetId: string
): Promise<{ response: Response; fileName?: string }> {
  const parsed = parseGitHubRepoInput(rawRepo);
  if (!/^\d+$/.test(rawAssetId)) {
    throw new Error('Mã tệp phát hành (assetId) không hợp lệ.');
  }
  const token = process.env.GITHUB_TOKEN?.trim();
  const assetApiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/releases/assets/${rawAssetId}`;
  const headers: Record<string, string> = {
    Accept: 'application/octet-stream',
    'User-Agent': 'QuanLyTapHoa-Updater/1.0',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  // Follow first redirect manually so Authorization header is never sent to external CDN origins
  const first = await fetch(assetApiUrl, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
  });

  if ([301, 302, 303, 307, 308].includes(first.status)) {
    const location = first.headers.get('location');
    if (!location) {
      throw new Error('Không nhận được đường dẫn tải tệp từ GitHub.');
    }
    let nextUrl: URL;
    try {
      nextUrl = new URL(location);
    } catch {
      throw new Error('Đường dẫn tải tệp từ GitHub không hợp lệ.');
    }
    if (nextUrl.protocol !== 'https:') {
      throw new Error('Đường dẫn tải tệp không sử dụng HTTPS bảo mật.');
    }
    const cdnResp = await fetch(nextUrl.toString(), {
      headers: { 'User-Agent': 'QuanLyTapHoa-Updater/1.0' },
      signal: AbortSignal.timeout(120000),
    });
    if (!cdnResp.ok) {
      throw new Error(`Không tải được tệp .exe từ máy chủ lưu trữ (HTTP ${cdnResp.status}).`);
    }
    return { response: cdnResp };
  }

  if (!first.ok) {
    throw new Error(`Không tải được tệp .exe từ GitHub (HTTP ${first.status}).`);
  }
  return { response: first };
}

