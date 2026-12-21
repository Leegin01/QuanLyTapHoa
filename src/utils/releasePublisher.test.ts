import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  collectReleaseAssets,
  normalizeTag,
  parseRepoSlug,
  refreshReleaseChecksums,
} from '../../scripts/publish-github-release.mjs';
import { parseLatestYml, parseSha256Sums } from './exeUpdater';

test('parseRepoSlug and normalizeTag validate GitHub release targets', () => {
  assert.equal(parseRepoSlug('Leegin01/QuanLyTapHoa'), 'Leegin01/QuanLyTapHoa');
  assert.equal(parseRepoSlug('https://github.com/Leegin01/QuanLyTapHoa.git'), 'Leegin01/QuanLyTapHoa');
  assert.equal(parseRepoSlug('bad'), null);
  assert.equal(normalizeTag('', '1.2.3'), 'v1.2.3');
  assert.equal(normalizeTag('v1.2.3-hotfix', '1.2.3'), 'v1.2.3-hotfix');
  assert.throws(() => normalizeTag('v1.2.3 bad tag', '1.2.3'));
});

test('refreshReleaseChecksums updates latest.yml sha512/size and SHA256SUMS.txt to match final signed EXEs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taphoa-rel-'));
  try {
    const setupPath = path.join(tmpDir, 'QuanLyTapHoa-Setup-1.2.0-x64.exe');
    const portablePath = path.join(tmpDir, 'QuanLyTapHoa-Portable-1.2.0-x64.exe');
    const setupContent = Buffer.from('signed-nsis-installer-binary-payload');
    const portableContent = Buffer.from('signed-portable-binary-payload');
    fs.writeFileSync(setupPath, setupContent);
    fs.writeFileSync(portablePath, portableContent);
    fs.writeFileSync(path.join(tmpDir, 'QuanLyTapHoa-RootCert.cer'), 'cert');
    fs.writeFileSync(path.join(tmpDir, 'unrelated.log'), 'ignore-me');

    const result = refreshReleaseChecksums({
      releaseDir: tmpDir,
      version: '1.2.0',
      releaseDateIso: '2026-12-21T07:00:00.000Z',
    });

    assert.equal(result.setupName, 'QuanLyTapHoa-Setup-1.2.0-x64.exe');
    const ymlText = fs.readFileSync(result.latestYmlPath, 'utf8');
    const manifest = parseLatestYml(ymlText);
    assert.ok(manifest);
    assert.equal(manifest.version, '1.2.0');
    assert.equal(manifest.path, 'QuanLyTapHoa-Setup-1.2.0-x64.exe');
    assert.equal(manifest.size, setupContent.length);
    assert.equal(
      manifest.sha512,
      crypto.createHash('sha512').update(setupContent).digest('base64')
    );

    const sumsText = fs.readFileSync(result.sha256SumsPath, 'utf8');
    const sums = parseSha256Sums(sumsText);
    assert.equal(
      sums['QuanLyTapHoa-Setup-1.2.0-x64.exe'],
      crypto.createHash('sha256').update(setupContent).digest('hex')
    );
    assert.equal(
      sums['QuanLyTapHoa-Portable-1.2.0-x64.exe'],
      crypto.createHash('sha256').update(portableContent).digest('hex')
    );

    const assets = collectReleaseAssets(tmpDir);
    assert.deepEqual(assets, [
      'latest.yml',
      'QuanLyTapHoa-Portable-1.2.0-x64.exe',
      'QuanLyTapHoa-RootCert.cer',
      'QuanLyTapHoa-Setup-1.2.0-x64.exe',
      'SHA256SUMS.txt',
    ]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
