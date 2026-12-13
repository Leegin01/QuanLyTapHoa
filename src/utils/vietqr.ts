import { QrPaymentProvider, StoreBankAccount, StoreSettings } from '../types/store';

export interface BankDirectoryEntry {
  name: string;
  shortName: string;
  bin: string;
  code?: string;
  group?: 'vietnam' | 'digital' | 'international' | 'wallet' | 'thailand';
}

export interface QrProviderMeta {
  id: QrPaymentProvider;
  label: string;
  shortLabel: string;
  currencyLabel: string;
  countryCode: 'VN' | 'TH';
  description: string;
  accountLabel: string;
  accountPlaceholder: string;
}

export const QR_PAYMENT_PROVIDERS: QrProviderMeta[] = [
  {
    id: 'vietqr',
    label: 'VietQR (NAPAS 24/7)',
    shortLabel: 'VietQR',
    currencyLabel: 'VND',
    countryCode: 'VN',
    description: 'Chuyển khoản nhanh 24/7 qua mã NAPAS VietQR tới hơn 45 ngân hàng.',
    accountLabel: 'Số tài khoản ngân hàng',
    accountPlaceholder: 'VD: 101488293310',
  },
  {
    id: 'vnpay',
    label: 'VNPay-QR',
    shortLabel: 'VNPay',
    currencyLabel: 'VND',
    countryCode: 'VN',
    description: 'Hỗ trợ quét thanh toán VNPay-QR (mã cửa hàng VNPAY hoặc tài khoản ngân hàng liên kết).',
    accountLabel: 'Mã Merchant / Số TK VNPay',
    accountPlaceholder: 'VD: VNPAY001234 hoặc STK liên kết',
  },
  {
    id: 'viettelpay',
    label: 'ViettelPay / Viettel Money',
    shortLabel: 'ViettelPay',
    currencyLabel: 'VND',
    countryCode: 'VN',
    description: 'Nhận tiền qua ví ViettelPay / Viettel Money (SĐT đăng ký hoặc số tài khoản Viettel Money).',
    accountLabel: 'SĐT / Số TK Viettel Money',
    accountPlaceholder: 'VD: 0987654321 hoặc STK Viettel',
  },
  {
    id: 'payoo',
    label: 'Payoo QR',
    shortLabel: 'Payoo',
    currencyLabel: 'VND',
    countryCode: 'VN',
    description: 'Hỗ trợ thanh toán Payoo QR tại quầy bán lẻ và siêu thị mini.',
    accountLabel: 'Mã Payoo / Số TK nhận Payoo',
    accountPlaceholder: 'VD: PAYOO889900 hoặc STK nhận',
  },
  {
    id: 'thaiqr',
    label: 'ThaiQR (PromptPay)',
    shortLabel: 'ThaiQR',
    currencyLabel: 'THB / PromptPay',
    countryCode: 'TH',
    description: 'Chuẩn ThaiQR PromptPay (SĐT Thái Lan, Tax ID / National ID 13 số hoặc e-Wallet 15 số).',
    accountLabel: 'SĐT PromptPay / Tax ID / e-Wallet',
    accountPlaceholder: 'VD: 0812345678 hoặc Tax ID 13 số',
  },
];

export const VIETNAM_BANKS: BankDirectoryEntry[] = [
  // Major Vietnamese Commercial & State-owned Banks
  { name: 'Vietcombank', shortName: 'VCB', bin: '970436', group: 'vietnam' },
  { name: 'Techcombank', shortName: 'TCB', bin: '970407', group: 'vietnam' },
  { name: 'MB Bank', shortName: 'MB', bin: '970422', group: 'vietnam' },
  { name: 'BIDV', shortName: 'BIDV', bin: '970418', group: 'vietnam' },
  { name: 'VietinBank', shortName: 'ICB', bin: '970415', group: 'vietnam' },
  { name: 'ACB', shortName: 'ACB', bin: '970416', group: 'vietnam' },
  { name: 'VPBank', shortName: 'VPB', bin: '970432', group: 'vietnam' },
  { name: 'TPBank', shortName: 'TPB', bin: '970423', group: 'vietnam' },
  { name: 'Sacombank', shortName: 'STB', bin: '970403', group: 'vietnam' },
  { name: 'Agribank', shortName: 'VBA', bin: '970405', group: 'vietnam' },
  { name: 'HDBank', shortName: 'HDB', bin: '970437', group: 'vietnam' },
  { name: 'VIB', shortName: 'VIB', bin: '970441', group: 'vietnam' },
  { name: 'SHB', shortName: 'SHB', bin: '970443', group: 'vietnam' },
  { name: 'OCB', shortName: 'OCB', bin: '970448', group: 'vietnam' },
  { name: 'MSB', shortName: 'MSB', bin: '970426', group: 'vietnam' },
  { name: 'SeABank', shortName: 'SEAB', bin: '970440', group: 'vietnam' },
  { name: 'Eximbank', shortName: 'EIB', bin: '970431', group: 'vietnam' },
  { name: 'LPBank (Lộc Phát)', shortName: 'LPB', bin: '970449', group: 'vietnam' },
  { name: 'Nam A Bank', shortName: 'NAB', bin: '970428', group: 'vietnam' },
  { name: 'Bac A Bank', shortName: 'BAB', bin: '970409', group: 'vietnam' },
  { name: 'ABBank', shortName: 'ABB', bin: '970425', group: 'vietnam' },
  { name: 'VietABank', shortName: 'VAB', bin: '970427', group: 'vietnam' },
  { name: 'VietBank', shortName: 'VIETBANK', bin: '970433', group: 'vietnam' },
  { name: 'KienlongBank', shortName: 'KLB', bin: '970452', group: 'vietnam' },
  { name: 'SaigonBank', shortName: 'SGICB', bin: '970400', group: 'vietnam' },
  { name: 'PGBank', shortName: 'PGB', bin: '970430', group: 'vietnam' },
  { name: 'NCB (Quốc Dân)', shortName: 'NCB', bin: '970419', group: 'vietnam' },
  { name: 'BVBank (Bản Việt)', shortName: 'BVB', bin: '970454', group: 'vietnam' },
  { name: 'BaoViet Bank', shortName: 'BVBA', bin: '970438', group: 'vietnam' },
  { name: 'PVcomBank', shortName: 'PVCB', bin: '970412', group: 'vietnam' },
  { name: 'MBV (OceanBank)', shortName: 'MBV', bin: '970414', group: 'vietnam' },
  { name: 'GPBank', shortName: 'GPB', bin: '970408', group: 'vietnam' },
  { name: 'Vikki Bank (Đông Á)', shortName: 'VIKKI', bin: '970406', group: 'vietnam' },
  { name: 'CB Bank (VNCB)', shortName: 'CBB', bin: '970444', group: 'vietnam' },
  { name: 'Co-opBank', shortName: 'COOPBANK', bin: '970446', group: 'vietnam' },
  // Digital Banks & Mobile Money
  { name: 'Cake by VPBank', shortName: 'CAKE', bin: '546034', group: 'digital' },
  { name: 'Ubank by VPBank', shortName: 'Ubank', bin: '546035', group: 'digital' },
  { name: 'Timo by BVBank', shortName: 'TIMO', bin: '963388', group: 'digital' },
  { name: 'Viettel Money', shortName: 'VTLMONEY', bin: '971005', group: 'wallet' },
  { name: 'VNPT Money', shortName: 'VNPTMONEY', bin: '971011', group: 'wallet' },
  // Foreign / Joint-Venture Banks in Vietnam & Thailand
  { name: 'Shinhan Bank VN', shortName: 'SHBVN', bin: '970424', group: 'international' },
  { name: 'Woori Bank VN', shortName: 'WVN', bin: '970457', group: 'international' },
  { name: 'HSBC Việt Nam', shortName: 'HSBC', bin: '458761', group: 'international' },
  { name: 'Standard Chartered VN', shortName: 'SCVN', bin: '970410', group: 'international' },
  { name: 'UOB Việt Nam', shortName: 'UOB', bin: '970458', group: 'international' },
  { name: 'Public Bank VN', shortName: 'PBVN', bin: '970439', group: 'international' },
  { name: 'CIMB Việt Nam', shortName: 'CIMB', bin: '422589', group: 'international' },
  { name: 'Kasikornbank (KBank)', shortName: 'KBANK', bin: '668888', group: 'thailand' },
  { name: 'Bangkok Bank VN', shortName: 'BBL', bin: '970460', group: 'thailand' },
  { name: 'Indovina Bank (IVB)', shortName: 'IVB', bin: '970434', group: 'international' },
  { name: 'VRB (Việt - Nga)', shortName: 'VRB', bin: '970421', group: 'international' },
  { name: 'IBK Hà Nội / HCM', shortName: 'IBK', bin: '970455', group: 'international' },
  { name: 'Kookmin Bank VN', shortName: 'KB', bin: '970462', group: 'international' },
  { name: 'NongHyup Bank', shortName: 'NHB', bin: '801011', group: 'international' },
  { name: 'DBS Bank HCM', shortName: 'DBS', bin: '796500', group: 'international' },
  { name: 'Citibank Việt Nam', shortName: 'CITIBANK', bin: '533948', group: 'international' },
];

export type VietnamBank = BankDirectoryEntry;

export function getQrProviderMeta(qrType?: QrPaymentProvider): QrProviderMeta {
  return (
    QR_PAYMENT_PROVIDERS.find((p) => p.id === qrType) ?? QR_PAYMENT_PROVIDERS[0]
  );
}

export function findBankBin(bankName: string): string {
  const q = bankName.trim().toLowerCase();
  if (!q) return '970436';
  const match = VIETNAM_BANKS.find(
    (b) =>
      b.name.toLowerCase() === q ||
      b.shortName.toLowerCase() === q ||
      b.bin === q ||
      b.name.toLowerCase().includes(q)
  );
  return match?.bin ?? '970436';
}

export function getStoreBankAccounts(settings: StoreSettings): StoreBankAccount[] {
  const configured = Array.isArray(settings.bankAccounts)
    ? settings.bankAccounts.filter(
        (acc) =>
          acc &&
          typeof acc.accountNumber === 'string' &&
          (acc.accountNumber.trim().length > 0 || (acc.merchantId ?? '').trim().length > 0)
      )
    : [];
  if (configured.length > 0) {
    return configured;
  }
  if (settings.bankAccount && settings.bankAccount.trim()) {
    return [
      {
        id: 'default-primary',
        qrType: 'vietqr',
        bankName: settings.bankName || 'Vietcombank',
        accountNumber: settings.bankAccount.trim(),
        accountOwner: settings.bankOwner || '',
        isDefault: true,
      },
    ];
  }
  return [];
}

export function getPrimaryBankAccount(
  settings: StoreSettings,
  preferredId?: string
): StoreBankAccount | null {
  const accounts = getStoreBankAccounts(settings);
  if (accounts.length === 0) return null;
  if (preferredId) {
    const exact = accounts.find((a) => a.id === preferredId);
    if (exact) return exact;
  }
  if (settings.defaultBankAccountId) {
    const defById = accounts.find((a) => a.id === settings.defaultBankAccountId);
    if (defById) return defById;
  }
  return accounts.find((a) => a.isDefault) ?? accounts[0];
}

function tlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function stripVietnameseForQr(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9\s\-_.]/g, '')
    .trim();
}

function formatThaiPromptPayTarget(raw: string): { subTag: '01' | '02' | '03'; value: string } | null {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 15) {
    return { subTag: '03', value: digits };
  }
  if (digits.length === 13) {
    if (digits.startsWith('0066')) {
      return { subTag: '01', value: digits };
    }
    return { subTag: '02', value: digits };
  }
  // Thai mobile format 08x/09x/06x (10 digits) or 66xxxxxxxxx (11 digits)
  let mobile = digits;
  if (mobile.startsWith('0') && mobile.length === 10) {
    mobile = `66${mobile.slice(1)}`;
  }
  if (mobile.startsWith('66') && mobile.length === 11) {
    return { subTag: '01', value: `00${mobile}` };
  }
  // Fallback National / Tax ID or custom numeric proxy
  return {
    subTag: digits.length >= 13 ? '02' : '01',
    value: digits.length < 13 ? digits.padStart(13, '0') : digits.slice(0, 15),
  };
}

export interface BuildPaymentQrParams {
  qrType?: QrPaymentProvider;
  bankName: string;
  accountNumber: string;
  accountOwner?: string;
  merchantId?: string;
  terminalId?: string;
  amount?: number;
  purpose?: string;
}

export function buildPaymentQrPayload(params: BuildPaymentQrParams): string {
  const qrType: QrPaymentProvider = params.qrType ?? 'vietqr';
  const cleanAccount = params.accountNumber.replace(/[^a-zA-Z0-9]/g, '');
  const cleanMerchant = (params.merchantId || '').replace(/[^a-zA-Z0-9\-_]/g, '');
  const cleanTerminal = (params.terminalId || '').replace(/[^a-zA-Z0-9\-_]/g, '');

  const isDynamic = typeof params.amount === 'number' && Number.isFinite(params.amount) && params.amount > 0;
  const cleanPurpose = params.purpose ? stripVietnameseForQr(params.purpose).slice(0, 25) : '';

  if (qrType === 'thaiqr') {
    const target = formatThaiPromptPayTarget(cleanMerchant || cleanAccount);
    if (!target) return '';

    const merchantInfo = tlv('00', 'A000000677010111') + tlv(target.subTag, target.value);
    let payload = '';
    payload += tlv('00', '01');
    payload += tlv('01', isDynamic ? '12' : '11');
    payload += tlv('29', merchantInfo); // PromptPay Merchant Account Info
    payload += tlv('53', '764'); // THB
    if (isDynamic) {
      payload += tlv('54', params.amount!.toFixed(2));
    }
    payload += tlv('58', 'TH');
    if (params.accountOwner) {
      const ownerAscii = stripVietnameseForQr(params.accountOwner).slice(0, 25);
      if (ownerAscii) payload += tlv('59', ownerAscii);
    }
    if (cleanPurpose) {
      payload += tlv('62', tlv('05', cleanPurpose));
    }
    const withCrcPrefix = `${payload}6304`;
    return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`;
  }

  if (qrType === 'vnpay') {
    // Support both VNPay Merchant QR (AID A000000775) when merchantId provided or non-numeric VNPAY code,
    // and NAPAS VietQR bank account linkage when bank account number is used.
    const merchantCode = cleanMerchant || cleanAccount;
    if (!merchantCode) return '';

    let payload = '';
    payload += tlv('00', '01');
    payload += tlv('01', isDynamic ? '12' : '11');

    if (cleanMerchant || /[a-zA-Z]/.test(merchantCode)) {
      const vnpayTag26 =
        tlv('00', 'A000000775') +
        tlv('01', merchantCode.slice(0, 20)) +
        (cleanTerminal ? tlv('02', cleanTerminal.slice(0, 16)) : '');
      payload += tlv('26', vnpayTag26);
    } else {
      const bankBin = findBankBin(params.bankName);
      const beneficiary = tlv('00', bankBin) + tlv('01', merchantCode);
      payload += tlv(
        '38',
        tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA')
      );
    }

    payload += tlv('53', '704');
    if (isDynamic) {
      payload += tlv('54', String(Math.round(params.amount!)));
    }
    payload += tlv('58', 'VN');
    if (params.accountOwner) {
      const ownerAscii = stripVietnameseForQr(params.accountOwner).slice(0, 25);
      if (ownerAscii) payload += tlv('59', ownerAscii);
    }
    const extra62 =
      (cleanTerminal ? tlv('07', cleanTerminal.slice(0, 16)) : '') +
      (cleanPurpose ? tlv('08', cleanPurpose) : '');
    if (extra62) {
      payload += tlv('62', extra62);
    }
    const withCrcPrefix = `${payload}6304`;
    return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`;
  }

  if (qrType === 'viettelpay') {
    const accountTarget = cleanAccount || cleanMerchant;
    if (!accountTarget) return '';
    // Default Viettel Money NAPAS BIN 971005 unless user explicitly picked another partner bank
    const explicitBin = params.bankName.trim()
      ? VIETNAM_BANKS.find(
          (b) =>
            b.name.toLowerCase() === params.bankName.trim().toLowerCase() ||
            b.shortName.toLowerCase() === params.bankName.trim().toLowerCase()
        )?.bin
      : undefined;
    const bankBin = explicitBin ?? '971005';
    const beneficiary = tlv('00', bankBin) + tlv('01', accountTarget);
    const merchantAccount =
      tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');

    let payload = '';
    payload += tlv('00', '01');
    payload += tlv('01', isDynamic ? '12' : '11');
    payload += tlv('38', merchantAccount);
    payload += tlv('53', '704');
    if (isDynamic) {
      payload += tlv('54', String(Math.round(params.amount!)));
    }
    payload += tlv('58', 'VN');
    if (cleanPurpose) {
      payload += tlv('62', tlv('08', cleanPurpose));
    }
    const withCrcPrefix = `${payload}6304`;
    return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`;
  }

  if (qrType === 'payoo') {
    const payooTarget = cleanMerchant || cleanAccount;
    if (!payooTarget) return '';

    let payload = '';
    payload += tlv('00', '01');
    payload += tlv('01', isDynamic ? '12' : '11');

    if (cleanMerchant || !params.bankName.trim() || /[a-zA-Z]/.test(payooTarget)) {
      const payooMerchant =
        tlv('00', 'A000000727') +
        tlv('01', tlv('00', '970499') + tlv('01', payooTarget.slice(0, 24))) +
        tlv('02', 'QRIBFTTA');
      payload += tlv('38', payooMerchant);
      payload += tlv('26', tlv('00', 'VN.PAYOO') + tlv('01', payooTarget.slice(0, 24)));
    } else {
      const bankBin = findBankBin(params.bankName);
      const beneficiary = tlv('00', bankBin) + tlv('01', payooTarget);
      payload += tlv(
        '38',
        tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA')
      );
    }

    payload += tlv('53', '704');
    if (isDynamic) {
      payload += tlv('54', String(Math.round(params.amount!)));
    }
    payload += tlv('58', 'VN');
    if (cleanPurpose) {
      payload += tlv('62', tlv('08', cleanPurpose));
    }
    const withCrcPrefix = `${payload}6304`;
    return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`;
  }

  // Standard VietQR (NAPAS 24/7)
  if (!cleanAccount) return '';
  const bankBin = findBankBin(params.bankName);
  const beneficiary = tlv('00', bankBin) + tlv('01', cleanAccount);
  const merchantAccount =
    tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');

  let payload = '';
  payload += tlv('00', '01');
  payload += tlv('01', isDynamic ? '12' : '11');
  payload += tlv('38', merchantAccount);
  payload += tlv('53', '704');
  if (isDynamic) {
    payload += tlv('54', String(Math.round(params.amount!)));
  }
  payload += tlv('58', 'VN');
  if (cleanPurpose) {
    payload += tlv('62', tlv('08', cleanPurpose));
  }

  const withCrcPrefix = `${payload}6304`;
  return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`;
}

export function buildVietQrPayload(params: {
  bankName: string;
  accountNumber: string;
  amount?: number;
  purpose?: string;
  qrType?: QrPaymentProvider;
  accountOwner?: string;
  merchantId?: string;
  terminalId?: string;
}): string {
  return buildPaymentQrPayload(params);
}

export function buildQrForBankAccount(params: {
  account: StoreBankAccount | null;
  fallbackSettings?: StoreSettings;
  amount?: number;
  purpose?: string;
}): string {
  if (params.account) {
    return buildPaymentQrPayload({
      qrType: params.account.qrType,
      bankName: params.account.bankName,
      accountNumber: params.account.accountNumber,
      accountOwner: params.account.accountOwner,
      merchantId: params.account.merchantId,
      terminalId: params.account.terminalId,
      amount: params.amount,
      purpose: params.purpose,
    });
  }
  if (params.fallbackSettings?.bankAccount) {
    return buildPaymentQrPayload({
      qrType: 'vietqr',
      bankName: params.fallbackSettings.bankName,
      accountNumber: params.fallbackSettings.bankAccount,
      accountOwner: params.fallbackSettings.bankOwner,
      amount: params.amount,
      purpose: params.purpose,
    });
  }
  return '';
}
