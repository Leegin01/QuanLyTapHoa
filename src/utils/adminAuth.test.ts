import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  claimAdminPassword,
  getAdminAuthStatus,
  initAdminAuthStore,
  revokeAdminSessionToken,
  verifyAdminPasswordAndCreateSession,
  verifyAdminSessionToken,
} from '../../server/adminAuth';

test('adminAuth supports one-time password claim, login verification, token revocation, and env override', () => {
  const prevEnv = process.env.ADMIN_ENV_PASSCODE;
  delete process.env.ADMIN_ENV_PASSCODE;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taphoa-admin-auth-'));

  try {
    initAdminAuthStore(tmpDir);
    assert.equal(getAdminAuthStatus().mode, 'unclaimed');
    assert.equal(getAdminAuthStatus().configured, false);

    // Reject weak passwords
    assert.throws(() => claimAdminPassword('12345'));

    // First-run claim succeeds and returns usable Bearer token
    const claimed = claimAdminPassword('admin-secret-123');
    assert.equal(claimed.ok, true);
    assert.equal(verifyAdminSessionToken(`Bearer ${claimed.token}`), true);
    assert.equal(verifyAdminSessionToken('Bearer invalid'), false);
    assert.equal(getAdminAuthStatus().mode, 'claimed');

    // Second claim is blocked (locked once claimed)
    assert.throws(() => claimAdminPassword('another-secret-456'));

    // Wrong password fails
    const bad = verifyAdminPasswordAndCreateSession('wrong-pass', 'test-client');
    assert.equal(bad.ok, false);
    assert.equal(bad.status, 401);

    // Correct password succeeds
    const ok = verifyAdminPasswordAndCreateSession('admin-secret-123', 'test-client');
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(verifyAdminSessionToken(`Bearer ${ok.token}`), true);
      assert.equal(revokeAdminSessionToken(`Bearer ${ok.token}`), true);
      assert.equal(verifyAdminSessionToken(`Bearer ${ok.token}`), false);
    }

    // Re-init reads persisted scrypt hash from disk
    initAdminAuthStore(tmpDir);
    assert.equal(getAdminAuthStatus().mode, 'claimed');
    assert.equal(verifyAdminSessionToken(`Bearer ${claimed.token}`), false);
    const reLogin = verifyAdminPasswordAndCreateSession('admin-secret-123', 'test-client-2');
    assert.equal(reLogin.ok, true);

    // ADMIN_ENV_PASSCODE overrides claimed hash
    process.env.ADMIN_ENV_PASSCODE = 'env-override-pass';
    assert.equal(getAdminAuthStatus().mode, 'env');
    assert.equal(verifyAdminPasswordAndCreateSession('admin-secret-123', 'env-client').ok, false);
    assert.equal(verifyAdminPasswordAndCreateSession('env-override-pass', 'env-client').ok, true);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.ADMIN_ENV_PASSCODE;
    } else {
      process.env.ADMIN_ENV_PASSCODE = prevEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
