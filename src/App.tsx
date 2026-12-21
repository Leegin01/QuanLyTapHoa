import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  BookUser,
  CheckCircle2,
  Clock,
  Coffee,
  FileCheck2,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { getStoreBankAccounts } from './utils/vietqr';
import { CommandPalette } from './components/CommandPalette';
import { CreditLedgerView } from './components/CreditLedgerView';
import type { HardwareTab } from './components/HardwareModal';
import { InventoryView } from './components/InventoryView';
import { LoginScreen } from './components/LoginScreen';
import { OperatorSwitchModal } from './components/OperatorSwitchModal';
import { PosView } from './components/PosView';
import { ReceiptModal } from './components/ReceiptModal';
import { TransferQrModal } from './components/TransferQrModal';
import { OfflineIndicator } from './components/WindowsUpdateModal';
import type { DesktopUpdaterState } from './vite-env';
import { playScanBeepSound, useHardwareDevices } from './hooks/useHardwareDevices';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { useStoreState } from './hooks/useStoreState';
import { ActiveView, Invoice, StaffPermission } from './types/store';
import { findProductMatchByScannedCode } from './utils/barcode';
import { formatTimeOnly, formatVND } from './utils/format';
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  clampSidebarWidth,
  resolveSidebarDragState,
} from './utils/sidebarLayout';

const CafeView = lazy(() =>
  import('./components/CafeView').then((m) => ({ default: m.CafeView }))
);
const CameraScannerModal = lazy(() =>
  import('./components/CameraScannerModal').then((m) => ({ default: m.CameraScannerModal }))
);
const CashbookView = lazy(() =>
  import('./components/CashbookView').then((m) => ({ default: m.CashbookView }))
);
const EInvoiceView = lazy(() =>
  import('./components/EInvoiceView').then((m) => ({ default: m.EInvoiceView }))
);
const GuideView = lazy(() =>
  import('./components/GuideView').then((m) => ({ default: m.GuideView }))
);
const HardwareModal = lazy(() =>
  import('./components/HardwareModal').then((m) => ({ default: m.HardwareModal }))
);
const InvoicesView = lazy(() =>
  import('./components/InvoicesView').then((m) => ({ default: m.InvoicesView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const StaffShiftView = lazy(() =>
  import('./components/StaffShiftView').then((m) => ({ default: m.StaffShiftView }))
);

function ViewLoadingFallback() {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
      Đang tải phân hệ...
    </div>
  );
}

const NAV_ITEMS: Array<{
  id: ActiveView;
  label: string;
  icon: typeof ShoppingCart;
  perm?: StaffPermission;
}> = [
  { id: 'pos', label: 'Bán hàng', icon: ShoppingCart, perm: 'pos' },
  { id: 'cafe', label: 'Quán cà phê', icon: Coffee, perm: 'pos' },
  { id: 'inventory', label: 'Kho hàng', icon: Package, perm: 'inventory' },
  { id: 'invoices', label: 'Hoá đơn', icon: ReceiptText, perm: 'pos' },
  { id: 'einvoice', label: 'Hoá đơn điện tử', icon: FileCheck2, perm: 'einvoice' },
  { id: 'credit', label: 'Sổ ghi nợ', icon: BookUser, perm: 'credit' },
  { id: 'cashbook', label: 'Sổ quỹ Thu-Chi', icon: Wallet, perm: 'cashbook' },
  { id: 'staff', label: 'Nhân viên & Ca', icon: Users },
  { id: 'reports', label: 'Báo cáo & Cài đặt', icon: BarChart3, perm: 'reports' },
  { id: 'guide', label: 'Hướng dẫn sử dụng', icon: BookOpen },
];

const VIEW_TITLES: Record<ActiveView, string> = {
  pos: 'Quầy bán hàng nhanh',
  cafe: 'Quầy bán quán cà phê',
  inventory: 'Quản lý kho hàng',
  invoices: 'Lịch sử hoá đơn',
  einvoice: 'Kết nối hoá đơn điện tử',
  credit: 'Sổ ghi nợ khách hàng',
  cashbook: 'Sổ quỹ Thu - Chi & Kết ca',
  staff: 'Nhân viên, Phân quyền & Ca làm',
  reports: 'Báo cáo doanh thu & Cài đặt',
  guide: 'Hướng dẫn sử dụng phần mềm',
};

const AUTH_SESSION_STORAGE_KEY = 'quan_ly_tap_hoa_auth_staff_id';
const SIDEBAR_WIDTH_STORAGE_KEY = 'quan_ly_tap_hoa_sidebar_width';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'quan_ly_tap_hoa_sidebar_collapsed';

function readAuthStaffSession(): string | null {
  try {
    const val = sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function readInitialSidebarWidth(): number {
  try {
    const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampSidebarWidth(raw) : SIDEBAR_DEFAULT_WIDTH;
  } catch {
    return SIDEBAR_DEFAULT_WIDTH;
  }
}

function readInitialSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function App() {
  const [activeView, setActiveView] = useState<ActiveView>('pos');
  const [authenticatedStaffId, setAuthenticatedStaffId] = useState<string | null>(
    readAuthStaffSession
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readInitialSidebarCollapsed);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);
  const [transferQrSlip, setTransferQrSlip] = useState<{
    amount: number;
    reference: string;
    notice?: string;
    accountId?: string;
  } | null>(null);
  const [hardwareModalOpen, setHardwareModalOpen] = useState(false);
  const [hardwareModalTab, setHardwareModalTab] = useState<HardwareTab>('receipt');
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [operatorModalOpen, setOperatorModalOpen] = useState(false);
  const [exeUpdaterState, setExeUpdaterState] = useState<DesktopUpdaterState | null>(null);
  const [systemUpdateState, setSystemUpdateState] = useState<{
    phase: 'idle' | 'checking' | 'downloading' | 'installing' | 'success' | 'up-to-date' | 'error';
    message?: string | null;
    progressPercent?: number;
    transferredBytes?: number;
    totalBytes?: number;
    downloadUrl?: string | null;
    downloadName?: string | null;
  }>({ phase: 'idle' });
  const updatingLockRef = useRef(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [adminEnvToken, setAdminEnvToken] = useState<string | null>(null);
  const [inventoryAlertSeed, setInventoryAlertSeed] = useState<{
    filter: 'all' | 'outOfStock' | 'lowStock' | 'expiring';
    seq: number;
  }>({ filter: 'all', seq: 0 });
  const [resetEpoch, setResetEpoch] = useState(0);
  const [inventoryScanEvent, setInventoryScanEvent] = useState<{
    code: string;
    seq: number;
  } | null>(null);
  const [externalScanNotice, setExternalScanNotice] = useState('');
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((msg: string, ms = 2600) => {
    setExternalScanNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setExternalScanNotice('');
      noticeTimerRef.current = null;
    }, ms);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  const handleStartSidebarResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setIsResizingSidebar(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const next = resolveSidebarDragState(moveEvent.clientX, sidebarWidthRef.current);
      setSidebarCollapsed(next.collapsed);
      if (!next.collapsed) {
        setSidebarWidth(next.expandedWidth);
      }
    };

    const stopResize = () => {
      setIsResizingSidebar(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopResize);
      window.removeEventListener('pointercancel', stopResize);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopResize);
    window.addEventListener('pointercancel', stopResize);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K quick palette, Escape closes top-most modal
  useEffect(() => {
    if (!authenticatedStaffId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
        } else if (cameraModalOpen) {
          setCameraModalOpen(false);
        } else if (hardwareModalOpen) {
          setHardwareModalOpen(false);
        } else if (operatorModalOpen) {
          setOperatorModalOpen(false);
        } else if (resetModalOpen) {
          setResetModalOpen(false);
        } else if (transferQrSlip) {
          setTransferQrSlip(null);
        } else if (selectedReceiptId) {
          setSelectedReceiptId(null);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    authenticatedStaffId,
    commandPaletteOpen,
    cameraModalOpen,
    hardwareModalOpen,
    operatorModalOpen,
    resetModalOpen,
    transferQrSlip,
    selectedReceiptId,
    mobileMenuOpen,
  ]);

  const store = useStoreState();

  const isAuthenticated = useMemo(
    () =>
      Boolean(
        authenticatedStaffId &&
          store.staffMembers.some((m) => m.id === authenticatedStaffId && m.active)
      ),
    [authenticatedStaffId, store.staffMembers]
  );
  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;

  useEffect(() => {
    if (isAuthenticated && store.currentStaff.id) {
      try {
        sessionStorage.setItem(AUTH_SESSION_STORAGE_KEY, store.currentStaff.id);
      } catch {
        // Ignore storage error
      }
      if (authenticatedStaffId !== store.currentStaff.id) {
        setAuthenticatedStaffId(store.currentStaff.id);
      }
    }
  }, [isAuthenticated, store.currentStaff.id, authenticatedStaffId]);

  const handleLogin = useCallback(
    (staffId: string, pin: string) => {
      const res = store.switchOperator(staffId, pin);
      if (!res.ok) return res;
      try {
        sessionStorage.setItem(AUTH_SESSION_STORAGE_KEY, res.staff.id);
      } catch {
        // Ignore storage error
      }
      setAuthenticatedStaffId(res.staff.id);
      const firstPermitted = NAV_ITEMS.find(
        (item) =>
          !item.perm ||
          res.staff.role === 'owner' ||
          res.staff.permissions.includes(item.perm)
      );
      if (firstPermitted) {
        setActiveView(firstPermitted.id);
      }
      setExternalScanNotice('');
      return res;
    },
    [store]
  );

  const isAdmin = store.currentStaff.role === 'owner';
  const adminEnvTokenRef = useRef<string | null>(adminEnvToken);
  adminEnvTokenRef.current = adminEnvToken;

  const revokeAdminEnvSession = useCallback((token: string | null) => {
    if (!token) return;
    void fetch('/api/system/env/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if ((!isAuthenticated || !isAdmin) && adminEnvToken) {
      revokeAdminEnvSession(adminEnvToken);
      setAdminEnvToken(null);
    }
  }, [isAuthenticated, isAdmin, adminEnvToken, revokeAdminEnvSession]);

  useEffect(() => {
    const updater = typeof window !== 'undefined' ? window.desktopRuntime?.updater : undefined;
    if (!updater) return;
    let cancelled = false;
    void updater
      .getState()
      .then((initial) => {
        if (!cancelled) setExeUpdaterState(initial);
      })
      .catch(() => {
        // ignore startup state errors
      });
    const unsubscribe = updater.onStateChange((next) => {
      if (cancelled) return;
      setExeUpdaterState(next);
      if (next.status === 'downloading') {
        setSystemUpdateState({
          phase: 'downloading',
          message: next.message || `Đang tải bản cập nhật v${next.availableVersion || ''}...`,
          progressPercent: next.progress?.percent ?? 0,
          transferredBytes: next.progress?.transferred ?? 0,
          totalBytes: next.progress?.total ?? 0,
        });
      } else if (next.status === 'installing') {
        setSystemUpdateState({
          phase: 'installing',
          message: next.message || 'Đang cài đặt bản mới và khởi động lại phần mềm...',
        });
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const handleOneClickSystemUpdate = useCallback(async () => {
    if (updatingLockRef.current) return;
    if (!store.hasPermission('reports')) {
      showNotice('Chỉ Chủ cửa hàng / Quản lý mới được cập nhật hệ thống.', 3200);
      return;
    }

    updatingLockRef.current = true;
    setSystemUpdateState({
      phase: 'checking',
      message: 'Đang kiểm tra bản cập nhật mới từ GitHub...',
    });

    const updater = typeof window !== 'undefined' ? window.desktopRuntime?.updater : undefined;

    try {
      // 1. Electron Windows (.exe): fully automatic check -> download -> SHA verify -> backup -> silent install & restart
      if (updater) {
        const checked = await updater.check();
        setExeUpdaterState(checked);

        if (checked.status === 'error') {
          const msg = checked.error || 'Không kiểm tra được bản cập nhật từ GitHub.';
          setSystemUpdateState({ phase: 'error', message: msg });
          showNotice(msg, 4500);
          return;
        }
        if (checked.status === 'up-to-date') {
          const msg =
            checked.message || `Phần mềm đang ở phiên bản mới nhất (v${checked.currentVersion}).`;
          setSystemUpdateState({ phase: 'up-to-date', message: msg });
          showNotice(msg, 3500);
          return;
        }

        let readyState = checked;
        if (checked.status === 'available') {
          setSystemUpdateState({
            phase: 'downloading',
            message: `Đang tự động tải bản mới v${checked.availableVersion || ''}...`,
            progressPercent: 0,
            transferredBytes: 0,
            totalBytes: checked.assetSize ?? 0,
          });
          readyState = await updater.download();
          setExeUpdaterState(readyState);
        }

        if (readyState.status === 'error') {
          const msg = readyState.error || 'Tải bản cập nhật thất bại.';
          setSystemUpdateState({ phase: 'error', message: msg });
          showNotice(msg, 4500);
          return;
        }

        if (readyState.status === 'ready') {
          setSystemUpdateState({
            phase: 'installing',
            message: readyState.isPortable
              ? 'Đã sao lưu dữ liệu và mở thư mục chứa tệp .exe mới.'
              : 'Đã xác minh an toàn — đang sao lưu dữ liệu, cài bản mới và khởi động lại...',
          });
          const installRes = await updater.installAndRestart();
          if (!installRes.ok) {
            const msg = installRes.error || 'Không thể khởi chạy bộ cài cập nhật.';
            setSystemUpdateState({ phase: 'error', message: msg });
            showNotice(msg, 4500);
          } else if (installRes.portable) {
            const msg =
              installRes.message ||
              'Đã tải tệp Portable mới và mở thư mục — hãy đóng app và thay thế tệp cũ.';
            setSystemUpdateState({ phase: 'success', message: msg });
            showNotice(msg, 6000);
          } else {
            showNotice(
              installRes.message || 'Đang cài bản cập nhật mới và khởi động lại phần mềm...',
              5000
            );
          }
        }
        return;
      }

      // 2. Web browser mode: directly query latest .exe on GitHub and start download immediately (no modal!)
      const repo = store.settings.githubRepo?.trim() || 'Leegin01/QuanLyTapHoa';
      const resp = await fetch('/api/system/github-latest-exe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        downloadUrl?: string | null;
        fileName?: string | null;
        tagName?: string | null;
        message?: string;
      };

      if (!resp.ok || !data.ok || !data.downloadUrl) {
        const msg =
          data.message || 'Chưa tìm thấy tệp cài đặt .exe mới trên kho GitHub của bạn.';
        setSystemUpdateState({ phase: 'error', message: msg });
        showNotice(msg, 4500);
        return;
      }

      // Trigger direct download via temporary anchor (no modal, no window.open)
      const anchor = document.createElement('a');
      anchor.href = data.downloadUrl;
      if (data.fileName) anchor.download = data.fileName;
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      const msg =
        data.message ||
        `Đang tải ${data.fileName || 'bộ cài Windows (.exe)'} từ kho GitHub...`;
      setSystemUpdateState({
        phase: 'success',
        message: msg,
        downloadUrl: data.downloadUrl,
        downloadName: data.fileName || 'QuanLyTapHoa-Setup.exe',
      });
      showNotice(msg, 5000);
    } catch {
      const msg = 'Không thể kết nối tới GitHub để tải bản cập nhật. Hãy kiểm tra mạng Internet.';
      setSystemUpdateState({ phase: 'error', message: msg });
      showNotice(msg, 4500);
    } finally {
      updatingLockRef.current = false;
    }
  }, [store, showNotice]);

  const handleLogout = useCallback(() => {
    try {
      sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    revokeAdminEnvSession(adminEnvTokenRef.current);
    setAdminEnvToken(null);
    setAuthenticatedStaffId(null);
    setMobileMenuOpen(false);
    setSelectedReceiptId(null);
    setTransferQrSlip(null);
    setHardwareModalOpen(false);
    setCameraModalOpen(false);
    setResetModalOpen(false);
    setOperatorModalOpen(false);
    setExternalScanNotice('');
  }, [revokeAdminEnvSession]);

  const todaySummary = useMemo(() => {
    const todayStr = new Date().toDateString();
    const todayOrders = store.invoices.filter(
      (inv) => inv.status !== 'voided' && new Date(inv.createdAt).toDateString() === todayStr
    );
    return {
      count: todayOrders.length,
      revenue: todayOrders.reduce((s, inv) => s + inv.totalAmount, 0),
    };
  }, [store.invoices]);

  const handleGlobalBarcodeScan = useCallback(
    (rawCode: string) => {
      if (!isAuthenticatedRef.current) return;
      const code = rawCode.trim();
      if (!code) return;

      // Support scanning invoice QR codes (e.g. HD-1005 or lookupCode)
      const matchingInvoice = store.invoices.find(
        (inv) =>
          inv.id.toLowerCase() === code.toLowerCase() ||
          inv.eInvoice?.lookupCode.toLowerCase() === code.toLowerCase()
      );
      if (matchingInvoice) {
        if (!store.hasPermission('pos')) {
          showNotice('Tài khoản hiện tại chưa được cấp quyền xem hoá đơn.', 2800);
          return;
        }
        setSelectedReceiptId(matchingInvoice.id);
        showNotice(`Đã mở hoá đơn từ mã QR: ${matchingInvoice.id}`, 2500);
        return;
      }

      if (activeView === 'inventory' && store.hasPermission('inventory')) {
        setInventoryScanEvent({ code, seq: Date.now() + Math.random() });
        return;
      }

      const match = findProductMatchByScannedCode(store.products, code);
      if (!match) {
        showNotice(`Không tìm thấy sản phẩm có mã: ${code}`, 2800);
        return;
      }

      const { product, unitMode } = match;
      if (!store.hasPermission('pos')) {
        showNotice(
          `Đã quét mã "${product.name}" · Tồn kho: ${product.stock} ${product.unit}`,
          2800
        );
        return;
      }

      const packSize =
        product.packUnit && product.packSize && product.packSize > 1 ? product.packSize : 1;
      const requiredBase = unitMode === 'pack' ? packSize : 1;
      const usedBaseInCart = store.cart
        .filter((c) => c.productId === product.id)
        .reduce(
          (s, c) => s + c.quantity * ((c.unitMode ?? 'unit') === 'pack' ? packSize : 1),
          0
        );
      const remainingStock = Math.max(0, product.stock - usedBaseInCart);

      if (product.stock <= 0 || remainingStock < requiredBase) {
        showNotice(
          product.stock <= 0
            ? `Sản phẩm "${product.name}" đã hết hàng.`
            : `"${product.name}" chỉ còn ${remainingStock} ${product.unit} khả dụng (không đủ 1 ${
                unitMode === 'pack' ? product.packUnit : product.unit
              }).`,
          2800
        );
        return;
      }

      store.addToCart(product.id, unitMode);
      const addedUnitLabel = unitMode === 'pack' && product.packUnit ? product.packUnit : product.unit;
      const addedPrice =
        unitMode === 'pack'
          ? product.packPrice && product.packPrice > 0
            ? product.packPrice
            : product.sellPrice * packSize
          : product.sellPrice;
      if (activeView !== 'pos') {
        setActiveView('pos');
      }
      showNotice(
        `Đã quét 1 ${addedUnitLabel}: ${product.name} (+${formatVND(addedPrice)})`,
        2400
      );
    },
    [store, activeView, showNotice]
  );

  const devices = useHardwareDevices({
    onGlobalBarcodeScan: handleGlobalBarcodeScan,
    storeName: store.settings.storeName,
  });
  usePWAInstall();
  const isOnline = useOnlineStatus();

  const cafeEnabled = Boolean(store.settings.cafeEnabled);

  const visibleNavItems = useMemo(
    () =>
      NAV_ITEMS.filter((item) => {
        if (item.id === 'cafe' && !cafeEnabled) return false;
        return (
          !item.perm ||
          store.currentStaff.role === 'owner' ||
          store.currentStaff.permissions.includes(item.perm)
        );
      }),
    [store.currentStaff, cafeEnabled]
  );

  useEffect(() => {
    const allowed = visibleNavItems.some((item) => item.id === activeView);
    if (!allowed && visibleNavItems.length > 0) {
      setActiveView(visibleNavItems[0].id);
    }
  }, [visibleNavItems, activeView]);

  const lowStockCount = useMemo(
    () => store.products.filter((p) => p.stock <= p.minStock).length,
    [store.products]
  );
  const cafeOccupiedCount = useMemo(
    () => store.cafeTables.filter((t) => Boolean(store.cafeOrders[t.id]?.lines.length)).length,
    [store.cafeTables, store.cafeOrders]
  );
  const selectedReceipt: Invoice | null = selectedReceiptId
    ? store.invoices.find((i) => i.id === selectedReceiptId) ?? null
    : null;

  const openHardwareModal = (tab: HardwareTab = 'receipt') => {
    setHardwareModalTab(tab);
    setHardwareModalOpen(true);
  };

  const handleSelectView = (view: ActiveView) => {
    if (view === 'cafe' && !cafeEnabled) {
      showNotice('Tính năng Quán cà phê đang tắt. Admin có thể bật trong Báo cáo & Cài đặt.', 3200);
      return;
    }
    const targetNav = NAV_ITEMS.find((n) => n.id === view);
    if (targetNav?.perm && !store.hasPermission(targetNav.perm)) {
      showNotice('Tài khoản hiện tại chưa được cấp quyền truy cập mục này.', 2800);
      return;
    }
    setActiveView(view);
    setMobileMenuOpen(false);
    setSelectedReceiptId(null);
    setTransferQrSlip(null);
  };

  const handleReceiptCreated = (
    invoice: Invoice,
    opts?: { skipSpeaker?: boolean; forcePrint?: boolean }
  ) => {
    setTransferQrSlip(null);
    setSelectedReceiptId(invoice.id);
    if (store.eInvoiceConfig.autoIssueOnCheckout || invoice.buyerTaxCode) {
      void store.issueEInvoice(invoice).then((res) => {
        if (res.ok) {
          showNotice(
            `HĐĐT (${invoice.id}): Đã phát hành số ${res.result.invoiceNumber} (${res.result.provider.toUpperCase()}).`,
            3800
          );
        } else {
          showNotice(`HĐĐT (${invoice.id}): ${res.message}`, 4200);
        }
      });
    }
    if (invoice.paymentMethod !== 'credit' && !opts?.skipSpeaker) {
      void devices.announcePaymentReceived({
        amount: invoice.totalAmount,
        storeName: store.settings.storeName,
        paymentMethod: invoice.paymentMethod,
        reference: invoice.id,
      });
    }
    const shouldAutoPrint =
      Boolean(opts?.forcePrint) ||
      devices.hardware.autoPrintOnCheckout ||
      (invoice.paymentMethod === 'transfer' && devices.hardware.autoPrintTransferQr);
    if (shouldAutoPrint) {
      setTimeout(() => {
        void devices.printInvoiceDirect(invoice, store.settings).then((outcome) => {
          if (outcome.mode === 'pdf') {
            showNotice(
              opts?.forcePrint
                ? `Đã nhận chuyển khoản — tự động chốt đơn & lưu bill PDF ${outcome.filename ?? `${invoice.id}.pdf`}.`
                : outcome.fallbackFromThermal
                  ? `Máy in nhiệt ngắt kết nối — đã tự động lưu tệp PDF ${outcome.filename ?? `${invoice.id}.pdf`}.`
                  : `Chưa kết nối máy in — đã tự động lưu tệp PDF ${outcome.filename ?? `${invoice.id}.pdf`}.`,
              3800
            );
          } else if (outcome.mode === 'escpos') {
            showNotice(
              opts?.forcePrint
                ? `Đã nhận chuyển khoản — tự động phát loa & in bill ${invoice.id} ra máy in nhiệt.`
                : `Đã tự động in hoá đơn ${invoice.id} ra máy in nhiệt.`,
              3000
            );
          } else if (opts?.forcePrint) {
            showNotice(
              `Đã nhận chuyển khoản — tự động chốt đơn & mở in bill ${invoice.id}.`,
              3000
            );
          }
        });
      }, 220);
    }
  };

  const handleQuickPrintInvoice = (invoice: Invoice) => {
    setTransferQrSlip(null);
    setSelectedReceiptId(invoice.id);
    setTimeout(() => {
      void devices.printInvoiceDirect(invoice, store.settings).then((outcome) => {
        if (outcome.mode === 'pdf') {
          showNotice(
            `Chưa kết nối máy in — đã tự động lưu tệp PDF ${outcome.filename ?? `${invoice.id}.pdf`}.`,
            3600
          );
        } else if (outcome.mode === 'escpos') {
          showNotice(`Đã gửi hoá đơn ${invoice.id} ra máy in nhiệt.`, 2600);
        }
      });
    }, 200);
  };

  const handlePrintTransferQr = async (params: {
    amount: number;
    reference: string;
    accountId?: string;
  }) => {
    if (params.amount <= 0 || getStoreBankAccounts(store.settings).length === 0) return;
    try {
      const outcome = await devices.printTransferQrDirect({
        settings: store.settings,
        amount: params.amount,
        reference: params.reference,
        accountId: params.accountId,
      });
      if (outcome.mode === 'escpos') {
        showNotice('Đã in phiếu mã QR chuyển khoản ra máy in nhiệt.', 2500);
        return;
      }
      if (outcome.mode === 'pdf') {
        const msg = `Chưa kết nối máy in — đã tự động lưu tệp ${outcome.filename ?? 'VietQR.pdf'}.`;
        setTransferQrSlip({ ...params, notice: msg });
        showNotice(msg, 3600);
        return;
      }
      setTransferQrSlip(params);
      setTimeout(() => {
        window.print();
      }, 180);
    } catch (err) {
      showNotice(
        err instanceof Error ? `Lỗi máy in: ${err.message}` : 'Không thể in phiếu QR.',
        3000
      );
    }
  };

  const handleCameraDetected = (code: string) => {
    if (devices.hardware.beepEnabled) {
      playScanBeepSound();
    }
    handleGlobalBarcodeScan(code);
  };

  const handleResetDemo = () => {
    if (!store.hasPermission('reports')) return;
    store.resetDemoData();
    devices.resetHardwareSettings();
    setSelectedReceiptId(null);
    setTransferQrSlip(null);
    setResetModalOpen(false);
    setResetEpoch((n) => n + 1);
    showNotice('Đã khôi phục dữ liệu mẫu ban đầu.', 3600);
  };

  const handleResetFreshStart = () => {
    if (!store.hasPermission('reports')) return;
    store.resetForFreshStart();
    setSelectedReceiptId(null);
    setTransferQrSlip(null);
    setResetModalOpen(false);
    setResetEpoch((n) => n + 1);
    showNotice('Đã xoá sạch hoá đơn, công nợ và tiền đầu ca về 0 đ (giữ lại sản phẩm).', 3600);
  };

  const handleResetBlankAll = () => {
    if (!store.hasPermission('reports')) return;
    store.resetBlankAll();
    devices.resetHardwareSettings();
    setSelectedReceiptId(null);
    setTransferQrSlip(null);
    setResetModalOpen(false);
    setResetEpoch((n) => n + 1);
    showNotice(
      'Đã xoá trắng toàn bộ dữ liệu (0 sản phẩm, 0 khách hàng, 0 giao dịch). Bạn có thể bắt đầu nhập hàng thật của cửa hàng.',
      4200
    );
  };

  const handleImportBackup = (jsonText: string): boolean => {
    if (!store.hasPermission('reports')) return false;
    const ok = store.importBackupJson(jsonText);
    if (ok) {
      setSelectedReceiptId(null);
      setTransferQrSlip(null);
      setResetEpoch((n) => n + 1);
      showNotice('Đã khôi phục dữ liệu từ tệp sao lưu JSON thành công.', 3200);
    }
    return ok;
  };

  if (!isAuthenticated) {
    return (
      <>
        <LoginScreen
          settings={store.settings}
          staffMembers={store.staffMembers}
          lastStaffId={store.currentStaff.id}
          onLogin={handleLogin}
        />
        <OfflineIndicator isOnline={isOnline} />
      </>
    );
  }

  const effectiveSidebarWidth = sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : sidebarWidth;

  return (
    <div className="min-h-[100dvh] flex bg-slate-50 text-slate-900 overflow-x-clip">
      {/* Desktop Collapsible & Resizable Sidebar */}
      <aside
        aria-label="Thanh menu điều hướng"
        style={{ width: `${effectiveSidebarWidth}px` }}
        className={`hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen shrink-0 relative bg-white border-r border-slate-200 ${
          isResizingSidebar ? 'select-none' : 'transition-[width] duration-150 ease-out'
        }`}
      >
        <div
          className={`h-14 flex items-center border-b border-slate-200 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <Store className="w-5 h-5 text-teal-700 shrink-0" />
              <span className="font-display text-base font-bold tracking-tight text-slate-900 truncate">
                {store.settings.storeName}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            title={sidebarCollapsed ? 'Mở rộng thanh menu' : 'Thu gọn thanh menu'}
            aria-label={sidebarCollapsed ? 'Mở rộng thanh menu' : 'Thu gọn thanh menu'}
            aria-expanded={!sidebarCollapsed}
            className="p-1.5 text-slate-500 hover:text-teal-800 hover:bg-slate-100 rounded-md transition-colors shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className={`flex-1 space-y-1 overflow-y-auto overflow-x-hidden ${sidebarCollapsed ? 'p-2' : 'p-3'}`}>
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="Tìm nhanh (Ctrl+K)"
            aria-label="Tìm nhanh"
            className={`w-full mb-2 flex items-center rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors ${
              sidebarCollapsed
                ? 'justify-center px-2 py-2'
                : 'justify-between px-3 py-2'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">Tìm nhanh...</span>}
            </span>
            {!sidebarCollapsed && (
              <kbd className="font-mono-tabular text-[10px] px-1.5 py-0.5 bg-white border border-slate-200 rounded text-slate-500 shrink-0">
                Ctrl+K
              </kbd>
            )}
          </button>

          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectView(item.id)}
                title={item.label}
                aria-label={item.label}
                className={`w-full relative flex items-center rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  sidebarCollapsed
                    ? 'justify-center px-2 py-2.5'
                    : 'justify-between px-3 py-2.5'
                } ${
                  active
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {item.id === 'inventory' && lowStockCount > 0 && (
                  <span
                    className={
                      sidebarCollapsed
                        ? 'absolute top-1 right-1 px-1 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-amber-100 font-mono-tabular text-[10px] text-amber-800 font-semibold'
                        : 'font-mono-tabular text-xs text-amber-700 font-semibold shrink-0 ml-2'
                    }
                  >
                    {lowStockCount}
                  </span>
                )}
                {item.id === 'cafe' && cafeOccupiedCount > 0 && (
                  <span
                    className={
                      sidebarCollapsed
                        ? 'absolute top-1 right-1 px-1 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-teal-100 font-mono-tabular text-[10px] text-teal-800 font-semibold'
                        : 'font-mono-tabular text-xs text-teal-700 font-semibold shrink-0 ml-2'
                    }
                  >
                    {cafeOccupiedCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div
          className={`border-t border-slate-200 text-xs text-slate-500 space-y-2 ${
            sidebarCollapsed ? 'p-2' : 'p-4'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="space-y-1">
              <p className="font-medium text-slate-700 truncate">{store.settings.storeName}</p>
              <p className="truncate">
                HĐĐT: {store.eInvoiceConfig.provider.toUpperCase()} · MST{' '}
                <span className="font-mono-tabular">
                  {store.eInvoiceConfig.sellerTaxCode || 'Chưa nhập'}
                </span>
              </p>
            </div>
          )}
        </div>

        {/* Drag-to-resize right handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Kéo để thay đổi độ rộng thanh menu"
          aria-valuenow={effectiveSidebarWidth}
          aria-valuemin={SIDEBAR_COLLAPSED_WIDTH}
          aria-valuemax={380}
          tabIndex={0}
          onPointerDown={handleStartSidebarResize}
          onDoubleClick={() => setSidebarCollapsed((prev) => !prev)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              if (!sidebarCollapsed && sidebarWidth <= 190) {
                setSidebarCollapsed(true);
              } else if (!sidebarCollapsed) {
                setSidebarWidth((w) => clampSidebarWidth(w - 16));
              }
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              if (sidebarCollapsed) {
                setSidebarCollapsed(false);
              } else {
                setSidebarWidth((w) => clampSidebarWidth(w + 16));
              }
            }
          }}
          title="Kéo trái/phải để thu gọn hoặc kéo rộng menu · Nhấp đúp để thu gọn/mở rộng"
          className="absolute top-0 bottom-0 -right-1 w-2 cursor-col-resize z-20 group flex items-center justify-center touch-none"
        >
          <div
            className={`w-0.5 h-full transition-colors ${
              isResizingSidebar
                ? 'bg-teal-600'
                : 'bg-transparent group-hover:bg-teal-500/70'
            }`}
          />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-full bg-white border-r border-slate-200 flex flex-col z-50">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-base font-bold text-slate-900 truncate">
                {store.settings.storeName}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Đóng menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="p-3 space-y-1 flex-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectView(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md transition-colors ${
                      active
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden shrink-0 min-w-[38px] min-h-[38px] flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
              aria-label="Mở menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-sm sm:text-base font-semibold text-slate-900 truncate min-w-0">
              {VIEW_TITLES[activeView]}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {(store.hasPermission('pos') ||
              store.hasPermission('reports') ||
              store.hasPermission('cashbook')) && (
              <div className="hidden xl:flex items-center gap-2 text-xs text-slate-600 font-mono-tabular pr-3 mr-1 border-r border-slate-200">
                <span>Hôm nay:</span>
                <span className="font-semibold text-slate-900">{todaySummary.count} đơn</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-teal-700">{formatVND(todaySummary.revenue)}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => handleSelectView('staff')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                store.activeShift
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
              title="Quản lý Check-in / Check-out ca làm việc"
            >
              <Clock className="w-3.5 h-3.5" />
              {store.activeShift
                ? `${store.activeShift.shiftLabel} · ${formatTimeOnly(store.activeShift.checkInAt)}`
                : 'Check-in ca'}
            </button>

            <button
              type="button"
              onClick={() => setOperatorModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              title="Đổi nhân viên trực hoặc khoá ca bằng PIN"
              aria-label={`Đổi nhân viên (${store.currentStaff.name})`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="hidden sm:inline max-w-[110px] truncate">
                {store.currentStaff.name}
              </span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 whitespace-nowrap shrink-0"
              title="Đăng xuất về màn hình đăng nhập"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Đăng xuất</span>
            </button>

            {activeView === 'pos' ? (
              <button
                type="button"
                onClick={() => openHardwareModal('receipt')}
                className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                aria-label="Thiết bị quầy"
              >
                <Printer className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span className="hidden sm:inline">Thiết bị quầy</span>
              </button>
            ) : store.hasPermission('pos') ? (
              <button
                type="button"
                onClick={() => handleSelectView('pos')}
                className="px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
              >
                <span className="sm:hidden">Bán hàng</span>
                <span className="hidden sm:inline">Mở quầy bán hàng</span>
              </button>
            ) : null}
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-[1440px] w-full mx-auto space-y-4 overflow-x-clip safe-pb">
          {store.storageWarning && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>{store.storageWarning}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectView('reports')}
                  className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded hover:bg-amber-100"
                >
                  Sao lưu JSON ngay
                </button>
                <button
                  type="button"
                  onClick={store.clearStorageWarning}
                  className="p-1 text-amber-700 hover:text-amber-950"
                  aria-label="Ẩn cảnh báo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {externalScanNotice && (
            <div className="bg-teal-50 border border-teal-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-teal-900">
                <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                <span>{externalScanNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setExternalScanNotice('')}
                className="p-1 text-teal-700 hover:text-teal-950"
                aria-label="Ẩn thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeView === 'pos' && (
            <PosView
              key={`pos-${resetEpoch}`}
              products={store.products}
              customers={store.customers}
              cart={store.cart}
              parkedOrders={store.parkedOrders}
              settings={store.settings}
              eInvoiceConfig={store.eInvoiceConfig}
              onAddToCart={store.addToCart}
              onAddCustomItem={store.addCustomCartItem}
              onUpdateCartQuantity={store.updateCartQuantity}
              onToggleCartUnitMode={store.toggleCartItemUnitMode}
              onRemoveFromCart={store.removeFromCart}
              onClearCart={store.clearCart}
              onParkOrder={store.parkCurrentOrder}
              onResumeParkedOrder={store.resumeParkedOrder}
              onDeleteParkedOrder={store.deleteParkedOrder}
              onAddCustomer={store.addCustomer}
              onCompleteSale={store.completeSale}
              onReceiptCreated={handleReceiptCreated}
              onOpenCameraScanner={() => setCameraModalOpen(true)}
              onOpenHardwareModal={() => openHardwareModal('receipt')}
              onPrintTransferQr={(p) => void handlePrintTransferQr(p)}
              onOpenBankSettings={
                store.hasPermission('reports') ? () => handleSelectView('reports') : undefined
              }
              onToggleAutoEInvoice={
                store.hasPermission('einvoice')
                  ? (enabled) =>
                      store.updateEInvoiceConfig({
                        ...store.eInvoiceConfig,
                        autoIssueOnCheckout: enabled,
                      })
                  : undefined
              }
              onOpenEInvoiceSettings={
                store.hasPermission('einvoice') ? () => handleSelectView('einvoice') : undefined
              }
              onOpenInventory={
                store.hasPermission('inventory') ? () => handleSelectView('inventory') : undefined
              }
              speakerEnabled={devices.hardware.speakerEnabled}
              systemSpeakerAutoMuted={devices.systemSpeakerAutoMuted}
              onToggleSpeaker={(enabled) => devices.updateHardware({ speakerEnabled: enabled })}
              autoCheckoutAndPrintOnBankPayment={devices.hardware.autoCheckoutAndPrintOnBankPayment}
              onToggleAutoCheckoutAndPrint={(enabled) =>
                devices.updateHardware({ autoCheckoutAndPrintOnBankPayment: enabled })
              }
              consumedBankEventIds={devices.consumedBankEventIds}
              onConsumeBankEvent={devices.markBankPaymentConsumed}
              hasAnnouncedBankEvent={devices.hasAnnouncedBankEvent}
              onAnnounceTransferAmount={({ amount, reference }) => {
                void devices
                  .announcePaymentReceived({
                    amount,
                    storeName: store.settings.storeName,
                    paymentMethod: 'transfer',
                    reference,
                    force: true,
                  })
                  .then((res) => {
                    if (res.spoken) {
                      showNotice(`Loa: "${res.message}"`, 2800);
                    } else if (res.systemMuted) {
                      showNotice(res.message, 2800);
                    }
                  });
              }}
              recentBankPayments={devices.recentBankPayments}
              modalOpen={Boolean(
                selectedReceipt ||
                  transferQrSlip ||
                  hardwareModalOpen ||
                  cameraModalOpen ||
                  resetModalOpen ||
                  operatorModalOpen ||
                  commandPaletteOpen
              )}
              hideCameraScanner={devices.shouldHideCameraScanner}
              hidAutoBurstFlush={devices.hardware.hidAutoBurstFlush}
              onNotifyPhysicalScanner={(code) => devices.notifyHidScannerActivity(code)}
              payosConfigured={Boolean(devices.payosStatus?.configured)}
              usePayosDynamicQr={devices.hardware.usePayosDynamicQr}
              onCreatePayOSQr={devices.createPayOSQr}
              onCheckPayOSStatus={devices.checkPayOSOrderStatus}
              onOpenPayOSSetup={() => openHardwareModal('speaker')}
            />
          )}

          {activeView === 'cafe' && cafeEnabled && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <CafeView
                key={`cafe-${resetEpoch}`}
                menu={store.cafeMenu}
                toppings={store.cafeToppings}
                tables={store.cafeTables}
                orders={store.cafeOrders}
                customers={store.customers}
                onAddMenuItem={store.addCafeMenuItem}
                onUpdateMenuItem={store.updateCafeMenuItem}
                onDeleteMenuItem={store.deleteCafeMenuItem}
                onAddTopping={store.addCafeTopping}
                onDeleteTopping={store.deleteCafeTopping}
                onAddTable={store.addCafeTable}
                onRemoveTable={store.removeCafeTable}
                onUpsertOrder={store.upsertCafeTableOrder}
                onClearOrder={store.clearCafeTableOrder}
                onMoveOrMergeTable={store.moveOrMergeCafeTable}
                onCheckout={store.completeCafeCheckout}
                onReceiptCreated={handleReceiptCreated}
              />
            </Suspense>
          )}

          {activeView === 'inventory' && (
            <InventoryView
              key={`inventory-${resetEpoch}`}
              products={store.products}
              stockIns={store.stockIns}
              stockAdjustments={store.stockAdjustments}
              settings={store.settings}
              onAddProduct={store.addProduct}
              onUpdateProduct={store.updateProduct}
              onRestockProduct={store.restockProduct}
              onAdjustStock={store.adjustProductStock}
              onDeleteProduct={store.deleteProduct}
              onPrintTags={(tagItems, codeType, options) =>
                devices.printPriceTagsDirect({
                  products: tagItems,
                  settings: store.settings,
                  codeType,
                  tagKind: options?.tagKind,
                  labelSize: options?.labelSize,
                  customWidthMm: options?.customWidthMm,
                  customHeightMm: options?.customHeightMm,
                })
              }
              onSaveTagsPdf={(tagItems, codeType, options) =>
                devices.savePriceTagsAsPdf({
                  products: tagItems,
                  settings: store.settings,
                  codeType,
                  tagKind: options?.tagKind,
                  labelSize: options?.labelSize,
                  customWidthMm: options?.customWidthMm,
                  customHeightMm: options?.customHeightMm,
                })
              }
              labelKind={devices.hardware.labelKind}
              labelSize={devices.hardware.labelSize}
              labelCustomWidthMm={devices.hardware.labelCustomWidthMm}
              labelCustomHeightMm={devices.hardware.labelCustomHeightMm}
              onUpdateLabelConfig={(patch) => devices.updateHardware(patch)}
              scannedBarcode={inventoryScanEvent}
              onOpenCameraScanner={() => setCameraModalOpen(true)}
              hideCameraScanner={devices.shouldHideCameraScanner}
              hidAutoBurstFlush={devices.hardware.hidAutoBurstFlush}
              onNotifyPhysicalScanner={(code) => devices.notifyHidScannerActivity(code)}
              initialAlertFilter={inventoryAlertSeed.filter}
              initialAlertFilterSeq={inventoryAlertSeed.seq}
            />
          )}

          {activeView === 'invoices' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <InvoicesView
                key={`invoices-${resetEpoch}`}
                invoices={store.invoices}
                onViewInvoice={(invoice) => setSelectedReceiptId(invoice.id)}
                onPrintInvoice={handleQuickPrintInvoice}
              />
            </Suspense>
          )}

          {activeView === 'einvoice' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <EInvoiceView
                key={`einvoice-${resetEpoch}`}
                config={store.eInvoiceConfig}
                settings={store.settings}
                invoices={store.invoices}
                onUpdateConfig={store.updateEInvoiceConfig}
                onIssueEInvoice={store.issueEInvoice}
              />
            </Suspense>
          )}

          {activeView === 'credit' && (
            <CreditLedgerView
              key={`credit-${resetEpoch}`}
              customers={store.customers}
              debtTransactions={store.debtTransactions}
              settings={store.settings}
              onAddCustomer={store.addCustomer}
              onUpdateCustomer={store.updateCustomer}
              onDeleteCustomer={store.deleteCustomer}
              onAddManualDebtCharge={store.addManualDebtCharge}
              onRecordDebtPayment={store.recordDebtPayment}
              onPrintTransferQr={(p) => void handlePrintTransferQr(p)}
              recentBankPayments={devices.recentBankPayments}
              consumedBankEventIds={devices.consumedBankEventIds}
              onConsumeBankEvent={devices.markBankPaymentConsumed}
              hasAnnouncedBankEvent={devices.hasAnnouncedBankEvent}
              payosConfigured={Boolean(devices.payosStatus?.configured)}
              usePayosDynamicQr={devices.hardware.usePayosDynamicQr}
              onCreatePayOSQr={devices.createPayOSQr}
              onCheckPayOSStatus={devices.checkPayOSOrderStatus}
              onOpenPayOSSetup={() => openHardwareModal('speaker')}
              onPaymentCollected={({ amount, paymentMethod, customerName, skipSpeaker }) => {
                if (skipSpeaker) return;
                void devices.announcePaymentReceived({
                  amount,
                  storeName: store.settings.storeName,
                  paymentMethod,
                  reference: `THU NO ${customerName}`,
                });
              }}
            />
          )}

          {activeView === 'cashbook' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <CashbookView
                key={`cashbook-${resetEpoch}`}
                invoices={store.invoices}
                debtTransactions={store.debtTransactions}
                cashbookEntries={store.cashbookEntries}
                shiftClosings={store.shiftClosings}
                activeShift={store.activeShift}
                currentStaff={store.currentStaff}
                settings={store.settings}
                onAddEntry={store.addCashbookEntry}
                onDeleteEntry={store.deleteCashbookEntry}
                onCheckInShift={store.checkInShift}
                onCloseShift={store.closeShift}
                onUpdateOpeningCash={store.updateOpeningCash}
              />
            </Suspense>
          )}

          {activeView === 'staff' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <StaffShiftView
                key={`staff-${resetEpoch}`}
                staffMembers={store.staffMembers}
                currentStaff={store.currentStaff}
                canManageStaff={store.hasPermission('staffAdmin')}
                canManageCashbook={store.hasPermission('cashbook')}
                activeShift={store.activeShift}
                shiftClosings={store.shiftClosings}
                invoices={store.invoices}
                debtTransactions={store.debtTransactions}
                cashbookEntries={store.cashbookEntries}
                settings={store.settings}
                onOpenSwitchModal={() => setOperatorModalOpen(true)}
                onCheckInShift={store.checkInShift}
                onCloseShift={store.closeShift}
                onAddStaffMember={store.addStaffMember}
                onUpdateStaffMember={store.updateStaffMember}
                onDeleteStaffMember={store.deleteStaffMember}
              />
            </Suspense>
          )}

          {activeView === 'reports' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <ReportsView
                key={`reports-${resetEpoch}`}
                products={store.products}
                invoices={store.invoices}
                customers={store.customers}
                cashbookEntries={store.cashbookEntries}
                settings={store.settings}
                onUpdateSettings={store.updateSettings}
                onExportBackup={store.exportBackupJson}
                onImportBackup={handleImportBackup}
                onOpenResetModal={() => setResetModalOpen(true)}
                onOpenHardwareModal={() => openHardwareModal('receipt')}
                printerLabel={devices.printerLabel}
                printerConnected={devices.printerConnected}
                onOpenWindowsUpdateModal={() => void handleOneClickSystemUpdate()}
                localStorageMeta={store.localStorageMeta}
                onLinkWindowsFolder={store.linkWindowsBackupFolder}
                onUnlinkWindowsFolder={store.unlinkWindowsBackupFolder}
                onOpenWindowsDataFolder={store.openWindowsDataFolder}
                onNavigateInventory={(filter) => {
                  if (!store.hasPermission('inventory')) return;
                  setInventoryAlertSeed((prev) => ({ filter, seq: prev.seq + 1 }));
                  handleSelectView('inventory');
                }}
                onNavigateCredit={() => {
                  if (!store.hasPermission('credit')) return;
                  handleSelectView('credit');
                }}
                isAdmin={isAdmin}
                cafeOccupiedCount={cafeOccupiedCount}
                adminEnvToken={adminEnvToken}
                onAdminEnvTokenChange={setAdminEnvToken}
                hasExeUpdate={Boolean(
                  exeUpdaterState &&
                    (exeUpdaterState.status === 'available' || exeUpdaterState.status === 'ready')
                )}
                exeUpdateVersion={exeUpdaterState?.availableVersion ?? null}
                systemUpdateState={systemUpdateState}
              />
            </Suspense>
          )}

          {activeView === 'guide' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <GuideView
                onNavigate={handleSelectView}
                onOpenHardwareModal={() => openHardwareModal('receipt')}
                onOpenCameraScanner={
                  devices.shouldHideCameraScanner ? undefined : () => setCameraModalOpen(true)
                }
                onOpenResetModal={
                  store.hasPermission('reports') ? () => setResetModalOpen(true) : undefined
                }
              />
            </Suspense>
          )}
        </main>
      </div>

      <ReceiptModal
        invoice={selectedReceipt}
        settings={store.settings}
        paperSize={devices.hardware.paperSize}
        printerLabel={devices.printerLabel}
        onPaperSizeChange={(size) => devices.updateHardware({ paperSize: size })}
        onPrintInvoice={(inv) => devices.printInvoiceDirect(inv, store.settings)}
        onSavePdf={(inv) => devices.saveInvoiceAsPdf(inv, store.settings)}
        onClose={() => setSelectedReceiptId(null)}
        onVoidInvoice={store.hasPermission('voidInvoice') ? store.voidInvoice : undefined}
        onIssueEInvoice={
          store.hasPermission('einvoice') ? (inv) => store.issueEInvoice(inv) : undefined
        }
      />

      <TransferQrModal
        slip={transferQrSlip}
        settings={store.settings}
        paperSize={devices.hardware.paperSize}
        recentBankPayments={devices.recentBankPayments}
        onSelectAccount={(accountId) =>
          setTransferQrSlip((prev) => (prev ? { ...prev, accountId } : prev))
        }
        onClose={() => setTransferQrSlip(null)}
        onPrintAgain={() => {
          if (transferQrSlip) {
            void handlePrintTransferQr({
              amount: transferQrSlip.amount,
              reference: transferQrSlip.reference,
              accountId: transferQrSlip.accountId,
            });
          }
        }}
        onSavePdf={(s) => {
          const filename = devices.saveTransferQrAsPdf({
            settings: store.settings,
            amount: s.amount,
            reference: s.reference,
            accountId: s.accountId,
          });
          setTransferQrSlip((prev) =>
            prev ? { ...prev, notice: `Đã tải xuống tệp PDF: ${filename}` } : prev
          );
        }}
      />

      {hardwareModalOpen && (
        <Suspense fallback={null}>
          <HardwareModal
            isOpen={hardwareModalOpen}
            initialTab={hardwareModalTab}
            onClose={() => setHardwareModalOpen(false)}
            hardware={devices.hardware}
            printerLabel={devices.printerLabel}
            printerConnected={devices.printerConnected}
            labelPrinterLabel={devices.labelPrinterLabel}
            labelPrinterConnected={devices.labelPrinterConnected}
            serialScannerConnected={devices.serialScannerConnected}
            physicalScannerDetected={devices.physicalScannerDetected}
            physicalScannerSource={devices.physicalScannerSource}
            shouldHideCameraScanner={devices.shouldHideCameraScanner}
            lastScannedCode={devices.lastScannedCode}
            statusMsg={devices.hardwareStatusMsg}
            detected={devices.detected}
            networkInfo={devices.networkInfo}
            suppressPrintNode={Boolean(selectedReceipt || transferQrSlip)}
            lanPrinters={devices.lanPrinters}
            lanScanning={devices.lanScanning}
            speakerHasToken={devices.speakerHasToken}
            lastSpeakerNotice={devices.lastSpeakerNotice}
            recentBankPayments={devices.recentBankPayments}
            bankWebhookHasSecret={devices.bankWebhookHasSecret}
            payosStatus={devices.payosStatus}
            settings={store.settings}
            onUpdateHardware={devices.updateHardware}
            onScanDevices={() => void devices.refreshDetectedDevices({ autoReconnect: true, announce: true })}
            onScanLanNetwork={(subnetPrefix, port) => void devices.scanLanNetwork(subnetPrefix, port)}
            onTestLanPrinter={(host, port) => devices.testLanPrinter(host, port)}
            onActivateLanReceiptPrinter={(host, port) => devices.activateLanReceiptPrinter(host, port)}
            onActivateLanLabelPrinter={(host, port) => devices.activateLanLabelPrinter(host, port)}
            onConnectSerialPrinter={() => void devices.connectSerialPrinter()}
            onConnectUsbPrinter={() => void devices.connectUsbPrinter()}
            onDisconnectPrinter={() => void devices.disconnectPrinter()}
            onConnectLabelUsbPrinter={() => void devices.connectLabelUsbPrinter()}
            onConnectLabelSerialPrinter={() => void devices.connectLabelSerialPrinter()}
            onDisconnectLabelPrinter={() => void devices.disconnectLabelPrinter()}
            onPrintTest={() => void devices.printTestPage(store.settings)}
            onPrintLabelTest={() => void devices.printLabelTestPage(store.settings)}
            onSaveTestPdf={() => void devices.saveTestPdfDirect(store.settings)}
            onConnectHidScanner={() => void devices.connectHidScanner()}
            onResetHidScanner={devices.resetHidScannerDetection}
            onConnectSerialScanner={() => void devices.connectSerialScanner()}
            onDisconnectSerialScanner={() => void devices.disconnectSerialScanner()}
            onOpenCameraScanner={() => {
              setHardwareModalOpen(false);
              setCameraModalOpen(true);
            }}
            onSaveSpeakerToken={(token) => devices.saveSpeakerToken(token)}
            onClearSpeakerToken={() => void devices.clearSpeakerToken()}
            onTestSpeaker={() => void devices.testSpeaker(store.settings)}
            onSaveBankWebhookSecret={(secret) => devices.saveBankWebhookSecret(secret)}
            onClearBankWebhookSecret={() => void devices.clearBankWebhookSecret()}
            systemSpeakerAutoMuted={devices.systemSpeakerAutoMuted}
            onSavePayOSConfig={devices.savePayOSConfig}
            onClearPayOSConfig={() => void devices.clearPayOSConfig()}
            onConfirmPayOSWebhook={devices.confirmPayOSWebhook}
            onTestPayOSWebhook={devices.testPayOSWebhook}
          />
        </Suspense>
      )}

      <OperatorSwitchModal
        isOpen={operatorModalOpen}
        onClose={() => setOperatorModalOpen(false)}
        staffMembers={store.staffMembers}
        currentStaff={store.currentStaff}
        onSwitchOperator={store.switchOperator}
        onOpenStaffAdmin={() => handleSelectView('staff')}
        canManageStaff={store.hasPermission('staffAdmin')}
      />

      {cameraModalOpen && (
        <Suspense fallback={null}>
          <CameraScannerModal
            isOpen={cameraModalOpen}
            onClose={() => setCameraModalOpen(false)}
            onDetected={handleCameraDetected}
          />
        </Suspense>
      )}

      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        visibleViews={visibleNavItems.map((v) => ({ id: v.id, label: v.label }))}
        products={store.products}
        customers={store.customers}
        invoices={store.invoices}
        canAccessPos={store.hasPermission('pos')}
        canAccessCredit={store.hasPermission('credit')}
        canAccessReports={store.hasPermission('reports')}
        onNavigate={handleSelectView}
        onQuickAddToCart={(productId) => {
          store.addToCart(productId, 'unit');
          const prod = store.products.find((p) => p.id === productId);
          handleSelectView('pos');
          if (prod) {
            showNotice(`Đã thêm 1 ${prod.unit} ${prod.name} vào giỏ hàng.`, 2200);
          }
        }}
        onOpenInvoice={(invoiceId) => {
          setSelectedReceiptId(invoiceId);
        }}
        onOpenHardware={() => openHardwareModal('receipt')}
        onOpenUpdateModal={() => void handleOneClickSystemUpdate()}
      />

      <OfflineIndicator isOnline={isOnline} />

      {/* Reset Data Confirmation Modal */}
      {resetModalOpen && store.hasPermission('reports') && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-data-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600" />
                <h3 id="reset-data-title" className="text-sm font-semibold text-slate-900">
                  Reset dữ liệu về ban đầu
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Chọn cách khôi phục dữ liệu bạn muốn thực hiện. Thao tác này sẽ cập nhật trực tiếp
                trên trình duyệt hiện tại (bạn nên tải sao lưu JSON trước nếu cần giữ dữ liệu cũ).
              </p>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleResetBlankAll}
                  className="w-full text-left p-3.5 bg-red-50 border border-red-200 rounded-md hover:bg-red-100/70 transition-colors"
                >
                  <p className="text-xs font-semibold text-red-800">
                    1. Xoá trắng toàn bộ dữ liệu (Về 0 hoàn toàn)
                  </p>
                  <p className="text-[11px] text-red-700 mt-1">
                    Xoá sạch 100% sản phẩm, khách hàng, hoá đơn, công nợ, thu chi, ngân hàng và
                    MST về trạng thái trống hoàn toàn để bạn tự nhập liệu mới cho cửa hàng.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={handleResetFreshStart}
                  className="w-full text-left p-3.5 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <p className="text-xs font-semibold text-slate-900">
                    2. Làm mới sổ bán hàng (Giữ nguyên sản phẩm &amp; cài đặt)
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1">
                    Xoá sạch hoá đơn, công nợ, thu chi và phiếu nhập kho, giữ lại danh mục hàng hoá
                    hiện có để bắt đầu bán từ 0 đ.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={handleResetDemo}
                  className="w-full text-left p-3.5 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <p className="text-xs font-semibold text-slate-900">
                    3. Khôi phục dữ liệu mẫu tham khảo
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1">
                    Nạp lại bộ sản phẩm, hoá đơn và khách hàng mẫu ban đầu để xem thử tính năng.
                  </p>
                </button>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100"
              >
                Huỷ bỏ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
