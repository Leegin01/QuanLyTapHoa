import { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  MapPin,
  Phone,
  ShieldCheck,
  Store,
  UserCheck,
  Users,
} from 'lucide-react';
import { PERMISSION_LABELS, ROLE_LABELS } from '../data/seed';
import { StaffMember, StoreSettings } from '../types/store';

interface LoginScreenProps {
  settings: StoreSettings;
  staffMembers: StaffMember[];
  lastStaffId?: string;
  onLogin: (
    staffId: string,
    pin: string
  ) => { ok: true; staff: StaffMember } | { ok: false; message: string };
}

type LoginTab = 'owner' | 'staff';

export function LoginScreen({
  settings,
  staffMembers,
  lastStaffId,
  onLogin,
}: LoginScreenProps) {
  const activeMembers = useMemo(
    () => staffMembers.filter((m) => m.active),
    [staffMembers]
  );
  const owners = useMemo(
    () => activeMembers.filter((m) => m.role === 'owner'),
    [activeMembers]
  );
  const employees = useMemo(
    () => activeMembers.filter((m) => m.role !== 'owner'),
    [activeMembers]
  );

  const initialTab: LoginTab = useMemo(() => {
    const last = activeMembers.find((m) => m.id === lastStaffId);
    if (last) return last.role === 'owner' ? 'owner' : 'staff';
    return owners.length > 0 ? 'owner' : 'staff';
  }, [activeMembers, lastStaffId, owners.length]);

  const [tab, setTab] = useState<LoginTab>(initialTab);
  const [selectedId, setSelectedId] = useState<string>(() => {
    const last = activeMembers.find((m) => m.id === lastStaffId);
    if (last) return last.id;
    return (owners[0] ?? employees[0])?.id ?? '';
  });
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');

  const listForTab = tab === 'owner' ? owners : employees;

  useEffect(() => {
    if (!listForTab.some((m) => m.id === selectedId)) {
      setSelectedId(listForTab[0]?.id ?? '');
      setPin('');
      setError('');
    }
  }, [listForTab, selectedId]);

  const selectedMember =
    listForTab.find((m) => m.id === selectedId) ?? listForTab[0] ?? null;
  const needsPin = Boolean(selectedMember?.pinHash);

  const handleTabChange = (nextTab: LoginTab) => {
    setTab(nextTab);
    setPin('');
    setError('');
    const nextList = nextTab === 'owner' ? owners : employees;
    if (nextList.length > 0) {
      setSelectedId(nextList[0].id);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) {
      setError('Không có tài khoản khả dụng để đăng nhập.');
      return;
    }
    const res = onLogin(selectedMember.id, pin);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setPin('');
    setError('');
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        {/* Store Header */}
        <div className="bg-teal-800 text-white px-6 py-5 space-y-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <Store className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-teal-100 font-semibold">
                Hệ thống quản lý bán hàng tạp hoá
              </p>
              <h1 className="font-display text-lg font-bold truncate">
                {settings.storeName || 'Quản Lý Tạp Hoá'}
              </h1>
            </div>
          </div>
          {(settings.phone || settings.address) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-teal-100 pt-1">
              {settings.phone && (
                <span className="inline-flex items-center gap-1 font-mono-tabular">
                  <Phone className="w-3 h-3" />
                  {settings.phone}
                </span>
              )}
              {settings.address && (
                <span className="inline-flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="truncate">{settings.address}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Role Tabs: Chủ cửa hàng vs Nhân viên */}
        <div className="px-6 pt-5">
          <div
            className="grid grid-cols-2 gap-2 p-1 bg-slate-100 border border-slate-200 rounded-lg"
            role="tablist"
            aria-label="Loại tài khoản đăng nhập"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'owner'}
              onClick={() => handleTabChange('owner')}
              className={`inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                tab === 'owner'
                  ? 'bg-white text-teal-800 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Chủ cửa hàng ({owners.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'staff'}
              onClick={() => handleTabChange('staff')}
              className={`inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                tab === 'staff'
                  ? 'bg-white text-teal-800 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Nhân viên ({employees.length})</span>
            </button>
          </div>
        </div>

        {/* Account Selection & PIN Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              {tab === 'owner' ? 'Chọn tài khoản Chủ cửa hàng' : 'Chọn tài khoản Nhân viên'}
            </label>

            {listForTab.length === 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                {tab === 'staff'
                  ? 'Chưa có tài khoản nhân viên nào đang hoạt động. Chủ cửa hàng có thể tạo thêm nhân viên trong mục "Nhân viên & Ca".'
                  : 'Không tìm thấy tài khoản Chủ cửa hàng đang hoạt động.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                {listForTab.map((member) => {
                  const isSelected = selectedMember?.id === member.id;
                  const permsText =
                    member.role === 'owner'
                      ? 'Toàn quyền quản trị, báo cáo, phân quyền & cài đặt'
                      : member.permissions.length > 0
                        ? member.permissions
                            .map((p) => PERMISSION_LABELS[p]?.label || p)
                            .join(' · ')
                        : 'Chỉ xem';
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(member.id);
                        setPin('');
                        setError('');
                      }}
                      className={`w-full text-left p-3 rounded-lg border transition-colors flex items-start justify-between gap-3 ${
                        isSelected
                          ? 'bg-teal-50/80 border-teal-600 ring-1 ring-teal-600/20'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <UserCheck
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isSelected ? 'text-teal-700' : 'text-slate-400'
                            }`}
                          />
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {member.name}
                          </span>
                        </div>
                        <p className="text-[11px] font-medium text-teal-800">
                          {ROLE_LABELS[member.role]}
                        </p>
                        <p className="text-[11px] text-slate-500 line-clamp-2">{permsText}</p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border shrink-0 ${
                          member.pinHash
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200'
                        }`}
                      >
                        {member.pinHash ? (
                          <>
                            <KeyRound className="w-3 h-3" />
                            Có PIN
                          </>
                        ) : (
                          'Chưa đặt PIN'
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selectedMember && needsPin && (
            <div className="space-y-1.5">
              <label
                htmlFor="login-pin-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Nhập mã PIN của {selectedMember.name} (4–6 số)
              </label>
              <div className="relative">
                <input
                  id="login-pin-input"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value.replace(/[^\d]/g, ''));
                    setError('');
                  }}
                  placeholder="••••"
                  autoFocus
                  className="w-full pl-3.5 pr-10 py-2.5 text-base font-mono-tabular tracking-widest bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2"
                  aria-label={showPin ? 'Ẩn mã PIN' : 'Hiện mã PIN'}
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {selectedMember && !needsPin && (
            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              Tài khoản này chưa đặt mã PIN — bấm Đăng nhập để vào ca ngay. Chủ cửa hàng có thể cài mã PIN bảo mật (4–6 số) trong mục{' '}
              <strong className="text-slate-800">Nhân viên &amp; Ca</strong>.
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!selectedMember || (needsPin && pin.trim().length < 4)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <LogIn className="w-4 h-4" />
            {tab === 'owner' ? 'Đăng nhập Chủ cửa hàng' : 'Đăng nhập Nhân viên'}
          </button>
        </form>
      </div>
    </div>
  );
}
