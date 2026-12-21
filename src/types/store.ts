export type ProductCategory = string;

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Đồ uống',
  'Thực phẩm khô',
  'Gia vị',
  'Bánh kẹo',
  'Hoá mỹ phẩm',
  'Khác',
];

export function mergeProductCategories(
  products: Array<{ category?: string }>
): ProductCategory[] {
  const seen = new Set<string>();
  const result: ProductCategory[] = [];
  const pushUnique = (raw: string | undefined) => {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  for (const cat of PRODUCT_CATEGORIES) {
    if (cat !== 'Khác') {
      pushUnique(cat);
    }
  }
  for (const p of products) {
    if (p.category && p.category.trim().toLowerCase() !== 'khác') {
      pushUnique(p.category);
    }
  }
  pushUnique('Khác');
  return result;
}

export interface BankPaymentEvent {
  id: string;
  amount: number;
  content: string;
  reference: string;
  bankName: string;
  accountNumber: string;
  provider: string;
  receivedAt: string;
  simulated?: boolean;
}

export interface PayOSAccountInfo {
  accountNumber: string;
  accountName: string;
  name: string;
  shortName: string;
}

export interface PayOSStatus {
  configured: boolean;
  hasClientId: boolean;
  hasApiKey: boolean;
  hasChecksumKey: boolean;
  clientIdPreview: string;
  source: 'env' | 'saved' | 'mixed' | 'none';
  webhookUrl: string;
  webhookConfirmedAt: string | null;
  lastWebhookAt: string | null;
  lastPingAt: string | null;
  accountInfo: PayOSAccountInfo | null;
}

export interface PayOSDynamicQrResult {
  orderCode: number;
  amount: number;
  description: string;
  qrCode: string;
  checkoutUrl: string;
  paymentLinkId: string;
  bin: string;
  accountNumber: string;
  accountName: string;
  status: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  unit: string;
  costPrice: number;
  sellPrice: number;
  stock: number;
  minStock: number;
  expiryDate?: string;
  packUnit?: string;
  packSize?: number;
  packPrice?: number;
  packSku?: string;
  wholesaleMinQty?: number;
  wholesalePrice?: number;
}

export interface CartItem {
  productId: string;
  quantity: number;
  unitMode?: 'unit' | 'pack';
  isCustom?: boolean;
  customName?: string;
  customUnit?: string;
  customPrice?: number;
  customCost?: number;
}

export interface ParkedOrder {
  id: string;
  label: string;
  items: CartItem[];
  customerId: string;
  discount: number;
  note: string;
  createdAt: string;
}

export interface InvoiceItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitMode?: 'unit' | 'pack';
  baseQuantity?: number;
  costPrice: number;
  sellPrice: number;
}

export type PaymentMethod = 'cash' | 'transfer' | 'credit';

export type EInvoiceProviderId =
  | 'misa'
  | 'viettel'
  | 'vnpt'
  | 'bkav'
  | 'easyinvoice'
  | 'fpt'
  | 'custom';

export interface EInvoiceEnvFieldStatus {
  key: string;
  label: string;
  type: 'text' | 'password' | 'url';
  required: boolean;
  isSecret: boolean;
  placeholder: string;
  help?: string;
  configured: boolean;
  source: 'ui' | 'env' | 'none';
  value: string;
  maskedPreview: string;
}

export interface EInvoiceProviderInfo {
  id: EInvoiceProviderId;
  name: string;
  vendor: string;
  protocol: string;
  standard: string;
  defaultEndpoint: string;
  requiredEnvVars: string[];
  optionalEnvVars?: string[];
  notes: string;
  serverConfigured: boolean;
  envStatus?: EInvoiceEnvFieldStatus[];
}

export type EInvoiceIssuanceMode = 'cash_register' | 'standard';

export interface EInvoiceConfig {
  provider: EInvoiceProviderId;
  issuanceMode: EInvoiceIssuanceMode;
  sellerTaxCode: string;
  branchCode?: string;
  taxAuthorityCode?: string;
  templateCode: string;
  invoiceSeries: string;
  vatRate: number;
  priceIncludesVat: boolean;
  startingNumber: number;
  autoIssueOnCheckout: boolean;
}

export interface EInvoiceResult {
  provider: EInvoiceProviderId;
  issuanceMode?: EInvoiceIssuanceMode;
  mode: 'live' | 'xml';
  templateCode: string;
  invoiceSeries: string;
  invoiceNumber: string;
  lookupCode: string;
  cqtCode: string;
  issuedAt: string;
  message: string;
  xmlPayload: string;
  providerPayload: unknown;
}

export interface Invoice {
  id: string;
  createdAt: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  totalAmount: number;
  totalCost: number;
  paymentMethod: PaymentMethod;
  customerId: string | null;
  customerName: string;
  buyerCompany?: string;
  buyerTaxCode?: string;
  buyerAddress?: string;
  buyerEmail?: string;
  amountPaid: number;
  note: string;
  status?: 'completed' | 'voided';
  eInvoice?: EInvoiceResult;
  cashierId?: string;
  cashierName?: string;
  shiftId?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  balance: number;
  updatedAt: string;
}

export interface DebtTransaction {
  id: string;
  customerId: string;
  type: 'charge' | 'payment';
  amount: number;
  paymentMethod?: 'cash' | 'transfer';
  invoiceId?: string;
  note: string;
  createdAt: string;
}

export interface StockInRecord {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  supplier: string;
  note: string;
  createdAt: string;
}

export type StockAdjustmentReason = 'recount' | 'damaged' | 'expired' | 'internal';

export interface StockAdjustmentRecord {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  previousStock: number;
  newStock: number;
  delta: number;
  reason: StockAdjustmentReason;
  note: string;
  createdAt: string;
}

export type CashbookEntryType = 'income' | 'expense';

export interface CashbookEntry {
  id: string;
  type: CashbookEntryType;
  category: string;
  amount: number;
  paymentMethod: 'cash' | 'transfer';
  note: string;
  createdAt: string;
}

export interface ShiftClosingRecord {
  id: string;
  closedAt: string;
  openingCash: number;
  cashSales: number;
  cashDebtCollected: number;
  cashOtherIncome: number;
  cashExpenses: number;
  expectedCash: number;
  actualCash: number;
  difference: number;
  note: string;
  staffId?: string;
  staffName?: string;
  shiftLabel?: string;
  checkInAt?: string;
  durationMinutes?: number;
  transferSales?: number;
  creditSales?: number;
}

export type StaffRole = 'owner' | 'cashier' | 'warehouse';

export type StaffPermission =
  | 'pos'
  | 'voidInvoice'
  | 'inventory'
  | 'credit'
  | 'cashbook'
  | 'reports'
  | 'einvoice'
  | 'staffAdmin';

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  phone: string;
  pinHash: string;
  permissions: StaffPermission[];
  active: boolean;
  createdAt: string;
}

export interface ActiveShift {
  id: string;
  staffId: string;
  staffName: string;
  staffRole: StaffRole;
  shiftLabel: string;
  checkInAt: string;
  openingCash: number;
  note: string;
}

export type QrPaymentProvider =
  | 'vietqr'
  | 'vnpay'
  | 'viettelpay'
  | 'payoo'
  | 'thaiqr';

export interface StoreBankAccount {
  id: string;
  qrType: QrPaymentProvider;
  bankName: string;
  accountNumber: string;
  accountOwner: string;
  merchantId?: string;
  terminalId?: string;
  isDefault?: boolean;
}

export interface StoreSettings {
  storeName: string;
  phone: string;
  address: string;
  bankName: string;
  bankAccount: string;
  bankOwner: string;
  bankAccounts?: StoreBankAccount[];
  defaultBankAccountId?: string;
  openingCash: number;
  cafeEnabled?: boolean;
  githubRepo?: string;
  githubBranch?: string;
}

export type CafeCategory =
  | 'Cà phê'
  | 'Trà trái cây'
  | 'Trà sữa'
  | 'Nước ép / Sinh tố'
  | 'Bánh ngọt';

export type CafeSize = 'S' | 'M' | 'L';

export interface CafeTopping {
  id: string;
  name: string;
  price: number;
  costPrice: number;
}

export type CafeOrderType = 'dine_in' | 'takeaway' | 'delivery';
export type CafeDeliveryChannel = 'self' | 'shopeefood' | 'grabfood' | 'befood';
export type CafeBarTicketStatus = 'pending' | 'preparing' | 'done';

export interface CafeMenuItem {
  id: string;
  name: string;
  category: CafeCategory;
  basePrice: number;
  costPrice: number;
  sizeMExtra: number;
  sizeLExtra: number;
  available: boolean;
  isBestSeller?: boolean;
}

export interface CafeOrderLine {
  key: string;
  itemId: string;
  name: string;
  size: CafeSize;
  sugar: string;
  ice: string;
  toppings: Array<{ id: string; name: string; price: number; costPrice: number }>;
  note: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  sentQty?: number;
}

export interface CafeTableReservation {
  guestName: string;
  guestPhone: string;
  guestCount: number;
  reservedFor: string;
  note: string;
  createdAt: string;
}

export interface CafeTable {
  id: string;
  name: string;
  area: string;
  seats?: number;
  reservation?: CafeTableReservation | null;
}

export interface CafeTableOrder {
  tableId: string;
  lines: CafeOrderLine[];
  discount: number;
  customerId: string;
  note: string;
  openedAt: string;
  orderType?: CafeOrderType;
  guestCount?: number;
  serviceChargePct?: number;
  shippingFee?: number;
  deliveryChannel?: CafeDeliveryChannel;
  deliveryAddress?: string;
  deliveryPhone?: string;
}

export interface CafeBarTicketItem {
  key: string;
  itemId: string;
  name: string;
  optionsText: string;
  quantity: number;
  done: boolean;
  action: 'add' | 'cancel';
}

export interface CafeBarTicket {
  id: string;
  code: string;
  tableId: string;
  tableName: string;
  orderType: CafeOrderType;
  note: string;
  items: CafeBarTicketItem[];
  status: CafeBarTicketStatus;
  createdAt: string;
  updatedAt: string;
}

export type ActiveView =
  | 'pos'
  | 'cafe'
  | 'inventory'
  | 'invoices'
  | 'einvoice'
  | 'credit'
  | 'cashbook'
  | 'staff'
  | 'reports'
  | 'guide';
