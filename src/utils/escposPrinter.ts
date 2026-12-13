import { Invoice, Product, StoreBankAccount, StoreSettings } from '../types/store';
import { formatDateTime, formatVND, getPaymentMethodLabel } from './format';
import {
  LabelPaperSize,
  TagPrintKind,
  resolveLabelDimensionsMm,
} from './labelConfig';
import { getPrimaryBankAccount, getQrProviderMeta } from './vietqr';

export type PrinterConnectionMode = 'system' | 'serial' | 'usb' | 'lan';
export type LabelPrinterMode = 'pdf' | 'system' | 'serial' | 'usb' | 'lan';
export type LabelProtocol = 'tspl' | 'escpos';
export type { LabelPaperSize, TagPrintKind };
export type EscPosEncoding = 'ascii' | 'utf8';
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

export function isWebHidSupported(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function toPrinterAscii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function formatPrinterText(text: string, encoding: EscPosEncoding = 'ascii'): string {
  return encoding === 'utf8' ? text.replace(/\r/g, '') : toPrinterAscii(text);
}

function padColumns(
  left: string,
  right: string,
  width: number,
  encoding: EscPosEncoding = 'ascii'
): string {
  const cleanLeft = formatPrinterText(left, encoding);
  const cleanRight = formatPrinterText(right, encoding);
  const maxLeft = Math.max(4, width - cleanRight.length - 1);
  const trimmedLeft =
    cleanLeft.length > maxLeft ? cleanLeft.slice(0, maxLeft - 1) + '.' : cleanLeft;
  const spaces = Math.max(1, width - trimmedLeft.length - cleanRight.length);
  return `${trimmedLeft}${' '.repeat(spaces)}${cleanRight}`;
}

function buildEscPosQrBytes(content: string, moduleSize = 5): number[] {
  const encoder = new TextEncoder();
  const data = Array.from(encoder.encode(content));
  const storeLen = data.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  return [
    // Model 2
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    // Module size
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize & 0x0f,
    // Error correction M
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,
    // Store data
    0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30,
    ...data,
    // Print QR
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,
  ];
}

function buildEscPosCode128Bytes(content: string): number[] {
  const clean = toPrinterAscii(content).trim() || '000000';
  const payload = `{B${clean.slice(0, 32)}`;
  const encoder = new TextEncoder();
  const data = Array.from(encoder.encode(payload));
  return [
    // HRI position below barcode
    0x1d, 0x48, 0x02,
    // Barcode height 56 dots
    0x1d, 0x68, 56,
    // Module width 2
    0x1d, 0x77, 0x02,
    // GS k Code128 (73) length data
    0x1d, 0x6b, 73, data.length,
    ...data,
  ];
}

export function buildEscPosCashDrawerBytes(): Uint8Array {
  // ESC p m=0 t1=25 t2=250 (RJ11 pin 2 kick)
  return new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);
}

export function buildEscPosReceiptBytes(params: {
  invoice: Invoice;
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
  qrPayload?: string;
  account?: StoreBankAccount | null;
  encoding?: EscPosEncoding;
  openCashDrawer?: boolean;
}): Uint8Array {
  const {
    invoice,
    settings,
    paperSize,
    qrPayload,
    encoding = 'ascii',
    openCashDrawer = false,
  } = params;
  const cols = paperSize === '58mm' ? 32 : 48;
  const divider = '-'.repeat(cols);
  const encoder = new TextEncoder();
  const bytes: number[] = [];

  const pushText = (line: string) => {
    bytes.push(...Array.from(encoder.encode(formatPrinterText(line, encoding) + '\n')));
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
  pushText(padColumns(`HD: ${invoice.id}`, formatDateTime(invoice.createdAt), cols, encoding));
  pushText(padColumns('Khach:', invoice.buyerCompany || invoice.customerName, cols, encoding));
  pushText(padColumns('TT:', getPaymentMethodLabel(invoice.paymentMethod), cols, encoding));
  pushText(divider);

  for (const item of invoice.items) {
    pushText(item.name);
    const qtyPrice = `${item.quantity} ${item.unit} x ${formatVND(item.sellPrice)}`;
    const lineTotal = formatVND(item.sellPrice * item.quantity);
    pushText(padColumns(`  ${qtyPrice}`, lineTotal, cols, encoding));
  }

  pushText(divider);
  if (invoice.discount > 0) {
    pushText(padColumns('Tam tinh:', formatVND(invoice.subtotal), cols, encoding));
    pushText(padColumns('Giam gia:', `-${formatVND(invoice.discount)}`, cols, encoding));
  }
  boldOn();
  pushText(padColumns('TONG CONG:', formatVND(invoice.totalAmount), cols, encoding));
  boldOff();

  if (invoice.paymentMethod === 'cash') {
    const change =
      invoice.amountPaid > invoice.totalAmount ? invoice.amountPaid - invoice.totalAmount : 0;
    pushText(padColumns('Khach dua:', formatVND(invoice.amountPaid), cols, encoding));
    pushText(padColumns('Tien thua:', formatVND(change), cols, encoding));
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
    const activeAccount = params.account ?? getPrimaryBankAccount(settings);
    if (invoice.paymentMethod === 'transfer' && activeAccount) {
      const qrMeta = getQrProviderMeta(activeAccount.qrType);
      pushText(`Quet ma ${qrMeta.shortLabel} de thanh toan`);
      pushText(
        `${activeAccount.bankName || qrMeta.shortLabel} - ${activeAccount.accountNumber || activeAccount.merchantId || ''}`
      );
      if (activeAccount.accountOwner) pushText(activeAccount.accountOwner);
      pushText(`So tien: ${formatVND(invoice.totalAmount)} | ND: ${invoice.id}`);
    } else {
      pushText('Ma QR tra cuu hoa don');
    }
  }

  alignCenter();
  pushText('');
  pushText('Cam on quy khach va hen gap lai!');
  pushText('\n\n\n');

  if (openCashDrawer) {
    bytes.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }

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
  account?: StoreBankAccount | null;
  encoding?: EscPosEncoding;
}): Uint8Array {
  const { settings, amount, reference, paperSize, qrPayload, encoding = 'ascii' } = params;
  const activeAccount = params.account ?? getPrimaryBankAccount(settings);
  const qrMeta = getQrProviderMeta(activeAccount?.qrType);
  const cols = paperSize === '58mm' ? 32 : 48;
  const divider = '-'.repeat(cols);
  const encoder = new TextEncoder();
  const bytes: number[] = [0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01];
  const push = (t: string) =>
    bytes.push(...Array.from(encoder.encode(formatPrinterText(t, encoding) + '\n')));

  push(settings.storeName.toUpperCase());
  bytes.push(0x1b, 0x45, 0x00);
  push(`PHIEU CHUYEN KHOAN ${qrMeta.shortLabel.toUpperCase()}`);
  push(divider);
  if (activeAccount) {
    push(
      `${activeAccount.bankName || qrMeta.shortLabel} - ${activeAccount.accountNumber || activeAccount.merchantId || ''}`
    );
    if (activeAccount.accountOwner) push(activeAccount.accountOwner);
  }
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

export function buildEscPosTestBytes(
  settings: StoreSettings,
  paperSize: ReceiptPaperSize,
  encoding: EscPosEncoding = 'ascii',
  openCashDrawer = false
): Uint8Array {
  const cols = paperSize === '58mm' ? 32 : 48;
  const divider = '-'.repeat(cols);
  const encoder = new TextEncoder();
  const bytes: number[] = [0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01];
  const push = (t: string) =>
    bytes.push(...Array.from(encoder.encode(formatPrinterText(t, encoding) + '\n')));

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
  if (openCashDrawer) {
    bytes.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }
  bytes.push(0x1d, 0x56, 0x42, 0x00);
  return new Uint8Array(bytes);
}

// ---------- Label / Price Tag Printers (TSPL2 + ESC/POS roll tags) ----------

function sanitizeTsplString(text: string): string {
  return toPrinterAscii(text).replace(/"/g, "'").replace(/\s+/g, ' ').trim();
}

export function buildTsplLabelBytes(params: {
  products: Product[];
  settings: StoreSettings;
  labelSize: LabelPaperSize;
  tagKind?: TagPrintKind;
  customWidthMm?: number;
  customHeightMm?: number;
  codeType?: 'barcode' | 'qr';
}): Uint8Array {
  const {
    products,
    settings,
    labelSize,
    tagKind = 'product',
    customWidthMm,
    customHeightMm,
    codeType = 'barcode',
  } = params;
  const { widthMm, heightMm } = resolveLabelDimensionsMm(
    labelSize,
    customWidthMm,
    customHeightMm
  );
  const dotsW = widthMm * 8; // 203 DPI standard (~8 dots/mm)
  const dotsH = heightMm * 8;
  const encoder = new TextEncoder();
  const lines: string[] = [];

  const maxTitleChars =
    widthMm <= 35 ? 18 : widthMm <= 45 ? 24 : widthMm <= 60 ? 30 : Math.floor(widthMm * 0.52);

  for (const product of products) {
    const storeLine = sanitizeTsplString(settings.storeName).slice(0, maxTitleChars);
    const nameLine = sanitizeTsplString(product.name).slice(0, maxTitleChars);
    const priceText = sanitizeTsplString(formatVND(product.sellPrice));
    const unitText = sanitizeTsplString(`/${product.unit}`);
    const priceLine = sanitizeTsplString(`${formatVND(product.sellPrice)} / ${product.unit}`);
    const skuClean = sanitizeTsplString(product.sku || product.id) || '8930000000000';
    const isEan13 = /^\d{13}$/.test(skuClean);
    const barcodeType = isEan13 ? 'EAN13' : '128';

    lines.push(`SIZE ${widthMm} mm, ${heightMm} mm`);
    lines.push('GAP 2 mm, 0 mm');
    lines.push('DIRECTION 1');
    lines.push('DENSITY 8');
    lines.push('CLS');

    if (tagKind === 'shelf') {
      // Shelf Price Tag layout: prominent big price + optional pack/wholesale price + code
      const headerBandH = Math.min(34, Math.max(24, Math.round(dotsH * 0.14)));
      lines.push(`BAR 0,0,${dotsW},${headerBandH}`);
      lines.push(`REVERSE 0,0,${dotsW},${headerBandH}`);
      lines.push(`TEXT 14,6,"2",0,1,1,"${storeLine}"`);
      lines.push(`TEXT 14,${headerBandH + 10},"3",0,1,1,"${nameLine}"`);

      const priceScaleX = widthMm >= 75 ? 2 : 1;
      const priceScaleY = heightMm >= 35 ? 2 : 1;
      const priceY = headerBandH + 46;

      if (codeType === 'qr') {
        const qrCell = widthMm >= 75 ? 4 : 3;
        const qrSizeDots = qrCell * 29;
        const qrX = Math.max(16, dotsW - qrSizeDots - 20);
        const qrY = Math.max(headerBandH + 34, dotsH - qrSizeDots - 28);
        const qrPayload = JSON.stringify({
          sku: skuClean,
          name: nameLine,
          price: product.sellPrice,
        }).replace(/"/g, "'");
        lines.push(`TEXT 14,${priceY},"4",0,${priceScaleX},${priceScaleY},"${priceText}"`);
        lines.push(`TEXT 14,${priceY + 34 * priceScaleY},"2",0,1,1,"${unitText}"`);
        if (product.packUnit && product.packPrice) {
          lines.push(
            `TEXT 14,${Math.min(dotsH - 26, priceY + 60 * priceScaleY)},"1",0,1,1,"${sanitizeTsplString(`${product.packUnit}: ${formatVND(product.packPrice)}`)}"`
          );
        }
        lines.push(`QRCODE ${qrX},${qrY},M,${qrCell},A,0,"${qrPayload}"`);
        lines.push(`TEXT ${qrX},${Math.min(dotsH - 22, qrY + qrSizeDots + 2)},"1",0,1,1,"${skuClean.slice(0, 16)}"`);
      } else {
        const narrowBar = dotsW >= 560 ? 2 : 1;
        const barcodeH = Math.max(40, Math.min(68, Math.round(dotsH * 0.28)));
        const barcodeY = Math.max(priceY + 46, dotsH - barcodeH - 26);
        lines.push(`TEXT 14,${priceY},"4",0,${priceScaleX},${priceScaleY},"${priceText} ${unitText}"`);
        if (product.packUnit && product.packPrice && dotsW >= 480) {
          lines.push(
            `TEXT ${Math.round(dotsW * 0.56)},${priceY + 6},"2",0,1,1,"${sanitizeTsplString(`${product.packUnit}: ${formatVND(product.packPrice)}`)}"`
          );
        }
        lines.push(
          `BARCODE 16,${barcodeY},"${barcodeType}",${barcodeH},1,0,${narrowBar},2,"${skuClean}"`
        );
      }
    } else {
      // Product Sticker Tag layout: compact barcode/QR + product name + price
      lines.push(`TEXT 14,10,"2",0,1,1,"${storeLine}"`);
      lines.push(`TEXT 14,34,"2",0,1,1,"${nameLine}"`);

      if (codeType === 'qr') {
        const qrY = heightMm <= 25 ? 58 : 62;
        const qrCell = widthMm <= 35 ? 3 : widthMm >= 60 ? 5 : 4;
        const priceX = widthMm <= 35 ? 115 : qrCell >= 5 ? 165 : 135;
        const qrPayload = JSON.stringify({
          sku: skuClean,
          name: nameLine,
          price: product.sellPrice,
        }).replace(/"/g, "'");
        lines.push(`QRCODE 16,${qrY},M,${qrCell},A,0,"${qrPayload}"`);
        lines.push(`TEXT ${priceX},${qrY + 12},"3",0,1,1,"${priceText}"`);
        lines.push(`TEXT ${priceX},${qrY + 42},"1",0,1,1,"${unitText}"`);
        lines.push(`TEXT ${priceX},${qrY + 64},"1",0,1,1,"${skuClean.slice(0, 14)}"`);
      } else {
        const priceY = heightMm <= 25 ? 58 : 62;
        const barcodeY = heightMm <= 25 ? 88 : Math.min(dotsH - 68, 102);
        const barcodeH = heightMm <= 25 ? 46 : 62;
        const narrowBar = dotsW <= 280 ? 1 : 2;
        lines.push(`TEXT 14,${priceY},"3",0,1,1,"${priceLine}"`);
        lines.push(
          `BARCODE 16,${barcodeY},"${barcodeType}",${barcodeH},1,0,${narrowBar},2,"${skuClean}"`
        );
      }
    }

    lines.push('PRINT 1,1');
  }

  return encoder.encode(lines.join('\r\n') + '\r\n');
}

export function buildTsplTestBytes(params: {
  settings: StoreSettings;
  labelSize: LabelPaperSize;
  tagKind?: TagPrintKind;
  customWidthMm?: number;
  customHeightMm?: number;
}): Uint8Array {
  const sampleProduct: Product = {
    id: 'test-label',
    sku: '8934563138165',
    name: 'San pham in thu tem gia',
    category: 'Khác',
    unit: 'Cai',
    costPrice: 10000,
    sellPrice: 15000,
    stock: 10,
    minStock: 2,
  };
  return buildTsplLabelBytes({
    products: [sampleProduct],
    settings: params.settings,
    labelSize: params.labelSize,
    tagKind: params.tagKind,
    customWidthMm: params.customWidthMm,
    customHeightMm: params.customHeightMm,
    codeType: 'barcode',
  });
}

export function buildEscPosPriceTagBytes(params: {
  products: Product[];
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
  tagKind?: TagPrintKind;
  codeType?: 'barcode' | 'qr';
  encoding?: EscPosEncoding;
}): Uint8Array {
  const {
    products,
    settings,
    paperSize,
    tagKind = 'product',
    codeType = 'barcode',
    encoding = 'ascii',
  } = params;
  const cols = paperSize === '58mm' ? 32 : 48;
  const divider = (tagKind === 'shelf' ? '=' : '-').repeat(cols);
  const encoder = new TextEncoder();
  const bytes: number[] = [0x1b, 0x40];

  const push = (line: string) => {
    bytes.push(...Array.from(encoder.encode(formatPrinterText(line, encoding) + '\n')));
  };

  for (const product of products) {
    bytes.push(0x1b, 0x61, 0x01); // center
    push(divider);
    if (tagKind === 'shelf') {
      push(`[TEM GIA KE] ${settings.storeName.toUpperCase()}`);
    } else {
      push(settings.storeName.toUpperCase());
    }
    bytes.push(0x1b, 0x45, 0x01); // bold on
    push(product.name);
    if (tagKind === 'shelf') {
      bytes.push(0x1d, 0x21, 0x11); // double width + height on ESC/POS thermal
      push(`${formatVND(product.sellPrice)}`);
      bytes.push(0x1d, 0x21, 0x00); // reset font size
      push(`Don vi: ${product.unit}${product.packUnit && product.packPrice ? ` | ${product.packUnit}: ${formatVND(product.packPrice)}` : ''}`);
    } else {
      push(`${formatVND(product.sellPrice)} / ${product.unit}`);
    }
    bytes.push(0x1b, 0x45, 0x00); // bold off
    const skuClean = product.sku || product.id;
    if (codeType === 'qr') {
      bytes.push(...buildEscPosQrBytes(skuClean, tagKind === 'shelf' ? 5 : 4));
      push(`SKU: ${skuClean}`);
    } else {
      bytes.push(...buildEscPosCode128Bytes(skuClean));
    }
    push('');
  }
  push(divider);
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

