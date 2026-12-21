import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import {
  compareSemver,
  formatBytes,
  isRemoteReleaseNewer,
  normalizeGitHubRepoSlug,
  parseLatestYml,
  parseSemver,
  parseSha256Sums,
  selectWindowsInstallerAsset,
  validateUpdateFeedUrl,
} from './exeUpdater';

const require = createRequire(import.meta.url);
const { __helpers: cjsHelpers } = require('../../electron/updater.cjs');

test('parseSemver and compareSemver handle standard and prerelease versions', () => {
  assert.deepEqual(parseSemver('v1.2.3')?.major, 1);
  assert.equal(compareSemver('1.1.1', '1.1.0'), 1);
  assert.equal(compareSemver('v1.2.0', '1.10.0'), -1);
  assert.equal(compareSemver('1.1.0', '1.1.0'), 0);
  assert.equal(compareSemver('1.1.0-win.12', '1.1.0-win.9'), 1);
  assert.equal(cjsHelpers.compareSemver('1.1.0-win.12', '1.1.0-win.9'), 1);
  assert.equal(cjsHelpers.compareSemver('1.2.0', '1.1.9'), 1);
});

test('isRemoteReleaseNewer handles CI -win.N builds without infinite update loops', () => {
  assert.equal(
    isRemoteReleaseNewer({ currentVersion: '1.1.0', remoteVersion: '1.1.1' }),
    true
  );
  assert.equal(
    isRemoteReleaseNewer({ currentVersion: '1.1.0', remoteVersion: '1.1.0-win.42' }),
    false
  );
  assert.equal(
    isRemoteReleaseNewer({
      currentVersion: '1.1.0-win.10',
      remoteVersion: '1.1.0-win.15',
    }),
    true
  );
  assert.equal(
    isRemoteReleaseNewer({
      currentVersion: '1.1.0',
      remoteVersion: '1.1.0-win.15',
      localBuildNumber: 12,
    }),
    true
  );
  assert.equal(
    isRemoteReleaseNewer({ currentVersion: '1.2.0', remoteVersion: '1.1.9' }),
    false
  );
  assert.equal(
    cjsHelpers.isRemoteReleaseNewer({ currentVersion: '1.1.0', remoteVersion: '1.1.0-win.42' }),
    false
  );
  assert.equal(
    cjsHelpers.isRemoteReleaseNewer({ currentVersion: '1.1.0', remoteVersion: '1.1.1' }),
    true
  );
});

test('parseLatestYml parses valid electron-builder manifests and blocks traversal', () => {
  const sample = `
version: 1.2.0
files:
  - url: QuanLyTapHoa-Setup-1.2.0-x64.exe
    sha512: abcdef123456==
    size: 84512345
path: QuanLyTapHoa-Setup-1.2.0-x64.exe
sha512: abcdef123456==
releaseDate: '2026-12-21T07:00:00.000Z'
releaseNotes: |
  Sửa lỗi in hoá đơn nhiệt
  Tối ưu tốc độ quét mã vạch
`;
  const parsed = parseLatestYml(sample);
  assert.ok(parsed);
  assert.equal(parsed.version, '1.2.0');
  assert.equal(parsed.path, 'QuanLyTapHoa-Setup-1.2.0-x64.exe');
  assert.equal(parsed.sha512, 'abcdef123456==');
  assert.equal(parsed.size, 84512345);
  assert.match(parsed.releaseNotes || '', /Sửa lỗi in hoá đơn nhiệt/);

  const cjsParsed = cjsHelpers.parseLatestYml(sample);
  assert.equal(cjsParsed?.version, parsed.version);
  assert.equal(cjsParsed?.sha512, parsed.sha512);

  // Path traversal must be rejected
  const malicious = `
version: 1.2.0
path: ../evil.exe
sha512: abcdef==
`;
  assert.equal(parseLatestYml(malicious), null);
  assert.equal(cjsHelpers.parseLatestYml(malicious), null);
});

test('parseSha256Sums extracts lowercase hex checksums safely', () => {
  const hash = 'A'.repeat(64);
  const text = `\uFEFF${hash}  QuanLyTapHoa-Setup-1.2.0-x64.exe\n${'b'.repeat(64)} ../bad.exe\n`;
  const map = parseSha256Sums(text);
  assert.equal(map['QuanLyTapHoa-Setup-1.2.0-x64.exe'], 'a'.repeat(64));
  assert.equal(map['../bad.exe'], undefined);

  const cjsMap = cjsHelpers.parseSha256Sums(text);
  assert.equal(cjsMap['QuanLyTapHoa-Setup-1.2.0-x64.exe'], 'a'.repeat(64));
});

test('validateUpdateFeedUrl enforces HTTPS and rejects localhost/private IPs', () => {
  assert.equal(validateUpdateFeedUrl('https://updates.taphoa.vn/win').ok, true);
  assert.equal(validateUpdateFeedUrl('https://updates.taphoa.vn/win/').normalizedUrl, 'https://updates.taphoa.vn/win');
  assert.equal(validateUpdateFeedUrl('http://updates.taphoa.vn/win').ok, false);
  assert.equal(validateUpdateFeedUrl('https://127.0.0.1/latest.yml').ok, false);
  assert.equal(validateUpdateFeedUrl('https://localhost:3000/latest.yml').ok, false);
  assert.equal(validateUpdateFeedUrl('https://192.168.1.10/win').ok, false);
  assert.equal(validateUpdateFeedUrl('https://10.0.0.5/win').ok, false);
  assert.equal(validateUpdateFeedUrl('https://user:pass@updates.taphoa.vn/win').ok, false);
  assert.equal(cjsHelpers.validateUpdateFeedUrl('https://127.0.0.1/win').ok, false);
  assert.equal(cjsHelpers.validateUpdateFeedUrl('https://updates.taphoa.vn/win').ok, true);
});

test('normalizeGitHubRepoSlug and selectWindowsInstallerAsset work for NSIS and Portable', () => {
  assert.equal(normalizeGitHubRepoSlug('https://github.com/Leegin01/QuanLyTapHoa.git'), 'Leegin01/QuanLyTapHoa');
  assert.equal(normalizeGitHubRepoSlug('Leegin01/QuanLyTapHoa'), 'Leegin01/QuanLyTapHoa');
  assert.equal(normalizeGitHubRepoSlug('not-a-repo'), null);

  const assets = [
    { name: 'latest.yml', url: 'https://example.com/latest.yml' },
    { name: 'QuanLyTapHoa-Portable-1.2.0-x64.exe', url: 'https://example.com/portable.exe' },
    { name: 'QuanLyTapHoa-Setup-1.2.0-x64.exe', url: 'https://example.com/setup.exe' },
  ];
  assert.equal(selectWindowsInstallerAsset(assets, false)?.name, 'QuanLyTapHoa-Setup-1.2.0-x64.exe');
  assert.equal(selectWindowsInstallerAsset(assets, true)?.name, 'QuanLyTapHoa-Portable-1.2.0-x64.exe');
  assert.equal(cjsHelpers.selectWindowsInstallerAsset(assets, false)?.name, 'QuanLyTapHoa-Setup-1.2.0-x64.exe');
  assert.equal(formatBytes(1024 * 1024 * 2.5), '2.5 MB');
});
