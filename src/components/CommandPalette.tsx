import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  BookUser,
  Coffee,
  FileCheck2,
  Package,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingCart,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ActiveView, Customer, Invoice, Product } from '../types/store';
import { formatDateTime, formatVND } from '../utils/format';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  visibleViews: Array<{ id: ActiveView; label: string }>;
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  canAccessPos: boolean;
  canAccessCredit: boolean;
  canAccessReports: boolean;
  onNavigate: (view: ActiveView) => void;
  onQuickAddToCart: (productId: string) => void;
  onOpenInvoice: (invoiceId: string) => void;
  onOpenHardware: () => void;
  onOpenUpdateModal: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  trailing?: string;
  icon: typeof Search;
  action: () => void;
}

const VIEW_ICONS: Record<ActiveView, typeof Search> = {
  pos: ShoppingCart,
  cafe: Coffee,
  inventory: Package,
  invoices: ReceiptText,
  einvoice: FileCheck2,
  credit: BookUser,
  cashbook: Wallet,
  staff: Users,
  reports: BarChart3,
  guide: BookOpen,
};

export function CommandPalette({
  isOpen,
  onClose,
  visibleViews,
  products,
  customers,
  invoices,
  canAccessPos,
  canAccessCredit,
  canAccessReports,
  onNavigate,
  onQuickAddToCart,
  onOpenInvoice,
  onOpenHardware,
  onOpenUpdateModal,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    // 1. Navigation items
    for (const v of visibleViews) {
      if (q && !v.label.toLowerCase().includes(q) && !v.id.toLowerCase().includes(q)) {
        continue;
      }
      list.push({
        id: `nav-${v.id}`,
        group: 'Chuyển nhanh phân hệ',
        title: v.label,
        subtitle: 'Mở màn hình chức năng',
        icon: VIEW_ICONS[v.id] ?? ArrowRight,
        action: () => {
          onNavigate(v.id);
          onClose();
        },
      });
    }

    // 2. Quick System actions
    if (!q || 'máy in thiết bị quét loa lan wifi'.includes(q) || 'thiet bi'.includes(q)) {
      list.push({
        id: 'act-hardware',
        group: 'Thao tác nhanh',
        title: 'Thiết bị quầy (Máy in, Quét mã, Loa)',
        subtitle: 'Mở cài đặt kết nối phần cứng',
        icon: Printer,
        action: () => {
          onClose();
          onOpenHardware();
        },
      });
    }
    if (canAccessReports && (!q || 'cập nhật hệ thống phien ban'.includes(q))) {
      list.push({
        id: 'act-update',
        group: 'Thao tác nhanh',
        title: 'Kiểm tra cập nhật hệ thống',
        subtitle: 'Đi tới mục Báo cáo & Cài đặt',
        icon: RefreshCw,
        action: () => {
          onClose();
          onOpenUpdateModal();
        },
      });
    }

    // 3. Matching products (add to cart immediately if permitted)
    if (canAccessPos) {
      const matchedProducts = products
        .filter((p) => {
          if (!q) return p.stock > 0;
          return (
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
          );
        })
        .slice(0, q ? 8 : 4);

      for (const p of matchedProducts) {
        list.push({
          id: `prod-${p.id}`,
          group: 'Sản phẩm (Thêm nhanh vào giỏ bán hàng)',
          title: p.name,
          subtitle: `${p.sku} · ${p.category} · Tồn ${p.stock} ${p.unit}`,
          trailing: formatVND(p.sellPrice),
          icon: Package,
          action: () => {
            onQuickAddToCart(p.id);
            onClose();
          },
        });
      }
    }

    // 4. Matching customers (debt lookup)
    if (canAccessCredit && q) {
      const matchedCustomers = customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.phone.toLowerCase().includes(q) ||
            c.address.toLowerCase().includes(q)
        )
        .slice(0, 5);

      for (const c of matchedCustomers) {
        list.push({
          id: `cust-${c.id}`,
          group: 'Khách hàng / Sổ nợ',
          title: c.name,
          subtitle: c.phone || c.address || 'Khách quen',
          trailing: c.balance > 0 ? `Nợ ${formatVND(c.balance)}` : 'Không nợ',
          icon: BookUser,
          action: () => {
            onNavigate('credit');
            onClose();
          },
        });
      }
    }

    // 5. Recent invoices
    const matchedInvoices = invoices
      .filter((inv) => {
        if (!q) return false;
        return (
          inv.id.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          (inv.buyerCompany ?? '').toLowerCase().includes(q)
        );
      })
      .slice(0, 5);

    for (const inv of matchedInvoices) {
      list.push({
        id: `inv-${inv.id}`,
        group: 'Hoá đơn',
        title: `${inv.id} · ${inv.buyerCompany || inv.customerName}`,
        subtitle: formatDateTime(inv.createdAt),
        trailing: formatVND(inv.totalAmount),
        icon: ReceiptText,
        action: () => {
          onClose();
          onOpenInvoice(inv.id);
        },
      });
    }

    return list;
  }, [
    query,
    visibleViews,
    products,
    customers,
    invoices,
    canAccessPos,
    canAccessCredit,
    canAccessReports,
    onNavigate,
    onQuickAddToCart,
    onOpenInvoice,
    onOpenHardware,
    onOpenUpdateModal,
    onClose,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const safeIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(Math.max(0, items.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[safeIndex];
      if (target) target.action();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  let lastGroup = '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 pt-[10vh] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tìm nhanh toàn hệ thống"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[75vh]">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 bg-white">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Tìm màn hình, sản phẩm (SKU/tên), khách nợ, mã hoá đơn..."
            aria-label="Tìm nhanh toàn hệ thống"
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none bg-transparent"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng tìm nhanh"
            className="p-1 text-slate-400 hover:text-slate-800 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              Không tìm thấy kết quả phù hợp cho &ldquo;{query}&rdquo;.
            </p>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === safeIndex;
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              return (
                <div key={item.id}>
                  {showGroup && (
                    <p className="px-3 pt-2 pb-1 text-[11px] font-medium text-slate-500">
                      {item.group}
                    </p>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={item.action}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left rounded-md transition-colors ${
                      isSelected ? 'bg-teal-50 text-teal-900' : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? 'text-teal-700' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-500 truncate font-mono-tabular">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    {item.trailing && (
                      <span className="text-xs font-mono-tabular font-semibold text-slate-700 whitespace-nowrap shrink-0">
                        {item.trailing}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-[11px] text-slate-500">
          <span>↑↓ để chọn · Enter để mở · Esc để đóng</span>
          <span className="font-mono-tabular">Ctrl + K</span>
        </div>
      </div>
    </div>
  );
}
