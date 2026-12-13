import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QR_PAYMENT_PROVIDERS,
  VIETNAM_BANKS,
  buildPaymentQrPayload,
  buildQrForBankAccount,
  crc16Ccitt,
  findBankBin,
  getPrimaryBankAccount,
  getStoreBankAccounts,
} from './vietqr';
import { StoreSettings } from '../types/store';

function assertValidCrc16(payload: string) {
  assert.ok(payload.length > 12, 'QR payload should be non-empty');
  assert.equal(payload.slice(-8, -4), '6304', 'QR payload must end with tag 6304 + CRC');
  const bodyPlusPrefix = payload.slice(0, -4);
  const checksum = payload.slice(-4);
  assert.equal(checksum, crc16Ccitt(bodyPlusPrefix), 'CRC16-CCITT checksum must match');
}

test('VIETNAM_BANKS covers major, digital, and partner banks', () => {
  assert.ok(VIETNAM_BANKS.length >= 45, `Expected >=45 banks, got ${VIETNAM_BANKS.length}`);
  assert.equal(findBankBin('Vietcombank'), '970436');
  assert.equal(findBankBin('Cake by VPBank'), '546034');
  assert.equal(findBankBin('LPB'), '970449');
  assert.equal(findBankBin('Viettel Money'), '971005');
});

test('QR_PAYMENT_PROVIDERS exposes all 5 requested standards', () => {
  const ids = QR_PAYMENT_PROVIDERS.map((p) => p.id);
  assert.deepEqual(ids, ['vietqr', 'vnpay', 'viettelpay', 'payoo', 'thaiqr']);
});

test('VietQR dynamic payload generates valid EMVCo NAPAS CRC', () => {
  const qr = buildPaymentQrPayload({
    qrType: 'vietqr',
    bankName: 'Techcombank',
    accountNumber: '1903 8889 1234',
    amount: 125000,
    purpose: 'HD-1009',
  });
  assertValidCrc16(qr);
  assert.ok(qr.includes('A000000727'));
  assert.ok(qr.includes('970407'));
  assert.ok(qr.includes('5303704'));
  assert.ok(qr.includes('5406125000'));
  assert.ok(qr.includes('5802VN'));
});

test('VNPay-QR supports merchant code & linked bank account', () => {
  const merchantQr = buildPaymentQrPayload({
    qrType: 'vnpay',
    bankName: 'Vietcombank',
    accountNumber: '',
    merchantId: 'VNPAY00991',
    terminalId: 'POS01',
    amount: 55000,
    purpose: 'DON 101',
  });
  assertValidCrc16(merchantQr);
  assert.ok(merchantQr.includes('A000000775'));
  assert.ok(merchantQr.includes('VNPAY00991'));
  assert.ok(merchantQr.includes('5303704'));

  const linkedQr = buildPaymentQrPayload({
    qrType: 'vnpay',
    bankName: 'BIDV',
    accountNumber: '21510001234567',
    amount: 80000,
  });
  assertValidCrc16(linkedQr);
  assert.ok(linkedQr.includes('970418'));
});

test('ViettelPay uses Viettel Money BIN 971005 by default when bank not overridden', () => {
  const qr = buildPaymentQrPayload({
    qrType: 'viettelpay',
    bankName: '',
    accountNumber: '0987654321',
    amount: 42000,
    purpose: 'TRA NO',
  });
  assertValidCrc16(qr);
  assert.ok(qr.includes('971005'));
  assert.ok(qr.includes('0987654321'));
});

test('Payoo QR embeds VN.PAYOO tag and valid CRC', () => {
  const qr = buildPaymentQrPayload({
    qrType: 'payoo',
    bankName: '',
    accountNumber: 'PAYOO7788',
    merchantId: 'PAYOO7788',
    amount: 99000,
  });
  assertValidCrc16(qr);
  assert.ok(qr.includes('VN.PAYOO'));
  assert.ok(qr.includes('PAYOO7788'));
});

test('ThaiQR (PromptPay) formats Thai mobile number to 0066..., THB currency 764, TH country', () => {
  const qr = buildPaymentQrPayload({
    qrType: 'thaiqr',
    bankName: 'Kasikornbank (KBank)',
    accountNumber: '081-234-5678',
    accountOwner: 'MINH TAM SHOP',
    amount: 150,
    purpose: 'INV-88',
  });
  assertValidCrc16(qr);
  assert.ok(qr.includes('A000000677010111'));
  assert.ok(qr.includes('01130066812345678'));
  assert.ok(qr.includes('5303764'));
  assert.ok(qr.includes('5406150.00'));
  assert.ok(qr.includes('5802TH'));

  // 13-digit Tax/Citizen ID uses subtag 02
  const taxQr = buildPaymentQrPayload({
    qrType: 'thaiqr',
    bankName: '',
    accountNumber: '1234567890123',
  });
  assertValidCrc16(taxQr);
  assert.ok(taxQr.includes('02131234567890123'));
});

test('getStoreBankAccounts & getPrimaryBankAccount preserve legacy single-bank settings and pick multi-account defaults', () => {
  const legacy: StoreSettings = {
    storeName: 'Tạp Hoá A',
    phone: '0901',
    address: 'HCM',
    bankName: 'Vietcombank',
    bankAccount: '101488293310',
    bankOwner: 'NGUYEN A',
    openingCash: 0,
  };
  const legacyList = getStoreBankAccounts(legacy);
  assert.equal(legacyList.length, 1);
  assert.equal(legacyList[0].qrType, 'vietqr');

  const multi: StoreSettings = {
    ...legacy,
    defaultBankAccountId: 'acc-2',
    bankAccounts: [
      {
        id: 'acc-1',
        qrType: 'vietqr',
        bankName: 'Vietcombank',
        accountNumber: '111111',
        accountOwner: 'NGUYEN A',
      },
      {
        id: 'acc-2',
        qrType: 'thaiqr',
        bankName: 'Kasikornbank (KBank)',
        accountNumber: '0812345678',
        accountOwner: 'MINH TAM',
        isDefault: true,
      },
    ],
  };
  const primary = getPrimaryBankAccount(multi);
  assert.equal(primary?.id, 'acc-2');
  const payload = buildQrForBankAccount({ account: primary, amount: 200 });
  assertValidCrc16(payload);
  assert.ok(payload.includes('5303764'));
});
