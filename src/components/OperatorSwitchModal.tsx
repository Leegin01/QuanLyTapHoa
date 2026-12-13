import { useEffect, useState } from 'react';
import { KeyRound, LogOut, ShieldCheck, UserCheck, X } from 'lucide-react';
import { ROLE_LABELS } from '../data/seed';
import { StaffMember } from '../types/store';

interface OperatorSwitchModalProps {
  isOpen: boolean;
  onClose: () => void;
  staffMembers: StaffMember[];
  currentStaff: StaffMember;
  onSwitchOperator: (
    staffId: string,
    pin: string
  ) => { ok: true; staff: StaffMember } | { ok: false; message: string };
  onOpenStaffAdmin?: () => void;
  canManageStaff?: boolean;
  onLogout?: () => void;
}

export function OperatorSwitchModal({
  isOpen,
  onClose,
  staffMembers,
  currentStaff,
  onSwitchOperator,
  onOpenStaffAdmin,
  canManageStaff = false,
  onLogout,
}: OperatorSwitchModalProps) {
  const [selectedId, setSelectedId] = useState(currentStaff.id);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSelectedId(currentStaff.id);
      setPin('');
      setError('');
    }
  }, [isOpen, currentStaff.id]);

  if (!isOpen) return null;

  const activeMembers = staffMembers.filter((m) => m.active);
  const target = activeMembers.find((m) => m.id === selectedId) ?? activeMembers[0];
  const needsPin = Boolean(target?.pinHash);

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (target.id === currentStaff.id && !target.pinHash) {
      onClose();
      return;
    }
    const res = onSwitchOperator(target.id, pin);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setPin('');
    setError('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Đổi tài khoản nhân viên"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Đổi người trực quầy / Phân quyền
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {activeMembers.map((member) => {
              const isSelected = member.id === selectedId;
              const isCurrent = member.id === currentStaff.id;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(member.id);
                    setPin('');
                    setError('');
                  }}
                  className={`w-full text-left p-3 rounded-md border transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-teal-50 border-teal-500'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5 truncate">
                      <span>{member.name}</span>
                      {isCurrent && (
                        <span className="text-[11px] font-medium text-teal-700">(Đang trực)</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{ROLE_LABELS[member.role]}</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 shrink-0">
                    {member.pinHash ? (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <KeyRound className="w-3.5 h-3.5" />
                        Có PIN
                      </span>
                    ) : (
                      <span className="text-slate-400">Không PIN</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {needsPin && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nhập mã PIN của {target?.name} (4–6 số)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/[^\d]/g, ''));
                  setError('');
                }}
                placeholder="••••"
                className="w-full px-3 py-2 text-sm font-mono-tabular tracking-widest border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                autoFocus
              />
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 flex-wrap">
            <div className="flex items-center gap-3">
              {onOpenStaffAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStaffAdmin();
                  }}
                  className="text-xs font-medium text-teal-700 hover:underline"
                >
                  {canManageStaff ? 'Quản lý nhân viên & ca' : 'Check-in / Check-out ca'}
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLogout();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline"
                >
                  <LogOut className="w-3 h-3" />
                  Đăng xuất
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
              >
                Huỷ
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
              >
                <UserCheck className="w-3.5 h-3.5" />
                Xác nhận
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
