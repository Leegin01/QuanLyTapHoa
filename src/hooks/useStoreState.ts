import { useEffect, useRef, useState } from 'react';
import {
  ALL_STAFF_PERMISSIONS,
  DEFAULT_GITHUB_REPO,
  ROLE_DEFAULT_PERMISSIONS,
  SEED_CAFE_MENU,
  SEED_CAFE_TABLES,
  SEED_CAFE_TOPPINGS,
  SEED_CASHBOOK_ENTRIES,
  SEED_CUSTOMERS,
  SEED_DEBT_TRANSACTIONS,
  SEED_EINVOICE_CONFIG,
  SEED_INVOICES,
  SEED_PRODUCTS,
  SEED_SETTINGS,
  SEED_SHIFT_CLOSINGS,
  SEED_STAFF_MEMBERS,
  SEED_STOCK_ADJUSTMENTS,
  SEED_STOCK_INS,
  getSuggestedShiftLabel,
} from '../data/seed';
import {
  ActiveShift,
  CafeBarTicket,
  CafeBarTicketItem,
  CafeBarTicketStatus,
  CafeCategory,
  CafeDeliveryChannel,
  CafeMenuItem,
  CafeOrderLine,
  CafeOrderType,
  CafeTable,
  CafeTableOrder,
  CafeTableReservation,
  CafeTopping,
  CartItem,
  CashbookEntry,
  Customer,
  DebtTransaction,
  EInvoiceConfig,
  EInvoiceProviderId,
  EInvoiceResult,
  Invoice,
  ParkedOrder,
  PaymentMethod,
  Product,
  QrPaymentProvider,
  ShiftClosingRecord,
  StaffMember,
  StaffPermission,
  StaffRole,
  StockAdjustmentReason,
  StockAdjustmentRecord,
  StockInRecord,
  StoreBankAccount,
  StoreSettings,
} from '../types/store';
import {
  computeCafeFullTotals,
  formatCafeInvoiceItems,
  getCafeDeliveryChannelLabel,
  getCafeOrderTypeLabel,
  getCafeUnsentDelta,
  markCafeLinesAsSent,
  mergeCafeTableLines,
  splitCafeOrderLines,
} from '../utils/cafeHelpers';
import { getPaymentMethodLabel } from '../utils/format';
import { hashStaffPin, isValidPinInput, verifyStaffPin } from '../utils/pinHash';
import {
  LocalStorageMetadata,
  attachLocalSaveTimestamp,
  getInitialWindowsStorageMetadata,
  isWindowsFolderSyncSupported,
  linkAndSyncWindowsFolder,
  loadFromDesktopDisk,
  openElectronLocalDataFolder,
  persistToLocalWindowsStorage,
  pickAuthoritativePayload,
  unlinkWindowsSyncFolder,
} from '../utils/windowsLocalStorage';

const STORAGE_KEY = 'quan_ly_tap_hoa_v2_2';
const LEGACY_KEYS = ['quan_ly_tap_hoa_v2_1', 'quan_ly_tap_hoa_v2_0', 'quan_ly_tap_hoa_v1_1'];

export interface PersistedState {
  products: Product[];
  invoices: Invoice[];
  customers: Customer[];
  debtTransactions: DebtTransaction[];
  stockIns: StockInRecord[];
  stockAdjustments: StockAdjustmentRecord[];
  cashbookEntries: CashbookEntry[];
  shiftClosings: ShiftClosingRecord[];
  parkedOrders: ParkedOrder[];
  staffMembers: StaffMember[];
  activeStaffId: string;
  activeShift: ActiveShift | null;
  settings: StoreSettings;
  eInvoiceConfig: EInvoiceConfig;
  cafeMenu: CafeMenuItem[];
  cafeToppings: CafeTopping[];
  cafeTables: CafeTable[];
  cafeOrders: Record<string, CafeTableOrder>;
  cafeBarTickets?: CafeBarTicket[];
}

let seqCounter = 0;
function uid(prefix: string): string {
  seqCounter = (seqCounter + 1) % 100000;
  return `${prefix}-${Date.now()}-${seqCounter}`;
}

function nextSeqId(prefix: string, ids: string[], minStart: number): string {
  let maxNum = minStart - 1;
  for (const id of ids) {
    if (typeof id !== 'string') continue;
    const n = Number(id.replace(/[^\d]/g, ''));
    if (Number.isFinite(n) && n > maxNum) {
      maxNum = n;
    }
  }
  return `${prefix}-${maxNum + 1}`;
}

function finiteNum(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function nonNegNum(val: unknown, fallback = 0): number {
  return Math.max(0, finiteNum(val, fallback));
}

function normalizeInvoice(inv: unknown): Invoice | null {
  if (!inv || typeof inv !== 'object') return null;
  const raw = inv as Partial<Invoice>;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  const items = Array.isArray(raw.items)
    ? raw.items
        .filter((item): item is Invoice['items'][number] => Boolean(item && typeof item === 'object' && item.name))
        .map((item) => ({
          ...item,
          productId: String(item.productId || 'unknown'),
          sku: String(item.sku || ''),
          name: String(item.name),
          unit: String(item.unit || 'Cái'),
          quantity: Math.max(1, finiteNum(item.quantity, 1)),
          costPrice: nonNegNum(item.costPrice, 0),
          sellPrice: nonNegNum(item.sellPrice, 0),
        }))
    : [];
  const totalAmount = nonNegNum(raw.totalAmount, 0);
  return {
    id: raw.id,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
    items,
    subtotal: nonNegNum(raw.subtotal, totalAmount),
    discount: nonNegNum(raw.discount, 0),
    totalAmount,
    totalCost: nonNegNum(raw.totalCost, 0),
    paymentMethod:
      raw.paymentMethod === 'transfer' || raw.paymentMethod === 'credit'
        ? raw.paymentMethod
        : 'cash',
    customerId: typeof raw.customerId === 'string' ? raw.customerId : null,
    customerName: typeof raw.customerName === 'string' && raw.customerName ? raw.customerName : 'Khách lẻ',
    buyerCompany: typeof raw.buyerCompany === 'string' ? raw.buyerCompany : undefined,
    buyerTaxCode: typeof raw.buyerTaxCode === 'string' ? raw.buyerTaxCode : undefined,
    buyerAddress: typeof raw.buyerAddress === 'string' ? raw.buyerAddress : undefined,
    buyerEmail: typeof raw.buyerEmail === 'string' ? raw.buyerEmail : undefined,
    amountPaid: nonNegNum(raw.amountPaid, totalAmount),
    note: typeof raw.note === 'string' ? raw.note : '',
    status: raw.status === 'voided' ? 'voided' : 'completed',
    eInvoice: raw.eInvoice,
    cashierId: typeof raw.cashierId === 'string' ? raw.cashierId : undefined,
    cashierName: typeof raw.cashierName === 'string' ? raw.cashierName : undefined,
    shiftId: typeof raw.shiftId === 'string' ? raw.shiftId : undefined,
  };
}

function sanitizeProducts(list: unknown): Product[] | null {
  if (!Array.isArray(list)) return null;
  const out: Product[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<Product>;
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !p.name.trim()) continue;
    out.push({
      id: p.id,
      sku: typeof p.sku === 'string' && p.sku ? p.sku : p.id,
      name: p.name,
      category:
        typeof p.category === 'string' && p.category.trim()
          ? p.category.trim()
          : 'Khác',
      unit: typeof p.unit === 'string' && p.unit ? p.unit : 'Cái',
      costPrice: nonNegNum(p.costPrice, 0),
      sellPrice: nonNegNum(p.sellPrice, 0),
      stock: Math.floor(nonNegNum(p.stock, 0)),
      minStock: Math.floor(nonNegNum(p.minStock, 5)),
      expiryDate: typeof p.expiryDate === 'string' && p.expiryDate ? p.expiryDate : undefined,
      packUnit: typeof p.packUnit === 'string' && p.packUnit ? p.packUnit : undefined,
      packSize:
        typeof p.packSize === 'number' && Number.isFinite(p.packSize) && p.packSize > 1
          ? Math.floor(p.packSize)
          : undefined,
      packPrice:
        typeof p.packPrice === 'number' && Number.isFinite(p.packPrice) && p.packPrice > 0
          ? p.packPrice
          : undefined,
      packSku: typeof p.packSku === 'string' && p.packSku.trim() ? p.packSku.trim() : undefined,
      wholesaleMinQty:
        typeof p.wholesaleMinQty === 'number' &&
        Number.isFinite(p.wholesaleMinQty) &&
        p.wholesaleMinQty > 1
          ? Math.floor(p.wholesaleMinQty)
          : undefined,
      wholesalePrice:
        typeof p.wholesalePrice === 'number' &&
        Number.isFinite(p.wholesalePrice) &&
        p.wholesalePrice > 0
          ? p.wholesalePrice
          : undefined,
    });
  }
  return out;
}

function sanitizeArray<T extends object>(list: unknown, requiredKey: keyof T): T[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is T => Boolean(item && typeof item === 'object' && requiredKey in item)
  );
}

function buildSanitizedState(
  parsed: Partial<PersistedState>,
  fallbackToSeeds: boolean
): PersistedState | null {
  const products = sanitizeProducts(parsed.products);
  if (!products || !Array.isArray(parsed.invoices)) return null;
  const invoices = parsed.invoices
    .map(normalizeInvoice)
    .filter((inv): inv is Invoice => inv !== null);

  return {
    products,
    invoices,
    customers: Array.isArray(parsed.customers)
      ? sanitizeArray<Customer>(parsed.customers, 'id').map((c) => ({
          ...c,
          name: String(c.name || 'Khách hàng'),
          phone: String(c.phone || ''),
          address: String(c.address || ''),
          balance: nonNegNum(c.balance, 0),
        }))
      : fallbackToSeeds
        ? SEED_CUSTOMERS
        : [],
    debtTransactions: Array.isArray(parsed.debtTransactions)
      ? sanitizeArray<DebtTransaction>(parsed.debtTransactions, 'id').map((tx) => ({
          ...tx,
          amount: nonNegNum(tx.amount, 0),
        }))
      : fallbackToSeeds
        ? SEED_DEBT_TRANSACTIONS
        : [],
    stockIns: Array.isArray(parsed.stockIns)
      ? sanitizeArray<StockInRecord>(parsed.stockIns, 'id')
      : fallbackToSeeds
        ? SEED_STOCK_INS
        : [],
    stockAdjustments: Array.isArray(parsed.stockAdjustments)
      ? sanitizeArray<StockAdjustmentRecord>(parsed.stockAdjustments, 'id')
      : [],
    cashbookEntries: Array.isArray(parsed.cashbookEntries)
      ? sanitizeArray<CashbookEntry>(parsed.cashbookEntries, 'id').map((e) => ({
          ...e,
          amount: nonNegNum(e.amount, 0),
        }))
      : fallbackToSeeds
        ? SEED_CASHBOOK_ENTRIES
        : [],
    shiftClosings: Array.isArray(parsed.shiftClosings)
      ? sanitizeArray<ShiftClosingRecord>(parsed.shiftClosings, 'id')
      : [],
    parkedOrders: Array.isArray(parsed.parkedOrders)
      ? sanitizeArray<ParkedOrder>(parsed.parkedOrders, 'id')
      : [],
    staffMembers: (() => {
      const sanitizedStaff = Array.isArray(parsed.staffMembers)
        ? sanitizeArray<StaffMember>(parsed.staffMembers, 'id').map((m) => {
            const role: StaffRole =
              m.role === 'cashier' || m.role === 'warehouse' ? m.role : 'owner';
            const perms = Array.isArray(m.permissions)
              ? m.permissions.filter((p): p is StaffPermission =>
                  ALL_STAFF_PERMISSIONS.includes(p)
                )
              : [...ROLE_DEFAULT_PERMISSIONS[role]];
            return {
              id: String(m.id),
              name: String(m.name || 'Nhân viên'),
              role,
              phone: String(m.phone || ''),
              pinHash: typeof m.pinHash === 'string' ? m.pinHash : '',
              permissions: role === 'owner' ? [...ALL_STAFF_PERMISSIONS] : perms,
              active: m.active !== false,
              createdAt:
                typeof m.createdAt === 'string' && m.createdAt
                  ? m.createdAt
                  : new Date().toISOString(),
            };
          })
        : [];
      if (sanitizedStaff.some((m) => m.role === 'owner' && m.active)) {
        return sanitizedStaff;
      }
      return fallbackToSeeds ? SEED_STAFF_MEMBERS : [SEED_STAFF_MEMBERS[0]];
    })(),
    activeStaffId:
      typeof parsed.activeStaffId === 'string' && parsed.activeStaffId
        ? parsed.activeStaffId
        : SEED_STAFF_MEMBERS[0].id,
    activeShift:
      parsed.activeShift &&
      typeof parsed.activeShift === 'object' &&
      typeof parsed.activeShift.id === 'string' &&
      typeof parsed.activeShift.staffId === 'string'
        ? {
            id: parsed.activeShift.id,
            staffId: parsed.activeShift.staffId,
            staffName: String(parsed.activeShift.staffName || 'Nhân viên'),
            staffRole:
              parsed.activeShift.staffRole === 'cashier' ||
              parsed.activeShift.staffRole === 'warehouse'
                ? parsed.activeShift.staffRole
                : 'owner',
            shiftLabel:
              typeof parsed.activeShift.shiftLabel === 'string' &&
              parsed.activeShift.shiftLabel.trim()
                ? parsed.activeShift.shiftLabel.trim()
                : getSuggestedShiftLabel(),
            checkInAt:
              typeof parsed.activeShift.checkInAt === 'string' &&
              parsed.activeShift.checkInAt
                ? parsed.activeShift.checkInAt
                : new Date().toISOString(),
            openingCash: nonNegNum(parsed.activeShift.openingCash, 0),
            note: String(parsed.activeShift.note || ''),
          }
        : null,
    settings: (() => {
      const rawSettings =
        parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : ({} as Partial<StoreSettings>);
      const validQrTypes: QrPaymentProvider[] = ['vietqr', 'vnpay', 'viettelpay', 'payoo', 'thaiqr'];
      const rawBankAccounts = Array.isArray(rawSettings.bankAccounts)
        ? rawSettings.bankAccounts
            .filter(
              (acc): acc is StoreBankAccount =>
                Boolean(acc && typeof acc === 'object' && typeof acc.id === 'string')
            )
            .map((acc) => ({
              id: acc.id,
              qrType: validQrTypes.includes(acc.qrType) ? acc.qrType : ('vietqr' as QrPaymentProvider),
              bankName: String(acc.bankName || ''),
              accountNumber: String(acc.accountNumber || ''),
              accountOwner: String(acc.accountOwner || ''),
              merchantId: typeof acc.merchantId === 'string' && acc.merchantId ? acc.merchantId : undefined,
              terminalId: typeof acc.terminalId === 'string' && acc.terminalId ? acc.terminalId : undefined,
              isDefault: Boolean(acc.isDefault),
            }))
        : undefined;
      const legacyBankAccount =
        typeof rawSettings.bankAccount === 'string'
          ? rawSettings.bankAccount
          : fallbackToSeeds
            ? SEED_SETTINGS.bankAccount
            : '';
      const legacyBankName =
        typeof rawSettings.bankName === 'string'
          ? rawSettings.bankName
          : fallbackToSeeds
            ? SEED_SETTINGS.bankName
            : 'Vietcombank';
      const legacyBankOwner =
        typeof rawSettings.bankOwner === 'string'
          ? rawSettings.bankOwner
          : fallbackToSeeds
            ? SEED_SETTINGS.bankOwner
            : '';
      const normalizedAccounts =
        rawBankAccounts && rawBankAccounts.length > 0
          ? rawBankAccounts
          : legacyBankAccount.trim()
            ? [
                {
                  id: 'bank-primary-1',
                  qrType: 'vietqr' as QrPaymentProvider,
                  bankName: legacyBankName,
                  accountNumber: legacyBankAccount.trim(),
                  accountOwner: legacyBankOwner,
                  isDefault: true,
                },
              ]
            : [];
      const primaryAcc =
        normalizedAccounts.find((a) => a.id === rawSettings.defaultBankAccountId) ??
        normalizedAccounts.find((a) => a.isDefault) ??
        normalizedAccounts[0];
      return {
        ...SEED_SETTINGS,
        ...rawSettings,
        bankName: primaryAcc?.bankName ?? legacyBankName,
        bankAccount: primaryAcc?.accountNumber ?? legacyBankAccount,
        bankOwner: primaryAcc?.accountOwner ?? legacyBankOwner,
        bankAccounts: normalizedAccounts,
        defaultBankAccountId: primaryAcc?.id ?? rawSettings.defaultBankAccountId,
        openingCash: nonNegNum(rawSettings.openingCash, SEED_SETTINGS.openingCash),
        cafeEnabled: rawSettings.cafeEnabled === true,
        githubRepo:
          typeof rawSettings.githubRepo === 'string' && rawSettings.githubRepo.trim()
            ? rawSettings.githubRepo.trim()
            : DEFAULT_GITHUB_REPO,
        githubBranch:
          typeof rawSettings.githubBranch === 'string' && rawSettings.githubBranch.trim()
            ? rawSettings.githubBranch.trim()
            : 'main',
      };
    })(),
    eInvoiceConfig: {
      ...SEED_EINVOICE_CONFIG,
      ...(parsed.eInvoiceConfig && typeof parsed.eInvoiceConfig === 'object'
        ? parsed.eInvoiceConfig
        : {}),
      issuanceMode:
        parsed.eInvoiceConfig?.issuanceMode === 'standard' ? 'standard' : 'cash_register',
      priceIncludesVat: parsed.eInvoiceConfig?.priceIncludesVat !== false,
      startingNumber:
        typeof parsed.eInvoiceConfig?.startingNumber === 'number' &&
        Number.isFinite(parsed.eInvoiceConfig.startingNumber) &&
        parsed.eInvoiceConfig.startingNumber >= 1
          ? Math.floor(parsed.eInvoiceConfig.startingNumber)
          : SEED_EINVOICE_CONFIG.startingNumber,
    },
    cafeMenu:
      Array.isArray(parsed.cafeMenu) && parsed.cafeMenu.length > 0
        ? sanitizeArray<CafeMenuItem>(parsed.cafeMenu, 'id')
        : fallbackToSeeds
          ? SEED_CAFE_MENU
          : [],
    cafeToppings:
      Array.isArray(parsed.cafeToppings)
        ? sanitizeArray<CafeTopping>(parsed.cafeToppings, 'id')
        : fallbackToSeeds
          ? SEED_CAFE_TOPPINGS
          : [],
    cafeTables:
      Array.isArray(parsed.cafeTables) && parsed.cafeTables.length > 0
        ? sanitizeArray<CafeTable>(parsed.cafeTables, 'id')
        : fallbackToSeeds
          ? SEED_CAFE_TABLES
          : [{ id: 'tb-takeaway', name: 'Mang đi', area: 'Quầy' }],
    cafeOrders:
      parsed.cafeOrders && typeof parsed.cafeOrders === 'object' && !Array.isArray(parsed.cafeOrders)
        ? (parsed.cafeOrders as Record<string, CafeTableOrder>)
        : {},
    cafeBarTickets: Array.isArray(parsed.cafeBarTickets)
      ? sanitizeArray<CafeBarTicket>(parsed.cafeBarTickets, 'id')
      : [],
  };
}

function createDemoState(): PersistedState {
  return {
    products: SEED_PRODUCTS,
    invoices: SEED_INVOICES,
    customers: SEED_CUSTOMERS,
    debtTransactions: SEED_DEBT_TRANSACTIONS,
    stockIns: SEED_STOCK_INS,
    stockAdjustments: SEED_STOCK_ADJUSTMENTS,
    cashbookEntries: SEED_CASHBOOK_ENTRIES,
    shiftClosings: SEED_SHIFT_CLOSINGS,
    parkedOrders: [],
    staffMembers: SEED_STAFF_MEMBERS,
    activeStaffId: SEED_STAFF_MEMBERS[0].id,
    activeShift: null,
    settings: SEED_SETTINGS,
    eInvoiceConfig: SEED_EINVOICE_CONFIG,
    cafeMenu: SEED_CAFE_MENU,
    cafeToppings: SEED_CAFE_TOPPINGS,
    cafeTables: SEED_CAFE_TABLES,
    cafeOrders: {},
    cafeBarTickets: [],
  };
}

function createBlankState(): PersistedState {
  const defaultOwner: StaffMember = {
    id: 'st-owner',
    name: 'Chủ cửa hàng',
    role: 'owner',
    phone: '',
    pinHash: '',
    permissions: [...ALL_STAFF_PERMISSIONS],
    active: true,
    createdAt: new Date().toISOString(),
  };
  return {
    products: [],
    invoices: [],
    customers: [],
    debtTransactions: [],
    stockIns: [],
    stockAdjustments: [],
    cashbookEntries: [],
    shiftClosings: [],
    parkedOrders: [],
    staffMembers: [defaultOwner],
    activeStaffId: defaultOwner.id,
    activeShift: null,
    settings: {
      storeName: 'Cửa hàng tạp hoá',
      phone: '',
      address: '',
      bankName: 'Vietcombank',
      bankAccount: '',
      bankOwner: '',
      bankAccounts: [],
      defaultBankAccountId: undefined,
      openingCash: 0,
      cafeEnabled: false,
      githubRepo: DEFAULT_GITHUB_REPO,
      githubBranch: 'main',
    },
    eInvoiceConfig: {
      ...SEED_EINVOICE_CONFIG,
      sellerTaxCode: '',
      branchCode: '',
      taxAuthorityCode: '',
      startingNumber: 1,
      autoIssueOnCheckout: false,
    },
    cafeMenu: [],
    cafeToppings: [],
    cafeTables: [{ id: 'tb-takeaway', name: 'Mang đi', area: 'Quầy', seats: 0 }],
    cafeOrders: {},
    cafeBarTickets: [],
  };
}

function loadInitialState(): PersistedState {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      LEGACY_KEYS.map((k) => localStorage.getItem(k)).find(Boolean);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const sanitized = buildSanitizedState(parsed, true);
      if (sanitized) return sanitized;
    }
  } catch {
    // Fallback to seed data on corrupted storage
  }
  return createDemoState();
}

export function resolveCartLinePricing(item: CartItem, product?: Product): {
  unitLabel: string;
  unitPrice: number;
  unitCost: number;
  baseUnitsPerItem: number;
  maxQty: number;
  isWholesaleApplied: boolean;
} {
  if (item.isCustom) {
    return {
      unitLabel: item.customUnit || 'Món',
      unitPrice: item.customPrice ?? 0,
      unitCost: item.customCost ?? 0,
      baseUnitsPerItem: 1,
      maxQty: 9999,
      isWholesaleApplied: false,
    };
  }
  if (!product) {
    return {
      unitLabel: 'Cái',
      unitPrice: 0,
      unitCost: 0,
      baseUnitsPerItem: 1,
      maxQty: 0,
      isWholesaleApplied: false,
    };
  }
  const hasPack =
    Boolean(product.packUnit) &&
    typeof product.packSize === 'number' &&
    product.packSize > 1;
  if (item.unitMode === 'pack' && hasPack) {
    const packSize = product.packSize!;
    const packPrice =
      typeof product.packPrice === 'number' && product.packPrice > 0
        ? product.packPrice
        : product.sellPrice * packSize;
    return {
      unitLabel: product.packUnit!,
      unitPrice: packPrice,
      unitCost: product.costPrice * packSize,
      baseUnitsPerItem: packSize,
      maxQty: Math.floor(product.stock / packSize),
      isWholesaleApplied: false,
    };
  }

  const wholesaleActive =
    typeof product.wholesaleMinQty === 'number' &&
    product.wholesaleMinQty > 1 &&
    typeof product.wholesalePrice === 'number' &&
    product.wholesalePrice > 0 &&
    item.quantity >= product.wholesaleMinQty;

  return {
    unitLabel: product.unit,
    unitPrice: wholesaleActive ? product.wholesalePrice! : product.sellPrice,
    unitCost: product.costPrice,
    baseUnitsPerItem: 1,
    maxQty: product.stock,
    isWholesaleApplied: wholesaleActive,
  };
}

export function resolveActiveStaff(live: Pick<PersistedState, 'staffMembers' | 'activeStaffId'>): StaffMember {
  return (
    live.staffMembers.find((s) => s.id === live.activeStaffId && s.active) ??
    live.staffMembers.find((s) => s.role === 'owner' && s.active) ??
    live.staffMembers[0] ??
    SEED_STAFF_MEMBERS[0]
  );
}

export function staffHasPermission(
  live: Pick<PersistedState, 'staffMembers' | 'activeStaffId'>,
  perm: StaffPermission
): boolean {
  const operator = resolveActiveStaff(live);
  return operator.role === 'owner' || operator.permissions.includes(perm);
}

export function useStoreState() {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [storageWarning, setStorageWarning] = useState<string>('');
  const [localStorageMeta, setLocalStorageMeta] = useState<LocalStorageMetadata>(() => ({
    mode:
      typeof window !== 'undefined' && window.desktopRuntime?.isElectron
        ? 'electron_disk'
        : 'browser_local',
    isElectron: Boolean(typeof window !== 'undefined' && window.desktopRuntime?.isElectron),
    folderSyncSupported: isWindowsFolderSyncSupported(),
  }));

  const stateRef = useRef(state);
  stateRef.current = state;
  const cartRef = useRef(cart);
  cartRef.current = cart;

  const persistTimerRef = useRef<number | null>(null);
  const lastPersistedStateRef = useRef<PersistedState>(state);
  const saveRevisionRef = useRef(1);

  const flushPersistState = (
    target: PersistedState = stateRef.current,
    opts?: { sync?: boolean }
  ) => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (lastPersistedStateRef.current === target) return;
    saveRevisionRef.current += 1;
    const serialized = attachLocalSaveTimestamp(target, saveRevisionRef.current);
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
      lastPersistedStateRef.current = target;
      setStorageWarning((prev) => (prev ? '' : prev));
    } catch {
      setStorageWarning(
        'Bộ nhớ trình duyệt đã đầy — không thể tự động lưu thêm thay đổi. Vui lòng tải tệp sao lưu JSON ngay trong mục Báo cáo & Cài đặt.'
      );
    }

    void persistToLocalWindowsStorage(serialized, opts).then((res) => {
      if (res.ok) {
        setLocalStorageMeta((prev) => ({
          ...prev,
          mode: res.mode,
          dataDir: res.dataDir ?? prev.dataDir,
          storeFilePath: res.storeFilePath ?? prev.storeFilePath,
          folderName: res.folderName ?? prev.folderName,
          lastSavedAt: res.savedAt ?? new Date().toISOString(),
        }));
      }
    });
  };

  // Hydrate metadata & recover directly from customer's Windows local disk (Electron app) if available
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const meta = await getInitialWindowsStorageMetadata();
      if (!cancelled) {
        setLocalStorageMeta((prev) => ({ ...prev, ...meta }));
      }

      if (window.desktopRuntime?.isElectron) {
        const disk = await loadFromDesktopDisk();
        if (cancelled) return;
        const browserRaw = localStorage.getItem(STORAGE_KEY);
        const picked = pickAuthoritativePayload({
          browserRaw,
          diskRaw: disk.payload,
        });
        if (picked.source === 'disk' && picked.payload) {
          try {
            const parsed = JSON.parse(picked.payload) as Partial<PersistedState>;
            const sanitized = buildSanitizedState(parsed, true);
            if (sanitized && !cancelled) {
              lastPersistedStateRef.current = sanitized;
              stateRef.current = sanitized;
              setState(sanitized);
              try {
                localStorage.setItem(STORAGE_KEY, picked.payload);
              } catch {
                // ignore
              }
            }
          } catch {
            // ignore corrupted disk JSON
          }
        } else if (browserRaw || !disk.payload) {
          // Ensure initial Windows disk file exists on first Electron launch
          const initialPayload = browserRaw || attachLocalSaveTimestamp(stateRef.current, 1);
          void persistToLocalWindowsStorage(initialPayload);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (lastPersistedStateRef.current === state) return;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      flushPersistState(state);
    }, 120);
  }, [state]);

  useEffect(() => {
    const flushNow = () => flushPersistState(stateRef.current, { sync: true });
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushNow();
    };
  }, []);

  const clearStorageWarning = () => setStorageWarning('');

  const linkWindowsBackupFolder = async () => {
    const serialized = attachLocalSaveTimestamp(stateRef.current, saveRevisionRef.current + 1);
    const res = await linkAndSyncWindowsFolder(serialized);
    if (res.ok && res.folderName) {
      setLocalStorageMeta((prev) => ({
        ...prev,
        mode: 'windows_folder',
        folderName: res.folderName,
        lastSavedAt: new Date().toISOString(),
      }));
    }
    return res;
  };

  const unlinkWindowsBackupFolder = async () => {
    await unlinkWindowsSyncFolder();
    setLocalStorageMeta((prev) => ({
      ...prev,
      mode: prev.isElectron ? 'electron_disk' : 'browser_local',
      folderName: undefined,
    }));
  };

  const openWindowsDataFolder = async (): Promise<boolean> => {
    return openElectronLocalDataFolder();
  };

  const getProductCartBaseQty = (items: CartItem[], productId: string, excludePackMode?: 'unit' | 'pack') => {
    const product = stateRef.current.products.find((p) => p.id === productId);
    if (!product) return 0;
    return items.reduce((sum, item) => {
      if (item.productId !== productId) return sum;
      const mode = item.unitMode ?? 'unit';
      if (excludePackMode && mode === excludePackMode) return sum;
      const mult = mode === 'pack' && product.packSize ? product.packSize : 1;
      return sum + item.quantity * mult;
    }, 0);
  };

  const addToCart = (productId: string, unitMode: 'unit' | 'pack' = 'unit') => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    const product = stateRef.current.products.find((p) => p.id === productId);
    if (!product || product.stock <= 0) return;

    const mult = unitMode === 'pack' && product.packSize && product.packSize > 1 ? product.packSize : 1;
    const effectiveMode: 'unit' | 'pack' = mult > 1 ? 'pack' : 'unit';

    setCart((prev) => {
      const usedBaseQty = getProductCartBaseQty(prev, productId);
      if (usedBaseQty + mult > product.stock) return prev;

      const existing = prev.find(
        (item) => item.productId === productId && (item.unitMode ?? 'unit') === effectiveMode
      );
      const nextCart: CartItem[] = existing
        ? prev.map((item) =>
            item.productId === productId && (item.unitMode ?? 'unit') === effectiveMode
              ? { ...item, quantity: item.quantity + 1 }
              : item
          )
        : [...prev, { productId, quantity: 1, unitMode: effectiveMode }];
      cartRef.current = nextCart;
      return nextCart;
    });
  };

  const addCustomCartItem = (params: {
    name: string;
    unit: string;
    price: number;
    cost?: number;
    quantity?: number;
  }) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    if (!params.name.trim() || !Number.isFinite(params.price) || params.price <= 0) return;
    const item: CartItem = {
      productId: uid('custom'),
      quantity: Math.max(1, Math.floor(finiteNum(params.quantity, 1))),
      isCustom: true,
      customName: params.name.trim(),
      customUnit: params.unit.trim() || 'Món',
      customPrice: Math.round(params.price),
      customCost: Math.max(0, Math.round(finiteNum(params.cost, 0))),
    };
    setCart((prev) => {
      const nextCart = [...prev, item];
      cartRef.current = nextCart;
      return nextCart;
    });
  };

  const updateCartQuantity = (
    productId: string,
    quantity: number,
    unitMode: 'unit' | 'pack' = 'unit'
  ) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    if (!Number.isFinite(quantity)) return;

    if (quantity <= 0) {
      setCart((prev) => {
        const nextCart = prev.filter(
          (item) => !(item.productId === productId && (item.unitMode ?? 'unit') === unitMode)
        );
        cartRef.current = nextCart;
        return nextCart;
      });
      return;
    }

    const product = stateRef.current.products.find((p) => p.id === productId);

    setCart((prev) => {
      const existing = prev.find(
        (item) => item.productId === productId && (item.unitMode ?? 'unit') === unitMode
      );
      if (!existing) return prev;

      if (existing.isCustom) {
        const nextCart = prev.map((item) =>
          item.productId === productId
            ? { ...item, quantity: Math.max(1, Math.floor(quantity)) }
            : item
        );
        cartRef.current = nextCart;
        return nextCart;
      }

      if (!product) return prev;
      const mult = unitMode === 'pack' && product.packSize ? product.packSize : 1;
      const otherModeUsed = prev.reduce((sum, item) => {
        if (item.productId !== productId) return sum;
        const mode = item.unitMode ?? 'unit';
        if (mode === unitMode) return sum;
        const m = mode === 'pack' && product.packSize ? product.packSize : 1;
        return sum + item.quantity * m;
      }, 0);
      const maxAllowed = Math.max(0, Math.floor((product.stock - otherModeUsed) / mult));
      const clamped = Math.min(Math.floor(quantity), maxAllowed);
      if (clamped <= 0) return prev;

      const nextCart = prev.map((item) =>
        item.productId === productId && (item.unitMode ?? 'unit') === unitMode
          ? { ...item, quantity: clamped }
          : item
      );
      cartRef.current = nextCart;
      return nextCart;
    });
  };

  const toggleCartItemUnitMode = (productId: string, currentMode: 'unit' | 'pack') => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    const product = stateRef.current.products.find((p) => p.id === productId);
    if (!product || !product.packUnit || !product.packSize || product.packSize <= 1) return;
    const nextMode: 'unit' | 'pack' = currentMode === 'unit' ? 'pack' : 'unit';
    const nextMult = nextMode === 'pack' ? product.packSize : 1;

    setCart((prev) => {
      const target = prev.find(
        (i) => i.productId === productId && (i.unitMode ?? 'unit') === currentMode
      );
      if (!target) return prev;
      const withoutTarget = prev.filter(
        (i) => !(i.productId === productId && (i.unitMode ?? 'unit') === currentMode)
      );
      const otherUsed = withoutTarget
        .filter((i) => i.productId === productId)
        .reduce((s, i) => s + i.quantity * ((i.unitMode ?? 'unit') === 'pack' ? product.packSize! : 1), 0);
      const maxNextQty = Math.floor((product.stock - otherUsed) / nextMult);
      if (maxNextQty <= 0) return prev;

      const existingNext = withoutTarget.find(
        (i) => i.productId === productId && (i.unitMode ?? 'unit') === nextMode
      );
      if (existingNext) {
        const mergedQty = Math.min(
          existingNext.quantity + target.quantity,
          maxNextQty + existingNext.quantity
        );
        const nextCart = withoutTarget.map((i) =>
          i.productId === productId && (i.unitMode ?? 'unit') === nextMode
            ? { ...i, quantity: mergedQty }
            : i
        );
        cartRef.current = nextCart;
        return nextCart;
      }
      const nextCart: CartItem[] = [
        ...withoutTarget,
        {
          productId,
          quantity: Math.min(target.quantity, maxNextQty),
          unitMode: nextMode,
        },
      ];
      cartRef.current = nextCart;
      return nextCart;
    });
  };

  const removeFromCart = (productId: string, unitMode: 'unit' | 'pack' = 'unit') => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    setCart((prev) => {
      const nextCart = prev.filter(
        (item) => !(item.productId === productId && (item.unitMode ?? 'unit') === unitMode)
      );
      cartRef.current = nextCart;
      return nextCart;
    });
  };

  const clearCart = () => {
    cartRef.current = [];
    setCart([]);
  };

  const parkCurrentOrder = (params: {
    customerId: string;
    discount: number;
    note: string;
  }) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    const liveCart = cartRef.current;
    if (liveCart.length === 0) return;
    const live = stateRef.current;
    const customerName = params.customerId
      ? live.customers.find((c) => c.id === params.customerId)?.name
      : undefined;
    const nextIdx = live.parkedOrders.length + 1;
    const parked: ParkedOrder = {
      id: uid('hold'),
      label: customerName ? `Đơn chờ · ${customerName}` : `Đơn chờ #${nextIdx}`,
      items: liveCart,
      customerId: params.customerId,
      discount: Math.max(0, Math.round(finiteNum(params.discount, 0))),
      note: params.note,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const next = {
        ...prev,
        parkedOrders: [parked, ...prev.parkedOrders],
      };
      stateRef.current = next;
      return next;
    });
    cartRef.current = [];
    setCart([]);
  };

  const resumeParkedOrder = (
    parkedId: string
  ): (ParkedOrder & { stockAdjusted?: boolean }) | null => {
    if (!staffHasPermission(stateRef.current, 'pos')) return null;
    const liveState = stateRef.current;
    const target = liveState.parkedOrders.find((o) => o.id === parkedId);
    if (!target) return null;

    let stockAdjusted = false;
    const clampedItems: CartItem[] = [];
    const usedByProduct = new Map<string, number>();

    for (const item of target.items) {
      if (item.isCustom) {
        clampedItems.push(item);
        continue;
      }
      const product = liveState.products.find((p) => p.id === item.productId);
      if (!product || product.stock <= 0) {
        stockAdjusted = true;
        continue;
      }
      const mode: 'unit' | 'pack' =
        item.unitMode === 'pack' && product.packSize && product.packSize > 1 ? 'pack' : 'unit';
      const mult = mode === 'pack' && product.packSize ? product.packSize : 1;
      const alreadyUsed = usedByProduct.get(product.id) ?? 0;
      const maxAllowed = Math.floor(Math.max(0, product.stock - alreadyUsed) / mult);
      if (maxAllowed <= 0) {
        stockAdjusted = true;
        continue;
      }
      const nextQty = Math.min(item.quantity, maxAllowed);
      if (nextQty !== item.quantity) {
        stockAdjusted = true;
      }
      usedByProduct.set(product.id, alreadyUsed + nextQty * mult);
      clampedItems.push({ ...item, unitMode: mode, quantity: nextQty });
    }

    cartRef.current = clampedItems;
    setCart(clampedItems);
    setState((prev) => {
      const next = {
        ...prev,
        parkedOrders: prev.parkedOrders.filter((o) => o.id !== parkedId),
      };
      stateRef.current = next;
      return next;
    });
    return { ...target, items: clampedItems, stockAdjusted };
  };

  const deleteParkedOrder = (parkedId: string) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    setState((prev) => {
      const next = {
        ...prev,
        parkedOrders: prev.parkedOrders.filter((o) => o.id !== parkedId),
      };
      stateRef.current = next;
      return next;
    });
  };

  const completeSale = (params: {
    paymentMethod: PaymentMethod;
    customerId: string | null;
    amountPaid: number;
    discount: number;
    note: string;
    buyerCompany?: string;
    buyerTaxCode?: string;
    buyerAddress?: string;
    buyerEmail?: string;
  }): Invoice | null => {
    if (!staffHasPermission(stateRef.current, 'pos')) return null;
    const liveCart = cartRef.current;
    const liveState = stateRef.current;
    if (liveCart.length === 0) return null;

    const invoiceItems = liveCart
      .map((item) => {
        if (item.isCustom) {
          return {
            productId: item.productId,
            sku: 'BAN-NHANH',
            name: item.customName || 'Sản phẩm bán nhanh',
            unit: item.customUnit || 'Món',
            quantity: item.quantity,
            unitMode: 'unit' as const,
            baseQuantity: item.quantity,
            costPrice: item.customCost ?? 0,
            sellPrice: item.customPrice ?? 0,
          };
        }
        const product = liveState.products.find((p) => p.id === item.productId);
        if (!product) return null;
        const pricing = resolveCartLinePricing(item, product);
        return {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          unit: pricing.unitLabel,
          quantity: item.quantity,
          unitMode: item.unitMode ?? 'unit',
          baseQuantity: item.quantity * pricing.baseUnitsPerItem,
          costPrice: pricing.unitCost,
          sellPrice: pricing.unitPrice,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (invoiceItems.length === 0) return null;

    const subtotal = invoiceItems.reduce((sum, i) => sum + i.sellPrice * i.quantity, 0);
    const safeDiscount = Math.min(subtotal, Math.max(0, Math.round(finiteNum(params.discount, 0))));
    const totalAmount = Math.max(0, subtotal - safeDiscount);
    const totalCost = invoiceItems.reduce((sum, i) => sum + i.costPrice * i.quantity, 0);
    const customer = params.customerId
      ? liveState.customers.find((c) => c.id === params.customerId) ?? null
      : null;

    const invoiceId = nextSeqId(
      'HD',
      liveState.invoices.map((i) => i.id),
      1001
    );
    const createdAt = new Date().toISOString();

    const currentOperator =
      liveState.staffMembers.find((s) => s.id === liveState.activeStaffId && s.active) ??
      liveState.staffMembers.find((s) => s.active) ??
      liveState.staffMembers[0];

    const invoice: Invoice = {
      id: invoiceId,
      createdAt,
      items: invoiceItems,
      subtotal,
      discount: safeDiscount,
      totalAmount,
      totalCost,
      paymentMethod: params.paymentMethod,
      customerId: customer ? customer.id : null,
      customerName: customer ? customer.name : 'Khách lẻ',
      buyerCompany: params.buyerCompany?.trim() || undefined,
      buyerTaxCode: params.buyerTaxCode?.trim() || undefined,
      buyerAddress: params.buyerAddress?.trim() || undefined,
      buyerEmail: params.buyerEmail?.trim() || undefined,
      amountPaid:
        params.paymentMethod === 'credit'
          ? 0
          : Math.max(0, Math.round(finiteNum(params.amountPaid, totalAmount))),
      note: params.note.trim(),
      status: 'completed',
      cashierId: currentOperator?.id,
      cashierName: currentOperator?.name,
      shiftId: liveState.activeShift?.id,
    };

    // Synchronously prevent duplicate submission on rapid F9 / double click
    cartRef.current = [];
    setCart([]);

    setState((prev) => {
      const deductedByProduct = new Map<string, number>();
      for (const line of invoiceItems) {
        if (line.productId.startsWith('custom-') || line.productId.startsWith('cafe-')) continue;
        const base = line.baseQuantity ?? line.quantity;
        deductedByProduct.set(line.productId, (deductedByProduct.get(line.productId) ?? 0) + base);
      }

      const updatedProducts = prev.products.map((p) => {
        const deducted = deductedByProduct.get(p.id);
        if (!deducted) return p;
        return { ...p, stock: Math.max(0, p.stock - deducted) };
      });

      let updatedCustomers = prev.customers;
      let updatedDebtTx = prev.debtTransactions;

      if (params.paymentMethod === 'credit' && customer) {
        updatedCustomers = prev.customers.map((c) =>
          c.id === customer.id
            ? { ...c, balance: c.balance + totalAmount, updatedAt: createdAt }
            : c
        );
        const tx: DebtTransaction = {
          id: uid('dt'),
          customerId: customer.id,
          type: 'charge',
          amount: totalAmount,
          invoiceId,
          note: params.note.trim() || `Mua hàng (${invoiceItems.length} mặt hàng)`,
          createdAt,
        };
        updatedDebtTx = [tx, ...prev.debtTransactions];
      }

      const next = {
        ...prev,
        products: updatedProducts,
        invoices: [invoice, ...prev.invoices],
        customers: updatedCustomers,
        debtTransactions: updatedDebtTx,
      };
      stateRef.current = next;
      return next;
    });

    return invoice;
  };

  const getNextEInvoiceNumber = (existingInvoice?: Invoice): string => {
    const liveState = stateRef.current;
    const liveTarget = liveState.invoices.find((i) => i.id === existingInvoice?.id) ?? existingInvoice;
    if (liveTarget?.eInvoice?.invoiceNumber) {
      return liveTarget.eInvoice.invoiceNumber;
    }
    const maxExisting = liveState.invoices.reduce((max, inv) => {
      const n = Number(inv.eInvoice?.invoiceNumber?.replace(/[^\d]/g, '') || 0);
      return Number.isNaN(n) ? max : Math.max(max, n);
    }, 0);
    const startNum = Math.max(1, Math.floor(liveState.eInvoiceConfig.startingNumber || 1));
    const nextNum = Math.max(startNum, maxExisting + 1);
    return String(nextNum).padStart(7, '0');
  };

  const issueEInvoice = async (
    invoice: Invoice,
    providerOverride?: EInvoiceProviderId
  ): Promise<{ ok: true; result: EInvoiceResult } | { ok: false; message: string }> => {
    const liveState = stateRef.current;
    const canIssue =
      staffHasPermission(liveState, 'einvoice') ||
      (staffHasPermission(liveState, 'pos') && liveState.eInvoiceConfig.autoIssueOnCheckout);
    if (!canIssue) {
      return {
        ok: false,
        message: 'Tài khoản hiện tại chưa được cấp quyền phát hành hoá đơn điện tử.',
      };
    }
    const config = liveState.eInvoiceConfig;
    const provider = providerOverride ?? config.provider;
    const customer = invoice.customerId
      ? liveState.customers.find((c) => c.id === invoice.customerId)
      : undefined;
    const nextInvoiceNumber = getNextEInvoiceNumber(invoice);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch('/api/einvoice/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          provider,
          issuanceMode: config.issuanceMode,
          invoiceId: invoice.id,
          invoiceNumber: nextInvoiceNumber,
          createdAt: invoice.createdAt,
          sellerTaxCode: config.sellerTaxCode,
          sellerName: liveState.settings.storeName,
          sellerAddress: liveState.settings.address,
          sellerPhone: liveState.settings.phone,
          branchCode: config.branchCode ?? '',
          taxAuthorityCode: config.taxAuthorityCode ?? '',
          templateCode: config.templateCode,
          invoiceSeries: config.invoiceSeries,
          vatRate: config.vatRate,
          priceIncludesVat: config.priceIncludesVat,
          startingNumber: config.startingNumber,
          paymentMethodLabel: getPaymentMethodLabel(invoice.paymentMethod),
          buyerName: invoice.customerName,
          buyerCompany: invoice.buyerCompany ?? '',
          buyerTaxCode: invoice.buyerTaxCode ?? '',
          buyerAddress: invoice.buyerAddress || customer?.address || '',
          buyerEmail: invoice.buyerEmail ?? '',
          discount: invoice.discount,
          items: invoice.items.map((i) => ({
            sku: i.sku,
            name: i.name,
            unit: i.unit,
            quantity: i.quantity,
            sellPrice: i.sellPrice,
          })),
        }),
      });

      let data: {
        ok?: boolean;
        message?: string;
        provider?: EInvoiceProviderId;
        issuanceMode?: 'cash_register' | 'standard';
        mode?: 'live' | 'xml';
        templateCode?: string;
        invoiceSeries?: string;
        invoiceNumber?: string;
        lookupCode?: string;
        cqtCode?: string;
        issuedAt?: string;
        xmlPayload?: string;
        providerPayload?: unknown;
      } = {};
      try {
        data = (await res.json()) as typeof data;
      } catch {
        return {
          ok: false,
          message: 'Máy chủ hoá đơn điện tử phản hồi không hợp lệ. Vui lòng thử lại.',
        };
      }

      if (!res.ok || !data.ok) {
        return {
          ok: false,
          message: data.message || 'Không thể phát hành hoá đơn điện tử.',
        };
      }

      const result: EInvoiceResult = {
        provider: data.provider ?? provider,
        issuanceMode: data.issuanceMode ?? config.issuanceMode,
        mode: data.mode ?? 'xml',
        templateCode: data.templateCode ?? config.templateCode,
        invoiceSeries: data.invoiceSeries ?? config.invoiceSeries,
        invoiceNumber: data.invoiceNumber ?? nextInvoiceNumber,
        lookupCode: data.lookupCode ?? '',
        cqtCode: data.cqtCode ?? '',
        issuedAt: data.issuedAt ?? new Date().toISOString(),
        message: data.message ?? '',
        xmlPayload: data.xmlPayload ?? '',
        providerPayload: data.providerPayload ?? {},
      };

      setState((prev) => {
        const next = {
          ...prev,
          invoices: prev.invoices.map((inv) =>
            inv.id === invoice.id ? { ...inv, eInvoice: result } : inv
          ),
        };
        stateRef.current = next;
        return next;
      });

      return { ok: true, result };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          ok: false,
          message: 'Quá thời gian phản hồi (12 giây) khi gửi hoá đơn điện tử. Vui lòng thử lại.',
        };
      }
      return {
        ok: false,
        message: 'Lỗi kết nối đến cổng xử lý hoá đơn điện tử trên máy chủ.',
      };
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const voidInvoice = (invoiceId: string) => {
    if (!staffHasPermission(stateRef.current, 'voidInvoice')) return;
    const now = new Date().toISOString();

    setState((prev) => {
      const target = prev.invoices.find((i) => i.id === invoiceId);
      if (!target || target.status === 'voided') return prev;

      const restoreMap = new Map<string, number>();
      for (const line of target.items) {
        if (line.productId.startsWith('custom-') || line.productId.startsWith('cafe-')) continue;
        const base = line.baseQuantity ?? line.quantity;
        restoreMap.set(line.productId, (restoreMap.get(line.productId) ?? 0) + base);
      }

      const restoredProducts = prev.products.map((p) => {
        const restoreQty = restoreMap.get(p.id);
        if (!restoreQty) return p;
        return { ...p, stock: p.stock + restoreQty };
      });

      let updatedCustomers = prev.customers;
      let updatedDebtTx = prev.debtTransactions;

      if (target.paymentMethod === 'credit' && target.customerId) {
        updatedCustomers = prev.customers.map((c) =>
          c.id === target.customerId
            ? { ...c, balance: Math.max(0, c.balance - target.totalAmount), updatedAt: now }
            : c
        );
        const refundTx: DebtTransaction = {
          id: uid('dt'),
          customerId: target.customerId,
          type: 'payment',
          amount: target.totalAmount,
          invoiceId: target.id,
          note: `Hoàn trả / Huỷ hoá đơn ${target.id}`,
          createdAt: now,
        };
        updatedDebtTx = [refundTx, ...prev.debtTransactions];
      }

      const next = {
        ...prev,
        products: restoredProducts,
        customers: updatedCustomers,
        debtTransactions: updatedDebtTx,
        invoices: prev.invoices.map((inv) =>
          inv.id === invoiceId ? { ...inv, status: 'voided' as const } : inv
        ),
      };
      stateRef.current = next;
      return next;
    });
  };

  const addProduct = (data: Omit<Product, 'id'>) => {
    if (!staffHasPermission(stateRef.current, 'inventory')) return;
    const newProduct: Product = {
      ...data,
      id: uid('p'),
    };
    setState((prev) => {
      const next = {
        ...prev,
        products: [newProduct, ...prev.products],
      };
      stateRef.current = next;
      return next;
    });
  };

  const updateProduct = (id: string, patch: Partial<Omit<Product, 'id'>>) => {
    if (!staffHasPermission(stateRef.current, 'inventory')) return;
    setState((prev) => {
      const next = {
        ...prev,
        products: prev.products.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      };
      stateRef.current = next;
      return next;
    });
  };

  const restockProduct = (params: {
    id: string;
    addedQuantity: number;
    unitCost: number;
    supplier: string;
    note: string;
    expiryDate?: string;
  }) => {
    if (!staffHasPermission(stateRef.current, 'inventory')) return;
    if (!Number.isFinite(params.addedQuantity) || params.addedQuantity <= 0) return;
    const qty = Math.floor(params.addedQuantity);
    const safeCost = Math.max(0, finiteNum(params.unitCost, 0));
    const now = new Date().toISOString();

    setState((prev) => {
      const product = prev.products.find((p) => p.id === params.id);
      if (!product) return prev;

      const record: StockInRecord = {
        id: nextSeqId(
          'PN',
          prev.stockIns.map((r) => r.id),
          2001
        ),
        productId: product.id,
        productName: product.name,
        unit: product.unit,
        quantity: qty,
        unitCost: safeCost,
        totalCost: qty * safeCost,
        supplier: params.supplier.trim() || 'Nhà cung cấp lẻ',
        note: params.note.trim(),
        createdAt: now,
      };

      const next = {
        ...prev,
        products: prev.products.map((p) =>
          p.id === params.id
            ? {
                ...p,
                stock: p.stock + qty,
                costPrice: safeCost >= 0 ? safeCost : p.costPrice,
                expiryDate: params.expiryDate ? params.expiryDate : p.expiryDate,
              }
            : p
        ),
        stockIns: [record, ...prev.stockIns],
      };
      stateRef.current = next;
      return next;
    });
  };

  const adjustProductStock = (params: {
    id: string;
    newStock: number;
    reason: StockAdjustmentReason;
    note: string;
  }) => {
    if (!staffHasPermission(stateRef.current, 'inventory')) return;
    if (!Number.isFinite(params.newStock)) return;
    const safeNewStock = Math.max(0, Math.floor(params.newStock));
    const now = new Date().toISOString();

    setState((prev) => {
      const product = prev.products.find((p) => p.id === params.id);
      if (!product) return prev;
      const delta = safeNewStock - product.stock;
      if (delta === 0 && !params.note.trim()) return prev;

      const adj: StockAdjustmentRecord = {
        id: nextSeqId(
          'KK',
          prev.stockAdjustments.map((a) => a.id),
          3001
        ),
        productId: product.id,
        productName: product.name,
        unit: product.unit,
        previousStock: product.stock,
        newStock: safeNewStock,
        delta,
        reason: params.reason,
        note: params.note.trim(),
        createdAt: now,
      };

      const next = {
        ...prev,
        products: prev.products.map((p) =>
          p.id === params.id ? { ...p, stock: safeNewStock } : p
        ),
        stockAdjustments: [adj, ...prev.stockAdjustments],
      };
      stateRef.current = next;
      return next;
    });
  };

  const deleteProduct = (id: string) => {
    if (!staffHasPermission(stateRef.current, 'inventory')) return;
    setState((prev) => {
      const next = {
        ...prev,
        products: prev.products.filter((p) => p.id !== id),
      };
      stateRef.current = next;
      return next;
    });
    setCart((prev) => {
      const nextCart = prev.filter((item) => item.productId !== id);
      cartRef.current = nextCart;
      return nextCart;
    });
  };

  const addCustomer = (data: {
    name: string;
    phone: string;
    address: string;
    initialDebt?: number;
  }) => {
    const now = new Date().toISOString();
    const opening = Math.max(0, Math.round(finiteNum(data.initialDebt, 0)));
    const customer: Customer = {
      id: uid('c'),
      name: data.name.trim(),
      phone: data.phone.trim(),
      address: data.address.trim(),
      balance: opening,
      updatedAt: now,
    };
    if (!staffHasPermission(stateRef.current, 'credit') && !staffHasPermission(stateRef.current, 'pos')) {
      return customer;
    }
    setState((prev) => {
      const nextDebtTx =
        opening > 0
          ? [
              {
                id: uid('dt'),
                customerId: customer.id,
                type: 'charge' as const,
                amount: opening,
                note: 'Nợ cũ chuyển từ sổ giấy',
                createdAt: now,
              },
              ...prev.debtTransactions,
            ]
          : prev.debtTransactions;
      const next = {
        ...prev,
        customers: [customer, ...prev.customers],
        debtTransactions: nextDebtTx,
      };
      stateRef.current = next;
      return next;
    });
    return customer;
  };

  const updateCustomer = (
    customerId: string,
    patch: { name: string; phone: string; address: string }
  ) => {
    if (!staffHasPermission(stateRef.current, 'credit')) return;
    setState((prev) => {
      const next = {
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === customerId
            ? {
                ...c,
                name: patch.name.trim() || c.name,
                phone: patch.phone.trim(),
                address: patch.address.trim(),
                updatedAt: new Date().toISOString(),
              }
            : c
        ),
      };
      stateRef.current = next;
      return next;
    });
  };

  const deleteCustomer = (customerId: string) => {
    if (!staffHasPermission(stateRef.current, 'credit')) return;
    setState((prev) => {
      const next = {
        ...prev,
        customers: prev.customers.filter((c) => c.id !== customerId || c.balance > 0),
      };
      stateRef.current = next;
      return next;
    });
  };

  const addManualDebtCharge = (customerId: string, amount: number, note: string) => {
    if (!staffHasPermission(stateRef.current, 'credit')) return;
    if (!Number.isFinite(amount) || amount <= 0) return;
    const safeAmount = Math.round(amount);
    const now = new Date().toISOString();
    setState((prev) => {
      const next = {
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === customerId ? { ...c, balance: c.balance + safeAmount, updatedAt: now } : c
        ),
        debtTransactions: [
          {
            id: uid('dt'),
            customerId,
            type: 'charge' as const,
            amount: safeAmount,
            note: note.trim() || 'Ghi nợ bổ sung',
            createdAt: now,
          },
          ...prev.debtTransactions,
        ],
      };
      stateRef.current = next;
      return next;
    });
  };

  const recordDebtPayment = (
    customerId: string,
    amount: number,
    note: string,
    paymentMethod: 'cash' | 'transfer' = 'cash'
  ) => {
    if (!staffHasPermission(stateRef.current, 'credit')) return;
    if (!Number.isFinite(amount) || amount <= 0) return;
    const safeAmount = Math.round(amount);
    const now = new Date().toISOString();
    setState((prev) => {
      const targetCustomer = prev.customers.find((c) => c.id === customerId);
      if (!targetCustomer) return prev;
      const appliedAmount = Math.min(targetCustomer.balance, safeAmount);
      if (appliedAmount <= 0) return prev;

      const updatedCustomers = prev.customers.map((c) =>
        c.id === customerId
          ? { ...c, balance: Math.max(0, c.balance - appliedAmount), updatedAt: now }
          : c
      );
      const tx: DebtTransaction = {
        id: uid('dt'),
        customerId,
        type: 'payment',
        amount: appliedAmount,
        paymentMethod,
        note:
          note.trim() ||
          `Khách trả nợ (${paymentMethod === 'transfer' ? 'Chuyển khoản' : 'Tiền mặt'})`,
        createdAt: now,
      };
      const next = {
        ...prev,
        customers: updatedCustomers,
        debtTransactions: [tx, ...prev.debtTransactions],
      };
      stateRef.current = next;
      return next;
    });
  };

  const addCashbookEntry = (entry: Omit<CashbookEntry, 'id' | 'createdAt'>) => {
    if (!staffHasPermission(stateRef.current, 'cashbook')) return;
    if (!Number.isFinite(entry.amount) || entry.amount <= 0) return;
    const nextEntry: CashbookEntry = {
      ...entry,
      amount: Math.round(entry.amount),
      id: uid('cb'),
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const next = {
        ...prev,
        cashbookEntries: [nextEntry, ...prev.cashbookEntries],
      };
      stateRef.current = next;
      return next;
    });
  };

  const deleteCashbookEntry = (id: string) => {
    if (!staffHasPermission(stateRef.current, 'cashbook')) return;
    setState((prev) => {
      const next = {
        ...prev,
        cashbookEntries: prev.cashbookEntries.filter((e) => e.id !== id),
      };
      stateRef.current = next;
      return next;
    });
  };

  const closeShift = (params: {
    openingCash: number;
    cashSales: number;
    cashDebtCollected: number;
    cashOtherIncome: number;
    cashExpenses: number;
    expectedCash: number;
    actualCash: number;
    note: string;
    transferSales?: number;
    creditSales?: number;
  }) => {
    if (
      !staffHasPermission(stateRef.current, 'cashbook') &&
      !staffHasPermission(stateRef.current, 'staffAdmin')
    ) {
      return;
    }
    const safeActualCash = Math.max(0, Math.round(finiteNum(params.actualCash, 0)));
    const safeExpectedCash = Math.round(finiteNum(params.expectedCash, 0));
    const closedAt = new Date().toISOString();

    setState((prev) => {
      const currentOp =
        prev.staffMembers.find((s) => s.id === prev.activeStaffId && s.active) ??
        prev.staffMembers.find((s) => s.active) ??
        prev.staffMembers[0];
      const checkInAt = prev.activeShift?.checkInAt;
      const durationMinutes = checkInAt
        ? Math.max(0, Math.round((new Date(closedAt).getTime() - new Date(checkInAt).getTime()) / 60000))
        : undefined;

      const record: ShiftClosingRecord = {
        id: prev.activeShift?.id || nextSeqId('CA', prev.shiftClosings.map((s) => s.id), 101),
        closedAt,
        openingCash: Math.max(0, Math.round(finiteNum(params.openingCash, 0))),
        cashSales: Math.max(0, Math.round(finiteNum(params.cashSales, 0))),
        cashDebtCollected: Math.max(0, Math.round(finiteNum(params.cashDebtCollected, 0))),
        cashOtherIncome: Math.max(0, Math.round(finiteNum(params.cashOtherIncome, 0))),
        cashExpenses: Math.max(0, Math.round(finiteNum(params.cashExpenses, 0))),
        expectedCash: safeExpectedCash,
        actualCash: safeActualCash,
        difference: safeActualCash - safeExpectedCash,
        note: params.note.trim(),
        staffId: prev.activeShift?.staffId ?? currentOp?.id,
        staffName: prev.activeShift?.staffName ?? currentOp?.name,
        shiftLabel: prev.activeShift?.shiftLabel ?? getSuggestedShiftLabel(new Date(closedAt)),
        checkInAt,
        durationMinutes,
        transferSales:
          typeof params.transferSales === 'number'
            ? Math.max(0, Math.round(params.transferSales))
            : undefined,
        creditSales:
          typeof params.creditSales === 'number'
            ? Math.max(0, Math.round(params.creditSales))
            : undefined,
      };
      const next = {
        ...prev,
        activeShift: null,
        settings: { ...prev.settings, openingCash: safeActualCash },
        shiftClosings: [record, ...prev.shiftClosings],
      };
      stateRef.current = next;
      return next;
    });
  };

  const currentStaff: StaffMember =
    state.staffMembers.find((s) => s.id === state.activeStaffId && s.active) ??
    state.staffMembers.find((s) => s.role === 'owner' && s.active) ??
    state.staffMembers[0] ??
    SEED_STAFF_MEMBERS[0];

  const hasPermission = (perm: StaffPermission): boolean => {
    if (currentStaff.role === 'owner') return true;
    return currentStaff.permissions.includes(perm);
  };

  const switchOperator = (
    staffId: string,
    pin = ''
  ): { ok: true; staff: StaffMember } | { ok: false; message: string } => {
    const target = stateRef.current.staffMembers.find((s) => s.id === staffId);
    if (!target) {
      return { ok: false, message: 'Không tìm thấy tài khoản nhân viên.' };
    }
    if (!target.active) {
      return { ok: false, message: 'Tài khoản nhân viên này đang bị tạm khoá.' };
    }
    if (target.pinHash && !verifyStaffPin(target.id, pin, target.pinHash)) {
      return { ok: false, message: 'Mã PIN không chính xác. Vui lòng thử lại.' };
    }
    setState((prev) => {
      const next = { ...prev, activeStaffId: target.id };
      stateRef.current = next;
      return next;
    });
    return { ok: true, staff: target };
  };

  const addStaffMember = (params: {
    name: string;
    role: StaffRole;
    phone: string;
    pin: string;
    permissions: StaffPermission[];
  }): { ok: true; member: StaffMember } | { ok: false; message: string } => {
    if (!hasPermission('staffAdmin')) {
      return { ok: false, message: 'Bạn không có quyền quản lý phân quyền nhân viên.' };
    }
    const cleanName = params.name.trim();
    if (!cleanName) {
      return { ok: false, message: 'Vui lòng nhập họ tên nhân viên.' };
    }
    const cleanPin = params.pin.trim();
    if (cleanPin && !isValidPinInput(cleanPin)) {
      return { ok: false, message: 'Mã PIN phải gồm 4 đến 6 chữ số (hoặc để trống nếu không đặt PIN).' };
    }
    const id = uid('st');
    const perms: StaffPermission[] =
      params.role === 'owner' ? [...ALL_STAFF_PERMISSIONS] : [...new Set(params.permissions)];
    const member: StaffMember = {
      id,
      name: cleanName,
      role: params.role,
      phone: params.phone.trim(),
      pinHash: cleanPin ? hashStaffPin(id, cleanPin) : '',
      permissions: perms,
      active: true,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const next = {
        ...prev,
        staffMembers: [...prev.staffMembers, member],
      };
      stateRef.current = next;
      return next;
    });
    return { ok: true, member };
  };

  const updateStaffMember = (
    staffId: string,
    patch: {
      name?: string;
      role?: StaffRole;
      phone?: string;
      permissions?: StaffPermission[];
      active?: boolean;
      newPin?: string;
      clearPin?: boolean;
    }
  ): { ok: true } | { ok: false; message: string } => {
    if (!hasPermission('staffAdmin')) {
      return { ok: false, message: 'Bạn không có quyền chỉnh sửa nhân viên.' };
    }
    const live = stateRef.current;
    const target = live.staffMembers.find((s) => s.id === staffId);
    if (!target) {
      return { ok: false, message: 'Không tìm thấy nhân viên.' };
    }
    const nextRole = patch.role ?? target.role;
    const nextActive = patch.active ?? target.active;
    const otherActiveOwners = live.staffMembers.filter(
      (s) => s.id !== staffId && s.role === 'owner' && s.active
    );
    if ((nextRole !== 'owner' || !nextActive) && target.role === 'owner' && otherActiveOwners.length === 0) {
      return {
        ok: false,
        message: 'Phải giữ ít nhất 1 tài khoản Chủ cửa hàng đang hoạt động.',
      };
    }
    const cleanPin = patch.newPin?.trim() ?? '';
    if (cleanPin && !isValidPinInput(cleanPin)) {
      return { ok: false, message: 'Mã PIN mới phải gồm 4 đến 6 chữ số.' };
    }

    setState((prev) => {
      const next = {
        ...prev,
        staffMembers: prev.staffMembers.map((m) => {
          if (m.id !== staffId) return m;
          const nextPerms =
            nextRole === 'owner'
              ? [...ALL_STAFF_PERMISSIONS]
              : patch.permissions
                ? [...new Set(patch.permissions)]
                : m.permissions;
          const nextPinHash = patch.clearPin
            ? ''
            : cleanPin
              ? hashStaffPin(m.id, cleanPin)
              : m.pinHash;
          return {
            ...m,
            name: patch.name !== undefined ? patch.name.trim() || m.name : m.name,
            role: nextRole,
            phone: patch.phone !== undefined ? patch.phone.trim() : m.phone,
            permissions: nextPerms,
            active: nextActive,
            pinHash: nextPinHash,
          };
        }),
      };
      stateRef.current = next;
      return next;
    });
    return { ok: true };
  };

  const deleteStaffMember = (staffId: string): { ok: true } | { ok: false; message: string } => {
    if (!hasPermission('staffAdmin')) {
      return { ok: false, message: 'Bạn không có quyền xoá tài khoản nhân viên.' };
    }
    const live = stateRef.current;
    const target = live.staffMembers.find((s) => s.id === staffId);
    if (!target) return { ok: false, message: 'Không tìm thấy nhân viên.' };
    if (staffId === live.activeStaffId) {
      return { ok: false, message: 'Không thể xoá tài khoản đang trực hiện tại.' };
    }
    const otherActiveOwners = live.staffMembers.filter(
      (s) => s.id !== staffId && s.role === 'owner' && s.active
    );
    if (target.role === 'owner' && otherActiveOwners.length === 0) {
      return { ok: false, message: 'Phải giữ ít nhất 1 tài khoản Chủ cửa hàng.' };
    }
    setState((prev) => {
      const next = {
        ...prev,
        staffMembers: prev.staffMembers.filter((m) => m.id !== staffId),
      };
      stateRef.current = next;
      return next;
    });
    return { ok: true };
  };

  const checkInShift = (params: {
    staffId?: string;
    shiftLabel?: string;
    openingCash: number;
    note: string;
  }): { ok: true; shift: ActiveShift } | { ok: false; message: string } => {
    const live = stateRef.current;
    if (!staffHasPermission(live, 'cashbook') && !staffHasPermission(live, 'staffAdmin')) {
      return {
        ok: false,
        message: 'Tài khoản hiện tại chưa được cấp quyền Check-in ca làm việc.',
      };
    }
    if (live.activeShift) {
      return {
        ok: false,
        message: `Ca "${live.activeShift.shiftLabel} · ${live.activeShift.staffName}" đang mở. Vui lòng Check-out ca hiện tại trước.`,
      };
    }
    const requestedDifferentStaff =
      params.staffId && params.staffId !== currentStaff.id && !hasPermission('staffAdmin');
    if (requestedDifferentStaff) {
      return {
        ok: false,
        message: 'Chỉ tài khoản quản lý mới có quyền mở ca hộ nhân viên khác.',
      };
    }
    const staff =
      (params.staffId
        ? live.staffMembers.find((s) => s.id === params.staffId && s.active)
        : undefined) ?? currentStaff;
    const safeOpening = Math.max(0, Math.round(finiteNum(params.openingCash, 0)));
    const cleanLabel = params.shiftLabel?.trim() || getSuggestedShiftLabel();
    const shift: ActiveShift = {
      id: nextSeqId('CA', live.shiftClosings.map((s) => s.id), 101),
      staffId: staff.id,
      staffName: staff.name,
      staffRole: staff.role,
      shiftLabel: cleanLabel,
      checkInAt: new Date().toISOString(),
      openingCash: safeOpening,
      note: params.note.trim(),
    };
    setState((prev) => {
      const next = {
        ...prev,
        activeStaffId: staff.id,
        activeShift: shift,
        settings: { ...prev.settings, openingCash: safeOpening },
      };
      stateRef.current = next;
      return next;
    });
    return { ok: true, shift };
  };

  const updateSettings = (settings: StoreSettings) => {
    if (!staffHasPermission(stateRef.current, 'reports')) return;
    setState((prev) => {
      const next = { ...prev, settings };
      stateRef.current = next;
      return next;
    });
  };

  const updateOpeningCash = (amount: number) => {
    if (
      !staffHasPermission(stateRef.current, 'cashbook') &&
      !staffHasPermission(stateRef.current, 'reports')
    ) {
      return;
    }
    const safeOpening = Math.max(0, Math.round(finiteNum(amount, 0)));
    setState((prev) => {
      const next = {
        ...prev,
        settings: { ...prev.settings, openingCash: safeOpening },
      };
      stateRef.current = next;
      return next;
    });
  };

  const updateEInvoiceConfig = (eInvoiceConfig: EInvoiceConfig) => {
    if (!staffHasPermission(stateRef.current, 'einvoice')) return;
    setState((prev) => {
      const next = { ...prev, eInvoiceConfig };
      stateRef.current = next;
      return next;
    });
  };

  // --- Café POS Actions ---
  const addCafeMenuItem = (item: Omit<CafeMenuItem, 'id'>) => {
    if (!staffHasPermission(stateRef.current, 'pos') && !staffHasPermission(stateRef.current, 'inventory')) return;
    const newItem: CafeMenuItem = {
      ...item,
      id: uid('cf'),
      name: item.name.trim(),
      category: item.category as CafeCategory,
      basePrice: Math.max(0, Math.round(finiteNum(item.basePrice, 0))),
      costPrice: Math.max(0, Math.round(finiteNum(item.costPrice, 0))),
      sizeMExtra: Math.max(0, Math.round(finiteNum(item.sizeMExtra, 0))),
      sizeLExtra: Math.max(0, Math.round(finiteNum(item.sizeLExtra, 0))),
      available: item.available !== false,
    };
    setState((prev) => {
      const next = { ...prev, cafeMenu: [...prev.cafeMenu, newItem] };
      stateRef.current = next;
      return next;
    });
  };

  const updateCafeMenuItem = (item: CafeMenuItem) => {
    if (!staffHasPermission(stateRef.current, 'pos') && !staffHasPermission(stateRef.current, 'inventory')) return;
    setState((prev) => {
      const next = {
        ...prev,
        cafeMenu: prev.cafeMenu.map((m) =>
          m.id === item.id
            ? {
                ...item,
                name: item.name.trim(),
                basePrice: Math.max(0, Math.round(finiteNum(item.basePrice, 0))),
                costPrice: Math.max(0, Math.round(finiteNum(item.costPrice, 0))),
                sizeMExtra: Math.max(0, Math.round(finiteNum(item.sizeMExtra, 0))),
                sizeLExtra: Math.max(0, Math.round(finiteNum(item.sizeLExtra, 0))),
              }
            : m
        ),
      };
      stateRef.current = next;
      return next;
    });
  };

  const deleteCafeMenuItem = (id: string) => {
    if (!staffHasPermission(stateRef.current, 'pos') && !staffHasPermission(stateRef.current, 'inventory')) return;
    setState((prev) => {
      const next = { ...prev, cafeMenu: prev.cafeMenu.filter((m) => m.id !== id) };
      stateRef.current = next;
      return next;
    });
  };

  const addCafeTopping = (topping: Omit<CafeTopping, 'id'>) => {
    if (!staffHasPermission(stateRef.current, 'pos') && !staffHasPermission(stateRef.current, 'inventory')) return;
    const newTop: CafeTopping = {
      id: uid('top'),
      name: topping.name.trim(),
      price: Math.max(0, Math.round(finiteNum(topping.price, 0))),
      costPrice: Math.max(0, Math.round(finiteNum(topping.costPrice, 0))),
    };
    setState((prev) => {
      const next = { ...prev, cafeToppings: [...prev.cafeToppings, newTop] };
      stateRef.current = next;
      return next;
    });
  };

  const updateCafeTopping = (topping: CafeTopping) => {
    if (!staffHasPermission(stateRef.current, 'pos') && !staffHasPermission(stateRef.current, 'inventory')) return;
    setState((prev) => {
      const next = {
        ...prev,
        cafeToppings: prev.cafeToppings.map((t) =>
          t.id === topping.id
            ? {
                ...t,
                name: topping.name.trim() || t.name,
                price: Math.max(0, Math.round(finiteNum(topping.price, 0))),
                costPrice: Math.max(0, Math.round(finiteNum(topping.costPrice, 0))),
              }
            : t
        ),
      };
      stateRef.current = next;
      return next;
    });
  };

  const deleteCafeTopping = (id: string) => {
    if (!staffHasPermission(stateRef.current, 'pos') && !staffHasPermission(stateRef.current, 'inventory')) return;
    setState((prev) => {
      const next = { ...prev, cafeToppings: prev.cafeToppings.filter((t) => t.id !== id) };
      stateRef.current = next;
      return next;
    });
  };

  const addCafeTable = (name: string, area: string, seats = 4) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    const cleanName = name.trim();
    if (!cleanName) return;
    const table: CafeTable = {
      id: uid('tb'),
      name: cleanName,
      area: area.trim() || 'Trong nhà',
      seats: Math.max(0, Math.floor(finiteNum(seats, 4))),
    };
    setState((prev) => {
      const next = { ...prev, cafeTables: [...prev.cafeTables, table] };
      stateRef.current = next;
      return next;
    });
  };

  const updateCafeTable = (table: Pick<CafeTable, 'id' | 'name' | 'area' | 'seats'>) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    setState((prev) => {
      const next = {
        ...prev,
        cafeTables: prev.cafeTables.map((t) =>
          t.id === table.id
            ? {
                ...t,
                name: table.name.trim() || t.name,
                area: table.area.trim() || t.area,
                seats: Math.max(0, Math.floor(finiteNum(table.seats ?? t.seats ?? 4, 4))),
              }
            : t
        ),
      };
      stateRef.current = next;
      return next;
    });
  };

  const setCafeTableReservation = (tableId: string, reservation: CafeTableReservation | null) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    setState((prev) => {
      const next = {
        ...prev,
        cafeTables: prev.cafeTables.map((t) => (t.id === tableId ? { ...t, reservation } : t)),
      };
      stateRef.current = next;
      return next;
    });
  };

  const removeCafeTable = (id: string): { ok: boolean; message?: string } => {
    if (!staffHasPermission(stateRef.current, 'pos')) return { ok: false, message: 'Không có quyền thao tác.' };
    const live = stateRef.current;
    if (live.cafeTables.length <= 1) {
      return { ok: false, message: 'Cần giữ lại ít nhất 1 bàn / quầy bán.' };
    }
    const existingOrder = live.cafeOrders[id];
    if (existingOrder && existingOrder.lines.length > 0) {
      return { ok: false, message: 'Bàn này đang có món chưa thanh toán. Hãy thanh toán hoặc chuyển bàn trước.' };
    }
    setState((prev) => {
      const nextOrders = { ...prev.cafeOrders };
      delete nextOrders[id];
      const next = {
        ...prev,
        cafeTables: prev.cafeTables.filter((t) => t.id !== id),
        cafeOrders: nextOrders,
      };
      stateRef.current = next;
      return next;
    });
    return { ok: true };
  };

  const upsertCafeTableOrder = (
    tableId: string,
    updater: (prev: CafeTableOrder) => {
      lines: CafeOrderLine[];
      discount?: number;
      customerId?: string;
      note?: string;
      orderType?: CafeOrderType;
      guestCount?: number;
      serviceChargePct?: number;
      shippingFee?: number;
      deliveryChannel?: CafeDeliveryChannel;
      deliveryAddress?: string;
      deliveryPhone?: string;
    }
  ) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    setState((prev) => {
      const table = prev.cafeTables.find((t) => t.id === tableId);
      const defaultOrderType: CafeOrderType =
        table?.area.trim().toLowerCase() === 'quầy' ? 'takeaway' : 'dine_in';
      const current: CafeTableOrder = prev.cafeOrders[tableId] ?? {
        tableId,
        lines: [],
        discount: 0,
        customerId: '',
        note: '',
        openedAt: new Date().toISOString(),
        orderType: defaultOrderType,
        guestCount: defaultOrderType === 'dine_in' ? 1 : 0,
        serviceChargePct: 0,
        shippingFee: 0,
        deliveryChannel: 'self',
        deliveryAddress: '',
        deliveryPhone: '',
      };
      const updated = updater(current);
      const nextOrders = { ...prev.cafeOrders };
      if (updated.lines.length === 0) {
        delete nextOrders[tableId];
      } else {
        nextOrders[tableId] = {
          tableId,
          lines: updated.lines,
          discount: Math.max(0, Math.round(updated.discount ?? current.discount)),
          customerId: updated.customerId ?? current.customerId,
          note: updated.note ?? current.note,
          openedAt: current.lines.length > 0 ? current.openedAt : new Date().toISOString(),
          orderType: updated.orderType ?? current.orderType ?? defaultOrderType,
          guestCount: Math.max(0, Math.floor(updated.guestCount ?? current.guestCount ?? 1)),
          serviceChargePct: Math.min(50, Math.max(0, finiteNum(updated.serviceChargePct ?? current.serviceChargePct ?? 0, 0))),
          shippingFee: Math.max(0, Math.round(finiteNum(updated.shippingFee ?? current.shippingFee ?? 0, 0))),
          deliveryChannel: updated.deliveryChannel ?? current.deliveryChannel ?? 'self',
          deliveryAddress: updated.deliveryAddress ?? current.deliveryAddress ?? '',
          deliveryPhone: updated.deliveryPhone ?? current.deliveryPhone ?? '',
        };
      }
      // Automatically clear reservation when order is opened on that table
      const nextTables =
        updated.lines.length > 0 && table?.reservation
          ? prev.cafeTables.map((t) => (t.id === tableId ? { ...t, reservation: null } : t))
          : prev.cafeTables;
      const next = { ...prev, cafeTables: nextTables, cafeOrders: nextOrders };
      stateRef.current = next;
      return next;
    });
  };

  const sendCafeOrderToBar = (tableId: string): CafeBarTicket | null => {
    if (!staffHasPermission(stateRef.current, 'pos')) return null;
    const live = stateRef.current;
    const order = live.cafeOrders[tableId];
    if (!order || order.lines.length === 0) return null;
    const delta = getCafeUnsentDelta(order.lines);
    if (delta.items.length === 0) return null;

    const table = live.cafeTables.find((t) => t.id === tableId);
    const existingTickets = live.cafeBarTickets ?? [];
    const code = nextSeqId('BAR', existingTickets.map((t) => t.code), 101);
    const nowIso = new Date().toISOString();
    const ticket: CafeBarTicket = {
      id: uid('bar'),
      code,
      tableId,
      tableName: table?.name || 'Mang đi',
      orderType: order.orderType ?? (table?.area.trim().toLowerCase() === 'quầy' ? 'takeaway' : 'dine_in'),
      note: order.note.trim(),
      items: delta.items,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setState((prev) => {
      const currOrder = prev.cafeOrders[tableId];
      if (!currOrder) return prev;
      const nextOrders = {
        ...prev.cafeOrders,
        [tableId]: {
          ...currOrder,
          lines: markCafeLinesAsSent(currOrder.lines),
        },
      };
      const nextTickets = [ticket, ...(prev.cafeBarTickets ?? [])].slice(0, 120);
      const next = { ...prev, cafeOrders: nextOrders, cafeBarTickets: nextTickets };
      stateRef.current = next;
      return next;
    });

    return ticket;
  };

  const recordCafeBarCancelTicket = (tableId: string, cancelledItem: CafeBarTicketItem) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    const live = stateRef.current;
    const table = live.cafeTables.find((t) => t.id === tableId);
    const existingTickets = live.cafeBarTickets ?? [];
    const code = nextSeqId('HUY', existingTickets.map((t) => t.code), 101);
    const nowIso = new Date().toISOString();
    const ticket: CafeBarTicket = {
      id: uid('bar'),
      code,
      tableId,
      tableName: table?.name || 'Mang đi',
      orderType: live.cafeOrders[tableId]?.orderType ?? 'dine_in',
      note: 'Khách báo huỷ / giảm món đã gửi pha chế',
      items: [{ ...cancelledItem, action: 'cancel', done: false }],
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setState((prev) => {
      const nextTickets = [ticket, ...(prev.cafeBarTickets ?? [])].slice(0, 120);
      const next = { ...prev, cafeBarTickets: nextTickets };
      stateRef.current = next;
      return next;
    });
  };

  const updateCafeBarTicketStatus = (ticketId: string, status: CafeBarTicketStatus) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const nextTickets = (prev.cafeBarTickets ?? []).map((t) =>
        t.id === ticketId
          ? {
              ...t,
              status,
              updatedAt: nowIso,
              items: status === 'done' ? t.items.map((it) => ({ ...it, done: true })) : t.items,
            }
          : t
      );
      const next = { ...prev, cafeBarTickets: nextTickets };
      stateRef.current = next;
      return next;
    });
  };

  const toggleCafeBarTicketItem = (ticketId: string, itemIndex: number) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const nextTickets = (prev.cafeBarTickets ?? []).map((t) => {
        if (t.id !== ticketId) return t;
        const nextItems = t.items.map((it, idx) =>
          idx === itemIndex ? { ...it, done: !it.done } : it
        );
        const allDone = nextItems.every((it) => it.done);
        const anyDone = nextItems.some((it) => it.done);
        const nextStatus: CafeBarTicketStatus = allDone
          ? 'done'
          : anyDone
            ? 'preparing'
            : 'pending';
        return { ...t, items: nextItems, status: nextStatus, updatedAt: nowIso };
      });
      const next = { ...prev, cafeBarTickets: nextTickets };
      stateRef.current = next;
      return next;
    });
  };

  const clearDoneCafeBarTickets = () => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    setState((prev) => {
      const next = {
        ...prev,
        cafeBarTickets: (prev.cafeBarTickets ?? []).filter((t) => t.status !== 'done'),
      };
      stateRef.current = next;
      return next;
    });
  };

  const clearCafeTableOrder = (tableId: string) => {
    if (!staffHasPermission(stateRef.current, 'pos')) return;
    setState((prev) => {
      const nextOrders = { ...prev.cafeOrders };
      delete nextOrders[tableId];
      const next = { ...prev, cafeOrders: nextOrders };
      stateRef.current = next;
      return next;
    });
  };

  const moveOrMergeCafeTable = (fromTableId: string, toTableId: string): boolean => {
    if (!staffHasPermission(stateRef.current, 'pos')) return false;
    if (!fromTableId || !toTableId || fromTableId === toTableId) return false;
    const live = stateRef.current;
    const source = live.cafeOrders[fromTableId];
    if (!source || source.lines.length === 0) return false;

    setState((prev) => {
      const src = prev.cafeOrders[fromTableId];
      if (!src || src.lines.length === 0) return prev;
      const dst = prev.cafeOrders[toTableId];
      const nextOrders = { ...prev.cafeOrders };
      delete nextOrders[fromTableId];
      if (dst && dst.lines.length > 0) {
        nextOrders[toTableId] = {
          ...dst,
          lines: mergeCafeTableLines(dst.lines, src.lines),
          discount: dst.discount + src.discount,
          guestCount: (dst.guestCount ?? 1) + (src.guestCount ?? 1),
          note: [dst.note, src.note].filter(Boolean).join(' · '),
        };
      } else {
        nextOrders[toTableId] = { ...src, tableId: toTableId };
      }
      const next = { ...prev, cafeOrders: nextOrders };
      stateRef.current = next;
      return next;
    });
    return true;
  };

  const splitCafeOrderToTable = (
    fromTableId: string,
    toTableId: string,
    splitQuantities: Record<string, number>
  ): boolean => {
    if (!staffHasPermission(stateRef.current, 'pos')) return false;
    if (!fromTableId || !toTableId || fromTableId === toTableId) return false;
    const live = stateRef.current;
    const source = live.cafeOrders[fromTableId];
    if (!source || source.lines.length === 0) return false;
    const { remaining, moved } = splitCafeOrderLines(source.lines, splitQuantities);
    if (moved.length === 0) return false;

    setState((prev) => {
      const src = prev.cafeOrders[fromTableId];
      if (!src) return prev;
      const split = splitCafeOrderLines(src.lines, splitQuantities);
      if (split.moved.length === 0) return prev;

      const nextOrders = { ...prev.cafeOrders };
      if (split.remaining.length === 0) {
        delete nextOrders[fromTableId];
      } else {
        nextOrders[fromTableId] = { ...src, lines: split.remaining };
      }

      const dst = prev.cafeOrders[toTableId];
      if (dst && dst.lines.length > 0) {
        nextOrders[toTableId] = {
          ...dst,
          lines: mergeCafeTableLines(dst.lines, split.moved),
        };
      } else {
        nextOrders[toTableId] = {
          tableId: toTableId,
          lines: split.moved,
          discount: 0,
          customerId: '',
          note: `Tách từ ${prev.cafeTables.find((t) => t.id === fromTableId)?.name || 'bàn cũ'}`,
          openedAt: new Date().toISOString(),
          orderType: 'dine_in',
          guestCount: 1,
          serviceChargePct: src.serviceChargePct ?? 0,
          shippingFee: 0,
        };
      }
      const next = { ...prev, cafeOrders: nextOrders };
      stateRef.current = next;
      return next;
    });
    return true;
  };

  const buildCafeInvoiceNote = (
    tableLabel: string,
    order: CafeTableOrder,
    extraNote: string,
    isSplit = false
  ): string => {
    const typeLabel = getCafeOrderTypeLabel(order.orderType);
    const parts: string[] = [];
    const prefix = isSplit ? `Quán cà phê · Tách đơn (${tableLabel})` : `Quán cà phê (${tableLabel})`;
    parts.push(prefix);
    if (order.orderType === 'delivery') {
      parts.push(`Giao hàng: ${getCafeDeliveryChannelLabel(order.deliveryChannel)}`);
      if (order.deliveryPhone?.trim()) parts.push(`SĐT: ${order.deliveryPhone.trim()}`);
      if (order.deliveryAddress?.trim()) parts.push(`Đ/C: ${order.deliveryAddress.trim()}`);
    } else if (order.orderType === 'takeaway') {
      parts.push(typeLabel);
    }
    const cleanExtra = extraNote.trim();
    if (cleanExtra) parts.push(cleanExtra);
    return parts.join(' · ');
  };

  const createCafeInvoiceRecord = (params: {
    live: PersistedState;
    tableLabel: string;
    order: CafeTableOrder;
    lines: CafeOrderLine[];
    paymentMethod: PaymentMethod;
    customerId: string | null;
    amountPaid: number;
    discount: number;
    serviceChargePct: number;
    shippingFee: number;
    note: string;
    isSplit?: boolean;
  }): { invoice: Invoice; customer: Customer | null; createdAt: string } => {
    const totals = computeCafeFullTotals(
      params.lines,
      params.discount,
      params.serviceChargePct,
      params.shippingFee
    );
    const invoiceItems = formatCafeInvoiceItems(params.lines, {
      serviceCharge: totals.serviceCharge,
      shippingFee: totals.shippingFee,
    });
    const customer = params.customerId
      ? params.live.customers.find((c) => c.id === params.customerId) ?? null
      : null;

    const invoiceId = nextSeqId(
      'HD',
      params.live.invoices.map((i) => i.id),
      1001
    );
    const createdAt = new Date().toISOString();
    const currentOperator =
      params.live.staffMembers.find((s) => s.id === params.live.activeStaffId && s.active) ??
      params.live.staffMembers.find((s) => s.active) ??
      params.live.staffMembers[0];

    const invoiceNote = buildCafeInvoiceNote(params.tableLabel, params.order, params.note, params.isSplit);

    const invoice: Invoice = {
      id: invoiceId,
      createdAt,
      items: invoiceItems,
      subtotal: totals.subtotal + totals.serviceCharge + totals.shippingFee,
      discount: totals.safeDiscount,
      totalAmount: totals.totalAmount,
      totalCost: totals.totalCost,
      paymentMethod: params.paymentMethod,
      customerId: customer ? customer.id : null,
      customerName: customer ? customer.name : 'Khách lẻ',
      amountPaid:
        params.paymentMethod === 'credit'
          ? 0
          : Math.max(0, Math.round(finiteNum(params.amountPaid, totals.totalAmount))),
      note: invoiceNote,
      status: 'completed',
      cashierId: currentOperator?.id,
      cashierName: currentOperator?.name,
      shiftId: params.live.activeShift?.id,
    };

    return { invoice, customer, createdAt };
  };

  const completeCafeCheckout = (params: {
    tableId: string;
    paymentMethod: PaymentMethod;
    customerId: string | null;
    amountPaid: number;
    discount: number;
    serviceChargePct?: number;
    shippingFee?: number;
    note: string;
  }): Invoice | null => {
    if (!staffHasPermission(stateRef.current, 'pos')) return null;
    const live = stateRef.current;
    const order = live.cafeOrders[params.tableId];
    if (!order || order.lines.length === 0) return null;

    const table = live.cafeTables.find((t) => t.id === params.tableId);
    const { invoice, customer, createdAt } = createCafeInvoiceRecord({
      live,
      tableLabel: table?.name || 'Mang đi',
      order,
      lines: order.lines,
      paymentMethod: params.paymentMethod,
      customerId: params.customerId,
      amountPaid: params.amountPaid,
      discount: params.discount,
      serviceChargePct: params.serviceChargePct ?? order.serviceChargePct ?? 0,
      shippingFee: params.shippingFee ?? order.shippingFee ?? 0,
      note: params.note,
    });

    setState((prev) => {
      const nextOrders = { ...prev.cafeOrders };
      delete nextOrders[params.tableId];

      let updatedCustomers = prev.customers;
      let updatedDebtTx = prev.debtTransactions;

      if (params.paymentMethod === 'credit' && customer) {
        updatedCustomers = prev.customers.map((c) =>
          c.id === customer.id
            ? { ...c, balance: c.balance + invoice.totalAmount, updatedAt: createdAt }
            : c
        );
        const tx: DebtTransaction = {
          id: uid('dt'),
          customerId: customer.id,
          type: 'charge',
          amount: invoice.totalAmount,
          invoiceId: invoice.id,
          note: invoice.note,
          createdAt,
        };
        updatedDebtTx = [tx, ...prev.debtTransactions];
      }

      const next: PersistedState = {
        ...prev,
        invoices: [invoice, ...prev.invoices],
        customers: updatedCustomers,
        debtTransactions: updatedDebtTx,
        cafeOrders: nextOrders,
      };
      stateRef.current = next;
      return next;
    });

    return invoice;
  };

  const splitCafeCheckout = (params: {
    tableId: string;
    splitQuantities: Record<string, number>;
    paymentMethod: PaymentMethod;
    customerId: string | null;
    amountPaid: number;
    discount: number;
    note: string;
  }): Invoice | null => {
    if (!staffHasPermission(stateRef.current, 'pos')) return null;
    const live = stateRef.current;
    const order = live.cafeOrders[params.tableId];
    if (!order || order.lines.length === 0) return null;

    const { remaining, moved } = splitCafeOrderLines(order.lines, params.splitQuantities);
    if (moved.length === 0) return null;

    const table = live.cafeTables.find((t) => t.id === params.tableId);
    const { invoice, customer, createdAt } = createCafeInvoiceRecord({
      live,
      tableLabel: table?.name || 'Mang đi',
      order,
      lines: moved,
      paymentMethod: params.paymentMethod,
      customerId: params.customerId,
      amountPaid: params.amountPaid,
      discount: params.discount,
      serviceChargePct: order.serviceChargePct ?? 0,
      shippingFee: 0,
      note: params.note,
      isSplit: remaining.length > 0,
    });

    setState((prev) => {
      const nextOrders = { ...prev.cafeOrders };
      if (remaining.length === 0) {
        delete nextOrders[params.tableId];
      } else {
        nextOrders[params.tableId] = { ...order, lines: remaining };
      }

      let updatedCustomers = prev.customers;
      let updatedDebtTx = prev.debtTransactions;

      if (params.paymentMethod === 'credit' && customer) {
        updatedCustomers = prev.customers.map((c) =>
          c.id === customer.id
            ? { ...c, balance: c.balance + invoice.totalAmount, updatedAt: createdAt }
            : c
        );
        const tx: DebtTransaction = {
          id: uid('dt'),
          customerId: customer.id,
          type: 'charge',
          amount: invoice.totalAmount,
          invoiceId: invoice.id,
          note: invoice.note,
          createdAt,
        };
        updatedDebtTx = [tx, ...prev.debtTransactions];
      }

      const next: PersistedState = {
        ...prev,
        invoices: [invoice, ...prev.invoices],
        customers: updatedCustomers,
        debtTransactions: updatedDebtTx,
        cafeOrders: nextOrders,
      };
      stateRef.current = next;
      return next;
    });

    return invoice;
  };

  const exportBackupJson = (): string => {
    if (!staffHasPermission(stateRef.current, 'reports')) return '';
    return JSON.stringify(stateRef.current, null, 2);
  };

  const importBackupJson = (jsonText: string): boolean => {
    if (!staffHasPermission(stateRef.current, 'reports')) return false;
    try {
      const parsed = JSON.parse(jsonText) as Partial<PersistedState>;
      const sanitized = buildSanitizedState(parsed, false);
      if (!sanitized) return false;
      stateRef.current = sanitized;
      cartRef.current = [];
      flushPersistState(sanitized);
      setState(sanitized);
      setCart([]);
      return true;
    } catch {
      return false;
    }
  };

  const resetDemoData = () => {
    if (!staffHasPermission(stateRef.current, 'reports')) return;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const fresh = createDemoState();
    saveRevisionRef.current += 1;
    const serialized = attachLocalSaveTimestamp(fresh, saveRevisionRef.current);
    try {
      for (const k of LEGACY_KEYS) {
        localStorage.removeItem(k);
      }
      localStorage.setItem(STORAGE_KEY, serialized);
      lastPersistedStateRef.current = fresh;
      setStorageWarning('');
    } catch {
      // Ignore storage errors
    }
    void persistToLocalWindowsStorage(serialized);
    stateRef.current = fresh;
    cartRef.current = [];
    setState(fresh);
    setCart([]);
  };

  const resetForFreshStart = () => {
    if (!staffHasPermission(stateRef.current, 'reports')) return;
    setState((prev) => {
      const next: PersistedState = {
        ...prev,
        invoices: [],
        debtTransactions: [],
        stockIns: [],
        stockAdjustments: [],
        cashbookEntries: [],
        shiftClosings: [],
        parkedOrders: [],
        cafeOrders: {},
        activeShift: null,
        customers: prev.customers.map((c) => ({ ...c, balance: 0 })),
        settings: { ...prev.settings, openingCash: 0 },
      };
      stateRef.current = next;
      return next;
    });
    cartRef.current = [];
    setCart([]);
  };

  const resetBlankAll = () => {
    if (!staffHasPermission(stateRef.current, 'reports')) return;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const blank = createBlankState();
    saveRevisionRef.current += 1;
    const serialized = attachLocalSaveTimestamp(blank, saveRevisionRef.current);
    try {
      for (const k of LEGACY_KEYS) {
        localStorage.removeItem(k);
      }
      localStorage.setItem(STORAGE_KEY, serialized);
      lastPersistedStateRef.current = blank;
      setStorageWarning('');
    } catch {
      // Ignore storage errors
    }
    void persistToLocalWindowsStorage(serialized);
    stateRef.current = blank;
    cartRef.current = [];
    setState(blank);
    setCart([]);
  };

  return {
    products: state.products,
    invoices: state.invoices,
    customers: state.customers,
    debtTransactions: state.debtTransactions,
    stockIns: state.stockIns,
    stockAdjustments: state.stockAdjustments,
    cashbookEntries: state.cashbookEntries,
    shiftClosings: state.shiftClosings,
    parkedOrders: state.parkedOrders,
    staffMembers: state.staffMembers,
    activeStaffId: state.activeStaffId,
    activeShift: state.activeShift,
    currentStaff,
    hasPermission,
    settings: state.settings,
    eInvoiceConfig: state.eInvoiceConfig,
    cafeMenu: state.cafeMenu,
    cafeToppings: state.cafeToppings,
    cafeTables: state.cafeTables,
    cafeOrders: state.cafeOrders,
    cafeBarTickets: state.cafeBarTickets ?? [],
    cart,
    storageWarning,
    clearStorageWarning,
    localStorageMeta,
    linkWindowsBackupFolder,
    unlinkWindowsBackupFolder,
    openWindowsDataFolder,
    addToCart,
    addCustomCartItem,
    updateCartQuantity,
    toggleCartItemUnitMode,
    removeFromCart,
    clearCart,
    parkCurrentOrder,
    resumeParkedOrder,
    deleteParkedOrder,
    completeSale,
    issueEInvoice,
    voidInvoice,
    addProduct,
    updateProduct,
    restockProduct,
    adjustProductStock,
    deleteProduct,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    addManualDebtCharge,
    recordDebtPayment,
    addCashbookEntry,
    deleteCashbookEntry,
    closeShift,
    checkInShift,
    switchOperator,
    addStaffMember,
    updateStaffMember,
    deleteStaffMember,
    updateSettings,
    updateOpeningCash,
    updateEInvoiceConfig,
    addCafeMenuItem,
    updateCafeMenuItem,
    deleteCafeMenuItem,
    addCafeTopping,
    updateCafeTopping,
    deleteCafeTopping,
    addCafeTable,
    updateCafeTable,
    setCafeTableReservation,
    removeCafeTable,
    upsertCafeTableOrder,
    sendCafeOrderToBar,
    recordCafeBarCancelTicket,
    updateCafeBarTicketStatus,
    toggleCafeBarTicketItem,
    clearDoneCafeBarTickets,
    clearCafeTableOrder,
    moveOrMergeCafeTable,
    splitCafeOrderToTable,
    completeCafeCheckout,
    splitCafeCheckout,
    exportBackupJson,
    importBackupJson,
    resetDemoData,
    resetForFreshStart,
    resetBlankAll,
  };
}
