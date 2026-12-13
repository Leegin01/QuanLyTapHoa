import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attachLocalSaveTimestamp,
  extractStateTimestampMs,
  pickAuthoritativePayload,
} from './windowsLocalStorage';

test('attachLocalSaveTimestamp embeds parseable timestamp and revision', () => {
  const json = attachLocalSaveTimestamp({ storeName: 'Tạp Hoá A', count: 3 }, 42);
  const parsed = JSON.parse(json) as {
    storeName: string;
    count: number;
    _localUpdatedAt: string;
    _localRevision: number;
  };
  assert.equal(parsed.storeName, 'Tạp Hoá A');
  assert.equal(parsed.count, 3);
  assert.equal(parsed._localRevision, 42);
  assert.ok(extractStateTimestampMs(json) > 1000);
});

test('pickAuthoritativePayload recovers from Electron local disk when browser cache was wiped', () => {
  const disk = attachLocalSaveTimestamp({ tag: 'from-windows-disk' }, 5);
  const picked = pickAuthoritativePayload({ browserRaw: null, diskRaw: disk });
  assert.equal(picked.source, 'disk');
  assert.equal(picked.payload, disk);
});

test('pickAuthoritativePayload prefers newer timestamp between localStorage and disk', () => {
  const older = JSON.stringify({
    _localUpdatedAt: '2026-01-01T10:00:00.000Z',
    tag: 'older',
  });
  const newer = JSON.stringify({
    _localUpdatedAt: '2026-06-15T10:00:00.000Z',
    tag: 'newer',
  });

  const pickDisk = pickAuthoritativePayload({ browserRaw: older, diskRaw: newer });
  assert.equal(pickDisk.source, 'disk');

  const pickBrowser = pickAuthoritativePayload({ browserRaw: newer, diskRaw: older });
  assert.equal(pickBrowser.source, 'browser');
});
