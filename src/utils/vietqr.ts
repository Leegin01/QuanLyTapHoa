export interface VietnamBank {
  name: string;
  shortName: string;
  bin: string;
}

export const VIETNAM_BANKS: VietnamBank[] = [
  { name: 'Vietcombank', shortName: 'VCB', bin: '970436' },
  { name: 'Techcombank', shortName: 'TCB', bin: '970407' },
  { name: 'MB Bank', shortName: 'MB', bin: '970422' },
  { name: 'BIDV', shortName: 'BIDV', bin: '970418' },
  { name: 'VietinBank', shortName: 'ICB', bin: '970415' },
  { name: 'ACB', shortName: 'ACB', bin: '970416' },
  { name: 'VPBank', shortName: 'VPB', bin: '970432' },
  { name: 'TPBank', shortName: 'TPB', bin: '970423' },
  { name: 'Sacombank', shortName: 'STB', bin: '970403' },
  { name: 'Agribank', shortName: 'VBA', bin: '970405' },
  { name: 'HDBank', shortName: 'HDB', bin: '970437' },
  { name: 'VIB', shortName: 'VIB', bin: '970441' },
  { name: 'SHB', shortName: 'SHB', bin: '970443' },
  { name: 'OCB', shortName: 'OCB', bin: '970448' },
  { name: 'MSB', shortName: 'MSB', bin: '970426' },
];

export function findBankBin(bankName: string): string {
  const q = bankName.trim().toLowerCase();
  const match = VIETNAM_BANKS.find(
    (b) => b.name.toLowerCase() === q || b.shortName.toLowerCase() === q || b.bin === q
  );
  return match?.bin ?? '970436';
}

function tlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

function crc16Ccitt(input: string): string {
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
    .replace(/[^a-zA-Z0-9\s\-_]/g, '')
    .trim();
}

export function buildVietQrPayload(params: {
  bankName: string;
  accountNumber: string;
  amount?: number;
  purpose?: string;
}): string {
  const cleanAccount = params.accountNumber.replace(/[^a-zA-Z0-9]/g, '');
  if (!cleanAccount) return '';

  const bankBin = findBankBin(params.bankName);
  const beneficiary = tlv('00', bankBin) + tlv('01', cleanAccount);
  const merchantAccount = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');

  const isDynamic = typeof params.amount === 'number' && params.amount > 0;
  let payload = '';
  payload += tlv('00', '01'); // Payload Format Indicator
  payload += tlv('01', isDynamic ? '12' : '11'); // Dynamic vs Static QR
  payload += tlv('38', merchantAccount); // NAPAS VietQR
  payload += tlv('53', '704'); // VND
  if (isDynamic) {
    payload += tlv('54', String(Math.round(params.amount!)));
  }
  payload += tlv('58', 'VN');
  if (params.purpose) {
    const cleanPurpose = stripVietnameseForQr(params.purpose).slice(0, 25);
    if (cleanPurpose) {
      payload += tlv('62', tlv('08', cleanPurpose));
    }
  }

  const withCrcPrefix = `${payload}6304`;
  return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`;
}
