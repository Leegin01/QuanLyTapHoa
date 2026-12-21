import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Camera,
  CheckCircle2,
  Clock,
  FileCheck2,
  Minus,
  PauseCircle,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  UserPlus,
  Volume2,
  X,
} from 'lucide-react';
import { resolveCartLinePricing } from '../hooks/useStoreState';
import {
  BankPaymentEvent,
  CartItem,
  Customer,
  EInvoiceConfig,
  Invoice,
  ParkedOrder,
  PayOSDynamicQrResult,
  PaymentMethod,
  Product,
  StoreSettings,
  mergeProductCategories,
} from '../types/store';
import { findMatchingBankPayment } from '../utils/bankPaymentMatch';
import { formatVND, getExpiryStatus, getStockStatus } from '../utils/format';
import { findProductMatchByScannedCode, normalizeScannedCode } from '../utils/barcode';
import { createScannerBurstTracker } from '../utils/scannerBurst';
import { buildQrForBankAccount, getPrimaryBankAccount, getQrProviderMeta, getStoreBankAccounts } from '../utils/vietqr';
import { QrCodeSvg } from './QrCodeSvg';

interface PosViewProps {
  products: Product[];
  customers: Customer[];
  cart: CartItem[];
  parkedOrders: ParkedOrder[];
  settings: StoreSettings;
  eInvoiceConfig: EInvoiceConfig;
  onAddToCart: (productId: string, unitMode?: 'unit' | 'pack') => void;
  onAddCustomItem: (params: {
    name: string;
    unit: string;
    price: number;
    cost?: number;
    quantity?: number;
  }) => void;
  onUpdateCartQuantity: (
    productId: string,
    quantity: number,
    unitMode?: 'unit' | 'pack'
  ) => void;
  onToggleCartUnitMode: (productId: string, currentMode: 'unit' | 'pack') => void;
  onRemoveFromCart: (productId: string, unitMode?: 'unit' | 'pack') => void;
  onClearCart: () => void;
  onParkOrder: (params: { customerId: string; discount: number; note: string }) => void;
  onResumeParkedOrder: (parkedId: string) => (ParkedOrder & { stockAdjusted?: boolean }) | null;
  onDeleteParkedOrder: (parkedId: string) => void;
  onAddCustomer: (data: { name: string; phone: string; address: string }) => Customer;
  onCompleteSale: (params: {
    paymentMethod: PaymentMethod;
    customerId: string | null;
    amountPaid: number;
    discount: number;
    note: string;
    buyerCompany?: string;
    buyerTaxCode?: string;
    buyerAddress?: string;
    buyerEmail?: string;
  }) => Invoice | null;
  onReceiptCreated: (
    invoice: Invoice,
    opts?: { skipSpeaker?: boolean; forcePrint?: boolean }
  ) => void;
  onOpenCameraScanner: () => void;
  onOpenHardwareModal: () => void;
  onPrintTransferQr: (params: { amount: number; reference: string; accountId?: string }) => void;
  onOpenBankSettings?: () => void;
  onToggleAutoEInvoice?: (enabled: boolean) => void;
  onOpenEInvoiceSettings?: () => void;
  onOpenInventory?: () => void;
  speakerEnabled?: boolean;
  systemSpeakerAutoMuted?: boolean;
  onToggleSpeaker?: (enabled: boolean) => void;
  autoCheckoutAndPrintOnBankPayment?: boolean;
  onToggleAutoCheckoutAndPrint?: (enabled: boolean) => void;
  consumedBankEventIds?: string[];
  onConsumeBankEvent?: (eventId: string) => void;
  hasAnnouncedBankEvent?: (eventId: string) => boolean;
  onAnnounceTransferAmount?: (params: { amount: number; reference: string }) => void;
  recentBankPayments?: BankPaymentEvent[];
  modalOpen?: boolean;
  hideCameraScanner?: boolean;
  hidAutoBurstFlush?: boolean;
  onNotifyPhysicalScanner?: (code: string) => void;
  payosConfigured?: boolean;
  usePayosDynamicQr?: boolean;
  onCreatePayOSQr?: (opts: {
    amount: number;
    reference?: string;
    description?: string;
    items?: Array<{ name: string; quantity: number; price: number }>;
  }) => Promise<{ ok: true; data: PayOSDynamicQrResult } | { ok: false; message: string }>;
  onCheckPayOSStatus?: (orderCode: number) => Promise<{
    ok: boolean;
    status?: string;
    paid?: boolean;
  }>;
  onOpenPayOSSetup?: () => void;
}

export function PosView({
  products,
  customers,
  cart,
  parkedOrders,
  settings,
  eInvoiceConfig,
  onAddToCart,
  onAddCustomItem,
  onUpdateCartQuantity,
  onToggleCartUnitMode,
  onRemoveFromCart,
  onClearCart,
  onParkOrder,
  onResumeParkedOrder,
  onDeleteParkedOrder,
  onAddCustomer,
  onCompleteSale,
  onReceiptCreated,
  onOpenCameraScanner,
  onOpenHardwareModal,
  onPrintTransferQr,
  onOpenBankSettings,
  onToggleAutoEInvoice,
  onOpenEInvoiceSettings,
  onOpenInventory,
  speakerEnabled = true,
  systemSpeakerAutoMuted = false,
  onToggleSpeaker,
  autoCheckoutAndPrintOnBankPayment = true,
  onToggleAutoCheckoutAndPrint,
  consumedBankEventIds = [],
  onConsumeBankEvent,
  hasAnnouncedBankEvent,
  onAnnounceTransferAmount,
  recentBankPayments = [],
  modalOpen = false,
  hideCameraScanner = false,
  hidAutoBurstFlush = true,
  onNotifyPhysicalScanner,
  payosConfigured = false,
  usePayosDynamicQr = true,
  onCreatePayOSQr,
  onCheckPayOSStatus,
  onOpenPayOSSetup,
}: PosViewProps) {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [category, setCategory] = useState<string>('all');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [customerId, setCustomerId] = useState<string>('');
  const [discountMode, setDiscountMode] = useState<'vnd' | 'percent'>('vnd');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [cashInput, setCashInput] = useState<string>('');
  const [note, setNote] = useState('');
  const [needVatDetails, setNeedVatDetails] = useState(false);
  const [buyerCompany, setBuyerCompany] = useState('');
  const [buyerTaxCode, setBuyerTaxCode] = useState('');
  const [buyerAddress, setBuyerAddress] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [scanNotice, setScanNotice] = useState('');

  // Quick add custom item modal
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUnit, setCustomUnit] = useState('Món');
  const [customPrice, setCustomPrice] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customError, setCustomError] = useState('');

  // Quick add customer modal inside POS
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [quickCustomerName, setQuickCustomerName] = useState('');
  const [quickCustomerPhone, setQuickCustomerPhone] = useState('');
  const [quickCustomerAddress, setQuickCustomerAddress] = useState('');
  const [quickCustError, setQuickCustError] = useState('');

  // Stable pre-checkout QR reference (refreshed after each sale)
  const [draftRef, setDraftRef] = useState(() => `TT-${Math.floor(1000 + Math.random() * 9000)}`);
  const [qrSessionStartIso, setQrSessionStartIso] = useState<string>(() => new Date().toISOString());
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [payosQr, setPayosQr] = useState<PayOSDynamicQrResult | null>(null);
  const [payosLoading, setPayosLoading] = useState(false);
  const [payosError, setPayosError] = useState('');
  const [preferStaticQr, setPreferStaticQr] = useState(false);
  const [payosRefreshSeq, setPayosRefreshSeq] = useState(0);
  const [checkingPayos, setCheckingPayos] = useState(false);
  const availableCategories = useMemo(() => mergeProductCategories(products), [products]);
  const storeBankAccounts = useMemo(() => getStoreBankAccounts(settings), [settings]);
  const activeTransferAccount = useMemo(
    () => getPrimaryBankAccount(settings, selectedBankId || undefined),
    [settings, selectedBankId]
  );
  const activeQrMeta = useMemo(
    () => getQrProviderMeta(activeTransferAccount?.qrType),
    [activeTransferAccount?.qrType]
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const searchBurstTrackerRef = useRef(
    createScannerBurstTracker({
      resetGapMs: 120,
      minFastTransitionsForAutoFlush: 3,
      minLengthForAutoFlush: 4,
      minLengthForTerminator: 3,
    })
  );
  const searchBurstTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
      }
      if (searchBurstTimerRef.current !== null) {
        window.clearTimeout(searchBurstTimerRef.current);
      }
    };
  }, []);

  const showScanNotice = (msg: string, ms = 2000) => {
    setScanNotice(msg);
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
    }
    scanTimerRef.current = window.setTimeout(() => {
      setScanNotice('');
      scanTimerRef.current = null;
    }, ms);
  };

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (onlyInStock && p.stock <= 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        Boolean(p.packSku && p.packSku.toLowerCase().includes(q))
      );
    });
  }, [products, deferredSearch, category, onlyInStock]);

  const cartLines = useMemo(() => {
    return cart
      .map((item) => {
        const product = item.isCustom ? undefined : productById.get(item.productId);
        if (!item.isCustom && !product) return null;
        const pricing = resolveCartLinePricing(item, product);
        return {
          item,
          product,
          pricing,
          displayName: item.isCustom ? item.customName || 'Món bán nhanh' : product!.name,
          lineTotal: pricing.unitPrice * item.quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [cart, productById]);

  const subtotal = useMemo(
    () => cartLines.reduce((sum, line) => sum + line.lineTotal, 0),
    [cartLines]
  );

  const normalizedPercentStr = discountInput
    .replace(/,/g, '.')
    .replace(/[^0-9.]/g, '')
    .replace(/(\..*)\./g, '$1');
  const rawDiscountNum =
    discountMode === 'percent'
      ? Math.max(0, Number.parseFloat(normalizedPercentStr) || 0)
      : Math.max(0, Number(discountInput.replace(/[^\d]/g, '')) || 0);
  const parsedDiscount =
    discountMode === 'percent'
      ? Math.min(subtotal, Math.round((subtotal * Math.min(100, rawDiscountNum)) / 100))
      : Math.min(subtotal, rawDiscountNum);

  const totalAmount = Math.max(0, subtotal - parsedDiscount);

  const unconsumedBankPayments = useMemo(() => {
    if (consumedBankEventIds.length === 0) return recentBankPayments;
    const consumedSet = new Set(consumedBankEventIds);
    return recentBankPayments.filter((ev) => !consumedSet.has(ev.id));
  }, [recentBankPayments, consumedBankEventIds]);

  const matchedBankPayment = useMemo(() => {
    if (paymentMethod !== 'transfer' || totalAmount <= 0 || unconsumedBankPayments.length === 0) {
      return null;
    }
    if (payosQr) {
      const byOrderCode = findMatchingBankPayment(unconsumedBankPayments, {
        amount: totalAmount,
        reference: String(payosQr.orderCode),
        sinceIso: qrSessionStartIso,
      });
      if (byOrderCode) return byOrderCode;
    }
    return findMatchingBankPayment(unconsumedBankPayments, {
      amount: totalAmount,
      reference: draftRef,
      sinceIso: qrSessionStartIso,
    });
  }, [
    paymentMethod,
    totalAmount,
    unconsumedBankPayments,
    draftRef,
    qrSessionStartIso,
    payosQr,
  ]);

  const cartLinesRef = useRef(cartLines);
  cartLinesRef.current = cartLines;
  const onCreatePayOSQrRef = useRef(onCreatePayOSQr);
  onCreatePayOSQrRef.current = onCreatePayOSQr;
  const onCheckPayOSStatusRef = useRef(onCheckPayOSStatus);
  onCheckPayOSStatusRef.current = onCheckPayOSStatus;

  const payosModeEnabled = Boolean(payosConfigured && usePayosDynamicQr && !preferStaticQr);

  useEffect(() => {
    if (
      paymentMethod !== 'transfer' ||
      !payosModeEnabled ||
      totalAmount < 1000 ||
      !onCreatePayOSQrRef.current
    ) {
      setPayosQr(null);
      setPayosLoading(false);
      setPayosError('');
      return;
    }

    let cancelled = false;
    setPayosLoading(true);
    setPayosError('');
    setPayosQr(null);

    const timer = window.setTimeout(() => {
      const creator = onCreatePayOSQrRef.current;
      if (!creator) return;
      const items = cartLinesRef.current.slice(0, 15).map((line) => ({
        name: line.displayName,
        quantity: line.item.quantity,
        price: Math.round(line.pricing.unitPrice),
      }));
      void creator({
        amount: totalAmount,
        reference: draftRef,
        description: draftRef,
        items,
      }).then((res) => {
        if (cancelled) return;
        setPayosLoading(false);
        if (res.ok) {
          setPayosQr(res.data);
          setPayosError('');
        } else {
          setPayosQr(null);
          setPayosError(res.message);
        }
      });
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [paymentMethod, payosModeEnabled, totalAmount, draftRef, payosRefreshSeq]);

  useEffect(() => {
    if (
      paymentMethod !== 'transfer' ||
      !payosQr ||
      matchedBankPayment ||
      !onCheckPayOSStatusRef.current
    ) {
      return;
    }

    const orderCode = payosQr.orderCode;
    const interval = window.setInterval(() => {
      void onCheckPayOSStatusRef.current?.(orderCode);
    }, 2500);

    return () => {
      window.clearInterval(interval);
    };
  }, [paymentMethod, payosQr, matchedBankPayment]);

  const parsedCash = Number(cashInput.replace(/[^\d]/g, '')) || 0;
  const effectiveCashPaid = cashInput === '' ? totalAmount : parsedCash;
  const changeAmount =
    paymentMethod === 'cash' ? Math.max(0, effectiveCashPaid - totalAmount) : 0;

  const handleCheckoutRef = useRef<
    (opts?: { forcePrint?: boolean; bankEvent?: BankPaymentEvent }) => void
  >(() => {});
  const autoCheckedOutEventIdsRef = useRef<Set<string>>(new Set());

  const handleCheckout = (checkoutOpts?: {
    forcePrint?: boolean;
    bankEvent?: BankPaymentEvent;
  }) => {
    setErrorMsg('');
    if (cartLines.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất một sản phẩm vào đơn hàng.');
      return;
    }

    // Verify total base units per product do not exceed live stock
    const baseQtyByProduct = new Map<string, number>();
    for (const line of cartLines) {
      if (line.item.isCustom || !line.product) continue;
      const used = (baseQtyByProduct.get(line.product.id) ?? 0) + line.item.quantity * line.pricing.baseUnitsPerItem;
      if (used > line.product.stock) {
        setErrorMsg(
          `Sản phẩm "${line.product.name}" chỉ còn ${line.product.stock} ${line.product.unit} trong kho. Vui lòng giảm số lượng.`
        );
        return;
      }
      baseQtyByProduct.set(line.product.id, used);
    }

    if (paymentMethod === 'credit' && !customerId) {
      setErrorMsg('Vui lòng chọn khách hàng khi thanh toán bằng hình thức Ghi nợ.');
      return;
    }
    if (paymentMethod === 'cash' && cashInput !== '' && parsedCash < totalAmount) {
      setErrorMsg('Số tiền khách đưa đang nhỏ hơn tổng hoá đơn.');
      return;
    }
    if (needVatDetails && buyerTaxCode.trim() && !/^\d{10}(-\d{3})?$/.test(buyerTaxCode.trim())) {
      setErrorMsg(
        'Mã số thuế khách hàng phải gồm 10 hoặc 13 chữ số (VD: 0312345678 hoặc 0312345678-001).'
      );
      return;
    }
    if (
      needVatDetails &&
      buyerEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail.trim())
    ) {
      setErrorMsg('Địa chỉ Email nhận HĐĐT chưa đúng định dạng.');
      return;
    }

    const invoice = onCompleteSale({
      paymentMethod,
      customerId: customerId || null,
      amountPaid:
        paymentMethod === 'cash'
          ? effectiveCashPaid
          : paymentMethod === 'transfer'
            ? totalAmount
            : 0,
      discount: parsedDiscount,
      note,
      buyerCompany: needVatDetails ? buyerCompany : undefined,
      buyerTaxCode: needVatDetails ? buyerTaxCode : undefined,
      buyerAddress: needVatDetails ? buyerAddress : undefined,
      buyerEmail: needVatDetails ? buyerEmail : undefined,
    });

    if (invoice) {
      const bankEventUsed = checkoutOpts?.bankEvent ?? matchedBankPayment;
      const alreadyAnnouncedViaQrWebhook = Boolean(
        bankEventUsed &&
          (hasAnnouncedBankEvent ? hasAnnouncedBankEvent(bankEventUsed.id) : speakerEnabled)
      );
      if (bankEventUsed) {
        onConsumeBankEvent?.(bankEventUsed.id);
      }
      setCashInput('');
      setDiscountInput('');
      setDiscountMode('vnd');
      setNote('');
      setCustomerId('');
      setBuyerCompany('');
      setBuyerTaxCode('');
      setBuyerAddress('');
      setBuyerEmail('');
      setNeedVatDetails(false);
      setPaymentMethod('cash');
      setPayosQr(null);
      setPayosError('');
      setPreferStaticQr(false);
      setDraftRef(`TT-${Math.floor(1000 + Math.random() * 9000)}`);
      setQrSessionStartIso(new Date().toISOString());
      onReceiptCreated(invoice, {
        skipSpeaker: alreadyAnnouncedViaQrWebhook,
        forcePrint: Boolean(checkoutOpts?.forcePrint),
      });
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  };

  handleCheckoutRef.current = handleCheckout;

  useEffect(() => {
    if (
      !autoCheckoutAndPrintOnBankPayment ||
      paymentMethod !== 'transfer' ||
      !matchedBankPayment ||
      cartLinesRef.current.length === 0
    ) {
      return;
    }
    if (autoCheckedOutEventIdsRef.current.has(matchedBankPayment.id)) {
      return;
    }
    autoCheckedOutEventIdsRef.current.add(matchedBankPayment.id);
    handleCheckoutRef.current({
      forcePrint: true,
      bankEvent: matchedBankPayment,
    });
  }, [autoCheckoutAndPrintOnBankPayment, paymentMethod, matchedBankPayment]);

  const handleParkOrderRef = useRef<() => void>(() => {});
  const anyModalOpenRef = useRef(false);
  anyModalOpenRef.current = modalOpen || customModalOpen || quickCustomerOpen;

  // POS keyboard shortcuts: F2 (Focus search), F8 (Park order), F9 (Complete sale)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || anyModalOpenRef.current) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleParkOrderRef.current();
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleCheckoutRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const commitScannedSearchCode = (rawCode: string, allowSingleFilteredMatch: boolean): boolean => {
    const q = normalizeScannedCode(rawCode);
    if (!q) return false;

    const matched = findProductMatchByScannedCode(products, q);
    const targetMatch =
      matched ??
      (allowSingleFilteredMatch && filteredProducts.length === 1
        ? { product: filteredProducts[0], unitMode: 'unit' as const }
        : null);
    if (!targetMatch) {
      return false;
    }

    const { product: target, unitMode } = targetMatch;
    const packSize =
      target.packUnit && target.packSize && target.packSize > 1 ? target.packSize : 1;
    const requiredBase = unitMode === 'pack' ? packSize : 1;
    const usedBaseInCart = cart
      .filter((c) => c.productId === target.id)
      .reduce(
        (s, c) => s + c.quantity * ((c.unitMode ?? 'unit') === 'pack' ? packSize : 1),
        0
      );
    const remainingStock = Math.max(0, target.stock - usedBaseInCart);
    if (target.stock <= 0 || remainingStock < requiredBase) {
      showScanNotice(
        target.stock <= 0
          ? `${target.name} đã hết hàng.`
          : `${target.name} chỉ còn ${remainingStock} ${target.unit} khả dụng (không đủ 1 ${
              unitMode === 'pack' ? target.packUnit : target.unit
            }).`,
        2600
      );
      return true;
    }

    onAddToCart(target.id, unitMode);
    setSearch('');
    const unitLabel = unitMode === 'pack' && target.packUnit ? target.packUnit : target.unit;
    const addedPrice =
      unitMode === 'pack'
        ? target.packPrice && target.packPrice > 0
          ? target.packPrice
          : target.sellPrice * packSize
        : target.sellPrice;
    showScanNotice(
      `Đã quét 1 ${unitLabel}: ${target.name} (+${formatVND(addedPrice)})`,
      2200
    );
    return true;
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const clearBurstTimer = () => {
      if (searchBurstTimerRef.current !== null) {
        window.clearTimeout(searchBurstTimerRef.current);
        searchBurstTimerRef.current = null;
      }
    };

    const action = searchBurstTrackerRef.current.handleKey({
      key: e.key,
      timestampMs: Date.now(),
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
    });

    if (action.type === 'commit') {
      clearBurstTimer();
      const clean = normalizeScannedCode(action.code);
      if (action.wasFastBurst && clean) {
        e.preventDefault();
        onNotifyPhysicalScanner?.(clean);
        if (!commitScannedSearchCode(clean, false)) {
          setSearch('');
          showScanNotice(`Không tìm thấy sản phẩm có mã: ${clean}`, 2600);
        }
        return;
      }
    } else if (action.type === 'reset') {
      clearBurstTimer();
    } else if (
      action.type === 'buffering' &&
      action.scheduleAutoFlush &&
      hidAutoBurstFlush
    ) {
      clearBurstTimer();
      searchBurstTimerRef.current = window.setTimeout(() => {
        const flushed = searchBurstTrackerRef.current.flushOnIdle();
        if (flushed.type === 'commit') {
          const clean = normalizeScannedCode(flushed.code);
          if (clean.length >= 4) {
            onNotifyPhysicalScanner?.(clean);
            if (!commitScannedSearchCode(clean, false)) {
              setSearch('');
              showScanNotice(`Không tìm thấy sản phẩm có mã: ${clean}`, 2600);
            }
          }
        }
      }, 115);
    }

    if (e.key !== 'Enter' && e.key !== 'Tab') return;
    const q = search.trim();
    if (!q) return;
    if (commitScannedSearchCode(q, e.key === 'Enter')) {
      e.preventDefault();
    }
  };

  const handleParkOrder = () => {
    if (cartLines.length === 0) return;
    onParkOrder({
      customerId,
      discount: parsedDiscount,
      note,
    });
    setCustomerId('');
    setDiscountInput('');
    setDiscountMode('vnd');
    setCashInput('');
    setNote('');
    setErrorMsg('');
  };
  handleParkOrderRef.current = handleParkOrder;

  const handleResumeOrder = (parkedId: string) => {
    const resumed = onResumeParkedOrder(parkedId);
    if (!resumed) return;
    setCustomerId(resumed.customerId);
    setDiscountMode('vnd');
    setDiscountInput(resumed.discount > 0 ? String(resumed.discount) : '');
    setNote(resumed.note);
    setErrorMsg('');
    if (resumed.stockAdjusted) {
      showScanNotice(
        'Một số mặt hàng trong đơn chờ đã tự động điều chỉnh theo tồn kho hiện tại.',
        3500
      );
    }
  };

  const handleCreateCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(customPrice.replace(/[^\d]/g, ''));
    const qty = Math.floor(Number(customQty) || 0);
    if (!customName.trim()) {
      setCustomError('Vui lòng nhập tên hàng hoặc dịch vụ.');
      return;
    }
    if (!Number.isFinite(qty) || qty < 1) {
      setCustomError('Số lượng phải lớn hơn hoặc bằng 1.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setCustomError('Đơn giá phải lớn hơn 0 đ.');
      return;
    }
    onAddCustomItem({
      name: customName,
      unit: customUnit,
      price,
      quantity: qty,
    });
    setCustomError('');
    setCustomName('');
    setCustomUnit('Món');
    setCustomPrice('');
    setCustomQty('1');
    setCustomModalOpen(false);
  };

  const handleCreateQuickCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustomerName.trim()) {
      setQuickCustError('Vui lòng nhập tên khách hàng.');
      return;
    }
    const created = onAddCustomer({
      name: quickCustomerName,
      phone: quickCustomerPhone,
      address: quickCustomerAddress,
    });
    setCustomerId(created.id);
    setQuickCustError('');
    setQuickCustomerName('');
    setQuickCustomerPhone('');
    setQuickCustomerAddress('');
    setQuickCustomerOpen(false);
  };

  const quickCashValues = [50000, 100000, 200000, 500000];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Catalog */}
      <div className="lg:col-span-8 space-y-4">
        {parkedOrders.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex items-center gap-2 overflow-x-auto">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 shrink-0 pr-1">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              Đơn đang giữ:
            </span>
            {parkedOrders.map((order) => (
              <div
                key={order.id}
                className="inline-flex items-center bg-slate-100 rounded-md overflow-hidden shrink-0"
              >
                <button
                  type="button"
                  onClick={() => handleResumeOrder(order.id)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 transition-colors whitespace-nowrap"
                >
                  {order.label} ({order.items.reduce((s, i) => s + i.quantity, 0)} món)
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteParkedOrder(order.id)}
                  className="px-1.5 py-1.5 text-slate-500 hover:text-red-600 hover:bg-slate-200 transition-colors"
                  aria-label="Xoá đơn chờ"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Quét mã vạch hoặc tìm tên hàng (F2 tìm nhanh · Enter thêm)..."
                className="w-full pl-9 pr-14 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    searchInputRef.current?.focus();
                  }}
                  className="p-1 text-slate-400 hover:text-slate-700 absolute right-8 top-1/2 -translate-y-1/2"
                  aria-label="Xoá tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
              <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setCustomError('');
                  setCustomModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Món ngoài danh mục
              </button>
              {!hideCameraScanner && (
                <button
                  type="button"
                  onClick={onOpenCameraScanner}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 transition-colors whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Quét Camera
                </button>
              )}
              <button
                type="button"
                onClick={onOpenHardwareModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Thiết bị quầy
              </button>
            </div>
          </div>
          {scanNotice && (
            <p className="text-xs font-medium text-teal-700">
              {scanNotice}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCategory('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  category === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                }`}
              >
                Tất cả ({products.length})
              </button>
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    category === cat
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={onlyInStock}
                onChange={(e) => setOnlyInStock(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Chỉ hiện còn hàng</span>
            </label>
          </div>
        </div>

        {products.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">Kho hàng hiện đang trống (0 sản phẩm)</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Bạn có thể thêm sản phẩm thật vào Kho hàng để quản lý tồn kho &amp; giá vốn, hoặc bấm
              &ldquo;Món ngoài danh mục&rdquo; để bán nhanh ngay.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
              {onOpenInventory && (
                <button
                  type="button"
                  onClick={onOpenInventory}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm sản phẩm ở Kho hàng
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCustomName('');
                  setCustomUnit('Cái');
                  setCustomPrice('');
                  setCustomQty('1');
                  setCustomError('');
                  setCustomModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 transition-colors"
              >
                Bán món ngoài danh mục
              </button>
            </div>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
            <p className="text-sm font-medium text-slate-900">Không tìm thấy sản phẩm phù hợp</p>
            <p className="text-xs text-slate-500 mt-1">
              Thử từ khoá khác, bỏ lọc còn hàng hoặc nhấn &ldquo;Món ngoài danh mục&rdquo;.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredProducts.map((product) => {
              const status = getStockStatus(product.stock, product.minStock);
              const expiry = getExpiryStatus(product.expiryDate);
              const hasPack =
                Boolean(product.packUnit) &&
                typeof product.packSize === 'number' &&
                product.packSize > 1;
              const packSize = hasPack ? product.packSize! : 1;
              const packPrice =
                hasPack && typeof product.packPrice === 'number' && product.packPrice > 0
                  ? product.packPrice
                  : product.sellPrice * packSize;

              const usedBaseInCart = cart
                .filter((c) => c.productId === product.id)
                .reduce(
                  (s, c) => s + c.quantity * ((c.unitMode ?? 'unit') === 'pack' ? packSize : 1),
                  0
                );
              const remainingStock = Math.max(0, product.stock - usedBaseInCart);
              const disabled = product.stock <= 0 || remainingStock < 1;
              const canAddPack = hasPack && remainingStock >= packSize;

              return (
                <div
                  key={product.id}
                  className={`bg-white border rounded-lg p-4 transition-colors flex flex-col justify-between gap-3 ${
                    product.stock <= 0
                      ? 'border-slate-200 opacity-60'
                      : usedBaseInCart > 0
                        ? 'border-teal-600 ring-1 ring-teal-600'
                        : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onAddToCart(product.id, 'unit')}
                    disabled={disabled}
                    className="text-left w-full flex-1 flex flex-col justify-between gap-2 disabled:cursor-not-allowed"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="truncate">{product.category}</span>
                        <span className="font-mono-tabular shrink-0">{product.sku}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 mt-1.5 leading-snug">
                        {product.name}
                      </h3>
                      {(expiry.tone === 'warning' || expiry.tone === 'danger') && (
                        <p
                          className={`text-xs mt-1 font-medium ${
                            expiry.tone === 'danger' ? 'text-red-600' : 'text-amber-600'
                          }`}
                        >
                          HSD: {expiry.label}
                        </p>
                      )}
                      {product.wholesaleMinQty && product.wholesalePrice && (
                        <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
                          Giá sỉ &ge;{product.wholesaleMinQty} {product.unit}:{' '}
                          {formatVND(product.wholesalePrice)}
                        </p>
                      )}
                    </div>

                    <div className="flex items-end justify-between gap-2 pt-2 border-t border-slate-100 w-full">
                      <div>
                        <p className="font-mono-tabular text-base font-semibold text-slate-900">
                          {formatVND(product.sellPrice)}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">Đơn vị: {product.unit}</p>
                      </div>
                      <div className="text-right">
                        <p
                          className={`text-xs font-medium ${
                            status.tone === 'danger'
                              ? 'text-red-600'
                              : status.tone === 'warning'
                                ? 'text-amber-600'
                                : 'text-emerald-700'
                          }`}
                        >
                          {status.label} · {product.stock}
                        </p>
                        {usedBaseInCart > 0 && (
                          <p className="text-xs font-medium text-teal-700 mt-0.5 font-mono-tabular">
                            Trong giỏ: {usedBaseInCart} {product.unit}
                          </p>
                        )}
                      </div>
                    </div>
                  </button>

                  {hasPack && (
                    <button
                      type="button"
                      disabled={!canAddPack}
                      onClick={() => onAddToCart(product.id, 'pack')}
                      className="w-full py-1.5 px-2.5 text-xs font-medium text-teal-800 bg-teal-50/70 border border-teal-200/80 rounded hover:bg-teal-100 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between transition-colors"
                    >
                      <span>
                        + 1 {product.packUnit} ({packSize} {product.unit})
                      </span>
                      <span className="font-mono-tabular font-semibold">
                        {formatVND(packPrice)}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Retail Invoice Panel */}
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4 lg:sticky lg:top-20">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">Đơn hàng bán lẻ</h2>
          </div>
          {cartLines.length > 0 && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleParkOrder}
                className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-800 transition-colors"
                title="Giữ đơn tạm thời (F8)"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Giữ đơn
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearCart();
                  setPayosQr(null);
                  setPayosError('');
                  setErrorMsg('');
                }}
                className="text-xs font-medium text-slate-500 hover:text-red-600 transition-colors"
              >
                Xoá giỏ
              </button>
            </div>
          )}
        </div>
        <p className="text-[11px] text-slate-500 font-mono-tabular -mt-2">
          Phím tắt: F2 tìm · F8 giữ đơn · F9 thanh toán · Ctrl+K nhanh
        </p>

        {cartLines.length === 0 ? (
          <div className="py-10 text-center border-b border-slate-200">
            <p className="text-sm font-medium text-slate-700">Chưa có sản phẩm nào</p>
            <p className="text-xs text-slate-500 mt-1">
              Nhấn vào sản phẩm bên trái, quét mã vạch (F2) hoặc thêm món ngoài danh mục.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto pr-1">
            {cartLines.map(({ item, product, pricing, displayName, lineTotal }) => {
              const mode = item.unitMode ?? 'unit';
              const hasPack =
                Boolean(product?.packUnit) &&
                typeof product?.packSize === 'number' &&
                product.packSize > 1;
              const nextMode: 'unit' | 'pack' = mode === 'unit' ? 'pack' : 'unit';
              const canSwitchMode = (() => {
                if (!hasPack || !product) return false;
                const nextMult = nextMode === 'pack' ? product.packSize! : 1;
                const otherUsed = cart
                  .filter(
                    (c) => c.productId === item.productId && (c.unitMode ?? 'unit') !== mode
                  )
                  .reduce(
                    (s, c) =>
                      s +
                      c.quantity *
                        ((c.unitMode ?? 'unit') === 'pack' ? product.packSize! : 1),
                    0
                  );
                return Math.floor((product.stock - otherUsed) / nextMult) >= 1;
              })();
              return (
                <div
                  key={`${item.productId}-${mode}`}
                  className="py-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900 truncate">{displayName}</p>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <p className="text-xs text-slate-500 font-mono-tabular">
                        {formatVND(pricing.unitPrice)} / {pricing.unitLabel}
                      </p>
                      {pricing.isWholesaleApplied && (
                        <span className="text-[11px] font-medium text-emerald-700">
                          · Giá sỉ
                        </span>
                      )}
                      {hasPack && product && (
                        <button
                          type="button"
                          disabled={!canSwitchMode}
                          onClick={() => onToggleCartUnitMode(item.productId, mode)}
                          title={
                            canSwitchMode
                              ? mode === 'unit'
                                ? `Chuyển dòng này sang bán theo ${product.packUnit} (${product.packSize} ${product.unit})`
                                : `Chuyển dòng này về bán theo ${product.unit} lẻ`
                              : `Tồn kho còn lại không đủ 1 ${product.packUnit} (${product.packSize} ${product.unit})`
                          }
                          className="px-1.5 py-0.5 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                        >
                          {mode === 'unit'
                            ? `Đổi sang ${product.packUnit} (${product.packSize} ${product.unit})`
                            : `Đổi sang ${product.unit} lẻ`}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateCartQuantity(item.productId, item.quantity - 1, mode)}
                      className="w-7 h-7 flex items-center justify-center border border-slate-200 rounded text-slate-600 hover:bg-slate-100"
                      aria-label="Giảm số lượng"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={pricing.maxQty || undefined}
                      value={item.quantity}
                      onChange={(e) => {
                        const val = Math.floor(Number(e.target.value));
                        if (!Number.isNaN(val)) {
                          onUpdateCartQuantity(item.productId, val, mode);
                        }
                      }}
                      aria-label={`Số lượng ${displayName}`}
                      className="w-10 h-7 text-center text-xs font-mono-tabular font-semibold text-slate-900 border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => onUpdateCartQuantity(item.productId, item.quantity + 1, mode)}
                      disabled={item.quantity >= pricing.maxQty}
                      className="w-7 h-7 flex items-center justify-center border border-slate-200 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                      aria-label="Tăng số lượng"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFromCart(item.productId, mode)}
                      className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-red-600"
                      aria-label="Xoá khỏi đơn"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="text-right min-w-[74px] shrink-0">
                    <p className="text-sm font-mono-tabular font-semibold text-slate-900">
                      {formatVND(lineTotal)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="pos-customer" className="text-xs font-medium text-slate-700">
                  Khách hàng
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCustError('');
                    setQuickCustomerOpen(true);
                  }}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-teal-700 hover:underline"
                >
                  <UserPlus className="w-3 h-3" />
                  Thêm mới
                </button>
              </div>
              <select
                id="pos-customer"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="">Khách lẻ</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.balance > 0 ? `(Nợ ${formatVND(c.balance)})` : ''}
                  </option>
                ))}
              </select>
              {(() => {
                const selectedCust = customerId
                  ? customers.find((c) => c.id === customerId)
                  : undefined;
                if (!selectedCust) return null;
                return (
                  <p
                    className={`text-[11px] font-mono-tabular mt-1 ${
                      selectedCust.balance > 0 ? 'text-amber-700 font-medium' : 'text-slate-500'
                    }`}
                  >
                    {selectedCust.balance > 0
                      ? `Nợ cũ hiện tại: ${formatVND(selectedCust.balance)}`
                      : selectedCust.phone
                        ? `SĐT: ${selectedCust.phone}`
                        : 'Không có công nợ'}
                  </p>
                );
              })()}
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="pos-discount" className="text-xs font-medium text-slate-700">
                  Giảm giá
                </label>
                <div className="inline-flex rounded border border-slate-200 overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountMode('vnd');
                      setDiscountInput('');
                    }}
                    className={`px-1.5 py-0.5 font-medium ${
                      discountMode === 'vnd'
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    đ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountMode('percent');
                      setDiscountInput('');
                    }}
                    className={`px-1.5 py-0.5 font-medium ${
                      discountMode === 'percent'
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    %
                  </button>
                </div>
              </div>
              <input
                id="pos-discount"
                type="text"
                inputMode="numeric"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                placeholder={discountMode === 'percent' ? '0 %' : '0 đ'}
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Phương thức thanh toán
            </span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-md">
              {(
                [
                  { id: 'cash', label: 'Tiền mặt' },
                  { id: 'transfer', label: 'Chuyển khoản' },
                  { id: 'credit', label: 'Ghi nợ' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setPaymentMethod(m.id);
                    if (m.id === 'transfer' && paymentMethod !== 'transfer') {
                      setQrSessionStartIso(new Date().toISOString());
                    }
                    setErrorMsg('');
                  }}
                  className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    paymentMethod === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'transfer' &&
            (activeTransferAccount || (payosConfigured && usePayosDynamicQr) ? (
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2.5">
                {payosConfigured && usePayosDynamicQr && (
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-teal-800">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      {preferStaticQr
                        ? 'Đang dùng QR tĩnh cửa hàng'
                        : 'PayOS VietQR tự động báo loa'}
                    </span>
                    <div className="flex items-center gap-2">
                      {!preferStaticQr && totalAmount >= 1000 && (
                        <button
                          type="button"
                          onClick={() => setPayosRefreshSeq((n) => n + 1)}
                          disabled={payosLoading}
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-teal-800 disabled:opacity-50"
                          title="Tạo mã QR PayOS mới"
                        >
                          <RefreshCw className={`w-3 h-3 ${payosLoading ? 'animate-spin' : ''}`} />
                          Tạo lại
                        </button>
                      )}
                      {activeTransferAccount && (
                        <button
                          type="button"
                          onClick={() => setPreferStaticQr((prev) => !prev)}
                          className="text-teal-800 font-semibold hover:underline"
                        >
                          {preferStaticQr ? 'Dùng QR PayOS' : 'Dùng QR tĩnh'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {(!payosModeEnabled || !payosQr) &&
                  storeBankAccounts.length > 1 &&
                  activeTransferAccount && (
                    <div className="flex flex-wrap gap-1.5">
                      {storeBankAccounts.map((acc) => {
                        const meta = getQrProviderMeta(acc.qrType);
                        const isActive = activeTransferAccount.id === acc.id;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => setSelectedBankId(acc.id)}
                            className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                              isActive
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {meta.shortLabel} · {acc.bankName || acc.accountNumber || acc.merchantId}
                          </button>
                        );
                      })}
                    </div>
                  )}

                {payosModeEnabled && payosQr ? (
                  <div className="flex items-center gap-3">
                    <QrCodeSvg
                      value={payosQr.qrCode}
                      size={96}
                      label="Mã VietQR PayOS chuyển khoản"
                    />
                    <div className="text-xs space-y-0.5 min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-800">
                          Quét VietQR PayOS
                        </p>
                        <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                          Tự báo loa
                        </span>
                      </div>
                      <p className="text-slate-600">
                        {activeTransferAccount?.bankName || 'VietQR PayOS'} ·{' '}
                        <span className="font-mono-tabular font-semibold text-slate-900">
                          {payosQr.accountNumber}
                        </span>
                      </p>
                      {payosQr.accountName && (
                        <p className="text-slate-500 truncate">{payosQr.accountName}</p>
                      )}
                      <p className="text-[11px] text-slate-500 font-mono-tabular">
                        Mã PayOS: #{payosQr.orderCode} · {payosQr.description}
                      </p>
                      <p className="font-mono-tabular font-semibold text-teal-700 pt-0.5">
                        Số tiền: {formatVND(payosQr.amount)}
                      </p>
                    </div>
                  </div>
                ) : payosModeEnabled && payosLoading && !activeTransferAccount ? (
                  <div className="py-5 text-center text-xs text-slate-600 flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-teal-700" />
                    <span>Đang tạo mã VietQR PayOS cho đơn {formatVND(totalAmount)}...</span>
                  </div>
                ) : payosModeEnabled && payosError && !activeTransferAccount ? (
                  <div className="bg-amber-50 border border-amber-200 rounded p-2.5 text-xs text-amber-900 space-y-1.5">
                    <p>{payosError}</p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setPayosRefreshSeq((n) => n + 1)}
                        className="font-semibold text-teal-800 hover:underline"
                      >
                        Thử tạo lại QR PayOS
                      </button>
                      {onOpenPayOSSetup && (
                        <button
                          type="button"
                          onClick={onOpenPayOSSetup}
                          className="font-semibold text-slate-700 hover:underline"
                        >
                          Kiểm tra cài đặt PayOS
                        </button>
                      )}
                    </div>
                  </div>
                ) : activeTransferAccount ? (
                  <div className="space-y-2">
                    {payosModeEnabled && payosError && (
                      <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                        PayOS tạm thời chưa tạo được QR ({payosError}) — đang dùng QR tĩnh.
                      </p>
                    )}
                    {payosModeEnabled && totalAmount > 0 && totalAmount < 1000 && (
                      <p className="text-[11px] text-slate-500">
                        PayOS hỗ trợ tạo QR động từ 1.000đ trở lên — đang dùng QR tĩnh.
                      </p>
                    )}
                    <div className="flex items-center gap-3">
                      <QrCodeSvg
                        value={buildQrForBankAccount({
                          account: activeTransferAccount,
                          fallbackSettings: settings,
                          amount: totalAmount > 0 ? totalAmount : undefined,
                          purpose: `THANH TOAN ${draftRef}`,
                        })}
                        size={96}
                        label={`Mã ${activeQrMeta.shortLabel} chuyển khoản`}
                      />
                      <div className="text-xs space-y-0.5 min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-slate-800">
                            Quét {activeQrMeta.shortLabel} để chuyển khoản
                          </p>
                          <span className="text-[10px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded px-1.5 py-0.5">
                            {activeQrMeta.currencyLabel}
                          </span>
                        </div>
                        <p className="text-slate-600">
                          {activeTransferAccount.bankName || activeQrMeta.shortLabel} ·{' '}
                          <span className="font-mono-tabular font-semibold text-slate-900">
                            {activeTransferAccount.accountNumber || activeTransferAccount.merchantId}
                          </span>
                        </p>
                        <p className="text-slate-500 truncate">{activeTransferAccount.accountOwner}</p>
                        {totalAmount > 0 && (
                          <p className="font-mono-tabular font-semibold text-teal-700 pt-0.5">
                            Số tiền: {formatVND(totalAmount)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-600 py-2">
                    Thêm sản phẩm từ 1.000đ trở lên để tạo mã VietQR PayOS.
                  </p>
                )}

                {matchedBankPayment && (
                  <div className="bg-emerald-50 border border-emerald-300 rounded-md p-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div className="text-xs text-emerald-950 min-w-0">
                        <p className="font-semibold">
                          Đã nhận {formatVND(matchedBankPayment.amount)} qua {matchedBankPayment.bankName}
                        </p>
                        <p className="text-[11px] text-emerald-800 truncate font-mono-tabular">
                          ND: {matchedBankPayment.reference || draftRef}
                          {autoCheckoutAndPrintOnBankPayment
                            ? ' · Đang tự phát loa & in bill...'
                            : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCheckout({ forcePrint: true })}
                      className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 shrink-0 whitespace-nowrap"
                    >
                      Chốt đơn &amp; In bill
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2 flex-wrap">
                  {activeTransferAccount && (
                    <button
                      type="button"
                      disabled={totalAmount <= 0}
                      onClick={() =>
                        onPrintTransferQr({
                          amount: totalAmount,
                          reference: draftRef,
                          accountId: activeTransferAccount.id,
                        })
                      }
                      className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 rounded hover:bg-teal-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      In phiếu QR ({formatVND(totalAmount)})
                    </button>
                  )}
                  {payosQr && !matchedBankPayment && onCheckPayOSStatus && (
                    <button
                      type="button"
                      disabled={checkingPayos}
                      onClick={() => {
                        setCheckingPayos(true);
                        void onCheckPayOSStatus(payosQr.orderCode)
                          .then((res) => {
                            if (res.ok && !res.paid) {
                              showScanNotice('Chưa ghi nhận giao dịch mới trên PayOS.', 2200);
                            }
                          })
                          .finally(() => setCheckingPayos(false));
                      }}
                      className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 rounded hover:bg-teal-50 disabled:opacity-50 transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingPayos ? 'animate-spin' : ''}`} />
                      {checkingPayos ? 'Đang kiểm tra...' : 'Kiểm tra tiền về'}
                    </button>
                  )}
                  {onAnnounceTransferAmount && !systemSpeakerAutoMuted && (
                    <button
                      type="button"
                      disabled={totalAmount <= 0}
                      onClick={() =>
                        onAnnounceTransferAmount({
                          amount: totalAmount,
                          reference: payosQr ? String(payosQr.orderCode) : draftRef,
                        })
                      }
                      title="Đọc loa thông báo nhận tiền ngay"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-teal-700" />
                      Đọc loa
                    </button>
                  )}
                </div>
                {(onOpenBankSettings || onOpenPayOSSetup) && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 pt-0.5 flex-wrap">
                    <span>
                      {payosConfigured
                        ? 'Đã liên kết PayOS + VietQR'
                        : 'Hỗ trợ PayOS, VietQR, VNPay, ViettelPay, Payoo'}
                    </span>
                    <div className="flex items-center gap-3">
                      {onOpenPayOSSetup && (
                        <button
                          type="button"
                          onClick={onOpenPayOSSetup}
                          className="text-teal-800 font-semibold hover:underline"
                        >
                          {payosConfigured ? 'Cài PayOS / Loa' : 'Cài PayOS báo loa'}
                        </button>
                      )}
                      {onOpenBankSettings && storeBankAccounts.length <= 1 && (
                        <button
                          type="button"
                          onClick={onOpenBankSettings}
                          className="text-teal-800 font-semibold hover:underline"
                        >
                          Thêm TK khác
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {onToggleAutoCheckoutAndPrint && (
                  <label className="flex items-center justify-between text-[11px] text-teal-900 font-medium pt-1 border-t border-slate-200 cursor-pointer">
                    <span>Tự động chốt đơn &amp; in bill ngay khi nhận tiền</span>
                    <input
                      type="checkbox"
                      checked={autoCheckoutAndPrintOnBankPayment}
                      onChange={(e) => onToggleAutoCheckoutAndPrint(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                  </label>
                )}
                {systemSpeakerAutoMuted ? (
                  <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5">
                    Đã bật loa tích hợp sẵn thông báo tiền về — loa trên hệ thống đã tự động tắt.
                  </p>
                ) : (
                  onToggleSpeaker && (
                    <label className="flex items-center justify-between text-[11px] text-slate-600 pt-1 border-t border-slate-200 cursor-pointer">
                      <span>Tự động đọc loa thông báo khi nhận tiền chuyển khoản</span>
                      <input
                        type="checkbox"
                        checked={speakerEnabled}
                        onChange={(e) => onToggleSpeaker(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                    </label>
                  )
                )}
              </div>
            ) : (
              <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs space-y-2">
                <p className="font-medium text-amber-800">
                  Chưa cấu hình PayOS hoặc tài khoản ngân hàng / ví QR (VietQR, VNPay, ViettelPay, Payoo).
                </p>
                <div className="flex items-center gap-3 flex-wrap">
                  {onOpenPayOSSetup && (
                    <button
                      type="button"
                      onClick={onOpenPayOSSetup}
                      className="text-teal-800 font-semibold hover:underline"
                    >
                      Cài đặt PayOS nhận thông báo tiền về
                    </button>
                  )}
                  {onOpenBankSettings && (
                    <button
                      type="button"
                      onClick={onOpenBankSettings}
                      className="text-teal-800 font-semibold hover:underline"
                    >
                      Cài đặt tài khoản ngân hàng &amp; QR
                    </button>
                  )}
                </div>
                {!onOpenBankSettings && !onOpenPayOSSetup && (
                  <p className="text-amber-700">
                    Vui lòng nhờ Chủ cửa hàng cài đặt tài khoản ngân hàng trong phần Báo cáo &amp; Cài đặt.
                  </p>
                )}
              </div>
            ))}

          {paymentMethod === 'cash' && (
            <div className="space-y-2">
              <label htmlFor="cash-input" className="block text-xs font-medium text-slate-700">
                Tiền khách đưa
              </label>
              <input
                id="cash-input"
                type="text"
                inputMode="numeric"
                value={cashInput}
                onChange={(e) => setCashInput(e.target.value)}
                placeholder={totalAmount > 0 ? formatVND(totalAmount) : '0 đ'}
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <div className="flex flex-wrap gap-1.5">
                {quickCashValues.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setCashInput(String(val))}
                    className="px-2.5 py-1 text-xs font-mono-tabular bg-slate-100 text-slate-700 rounded hover:bg-slate-200 transition-colors"
                  >
                    {val / 1000}k
                  </button>
                ))}
                {totalAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setCashInput(String(totalAmount))}
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-700 rounded hover:bg-slate-200 transition-colors"
                  >
                    Đủ tiền
                  </button>
                )}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="pos-note" className="block text-xs font-medium text-slate-700 mb-1">
              Ghi chú hoá đơn
            </label>
            <input
              id="pos-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ví dụ: Giao tận nhà, hẹn cuối tuần..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="pt-1 space-y-2">
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 min-w-0 truncate">
                  <FileCheck2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  <span className="truncate">
                    HĐĐT: {eInvoiceConfig.provider.toUpperCase()} ·{' '}
                    <span className="font-mono-tabular">
                      {eInvoiceConfig.sellerTaxCode || 'Chưa nhập MST'}
                    </span>
                  </span>
                </span>
                {onOpenEInvoiceSettings && (
                  <button
                    type="button"
                    onClick={onOpenEInvoiceSettings}
                    className="text-[11px] font-semibold text-teal-700 hover:underline whitespace-nowrap shrink-0"
                  >
                    Cấu hình HĐĐT
                  </button>
                )}
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={eInvoiceConfig.autoIssueOnCheckout}
                  onChange={(e) => onToggleAutoEInvoice?.(e.target.checked)}
                  disabled={!onToggleAutoEInvoice || !eInvoiceConfig.sellerTaxCode}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 disabled:opacity-50"
                />
                <span>
                  {eInvoiceConfig.sellerTaxCode
                    ? 'Tự động phát hành HĐĐT ngay sau khi thanh toán'
                    : 'Nhập MST ở mục Cấu hình HĐĐT để bật tự động phát hành'}
                </span>
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={needVatDetails}
                onChange={(e) => setNeedVatDetails(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Khách lấy hoá đơn điện tử (Công ty / MST)</span>
            </label>
            {needVatDetails && (
              <div className="mt-2 space-y-2 p-3 bg-slate-50 border border-slate-200 rounded-md">
                <input
                  type="text"
                  value={buyerCompany}
                  onChange={(e) => setBuyerCompany(e.target.value)}
                  placeholder="Tên công ty / đơn vị mua hàng"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
                <input
                  type="text"
                  value={buyerAddress}
                  onChange={(e) => setBuyerAddress(e.target.value)}
                  placeholder="Địa chỉ xuất hoá đơn (tuỳ chọn)"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={buyerTaxCode}
                    onChange={(e) => setBuyerTaxCode(e.target.value)}
                    placeholder="Mã số thuế"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                  />
                  <input
                    type="email"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder="Email nhận HĐĐT"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-600"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-slate-200 pt-3 space-y-2">
          {parsedDiscount > 0 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Tạm tính ({formatVND(subtotal)}) · Giảm{' '}
                {discountMode === 'percent' ? `${Math.min(100, rawDiscountNum)}%` : ''}
              </span>
              <span className="font-mono-tabular text-emerald-700">
                -{formatVND(parsedDiscount)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-600">Tổng thanh toán</span>
            <span className="font-mono-tabular text-lg font-bold text-slate-900">
              {formatVND(totalAmount)}
            </span>
          </div>
          {paymentMethod === 'cash' && totalAmount > 0 && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Tiền thừa trả khách</span>
              <span className="font-mono-tabular font-semibold text-teal-700">
                {formatVND(changeAmount)}
              </span>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            onClick={() => handleCheckout()}
            disabled={cartLines.length === 0}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors"
          >
            {cartLines.length === 0
              ? 'Thanh toán & Xuất hoá đơn (F9)'
              : paymentMethod === 'transfer'
                ? `Thanh toán (${cartLines.reduce((s, l) => s + l.item.quantity, 0)} món) & In QR (F9)`
                : `Thanh toán (${cartLines.reduce((s, l) => s + l.item.quantity, 0)} món) · F9`}
          </button>
        </div>
      </div>

      {/* Custom Ad-hoc Item Modal */}
      {customModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Bán nhanh món ngoài danh mục</h3>
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomItem} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tên hàng / dịch vụ
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Ví dụ: Đá viên bịch, Rau muống, Thẻ cào..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ĐVT</label>
                  <input
                    type="text"
                    value={customUnit}
                    onChange={(e) => setCustomUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Số lượng</label>
                  <input
                    type="number"
                    min={1}
                    value={customQty}
                    onChange={(e) => setCustomQty(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Đơn giá (đ)</label>
                  <input
                    type="number"
                    min={500}
                    step={500}
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder="10000"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
              {customError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {customError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCustomModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Thêm vào đơn
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Add Customer Modal inside POS */}
      {quickCustomerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Thêm nhanh khách hàng</h3>
              <button
                type="button"
                onClick={() => setQuickCustomerOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateQuickCustomer} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tên khách hàng
                </label>
                <input
                  type="text"
                  value={quickCustomerName}
                  onChange={(e) => setQuickCustomerName(e.target.value)}
                  placeholder="Ví dụ: Chú Năm đầu hẻm"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Số điện thoại
                </label>
                <input
                  type="text"
                  value={quickCustomerPhone}
                  onChange={(e) => setQuickCustomerPhone(e.target.value)}
                  placeholder="09xx xxx xxx"
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Địa chỉ</label>
                <input
                  type="text"
                  value={quickCustomerAddress}
                  onChange={(e) => setQuickCustomerAddress(e.target.value)}
                  placeholder="Số nhà..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {quickCustError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {quickCustError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setQuickCustomerOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  Lưu &amp; Chọn khách
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
