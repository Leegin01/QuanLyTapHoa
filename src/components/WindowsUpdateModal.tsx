import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  RefreshCw,
  Save,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { StoreSettings } from '../types/store';

interface GitHubCheckInfo {
  ok: boolean;
  repoSlug: string;
  repoUrl: string;
  branch: string;
  localVersion: string;
  localCommitSha: string | null;
  localGitAvailable: boolean;
  remoteVersion: string | null;
  latestCommitSha: string | null;
  latestCommitShort: string | null;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
  latestCommitAuthor: string | null;
  defaultBranch: string | null;
  hasUpdate: boolean;
  zipDownloadUrl: string;
  message: string;
}

export function OfflineIndicator({ isOnline }: { isOnline: boolean }) {
  if (isOnline) return null;
  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        Đang chạy ngoại tuyến (Offline) — Bán hàng &amp; lưu dữ liệu nội bộ vẫn hoạt động bình thường.
      </span>
    </div>
  );
}

interface WindowsUpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  canUpdateSystem: boolean;
  settings: StoreSettings;
  onUpdateSettings: (next: StoreSettings) => void;
  onRefreshServiceWorker: () => Promise<void>;
}

const DEFAULT_REPO = 'Leegin01/QuanLyTapHoa';

export function WindowsUpdateModal({
  isOpen,
  onClose,
  canUpdateSystem,
  settings,
  onUpdateSettings,
  onRefreshServiceWorker,
}: WindowsUpdateModalProps) {
  const [repoInput, setRepoInput] = useState(settings.githubRepo?.trim() || DEFAULT_REPO);
  const [branchInput, setBranchInput] = useState(settings.githubBranch?.trim() || 'main');
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [hasServerToken, setHasServerToken] = useState<boolean | null>(null);
  const [githubTokenInput, setGithubTokenInput] = useState('');
  const [showGithubToken, setShowGithubToken] = useState(false);
  const [savingGithubToken, setSavingGithubToken] = useState(false);
  const [checkInfo, setCheckInfo] = useState<GitHubCheckInfo | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setErrorMsg('');
    setStatusMsg('');
    fetch('/api/system/github-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { hasToken?: boolean; configuredRepo?: string; defaultRepo?: string } | null) => {
        if (cancelled || !data) return;
        setHasServerToken(Boolean(data.hasToken));
        const fallbackRepo = data.configuredRepo || data.defaultRepo || DEFAULT_REPO;
        setRepoInput((prev) => (prev.trim() ? prev : fallbackRepo));
      })
      .catch(() => {
        if (!cancelled) setHasServerToken(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const saveRepoToSettings = (repoVal: string, branchVal: string) => {
    if (!canUpdateSystem) return;
    onUpdateSettings({
      ...settings,
      githubRepo: repoVal.trim() || DEFAULT_REPO,
      githubBranch: branchVal.trim() || 'main',
    });
  };

  const handleSaveGithubEnv = async () => {
    if (!canUpdateSystem) return;
    setErrorMsg('');
    setStatusMsg('');
    setSavingGithubToken(true);
    try {
      const vars: Record<string, string> = {
        GITHUB_REPO: repoInput.trim() || DEFAULT_REPO,
      };
      if (githubTokenInput.trim()) {
        vars.GITHUB_TOKEN = githubTokenInput.trim();
      }
      const res = await fetch('/api/system/env', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vars }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.message || 'Không thể lưu cấu hình cập nhật.');
        return;
      }
      if (githubTokenInput.trim()) {
        setHasServerToken(true);
        setGithubTokenInput('');
      }
      saveRepoToSettings(repoInput, branchInput);
      setStatusMsg('Đã lưu cấu hình nguồn cập nhật trực tiếp vào hệ thống.');
    } catch {
      setErrorMsg('Không thể kết nối máy chủ nội bộ để lưu cấu hình.');
    } finally {
      setSavingGithubToken(false);
    }
  };

  const handleClearGithubToken = async () => {
    if (!canUpdateSystem) return;
    setErrorMsg('');
    setStatusMsg('');
    setSavingGithubToken(true);
    try {
      const res = await fetch('/api/system/env/GITHUB_TOKEN', { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        vars?: Array<{ key: string; configured: boolean }>;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.message || 'Không thể xoá token đã lưu.');
        return;
      }
      const tokenField = data.vars?.find((v) => v.key === 'GITHUB_TOKEN');
      setHasServerToken(Boolean(tokenField?.configured));
      setGithubTokenInput('');
      setStatusMsg(data.message || 'Đã xoá GITHUB_TOKEN khỏi hệ thống.');
    } catch {
      setErrorMsg('Không thể xoá token đã lưu.');
    } finally {
      setSavingGithubToken(false);
    }
  };

  const handleCheckUpdate = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!repoInput.trim()) {
      setErrorMsg('Vui lòng nhập kho nguồn cập nhật (mặc định: Leegin01/QuanLyTapHoa).');
      return;
    }
    setChecking(true);
    try {
      saveRepoToSettings(repoInput, branchInput);
      const res = await fetch('/api/system/github-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repo: repoInput.trim(),
          branch: branchInput.trim() || 'main',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<GitHubCheckInfo> & {
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.message || 'Không kiểm tra được phiên bản cập nhật.');
        setCheckInfo(null);
      } else {
        setCheckInfo(data as GitHubCheckInfo);
        setStatusMsg(data.message || 'Đã kiểm tra phiên bản cập nhật.');
      }
    } catch {
      setErrorMsg('Không kết nối được tới máy chủ nội bộ để kiểm tra cập nhật.');
    } finally {
      setChecking(false);
    }
  };

  const handleApplyUpdate = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!canUpdateSystem) {
      setErrorMsg('Chỉ tài khoản Chủ cửa hàng / Quản lý mới được cập nhật hệ thống.');
      return;
    }
    if (!repoInput.trim()) {
      setErrorMsg('Vui lòng nhập kho nguồn cập nhật trước khi thực hiện.');
      return;
    }
    setApplying(true);
    try {
      saveRepoToSettings(repoInput, branchInput);
      const res = await fetch('/api/system/github-apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repo: repoInput.trim(),
          branch: branchInput.trim() || 'main',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        mode?: 'git_pull' | 'pwa_refresh';
        check?: GitHubCheckInfo;
        message?: string;
      };
      if (data.check) {
        setCheckInfo(data.check);
      }
      if (!res.ok || !data.ok) {
        setErrorMsg(data.message || 'Cập nhật hệ thống chưa hoàn tất.');
      } else {
        setStatusMsg(data.message || 'Đã cập nhật hệ thống thành công.');
        await onRefreshServiceWorker();
        if (data.mode === 'git_pull') {
          window.setTimeout(() => {
            window.location.reload();
          }, 1500);
        }
      }
    } catch {
      setErrorMsg('Lỗi kết nối khi cập nhật hệ thống.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-update-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-teal-700" />
            <h3 id="system-update-modal-title" className="text-sm font-semibold text-slate-900">
              Cập nhật hệ thống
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

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-slate-700">
                  Kho nguồn cập nhật (mặc định: https://github.com/Leegin01/QuanLyTapHoa)
                </label>
                {repoInput.trim() !== DEFAULT_REPO && (
                  <button
                    type="button"
                    onClick={() => setRepoInput(DEFAULT_REPO)}
                    className="text-[11px] font-semibold text-teal-700 hover:underline shrink-0"
                  >
                    Dùng kho mặc định
                  </button>
                )}
              </div>
              <input
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="https://github.com/Leegin01/QuanLyTapHoa"
                aria-label="Kho nguồn cập nhật"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nhánh (Branch)
                </label>
                <div className="relative">
                  <GitBranch className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={branchInput}
                    onChange={(e) => setBranchInput(e.target.value)}
                    placeholder="main"
                    aria-label="Nhánh cập nhật"
                    className="w-full pl-8 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => void handleCheckUpdate()}
                  disabled={checking || applying}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                  {checking ? 'Đang kiểm tra...' : 'Kiểm tra bản mới'}
                </button>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                Khoá truy cập nguồn cập nhật (GITHUB_TOKEN — tuỳ chọn)
              </label>
              <span
                className={`text-[11px] font-semibold ${
                  hasServerToken ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {hasServerToken ? 'Đã cấu hình token' : 'Dùng chế độ kho công khai'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Chỉ cần nhập nếu kho lưu trữ ở chế độ riêng tư hoặc cần tăng hạn mức kiểm tra phiên
              bản mới.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 flex items-center gap-1.5">
                <input
                  type={showGithubToken ? 'text' : 'password'}
                  value={githubTokenInput}
                  onChange={(e) => setGithubTokenInput(e.target.value)}
                  placeholder={
                    hasServerToken
                      ? 'Đã lưu token · nhập token mới nếu muốn thay thế'
                      : 'Dán ghp_... hoặc github_pat_...'
                  }
                  aria-label="GITHUB_TOKEN"
                  autoComplete="off"
                  disabled={!canUpdateSystem}
                  className="w-full px-3 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:bg-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowGithubToken((v) => !v)}
                  title={showGithubToken ? 'Ẩn token' : 'Hiện token'}
                  aria-label={showGithubToken ? 'Ẩn GITHUB_TOKEN' : 'Hiện GITHUB_TOKEN'}
                  className="p-1.5 text-slate-500 hover:text-slate-900 bg-white border border-slate-200 rounded-md shrink-0"
                >
                  {showGithubToken ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSaveGithubEnv()}
                  disabled={!canUpdateSystem || savingGithubToken}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingGithubToken ? 'Đang lưu...' : 'Lưu biến'}
                </button>
                {hasServerToken && canUpdateSystem && (
                  <button
                    type="button"
                    onClick={() => void handleClearGithubToken()}
                    disabled={savingGithubToken}
                    title="Xoá GITHUB_TOKEN đã lưu"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Xoá
                  </button>
                )}
              </div>
            </div>
          </div>

          {checkInfo && (
            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <a
                  href={checkInfo.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-teal-800 hover:underline inline-flex items-center gap-1"
                >
                  {checkInfo.repoSlug} ({checkInfo.branch})
                  <ExternalLink className="w-3 h-3" />
                </a>
                <span
                  className={`text-[11px] font-semibold ${
                    checkInfo.hasUpdate ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {checkInfo.hasUpdate ? 'Có bản cập nhật mới' : 'Đang ở bản mới nhất'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                <p>
                  Phiên bản đang chạy:{' '}
                  <strong className="font-mono-tabular text-slate-900">
                    v{checkInfo.localVersion}
                  </strong>
                </p>
                <p>
                  Bản phát hành mới:{' '}
                  <strong className="font-mono-tabular text-slate-900">
                    {checkInfo.remoteVersion ? `v${checkInfo.remoteVersion}` : 'Theo nhánh chính'}
                  </strong>
                </p>
                <p>
                  Mã bản cập nhật:{' '}
                  <strong className="font-mono-tabular text-slate-900">
                    {checkInfo.latestCommitShort ?? '—'}
                  </strong>
                </p>
                <p>
                  Tác giả:{' '}
                  <strong className="text-slate-900">{checkInfo.latestCommitAuthor ?? '—'}</strong>
                </p>
              </div>
              {checkInfo.latestCommitMessage && (
                <p className="text-[11px] text-slate-700 bg-white border border-slate-200 rounded px-2.5 py-1.5">
                  Nội dung cập nhật: {checkInfo.latestCommitMessage}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => void handleApplyUpdate()}
              disabled={checking || applying || !canUpdateSystem}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${applying ? 'animate-spin' : ''}`} />
              {applying ? 'Đang cập nhật hệ thống...' : 'Cập nhật hệ thống ngay'}
            </button>
          </div>

          {!canUpdateSystem && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
              Lưu ý: Chỉ tài khoản Chủ cửa hàng / Quản lý mới được phép cập nhật hệ thống.
            </p>
          )}

          {statusMsg && (
            <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
