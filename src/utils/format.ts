import { PaymentMethod } from '../types/store';

const vndFormatter = new Intl.NumberFormat('vi-VN');

export function formatVND(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${vndFormatter.format(safe)} đ`;
}

export function formatNumber(value: number): string {
  return vndFormatter.format(Number.isFinite(value) ? value : 0);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function formatDateOnly(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatTimeOnly(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'Tiền mặt';
    case 'transfer':
      return 'Chuyển khoản';
    case 'credit':
      return 'Ghi nợ';
  }
}

export function getStockStatus(stock: number, minStock: number): {
  label: string;
  tone: 'neutral' | 'warning' | 'danger';
} {
  if (stock <= 0) {
    return { label: 'Hết hàng', tone: 'danger' };
  }
  if (stock <= minStock) {
    return { label: 'Sắp hết', tone: 'warning' };
  }
  return { label: 'Còn hàng', tone: 'neutral' };
}

export function getExpiryStatus(expiryDate?: string): {
  label: string;
  tone: 'none' | 'neutral' | 'warning' | 'danger';
  daysLeft: number | null;
} {
  if (!expiryDate) {
    return { label: 'Không theo dõi', tone: 'none', daysLeft: null };
  }
  const exp = new Date(expiryDate);
  if (Number.isNaN(exp.getTime())) {
    return { label: '—', tone: 'none', daysLeft: null };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  exp.setHours(0, 0, 0, 0);
  const daysLeft = Math.round((exp.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
  if (daysLeft < 0) {
    return { label: `Quá hạn ${Math.abs(daysLeft)} ngày`, tone: 'danger', daysLeft };
  }
  if (daysLeft === 0) {
    return { label: 'Hết hạn hôm nay', tone: 'danger', daysLeft: 0 };
  }
  if (daysLeft <= 30) {
    return { label: `Còn ${daysLeft} ngày`, tone: 'warning', daysLeft };
  }
  const dd = String(exp.getDate()).padStart(2, '0');
  const mm = String(exp.getMonth() + 1).padStart(2, '0');
  const yyyy = exp.getFullYear();
  return { label: `${dd}/${mm}/${yyyy}`, tone: 'neutral', daysLeft };
}

// Formats codes with leading zeroes or long digit strings (SKU, phone numbers) so Excel
// renders exact text without stripping leading zeros or converting to 8.93E+11 scientific notation.
export function formatCsvCodeCell(value: string | undefined | null): string {
  const clean = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!clean) return '';
  if (/^\d{8,}$/.test(clean) || /^0\d+$/.test(clean)) {
    return `="${clean}"`;
  }
  return clean;
}

function sanitizeCsvCell(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  if (typeof val === 'boolean') {
    return val ? 'Có' : 'Không';
  }
  let text = String(val).replace(/[\r\n\t]+/g, ' ').trim();
  // Preserve intentional Excel text literal formula (="...") created by formatCsvCodeCell
  const isExcelCodeFormula = /^="[^"]*"$/.test(text);
  // Prevent CSV formula injection in spreadsheet apps for untrusted user text
  if (!isExcelCodeFormula && /^[=+\-@]/.test(text)) {
    const isNegativeNumber = /^-\d+(\.\d+)?$/.test(text);
    if (!isNegativeNumber) {
      text = `'${text}`;
    }
  }
  if (/[",;]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  options?: { summaryRows?: Array<Array<string | number | boolean | null | undefined>> }
): string {
  const lines: string[] = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(sanitizeCsvCell).join(','));
  }
  if (options?.summaryRows && options.summaryRows.length > 0) {
    lines.push('');
    for (const sRow of options.summaryRows) {
      lines.push(sRow.map(sanitizeCsvCell).join(','));
    }
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  options?: { summaryRows?: Array<Array<string | number | boolean | null | undefined>> }
) {
  const csv = buildCsvContent(headers, rows, options);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
