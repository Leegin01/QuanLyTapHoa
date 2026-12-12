import { Invoice, StoreSettings } from '../types/store';
import { formatDateTime, formatVND, getPaymentMethodLabel } from './format';

export type PrinterConnectionMode = 'system' | 'serial' | 'usb';
export type ReceiptPaperSize = '58mm' | '80mm' | 'a4';

export interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

export interface UsbDeviceLike {
  vendorId?: number;
  productId?: number;
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: {
    configurationValue?: number;
    interfaces: Array<{
      interfaceNumber: number;
      alternate: {
        endpoints: Array<{
          endpointNumber: number;
          direction: 'in' | 'out';
          type: string;
        }>;
      };
    }>;
  } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<unknown>;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator;
}

function toPrinterAscii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function padColumns(left: string, right: string, width: number): string {
  const cleanLeft = toPrinterAscii(left);
  const cleanRight = toPrinterAscii(right);
  const maxLeft = Math.max(4, width - cleanRight.length - 1);
  const trimmedLeft =
    cleanLeft.length > maxLeft ? cleanLeft.slice(0, maxLeft - 1) + '.' : cleanLeft;
  const spaces = Math.max(1, width - trimmedLeft.length - cleanRight.length);
  return `${trimmedLeft}${' '.repeat(spaces)}${cleanRight}`;
}

function buildEscPosQrBytes(content: string): number[] {
  const encoder = new TextEncoder();
  const data = Array.from(encoder.encode(content));
  const storeLen = data.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  return [
    // Model 2
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    // Module size 5
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05,
    // Error correction M
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,
    // Store data
    0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30,
    ...data,
    // Print QR
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,
  ];
}

export function buildEscPosReceiptBytes(params: {
  invoice: Invoice;
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
  qrPayload?: string;
}): Uint8Array {
  const { invoice, settings, paperSize, qrPayload } = params;
  const cols = paperSize === '58mm' ? 32 : 48;
  const divider = '-'.repeat(cols);
  const encoder = new TextEncoder();
  const bytes: number[] = [];

  const pushText = (line: string) => {
    bytes.push(...Array.from(encoder.encode(toPrinterAscii(line) + '\n')));
  };
  const alignCenter = () => bytes.push(0x1b, 0x61, 0x01);
  const alignLeft = () => bytes.push(0x1b, 0x61, 0x00);
  const boldOn = () => bytes.push(0x1b, 0x45, 0x01);
  const boldOff = () => bytes.push(0x1b, 0x45, 0x00);

  // Initialize printer
  bytes.push(0x1b, 0x40);

  alignCenter();
  boldOn();
  pushText(settings.storeName.toUpperCase());
  boldOff();
  if (settings.address) pushText(settings.address);
  if (settings.phone) pushText(`DT: ${settings.phone}`);
  pushText(divider);

  alignLeft();
  pushText(padColumns(`HD: ${invoice.id}`, formatDateTime(invoice.createdAt), cols));
  pushText(padColumns('Khach:', invoice.buyerCompany || invoice.customerName, cols));
  pushText(padColumns('TT:', getPaymentMethodLabel(invoice.paymentMethod), cols));
  pushText(divider);

  for (const item of invoice.items) {
    pushText(item.name);
    const qtyPrice = `${item.quantity} ${item.unit} x ${formatVND(item.sellPrice)}`;
    const lineTotal = formatVND(item.sellPrice * item.quantity);
    pushText(padColumns(`  ${qtyPrice}`, lineTotal, cols));
  }

  pushText(divider);
  if (invoice.discount > 0) {
    pushText(padColumns('Tam tinh:', formatVND(invoice.subtotal), cols));
    pushText(padColumns('Giam gia:', `-${formatVND(invoice.discount)}`, cols));
  }
  boldOn();
  pushText(padColumns('TONG CONG:', formatVND(invoice.totalAmount), cols));
  boldOff();

  if (invoice.paymentMethod === 'cash') {
    const change =
      invoice.amountPaid > invoice.totalAmount ? invoice.amountPaid - invoice.totalAmount : 0;
    pushText(padColumns('Khach dua:', formatVND(invoice.amountPaid), cols));
    pushText(padColumns('Tien thua:', formatVND(change), cols));
  }

  if (invoice.eInvoice) {
    pushText(divider);
    pushText(`HDDT: ${invoice.eInvoice.provider.toUpperCase()} #${invoice.eInvoice.invoiceNumber}`);
    pushText(`Ma tra cuu: ${invoice.eInvoice.lookupCode}`);
  }

  if (qrPayload) {
    pushText('');
    alignCenter();
    bytes.push(...buildEscPosQrBytes(qrPayload));
    pushText('');
    if (invoice.paymentMethod === 'transfer' && settings.bankAccount) {
      pushText('Quet ma VietQR de thanh toan');
      pushText(`${settings.bankName} - ${settings.bankAccount}`);
      if (settings.bankOwner) pushText(settings.bankOwner);
      pushText(`So tien: ${formatVND(invoice.totalAmount)} | ND: ${invoice.id}`);
    } else {
      pushText('Ma QR tra cuu hoa don');
    }
  }

  alignCenter();
  pushText('');
  pushText('Cam on quy khach va hen gap lai!');
  pushText('\n\n\n');

  // Partial paper cut
  bytes.push(0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(bytes);
}

export function buildEscPosTransferQrBytes(params: {
  settings: StoreSettings;
  amount: number;
  reference: string;
  paperSize: ReceiptPaperSize;
  qrPayload: string;
}): Uint8Array {
  const { settings, amount, reference, paperSize, qrPayload } = params;
  const cols = paperSize === '58mm' ? 32 : 48;
  const divider = '-'.repeat(cols);
  const encoder = new TextEncoder();
  const bytes: number[] = [0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01];
  const push = (t: string) => bytes.push(...Array.from(encoder.encode(toPrinterAscii(t) + '\n')));

  push(settings.storeName.toUpperCase());
  bytes.push(0x1b, 0x45, 0x00);
  push('PHIEU CHUYEN KHOAN VIETQR');
  push(divider);
  push(`${settings.bankName} - ${settings.bankAccount}`);
  if (settings.bankOwner) push(settings.bankOwner);
  bytes.push(0x1b, 0x45, 0x01);
  push(`SO TIEN: ${formatVND(amount)}`);
  bytes.push(0x1b, 0x45, 0x00);
  push(`Noi dung: ${reference}`);
  push('');
  bytes.push(...buildEscPosQrBytes(qrPayload));
  push('');
  push(formatDateTime(new Date().toISOString()));
  push('\n\n\n');
  bytes.push(0x1d, 0x56, 0x42, 0x00);
  return new Uint8Array(bytes);
}

export function buildEscPosTestBytes(settings: StoreSettings, paperSize: ReceiptPaperSize): Uint8Array {
  const cols = paperSize === '58mm' ? 32 : 48;
  const divider = '-'.repeat(cols);
  const encoder = new TextEncoder();
  const bytes: number[] = [0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01];
  const push = (t: string) => bytes.push(...Array.from(encoder.encode(toPrinterAscii(t) + '\n')));

  push(settings.storeName.toUpperCase());
  bytes.push(0x1b, 0x45, 0x00);
  push('KIEM TRA KET NOI MAY IN NHIET');
  push(divider);
  push(`Kho giay: ${paperSize} (${cols} ky tu/dong)`);
  push(formatDateTime(new Date().toISOString()));
  push(divider);
  bytes.push(...buildEscPosQrBytes(`POS-TEST-${Date.now()}`));
  push('\nKet noi may in ESC/POS thanh cong!');
  push('\n\n\n');
  bytes.push(0x1d, 0x56, 0x42, 0x00);
  return new Uint8Array(bytes);
}

export async function sendBytesToSerialPort(port: SerialPortLike, data: Uint8Array) {
  if (!port.writable) {
    throw new Error('Cổng máy in Serial chưa sẵn sàng ghi dữ liệu.');
  }
  const writer = port.writable.getWriter();
  try {
    await writer.write(data);
  } finally {
    writer.releaseLock();
  }
}

export async function sendBytesToUsbPrinter(device: UsbDeviceLike, data: Uint8Array) {
  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration || device.configuration.configurationValue !== 1) {
    await device.selectConfiguration(1);
  }
  const iface = device.configuration?.interfaces[0];
  if (!iface) {
    throw new Error('Không tìm thấy giao diện USB của máy in.');
  }
  await device.claimInterface(iface.interfaceNumber);
  const outEndpoint = iface.alternate.endpoints.find((ep) => ep.direction === 'out');
  if (!outEndpoint) {
    throw new Error('Không tìm thấy kênh xuất dữ liệu (OUT endpoint) của máy in USB.');
  }
  await device.transferOut(outEndpoint.endpointNumber, data as unknown as BufferSource);
}
