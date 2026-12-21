import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';

export type SystemEnvGroupId = 'github' | 'payment' | 'einvoice';

export interface SystemEnvFieldStatus {
  key: string;
  group: SystemEnvGroupId;
  groupLabel: string;
  label: string;
  type: 'text' | 'password' | 'url';
  isSecret: boolean;
  placeholder: string;
  help?: string;
  configured: boolean;
  source: 'ui' | 'env' | 'none';
  value: string;
  maskedPreview: string;
}

const GROUP_FILTERS: Array<{ id: 'all' | SystemEnvGroupId; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'einvoice', label: 'Hoá đơn điện tử' },
  { id: 'payment', label: 'PayOS & Ngân hàng & Loa' },
  { id: 'github', label: 'GitHub & Cập nhật' },
];

export function SystemEnvPanel() {
  const [fields, setFields] = useState<SystemEnvFieldStatus[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [groupFilter, setGroupFilter] = useState<'all' | SystemEnvGroupId>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clearingKey, setClearingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);

  const syncFromFields = useCallback((rows: SystemEnvFieldStatus[]) => {
    setFields(rows);
    const nextDrafts: Record<string, string> = {};
    for (const row of rows) {
      nextDrafts[row.key] = row.isSecret ? '' : row.value || '';
    }
    setDrafts(nextDrafts);
  }, []);

  const loadEnvVars = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/system/env');
      const data = (await res.json()) as {
        ok?: boolean;
        vars?: SystemEnvFieldStatus[];
        message?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.vars)) {
        setNotice({
          ok: false,
          message: data.message || 'Không thể tải danh sách biến môi trường.',
        });
        return;
      }
      syncFromFields(data.vars);
    } catch {
      setNotice({
        ok: false,
        message: 'Không thể kết nối máy chủ nội bộ để đọc biến môi trường.',
      });
    } finally {
      setLoading(false);
    }
  }, [syncFromFields]);

  useEffect(() => {
    void loadEnvVars();
  }, [loadEnvVars]);

  const configuredCount = useMemo(
    () => fields.filter((f) => f.configured).length,
    [fields]
  );

  const filteredFields = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fields.filter((f) => {
      if (groupFilter !== 'all' && f.group !== groupFilter) return false;
      if (!q) return true;
      return (
        f.key.toLowerCase().includes(q) ||
        f.label.toLowerCase().includes(q) ||
        f.groupLabel.toLowerCase().includes(q)
      );
    });
  }, [fields, groupFilter, search]);

  const handleSaveAll = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const payloadVars: Record<string, string> = {};
      for (const field of fields) {
        const val = drafts[field.key] ?? '';
        if (field.isSecret && !val.trim()) {
          // Leave existing secret unchanged if blank
          continue;
        }
        payloadVars[field.key] = val;
      }
      const res = await fetch('/api/system/env', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vars: payloadVars }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        vars?: SystemEnvFieldStatus[];
        message?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.vars)) {
        setNotice({
          ok: false,
          message: data.message || 'Không thể lưu biến môi trường.',
        });
        return;
      }
      syncFromFields(data.vars);
      setNotice({
        ok: true,
        message: data.message || 'Đã lưu biến môi trường trực tiếp vào hệ thống.',
      });
    } catch {
      setNotice({
        ok: false,
        message: 'Lỗi kết nối khi lưu biến môi trường.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearSingle = async (key: string) => {
    setClearingKey(key);
    setNotice(null);
    try {
      const res = await fetch(`/api/system/env/${encodeURIComponent(key)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        vars?: SystemEnvFieldStatus[];
        message?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.vars)) {
        setNotice({
          ok: false,
          message: data.message || `Không thể xoá biến ${key}.`,
        });
        return;
      }
      syncFromFields(data.vars);
      setNotice({
        ok: true,
        message: data.message || `Đã xoá giá trị biến ${key}.`,
      });
    } catch {
      setNotice({
        ok: false,
        message: `Không thể kết nối máy chủ khi xoá ${key}.`,
      });
    } finally {
      setClearingKey(null);
    }
  };

  return (
    <section
      aria-labelledby="system-env-heading"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 id="system-env-heading" className="text-sm font-semibold text-slate-900">
              Cấu hình Biến môi trường hệ thống (Environment Variables)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Nhập trực tiếp các khoá API (Hoá đơn điện tử, PayOS, Ngân hàng, Loa Wi-Fi, GitHub) ngay
            trong hệ thống, áp dụng tức thì và lưu cục bộ trên máy.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <span className="text-xs font-mono-tabular text-slate-600 bg-slate-100 px-2.5 py-1 rounded">
            Đã cấu hình: {configuredCount}/{fields.length}
          </span>
          <button
            type="button"
            onClick={() => void loadEnvVars()}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Tải lại
          </button>
          <button
            type="button"
            onClick={() => void handleSaveAll()}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Đang lưu...' : 'Lưu biến môi trường'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {GROUP_FILTERS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupFilter(g.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                groupFilter === g.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên biến (VD: PAYOS, MISA, GITHUB...)"
            aria-label="Tìm biến môi trường"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
          />
        </div>
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2.5 rounded-md border text-xs font-medium flex items-center gap-2 ${
            notice.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {notice.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{notice.message}</span>
        </div>
      )}

      {/* Horizontal-scrollable structured table for easy reading */}
      <div className="border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto overflow-y-auto max-h-[420px]">
          <table className="w-full min-w-[820px] text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
              <tr className="text-xs font-medium text-slate-600">
                <th className="py-2.5 px-3.5">Tên biến (Key)</th>
                <th className="py-2.5 px-3.5">Nhóm chức năng</th>
                <th className="py-2.5 px-3.5">Giá trị nhập trực tiếp</th>
                <th className="py-2.5 px-3.5">Trạng thái</th>
                <th className="py-2.5 px-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading && fields.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Đang tải danh sách biến môi trường...
                  </td>
                </tr>
              ) : filteredFields.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Không có biến môi trường nào khớp từ khoá tìm kiếm.
                  </td>
                </tr>
              ) : (
                filteredFields.map((field) => {
                  const isRevealed = Boolean(revealed[field.key]);
                  const inputType =
                    field.isSecret && !isRevealed ? 'password' : field.type === 'url' ? 'url' : 'text';
                  const draftVal = drafts[field.key] ?? '';
                  const placeholderText =
                    field.isSecret && field.configured
                      ? `Đã lưu (${field.maskedPreview}) · nhập mới để thay thế`
                      : field.placeholder;

                  return (
                    <tr key={field.key} className="hover:bg-slate-50/70 align-top">
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <p className="font-mono-tabular font-semibold text-slate-900">{field.key}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{field.label}</p>
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-600 whitespace-nowrap">
                        {field.groupLabel}
                      </td>
                      <td className="py-2.5 px-3.5 min-w-[280px]">
                        <div className="flex items-center gap-1.5">
                          <input
                            type={inputType}
                            value={draftVal}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }))
                            }
                            placeholder={placeholderText}
                            aria-label={field.key}
                            autoComplete="off"
                            className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                          />
                          {field.isSecret && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealed((prev) => ({
                                  ...prev,
                                  [field.key]: !prev[field.key],
                                }))
                              }
                              title={isRevealed ? 'Ẩn giá trị đang nhập' : 'Hiện giá trị đang nhập'}
                              aria-label={isRevealed ? `Ẩn ${field.key}` : `Hiện ${field.key}`}
                              className="p-1.5 text-slate-500 hover:text-slate-900 bg-slate-50 border border-slate-200 rounded shrink-0"
                            >
                              {isRevealed ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                        {field.help && (
                          <p className="text-[11px] text-slate-400 mt-1">{field.help}</p>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {field.configured ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            {field.source === 'ui' ? 'Đã nhập trong app' : 'Từ máy chủ'}
                          </span>
                        ) : (
                          <span className="text-slate-400">Chưa cấu hình</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        {field.configured && (
                          <button
                            type="button"
                            disabled={clearingKey === field.key || saving}
                            onClick={() => void handleClearSingle(field.key)}
                            title={`Xoá biến ${field.key} đã lưu`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100 disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            {clearingKey === field.key ? 'Đang xoá...' : 'Xoá'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
