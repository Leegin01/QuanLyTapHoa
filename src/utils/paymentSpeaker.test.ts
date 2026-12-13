import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amountToVietnameseWords,
  buildSpeechAudioUrl,
  formatSpeakerAnnouncement,
  isIntegratedExternalSpeakerActive,
  pickVietnameseVoice,
  shouldAutoMuteSystemSpeaker,
} from './paymentSpeaker';
import { findMatchingBankPayment, extractTransferReferenceClient } from './bankPaymentMatch';
import { parseBankWebhookPayload, extractTransferReference } from '../../server/bankPayment';
import { mergeProductCategories } from '../types/store';
import { hashStaffPin, isValidPinInput, verifyStaffPin } from './pinHash';

test('amountToVietnameseWords converts Vietnamese currency figures accurately', () => {
  assert.equal(amountToVietnameseWords(0), 'không');
  assert.equal(amountToVietnameseWords(15000), 'mười lăm nghìn');
  assert.equal(amountToVietnameseWords(21500), 'hai mươi mốt nghìn năm trăm');
  assert.equal(amountToVietnameseWords(104000), 'một trăm linh bốn nghìn');
  assert.equal(amountToVietnameseWords(1250000), 'một triệu hai trăm năm mươi nghìn');
});

test('formatSpeakerAnnouncement and buildSpeechAudioUrl produce proper Vietnamese text and URL', () => {
  const msg = formatSpeakerAnnouncement({
    template: 'Cửa hàng {store} đã nhận {amountWords} đồng ({method})',
    amount: 50000,
    storeName: 'Cô Lan',
    paymentMethod: 'transfer',
    reference: 'TT-2026',
  });
  assert.equal(msg, 'Cửa hàng Cô Lan đã nhận năm mươi nghìn đồng (chuyển khoản)');
  const url = buildSpeechAudioUrl(msg);
  assert.ok(url.startsWith('/api/hardware/tts?text='));
  assert.ok(decodeURIComponent(url).includes('năm mươi nghìn đồng'));
});

test('pickVietnameseVoice rejects English voices containing "an"/"lan" like Daniel or Samantha', () => {
  const onlyEnglish = [
    { name: 'Daniel', lang: 'en-GB' },
    { name: 'Samantha', lang: 'en-US' },
    { name: 'Alan', lang: 'en-AU' },
  ];
  assert.equal(pickVietnameseVoice(onlyEnglish), null);

  const mixed = [
    { name: 'Daniel', lang: 'en-GB' },
    { name: 'Microsoft NamMinh Online (Natural) - Vietnamese', lang: 'vi-VN', localService: false },
    { name: 'Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)', lang: 'vi-VN', localService: false },
  ];
  const picked = pickVietnameseVoice(mixed);
  assert.equal(picked?.name, 'Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)');
});

test('parseBankWebhookPayload normalizes SePay, Casso, PayOS, Android SMS alerts and ignores outgoing debits', () => {
  const sepay = parseBankWebhookPayload({
    id: 'sp-99',
    gateway: 'MBBank',
    transferType: 'in',
    transferAmount: 85000,
    content: 'KHACH CHUYEN KHOAN TT-4321',
    accountNumber: '0312345678',
  });
  assert.equal(sepay.length, 1);
  assert.equal(sepay[0].amount, 85000);
  assert.equal(sepay[0].reference, 'TT-4321');
  assert.equal(sepay[0].provider, 'sepay');

  const sepayOut = parseBankWebhookPayload({
    id: 'sp-out',
    gateway: 'MBBank',
    transferType: 'out',
    transferAmount: 85000,
    content: 'CHUYEN TIEN DI',
  });
  assert.equal(sepayOut.length, 0);

  const casso = parseBankWebhookPayload({
    error: 0,
    data: [
      { id: 'cs-1', amount: 120000, description: 'THANH TOAN HD-1002', bankName: 'ACB' },
      { id: 'cs-out', amount: -50000, description: 'CHI PHI' },
    ],
  });
  assert.equal(casso.length, 1);
  assert.equal(casso[0].amount, 120000);
  assert.equal(casso[0].reference, 'HD-1002');

  const smsAlert = parseBankWebhookPayload({
    title: 'Vietcombank',
    text: 'TK 001100... +50,000 VND luc 14:20 ND: TT-8888',
  });
  assert.equal(smsAlert.length, 1);
  assert.equal(smsAlert[0].amount, 50000);
  assert.equal(smsAlert[0].reference, 'TT-8888');

  const smsDebit = parseBankWebhookPayload({
    title: 'Vietcombank',
    text: 'TK 001100... -50,000 VND thanh toan di',
  });
  assert.equal(smsDebit.length, 0);
  assert.equal(extractTransferReference('tra no hd-1200'), 'HD-1200');
  assert.equal(extractTransferReferenceClient('thanh toan tt-9012'), 'TT-9012');
});

test('findMatchingBankPayment matches active QR transfer by reference or amount within time window', () => {
  const nowIso = new Date().toISOString();
  const events = [
    {
      id: 'ev-old',
      amount: 50000,
      content: 'THANH TOAN TT-1111',
      reference: 'TT-1111',
      bankName: 'MBBank',
      accountNumber: '123',
      provider: 'simulate',
      receivedAt: new Date(Date.now() - 40 * 60 * 1000).toISOString(), // expired (> 15m)
    },
    {
      id: 'ev-match',
      amount: 75000,
      content: 'CHUYEN KHOAN TT-5566',
      reference: 'TT-5566',
      bankName: 'VietQR',
      accountNumber: '123',
      provider: 'sepay',
      receivedAt: nowIso,
    },
  ];

  assert.equal(
    findMatchingBankPayment(events, { amount: 50000, reference: 'TT-1111' }),
    null
  );
  const found = findMatchingBankPayment(events, {
    amount: 75000,
    reference: 'TT-5566',
  });
  assert.equal(found?.id, 'ev-match');
});

test('mergeProductCategories preserves custom manual categories and keeps Khac last', () => {
  const merged = mergeProductCategories([
    { category: 'Đồ gia dụng' },
    { category: '  Mỹ phẩm nhập  ' },
    { category: 'đồ gia dụng' }, // duplicate case-insensitive
    { category: 'Đồ uống' },
  ]);
  assert.ok(merged.includes('Đồ gia dụng'));
  assert.ok(merged.includes('Mỹ phẩm nhập'));
  assert.equal(merged.filter((c) => c.toLowerCase() === 'đồ gia dụng').length, 1);
  assert.equal(merged[merged.length - 1], 'Khác');
});

test('shouldAutoMuteSystemSpeaker automatically mutes system speaker when integrated external speaker is active', () => {
  assert.equal(
    isIntegratedExternalSpeakerActive({
      hasIntegratedExternalSpeaker: false,
      speakerWebhookEnabled: false,
      speakerWebhookUrl: '',
    }),
    false
  );
  assert.equal(
    shouldAutoMuteSystemSpeaker({
      hasIntegratedExternalSpeaker: true,
      autoMuteSystemSpeakerWhenIntegrated: true,
      speakerWebhookEnabled: false,
      speakerWebhookUrl: '',
    }),
    true
  );
  assert.equal(
    shouldAutoMuteSystemSpeaker({
      hasIntegratedExternalSpeaker: false,
      autoMuteSystemSpeakerWhenIntegrated: true,
      speakerWebhookEnabled: true,
      speakerWebhookUrl: 'http://192.168.1.210/speak',
    }),
    true
  );
  assert.equal(
    shouldAutoMuteSystemSpeaker({
      hasIntegratedExternalSpeaker: true,
      autoMuteSystemSpeakerWhenIntegrated: false,
      speakerWebhookEnabled: false,
      speakerWebhookUrl: '',
    }),
    false
  );
});

test('PIN validation and verification work for owner and staff login accounts', () => {
  assert.equal(isValidPinInput('1234'), true);
  assert.equal(isValidPinInput('123456'), true);
  assert.equal(isValidPinInput('123'), false);
  assert.equal(isValidPinInput('abcd'), false);

  const hash = hashStaffPin('st-owner', '2580');
  assert.ok(hash.length === 64);
  assert.equal(verifyStaffPin('st-owner', '2580', hash), true);
  assert.equal(verifyStaffPin('st-owner', '9999', hash), false);
  assert.equal(verifyStaffPin('st-cashier-1', '2580', hash), false);
});

