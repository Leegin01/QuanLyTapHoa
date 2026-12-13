import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { Invoice, Product, StoreBankAccount, StoreSettings } from '../types/store';
import { drawBarcodeOnCanvas } from './barcode';
import { ReceiptPaperSize } from './escposPrinter';
import { formatDateTime, formatVND, getPaymentMethodLabel } from './format';
import {
  LabelPaperSize,
  TagPrintKind,
  computeA4LabelGrid,
  resolveLabelDimensionsMm,
} from './labelConfig';
import {
  buildQrForBankAccount,
  getPrimaryBankAccount,
  getQrProviderMeta,
} from './vietqr';

const FONT_SANS = '"DM Sans", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width <= maxWidth) {
            slice += ch;
          } else {
            if (slice) lines.push(slice);
            slice = ch;
          }
        }
        current = slice;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number
) {
  if (!value) return;
  try {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const pad = 2;
    const totalModules = count + pad * 2;
    const cell = size / totalModules;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.modules.get(r, c)) {
          ctx.fillRect(
            Math.floor(x + (c + pad) * cell),
            Math.floor(y + (r + pad) * cell),
            Math.ceil(cell),
            Math.ceil(cell)
          );
        }
      }
    }
  } catch {
    // Ignore malformed QR payload
  }
}

function triggerPdfDownload(doc: jsPDF, filename: string) {
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveCanvasAsPdf(
  canvas: HTMLCanvasElement,
  paperSize: ReceiptPaperSize,
  filename: string
) {
  if (paperSize === '58mm' || paperSize === '80mm') {
    const widthMm = paperSize === '58mm' ? 58 : 80;
    const heightMm = Math.max(60, Math.ceil((canvas.height / canvas.width) * widthMm));
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [widthMm, heightMm],
      compress: true,
    });
    const imgData = canvas.toDataURL('image/png');
    doc.addImage(imgData, 'PNG', 0, 0, widthMm, heightMm);
    triggerPdfDownload(doc, filename);
    return;
  }

  // A4 multi-page export (210mm x 297mm)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  const marginMm = 10;
  const usableWidthMm = 210 - marginMm * 2;
  const usableHeightMm = 297 - marginMm * 2;
  const pxPerMm = canvas.width / usableWidthMm;
  const pageSlicePx = Math.floor(usableHeightMm * pxPerMm);

  let offsetY = 0;
  let pageIndex = 0;
  while (offsetY < canvas.height) {
    const sliceH = Math.min(pageSlicePx, canvas.height - offsetY);
    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = canvas.width;
    pageCanvas.height = sliceH;
    const pCtx = pageCanvas.getContext('2d');
    if (pCtx) {
      pCtx.fillStyle = '#ffffff';
      pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      pCtx.drawImage(canvas, 0, offsetY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
    }
    if (pageIndex > 0) doc.addPage();
    const sliceHeightMm = (sliceH / canvas.width) * usableWidthMm;
    doc.addImage(pageCanvas.toDataURL('image/png'), 'PNG', marginMm, marginMm, usableWidthMm, sliceHeightMm);
    offsetY += sliceH;
    pageIndex += 1;
  }

  triggerPdfDownload(doc, filename);
}

function drawDashedLine(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number) {
  ctx.save();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

export function saveInvoicePdf(params: {
  invoice: Invoice;
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
  accountId?: string;
}): string {
  const { invoice, settings, paperSize, accountId } = params;
  const logicalWidth = paperSize === '58mm' ? 320 : paperSize === '80mm' ? 440 : 720;
  const pad = paperSize === '58mm' ? 16 : 24;
  const contentW = logicalWidth - pad * 2;
  const scale = 2.5;

  const activeAccount = getPrimaryBankAccount(settings, accountId);
  const qrMeta = getQrProviderMeta(activeAccount?.qrType);
  const vietQrPayload =
    invoice.paymentMethod === 'transfer' && activeAccount
      ? buildQrForBankAccount({
          account: activeAccount,
          fallbackSettings: settings,
          amount: invoice.totalAmount,
          purpose: invoice.id,
        })
      : '';

  const eInvoiceQrPayload = invoice.eInvoice
    ? `HDDT|${invoice.eInvoice.provider.toUpperCase()}|${invoice.eInvoice.templateCode}|${invoice.eInvoice.invoiceSeries}|${invoice.eInvoice.invoiceNumber}|${invoice.eInvoice.lookupCode}`
    : '';

  const changeAmount =
    invoice.paymentMethod === 'cash' && invoice.amountPaid > invoice.totalAmount
      ? invoice.amountPaid - invoice.totalAmount
      : 0;

  // Measure & render pass
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = 10;
  measureCanvas.height = 10;
  const mCtx = measureCanvas.getContext('2d')!;

  const baseFont = paperSize === '58mm' ? 12 : 13;
  const smallFont = paperSize === '58mm' ? 10.5 : 11.5;
  const titleFont = paperSize === '58mm' ? 15 : 18;
  const lineH = Math.round(baseFont * 1.45);

  const runPass = (draw: boolean, fixedHeight = 10): { canvas: HTMLCanvasElement; totalHeight: number } => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(logicalWidth * scale);
    canvas.height = Math.round(fixedHeight * scale);
    const ctx = draw ? canvas.getContext('2d')! : mCtx;
    if (draw) {
      ctx.scale(scale, scale);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, logicalWidth, fixedHeight);
    }

    let y = pad;
    const centerX = logicalWidth / 2;

    const drawCentered = (text: string, font: string, color: string, gapAfter = 4) => {
      ctx.font = font;
      const lines = wrapTextLines(ctx, text, contentW);
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const line of lines) {
        if (draw) ctx.fillText(line, centerX, y);
        y += lineH;
      }
      y += gapAfter;
    };

    const drawPair = (left: string, right: string, leftFont: string, rightFont: string, color = '#0f172a') => {
      ctx.textBaseline = 'top';
      ctx.fillStyle = color;
      ctx.font = rightFont;
      const rightW = right ? ctx.measureText(right).width : 0;
      if (draw && right) {
        ctx.textAlign = 'right';
        ctx.fillText(right, logicalWidth - pad, y);
      }
      ctx.font = leftFont;
      const leftLines = wrapTextLines(ctx, left, Math.max(80, contentW - rightW - 10));
      ctx.textAlign = 'left';
      for (const l of leftLines) {
        if (draw) ctx.fillText(l, pad, y);
        y += lineH;
      }
    };

    drawCentered(settings.storeName.toUpperCase(), `700 ${titleFont}px ${FONT_SANS}`, '#0f172a', 2);
    if (settings.address) {
      drawCentered(settings.address, `400 ${smallFont}px ${FONT_SANS}`, '#475569', 1);
    }
    if (settings.phone) {
      drawCentered(`ĐT: ${settings.phone}`, `400 ${smallFont}px ${FONT_SANS}`, '#475569', 4);
    }
    drawCentered('HOÁ ĐƠN BÁN HÀNG', `700 ${baseFont}px ${FONT_SANS}`, '#0f766e', 6);

    if (draw) drawDashedLine(ctx, pad, logicalWidth - pad, y);
    y += 10;

    drawPair(
      `Số: ${invoice.id}`,
      formatDateTime(invoice.createdAt),
      `600 ${smallFont}px ${FONT_MONO}`,
      `400 ${smallFont}px ${FONT_MONO}`,
      '#334155'
    );
    drawPair(
      `Khách: ${invoice.buyerCompany || invoice.customerName}`,
      getPaymentMethodLabel(invoice.paymentMethod),
      `500 ${smallFont}px ${FONT_SANS}`,
      `600 ${smallFont}px ${FONT_SANS}`,
      '#334155'
    );
    if (invoice.buyerTaxCode) {
      drawPair(
        `MST người mua: ${invoice.buyerTaxCode}`,
        '',
        `400 ${smallFont}px ${FONT_MONO}`,
        `400 ${smallFont}px ${FONT_MONO}`,
        '#475569'
      );
    }
    y += 4;
    if (draw) drawDashedLine(ctx, pad, logicalWidth - pad, y);
    y += 10;

    for (const item of invoice.items) {
      ctx.font = `600 ${baseFont}px ${FONT_SANS}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const nameLines = wrapTextLines(ctx, item.name, contentW);
      for (const nl of nameLines) {
        if (draw) ctx.fillText(nl, pad, y);
        y += lineH;
      }
      drawPair(
        `  ${item.quantity} ${item.unit} × ${formatVND(item.sellPrice)}`,
        formatVND(item.sellPrice * item.quantity),
        `400 ${smallFont}px ${FONT_MONO}`,
        `600 ${smallFont}px ${FONT_MONO}`,
        '#334155'
      );
      y += 3;
    }

    y += 3;
    if (draw) drawDashedLine(ctx, pad, logicalWidth - pad, y);
    y += 10;

    if (invoice.discount > 0) {
      drawPair(
        'Tạm tính',
        formatVND(invoice.subtotal),
        `400 ${smallFont}px ${FONT_SANS}`,
        `500 ${smallFont}px ${FONT_MONO}`,
        '#475569'
      );
      drawPair(
        'Giảm giá',
        `-${formatVND(invoice.discount)}`,
        `400 ${smallFont}px ${FONT_SANS}`,
        `600 ${smallFont}px ${FONT_MONO}`,
        '#047857'
      );
    }

    drawPair(
      'TỔNG CỘNG',
      formatVND(invoice.totalAmount),
      `700 ${baseFont + 1}px ${FONT_SANS}`,
      `700 ${baseFont + 2}px ${FONT_MONO}`,
      '#0f172a'
    );

    if (invoice.paymentMethod === 'cash') {
      drawPair(
        'Khách đưa',
        formatVND(invoice.amountPaid),
        `400 ${smallFont}px ${FONT_SANS}`,
        `500 ${smallFont}px ${FONT_MONO}`,
        '#475569'
      );
      drawPair(
        'Tiền thừa',
        formatVND(changeAmount),
        `400 ${smallFont}px ${FONT_SANS}`,
        `500 ${smallFont}px ${FONT_MONO}`,
        '#475569'
      );
    }

    if (vietQrPayload && activeAccount) {
      y += 8;
      if (draw) drawDashedLine(ctx, pad, logicalWidth - pad, y);
      y += 12;
      const qrSize = paperSize === '58mm' ? 128 : 148;
      if (draw) drawQrOnCanvas(ctx, vietQrPayload, centerX - qrSize / 2, y, qrSize);
      y += qrSize + 8;
      drawCentered(`Quét ${qrMeta.shortLabel} · ${formatVND(invoice.totalAmount)}`, `700 ${baseFont}px ${FONT_SANS}`, '#0f172a', 2);
      drawCentered(
        `${activeAccount.bankName || qrMeta.shortLabel} · ${activeAccount.accountNumber || activeAccount.merchantId || ''}`,
        `500 ${smallFont}px ${FONT_MONO}`,
        '#334155',
        1
      );
      if (activeAccount.accountOwner) {
        drawCentered(activeAccount.accountOwner, `500 ${smallFont}px ${FONT_SANS}`, '#475569', 1);
      }
      drawCentered(`Nội dung CK: ${invoice.id}`, `400 ${smallFont}px ${FONT_MONO}`, '#64748b', 4);
    }

    if (invoice.eInvoice) {
      y += 6;
      if (draw) drawDashedLine(ctx, pad, logicalWidth - pad, y);
      y += 10;
      drawCentered(
        `HĐĐT (${invoice.eInvoice.provider.toUpperCase()}) · Số ${invoice.eInvoice.invoiceNumber}`,
        `700 ${smallFont}px ${FONT_SANS}`,
        '#0f766e',
        2
      );
      drawCentered(
        `Mẫu ${invoice.eInvoice.templateCode} · ${invoice.eInvoice.invoiceSeries}`,
        `400 ${smallFont}px ${FONT_MONO}`,
        '#475569',
        2
      );
      drawCentered(`Tra cứu: ${invoice.eInvoice.lookupCode}`, `400 ${smallFont}px ${FONT_MONO}`, '#475569', 6);
      if (eInvoiceQrPayload) {
        const qrSize = 96;
        if (draw) drawQrOnCanvas(ctx, eInvoiceQrPayload, centerX - qrSize / 2, y, qrSize);
        y += qrSize + 6;
      }
    }

    if (invoice.note) {
      y += 4;
      drawCentered(`Ghi chú: ${invoice.note}`, `400 ${smallFont}px ${FONT_SANS}`, '#64748b', 4);
    }

    y += 6;
    drawCentered('Cảm ơn quý khách và hẹn gặp lại!', `500 ${smallFont}px ${FONT_SANS}`, '#64748b', 0);
    y += pad;

    return { canvas, totalHeight: y };
  };

  const { totalHeight } = runPass(false);
  const { canvas } = runPass(true, totalHeight);
  const filename = `${invoice.id.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`;
  saveCanvasAsPdf(canvas, paperSize, filename);
  return filename;
}

export function saveTransferQrPdf(params: {
  settings: StoreSettings;
  amount: number;
  reference: string;
  paperSize: ReceiptPaperSize;
  account?: StoreBankAccount | null;
  accountId?: string;
}): string {
  const { settings, amount, reference, paperSize } = params;
  const activeAccount =
    params.account ?? getPrimaryBankAccount(settings, params.accountId);
  const qrMeta = getQrProviderMeta(activeAccount?.qrType);

  const logicalWidth = paperSize === '58mm' ? 320 : 420;
  const logicalHeight = 470;
  const scale = 2.5;
  const pad = 24;
  const centerX = logicalWidth / 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalWidth * scale);
  canvas.height = Math.round(logicalHeight * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  const qrPayload = buildQrForBankAccount({
    account: activeAccount,
    fallbackSettings: settings,
    amount,
    purpose: reference,
  });

  let y = pad;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillText(settings.storeName.toUpperCase(), centerX, y);
  y += 24;

  ctx.fillStyle = '#0f766e';
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.fillText(`PHIẾU QUÉT MÃ ${qrMeta.shortLabel.toUpperCase()} CHUYỂN KHOẢN`, centerX, y);
  y += 22;

  drawDashedLine(ctx, pad, logicalWidth - pad, y);
  y += 16;

  const qrSize = 180;
  drawQrOnCanvas(ctx, qrPayload, centerX - qrSize / 2, y, qrSize);
  y += qrSize + 16;

  ctx.fillStyle = '#64748b';
  ctx.font = `400 12px ${FONT_SANS}`;
  ctx.fillText('Số tiền cần chuyển', centerX, y);
  y += 18;

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillText(formatVND(amount), centerX, y);
  y += 30;

  if (activeAccount) {
    ctx.fillStyle = '#334155';
    ctx.font = `600 12.5px ${FONT_SANS}`;
    ctx.fillText(
      `${activeAccount.bankName || qrMeta.shortLabel} · ${activeAccount.accountNumber || activeAccount.merchantId || ''}`,
      centerX,
      y
    );
    y += 19;

    if (activeAccount.accountOwner) {
      ctx.fillStyle = '#475569';
      ctx.font = `500 12px ${FONT_SANS}`;
      ctx.fillText(activeAccount.accountOwner, centerX, y);
      y += 18;
    }
  }

  ctx.fillStyle = '#64748b';
  ctx.font = `400 11.5px ${FONT_MONO}`;
  ctx.fillText(`Nội dung CK: ${reference}`, centerX, y);
  y += 18;

  ctx.fillStyle = '#94a3b8';
  ctx.font = `400 10.5px ${FONT_MONO}`;
  ctx.fillText(formatDateTime(new Date().toISOString()), centerX, y);

  const safeRef = reference.replace(/[^a-zA-Z0-9-_]/g, '_') || 'QR';
  const filename = `QR-${safeRef}.pdf`;
  saveCanvasAsPdf(canvas, paperSize === 'a4' ? '80mm' : paperSize, filename);
  return filename;
}

export type PriceTagCodeType = 'qr' | 'barcode';

export function savePriceTagsPdf(params: {
  products: Product[];
  settings: StoreSettings;
  codeType?: PriceTagCodeType;
  tagKind?: TagPrintKind;
  labelSize?: LabelPaperSize;
  customWidthMm?: number;
  customHeightMm?: number;
}): string {
  const {
    products,
    settings,
    codeType = 'qr',
    tagKind = 'product',
    labelSize = '40x30',
    customWidthMm,
    customHeightMm,
  } = params;

  const dims = resolveLabelDimensionsMm(labelSize, customWidthMm, customHeightMm);
  const grid = computeA4LabelGrid(dims.widthMm, dims.heightMm);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // High-resolution A4 canvas: ~6 px per mm -> 1260 × 1782 px (crisp for 35mm-100mm tags)
  const pxPerMm = 6;
  const scale = 1.5;
  const canvasW = Math.round(210 * pxPerMm);
  const canvasH = Math.round(297 * pxPerMm);
  const cardW = grid.cardWidthMm * pxPerMm;
  const cardH = grid.cardHeightMm * pxPerMm;
  const marginX = grid.marginXMm * pxPerMm;
  const marginY = grid.marginYMm * pxPerMm;
  const gapX = grid.gapXMm * pxPerMm;
  const gapY = grid.gapYMm * pxPerMm;

  const totalPages = Math.max(1, Math.ceil(products.length / grid.perPage));
  for (let page = 0; page < totalPages; page += 1) {
    const slice = products.slice(page * grid.perPage, (page + 1) * grid.perPage);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(canvasW * scale);
    canvas.height = Math.round(canvasH * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Header on page
    ctx.fillStyle = '#334155';
    ctx.font = `600 17px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const kindLabel = tagKind === 'shelf' ? 'Tem giá kệ hàng' : 'Tem mã hàng';
    const modeLabel = codeType === 'barcode' ? 'Mã vạch' : 'Mã QR';
    ctx.fillText(
      `${settings.storeName} · ${kindLabel} (${modeLabel} · ${dims.label} · ${products.length} tem)`,
      8 * pxPerMm,
      20
    );

    slice.forEach((p, idx) => {
      const col = idx % grid.cols;
      const row = Math.floor(idx / grid.cols);
      const x = marginX + col * (cardW + gapX);
      const y = marginY + row * (cardH + gapY);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, cardW, cardH);
      ctx.strokeStyle = tagKind === 'shelf' ? '#0f766e' : '#94a3b8';
      ctx.lineWidth = tagKind === 'shelf' ? 2 : 1.5;
      ctx.strokeRect(x, y, cardW, cardH);

      const pad = Math.max(8, Math.round(Math.min(cardW, cardH) * 0.065));
      const innerW = cardW - pad * 2;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      if (tagKind === 'shelf') {
        // Top accent band for Shelf Price Tag
        const bandH = Math.max(20, Math.round(cardH * 0.17));
        ctx.fillStyle = '#0f766e';
        ctx.fillRect(x, y, cardW, bandH);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${Math.max(10, Math.round(bandH * 0.48))}px ${FONT_SANS}`;
        ctx.fillText(settings.storeName.toUpperCase(), x + pad, y + Math.round(bandH * 0.24), innerW);

        const bodyY = y + bandH + Math.round(pad * 0.7);
        const bodyH = cardH - bandH - pad * 1.4;
        const nameSize = Math.max(12, Math.min(18, Math.round(bodyH * 0.13)));
        ctx.fillStyle = '#0f172a';
        ctx.font = `700 ${nameSize}px ${FONT_SANS}`;
        const nameLines = wrapTextLines(ctx, p.name, innerW).slice(0, 2);
        nameLines.forEach((line, lIdx) => {
          ctx.fillText(line, x + pad, bodyY + lIdx * (nameSize + 3));
        });

        const bottomBlockY = bodyY + nameLines.length * (nameSize + 3) + 6;
        const availH = Math.max(40, y + cardH - pad - bottomBlockY);

        if (codeType === 'qr') {
          const qrSize = Math.max(38, Math.min(availH - 14, Math.round(cardW * 0.28)));
          const qrX = x + cardW - pad - qrSize;
          const qrY = y + cardH - pad - qrSize - 12;
          drawQrOnCanvas(ctx, p.sku, qrX, qrY, qrSize);

          const priceSize = Math.max(16, Math.min(30, Math.round(availH * 0.36)));
          ctx.fillStyle = '#0f766e';
          ctx.font = `700 ${priceSize}px ${FONT_MONO}`;
          ctx.fillText(formatVND(p.sellPrice), x + pad, bottomBlockY, qrX - x - pad - 8);

          ctx.fillStyle = '#475569';
          ctx.font = `600 ${Math.max(10, Math.round(priceSize * 0.45))}px ${FONT_SANS}`;
          const packHint =
            p.packUnit && p.packPrice ? ` · ${p.packUnit}: ${formatVND(p.packPrice)}` : '';
          ctx.fillText(`ĐVT: ${p.unit}${packHint}`, x + pad, bottomBlockY + priceSize + 4, qrX - x - pad - 8);

          ctx.fillStyle = '#64748b';
          ctx.font = `500 9px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText(p.sku, qrX + qrSize / 2, qrY + qrSize + 2, qrSize + 8);
        } else {
          const wideLayout = cardW >= 360;
          const priceSize = Math.max(16, Math.min(28, Math.round(availH * 0.34)));
          ctx.fillStyle = '#0f766e';
          ctx.font = `700 ${priceSize}px ${FONT_MONO}`;
          ctx.fillText(
            formatVND(p.sellPrice),
            x + pad,
            bottomBlockY,
            wideLayout ? innerW * 0.56 : innerW
          );

          ctx.fillStyle = '#475569';
          ctx.font = `600 ${Math.max(10, Math.round(priceSize * 0.45))}px ${FONT_SANS}`;
          const packHint =
            p.packUnit && p.packPrice ? ` · ${p.packUnit}: ${formatVND(p.packPrice)}` : '';
          ctx.fillText(
            `/${p.unit}${packHint}`,
            x + pad,
            bottomBlockY + priceSize + 3,
            wideLayout ? innerW * 0.56 : innerW
          );

          const barW = wideLayout ? Math.round(innerW * 0.4) : innerW;
          const barH = wideLayout
            ? Math.max(26, Math.min(46, availH - 14))
            : Math.max(22, Math.min(36, availH - priceSize - 28));
          const barX = wideLayout ? x + cardW - pad - barW : x + pad;
          const barY = y + cardH - pad - barH - 12;
          drawBarcodeOnCanvas(ctx, p.sku, barX, barY, barW, barH);

          ctx.fillStyle = '#64748b';
          ctx.font = `500 9px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText(p.sku, barX + barW / 2, barY + barH + 2, barW);
        }
      } else {
        // Compact Product Sticker Tag ("Tem mã hàng")
        const isSmall = dims.widthMm <= 38 || dims.heightMm <= 24;
        const storeSize = isSmall ? 8.5 : 10;
        const nameSize = isSmall ? 10 : 12.5;
        const priceSize = isSmall ? 13 : 16.5;

        ctx.fillStyle = '#64748b';
        ctx.font = `500 ${storeSize}px ${FONT_SANS}`;
        ctx.fillText(settings.storeName, x + pad, y + pad, innerW);

        ctx.fillStyle = '#0f172a';
        ctx.font = `700 ${nameSize}px ${FONT_SANS}`;
        const nameLines = wrapTextLines(ctx, p.name, innerW).slice(0, isSmall ? 1 : 2);
        const nameStartY = y + pad + storeSize + 3;
        nameLines.forEach((line, lIdx) => {
          ctx.fillText(line, x + pad, nameStartY + lIdx * (nameSize + 2));
        });

        if (codeType === 'barcode') {
          const priceY = nameStartY + nameLines.length * (nameSize + 2) + 3;
          ctx.fillStyle = '#0f766e';
          ctx.font = `700 ${priceSize}px ${FONT_MONO}`;
          const unitInline = `/${p.unit}`;
          ctx.fillText(`${formatVND(p.sellPrice)} ${unitInline}`, x + pad, priceY, innerW);

          const barTop = priceY + priceSize + 3;
          const barH = Math.max(18, y + cardH - pad - 12 - barTop);
          const barY = y + cardH - pad - barH - 12;
          drawBarcodeOnCanvas(ctx, p.sku, x + pad, barY, innerW, barH);

          ctx.fillStyle = '#475569';
          ctx.font = `500 8.5px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText(p.sku, x + cardW / 2, y + cardH - pad - 10, innerW);
        } else {
          const qrSize = Math.max(32, Math.min(Math.round(cardH * 0.48), Math.round(cardW * 0.36)));
          const qrX = x + cardW - pad - qrSize;
          const qrY = y + cardH - pad - qrSize - 11;
          drawQrOnCanvas(ctx, p.sku, qrX, qrY, qrSize);

          ctx.fillStyle = '#0f766e';
          ctx.font = `700 ${priceSize}px ${FONT_MONO}`;
          ctx.fillText(formatVND(p.sellPrice), x + pad, qrY + 4, qrX - x - pad - 6);

          ctx.fillStyle = '#475569';
          ctx.font = `500 ${isSmall ? 9 : 10.5}px ${FONT_SANS}`;
          ctx.fillText(`/${p.unit}`, x + pad, qrY + priceSize + 7, qrX - x - pad - 6);

          ctx.fillStyle = '#64748b';
          ctx.font = `500 8.5px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText(p.sku, x + cardW / 2, y + cardH - pad - 10, innerW);
        }
      }
    });

    if (page > 0) doc.addPage();
    doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297);
  }

  const kindSlug = tagKind === 'shelf' ? 'Tem-gia-ke' : 'Tem-ma-hang';
  const codeSlug = codeType === 'barcode' ? 'Ma-vach' : 'QR';
  const filename = `${kindSlug}-${codeSlug}-${dims.widthMm}x${dims.heightMm}-${new Date().toISOString().slice(0, 10)}.pdf`;
  triggerPdfDownload(doc, filename);
  return filename;
}

export function saveTestPrintPdf(params: {
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
}): string {
  const { settings, paperSize } = params;
  const logicalWidth = paperSize === '58mm' ? 320 : 420;
  const logicalHeight = 360;
  const scale = 2.5;
  const centerX = logicalWidth / 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalWidth * scale);
  canvas.height = Math.round(logicalHeight * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  let y = 24;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillText(settings.storeName.toUpperCase(), centerX, y);
  y += 26;

  ctx.fillStyle = '#0f766e';
  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.fillText('KIỂM TRA IN ẤN & XUẤT PDF', centerX, y);
  y += 22;

  drawDashedLine(ctx, 24, logicalWidth - 24, y);
  y += 16;

  ctx.fillStyle = '#334155';
  ctx.font = `500 12.5px ${FONT_MONO}`;
  ctx.fillText(`Khổ giấy: ${paperSize.toUpperCase()}`, centerX, y);
  y += 20;
  ctx.fillText(formatDateTime(new Date().toISOString()), centerX, y);
  y += 24;

  const qrSize = 130;
  drawQrOnCanvas(ctx, `POS-TEST-${settings.storeName}-${paperSize}`, centerX - qrSize / 2, y, qrSize);
  y += qrSize + 18;

  ctx.fillStyle = '#047857';
  ctx.font = `600 12.5px ${FONT_SANS}`;
  ctx.fillText('Hệ thống in ấn & lưu PDF hoạt động ổn định!', centerX, y);

  const filename = 'In-thu-may-in.pdf';
  saveCanvasAsPdf(canvas, paperSize, filename);
  return filename;
}
