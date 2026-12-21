import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  GitBranch,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { StoreSettings } from '../types/store';
import { formatBytes } from '../utils/exeUpdater';
import { formatDateTime } from '../utils/format';
import type {
  DesktopUpdaterBackupItem,
  DesktopUpdaterConfig,
  DesktopUpdaterState,
} from '../vite-env';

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
  isAdmin?: boolean;
  adminEnvToken?: string | null;
  settings: StoreSettings;
  onUpdateSettings: (next: StoreSettings) => void;
  onRefreshServiceWorker: () => Promise<void>;
  exeUpdaterState?: DesktopUpdaterState | null;
}

const DEFAULT_REPO = 'Leegin01/QuanLyTapHoa';

export function WindowsUpdateModal({
  isOpen,
  onClose,
  canUpdateSystem,
  isAdmin = false,
  adminEnvToken = null,
  settings,
  onUpdateSettings,
  onRefreshServiceWorker,
  exeUpdaterState = null,
}: WindowsUpdateModalProps) {
  const desktopUpdater =
    typeof window !== 'undefined' ? window.desktopRuntime?.updater : undefined;
  const isElectronUpdater = Boolean(desktopUpdater);

  // Desktop Electron .exe updater state
  const [deskState, setDeskState] = useState<DesktopUpdaterState | null>(exeUpdaterState);
  const [deskConfig, setDeskConfig] = useState<DesktopUpdaterConfig | null>(null);
  const [deskSource, setDeskSource] = useState<'github' | 'generic'>('github');
  const [deskRepo, setDeskRepo] = useState(settings.githubRepo?.trim() || DEFAULT_REPO);
  const [deskFeedUrl, setDeskFeedUrl] = useState('');
  const [deskAutoCheck, setDeskAutoCheck] = useState(true);
  const [deskSilentInstall, setDeskSilentInstall] = useState(true);
  const [deskTokenInput, setDeskTokenInput] = useState('');
  const [showDeskToken, setShowDeskToken] = useState(false);
  const [deskSavingCfg, setDeskSavingCfg] = useState(false);
  const [deskInstalling, setDeskInstalling] = useState(false);
  const [backups, setBackups] = useState<DesktopUpdaterBackupItem[]>([]);

  // Web mode state
  const [repoInput, setRepoInput] = useState(settings.githubRepo?.trim() || DEFAULT_REPO);
  const [branchInput, setBranchInput] = useState(settings.githubBranch?.trim() || 'main');
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [hasServerToken, setHasServerToken] = useState<boolean | null>(null);
  const [serverFeedUrl, setServerFeedUrl] = useState('');
  const [githubTokenInput, setGithubTokenInput] = useState('');
  const [showGithubToken, setShowGithubToken] = useState(false);
  const [savingGithubToken, setSavingGithubToken] = useState(false);
  const [checkInfo, setCheckInfo] = useState<GitHubCheckInfo | null>(null);

  // Shared feedback messages
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (exeUpdaterState) {
      setDeskState(exeUpdaterState);
    }
  }, [exeUpdaterState]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setErrorMsg('');
    setStatusMsg('');

    if (desktopUpdater) {
      void Promise.all([
        desktopUpdater.getState(),
        desktopUpdater.getConfig(),
        desktopUpdater.listBackups(),
      ])
        .then(([nextState, cfg, backupRes]) => {
          if (cancelled) return;
          setDeskState(nextState);
          setDeskConfig(cfg);
          setDeskSource(cfg.source);
          setDeskRepo(cfg.githubRepo || DEFAULT_REPO);
          setDeskFeedUrl(cfg.feedUrl || '');
          setDeskAutoCheck(cfg.autoCheckOnStart);
          setDeskSilentInstall(cfg.silentInstall);
          if (backupRes.ok) {
            setBackups(backupRes.backups);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setErrorMsg('Không đọc được trạng thái bộ cập nhật trên máy Windows.');
          }
        });

      const unsubscribe = desktopUpdater.onStateChange((next) => {
        if (!cancelled) setDeskState(next);
      });
      return () => {
        cancelled = true;
        unsubscribe();
      };
    }

    fetch('/api/system/github-status')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            hasToken?: boolean;
            configuredRepo?: string;
            defaultRepo?: string;
            updateFeedUrl?: string;
          } | null
        ) => {
          if (cancelled || !data) return;
          setHasServerToken(Boolean(data.hasToken));
          setServerFeedUrl(data.updateFeedUrl || '');
          const fallbackRepo = data.configuredRepo || data.defaultRepo || DEFAULT_REPO;
          setRepoInput((prev) => (prev.trim() ? prev : fallbackRepo));
        }
      )
      .catch(() => {
        if (!cancelled) setHasServerToken(null);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, desktopUpdater]);

  if (!isOpen) return null;

  const canSaveAdminEnv = Boolean(isAdmin && adminEnvToken);

  const saveRepoToSettings = (repoVal: string, branchVal: string) => {
    if (!canUpdateSystem) return;
    onUpdateSettings({
      ...settings,
      githubRepo: repoVal.trim() || DEFAULT_REPO,
      githubBranch: branchVal.trim() || 'main',
    });
  };

  // --- Electron Desktop .exe handlers ---
  const handleDesktopSaveConfig = async () => {
    if (!desktopUpdater || !canUpdateSystem) return;
    setErrorMsg('');
    setStatusMsg('');
    setDeskSavingCfg(true);
    try {
      const res = await desktopUpdater.saveConfig({
        source: deskSource,
        githubRepo: deskRepo.trim() || DEFAULT_REPO,
        feedUrl: deskFeedUrl.trim(),
        autoCheckOnStart: deskAutoCheck,
        silentInstall: deskSilentInstall,
        ...(deskTokenInput.trim() ? { authToken: deskTokenInput.trim() } : {}),
      });
      if (!res.ok || !res.config) {
        setErrorMsg(res.error || 'Không lưu được cấu hình cập nhật.');
        return;
      }
      setDeskConfig(res.config);
      setDeskSource(res.config.source);
      setDeskRepo(res.config.githubRepo);
      setDeskFeedUrl(res.config.feedUrl);
      setDeskTokenInput('');
      saveRepoToSettings(res.config.githubRepo, branchInput);
      setStatusMsg('Đã lưu cấu hình nguồn cập nhật Windows (.exe).');
    } catch {
      setErrorMsg('Lỗi khi lưu cấu hình bộ cập nhật.');
    } finally {
      setDeskSavingCfg(false);
    }
  };

  const handleDesktopClearToken = async () => {
    if (!desktopUpdater || !canUpdateSystem) return;
    setErrorMsg('');
    setStatusMsg('');
    setDeskSavingCfg(true);
    try {
      const res = await desktopUpdater.saveConfig({ clearToken: true });
      if (!res.ok || !res.config) {
        setErrorMsg(res.error || 'Không xoá được token cục bộ.');
        return;
      }
      setDeskConfig(res.config);
      setDeskTokenInput('');
      setStatusMsg('Đã xoá token cục bộ đã lưu trên máy.');
    } catch {
      setErrorMsg('Không xoá được token cục bộ.');
    } finally {
      setDeskSavingCfg(false);
    }
  };

  const handleDesktopCheck = async () => {
    if (!desktopUpdater) return;
    setErrorMsg('');
    setStatusMsg('');
    // Persist latest source input before checking if owner/manager edited it
    if (canUpdateSystem) {
      const saved = await desktopUpdater.saveConfig({
        source: deskSource,
        githubRepo: deskRepo.trim() || DEFAULT_REPO,
        feedUrl: deskFeedUrl.trim(),
        autoCheckOnStart: deskAutoCheck,
        silentInstall: deskSilentInstall,
      });
      if (!saved.ok) {
        setErrorMsg(saved.error || 'Cấu hình nguồn cập nhật chưa hợp lệ.');
        return;
      }
      if (saved.config) setDeskConfig(saved.config);
    }
    const next = await desktopUpdater.check();
    setDeskState(next);
    if (next.status === 'error' && next.error) {
      setErrorMsg(next.error);
    } else if (next.message) {
      setStatusMsg(next.message);
    }
  };

  const handleDesktopDownload = async () => {
    if (!desktopUpdater || !canUpdateSystem) return;
    setErrorMsg('');
    setStatusMsg('');
    const next = await desktopUpdater.download();
    setDeskState(next);
    if (next.status === 'error' && next.error) {
      setErrorMsg(next.error);
    } else if (next.message) {
      setStatusMsg(next.message);
    }
  };

  const handleDesktopInstall = async () => {
    if (!desktopUpdater || !canUpdateSystem) return;
    setErrorMsg('');
    setStatusMsg('');
    setDeskInstalling(true);
    try {
      const res = await desktopUpdater.installAndRestart();
      if (!res.ok) {
        setErrorMsg(res.error || 'Không thể khởi chạy cài đặt bản mới.');
      } else {
        setStatusMsg(res.message || 'Đang cài đặt bản cập nhật mới...');
        const backupRes = await desktopUpdater.listBackups();
        if (backupRes.ok) setBackups(backupRes.backups);
      }
    } catch {
      setErrorMsg('Lỗi khi khởi chạy bộ cài cập nhật.');
    } finally {
      setDeskInstalling(false);
    }
  };

  const handleOpenBackups = async () => {
    if (!desktopUpdater) return;
    const ok = await desktopUpdater.openBackupsFolder();
    if (!ok) {
      setErrorMsg('Không mở được thư mục bản sao lưu trên Windows.');
    }
  };

  // --- Web mode handlers ---
  const handleSaveGithubEnv = async () => {
    if (!canSaveAdminEnv) {
      setErrorMsg(
        'Vui lòng mở khoá mục "Cấu hình Biến môi trường hệ thống" (chỉ dành cho Admin) trong Báo cáo & Cài đặt để lưu GITHUB_TOKEN.'
      );
      return;
    }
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
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminEnvToken}`,
        },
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
    if (!canSaveAdminEnv) return;
    setErrorMsg('');
    setStatusMsg('');
    setSavingGithubToken(true);
    try {
      const res = await fetch('/api/system/env/GITHUB_TOKEN', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminEnvToken}`,
        },
      });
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

  const isDeskBusy =
    deskState?.status === 'checking' ||
    deskState?.status === 'downloading' ||
    deskState?.status === 'installing' ||
    deskInstalling;

  const deskStatusLabel = (() => {
    switch (deskState?.status) {
      case 'checking':
        return 'Đang kiểm tra...';
      case 'available':
        return `Có bản mới v${deskState.availableVersion}`;
      case 'up-to-date':
        return 'Đang ở bản mới nhất';
      case 'downloading':
        return `Đang tải ${deskState.progress?.percent ?? 0}%`;
      case 'ready':
        return 'Đã xác minh · sẵn sàng cài';
      case 'installing':
        return 'Đang cài đặt & khởi động lại...';
      case 'error':
        return 'Kiểm tra / tải lỗi';
      default:
        return 'Chưa kiểm tra';
    }
  })();

  const deskStatusColor = (() => {
    switch (deskState?.status) {
      case 'available':
        return 'text-amber-700';
      case 'ready':
      case 'up-to-date':
        return 'text-emerald-700';
      case 'error':
        return 'text-red-600';
      default:
        return 'text-slate-600';
    }
  })();

  const releasesUrl = `https://github.com/${(repoInput.trim() || DEFAULT_REPO)
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')}/releases/latest`;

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
              {isElectronUpdater ? 'Cập nhật bản Windows (.exe)' : 'Cập nhật hệ thống'}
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
          {isElectronUpdater ? (
            <>
              <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Phiên bản đang chạy:{' '}
                      <span className="font-mono-tabular text-teal-800">
                        v{deskState?.currentVersion || deskConfig?.currentVersion || '1.1.0'}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {deskState?.isPortable
                        ? 'Chế độ Portable (chạy trực tiếp không cần cài đặt)'
                        : 'Chế độ cài đặt Windows (NSIS · tự sao lưu dữ liệu & mở lại)'}
                    </p>
                  </div>
                  <span className={`text-[11px] font-semibold ${deskStatusColor}`}>
                    {deskStatusLabel}
                  </span>
                </div>

                {deskState?.lastCheckedAt && (
                  <p className="text-[11px] text-slate-500">
                    Lần kiểm tra gần nhất: {formatDateTime(deskState.lastCheckedAt)}
                  </p>
                )}

                {deskState?.availableVersion &&
                  (deskState.status === 'available' ||
                    deskState.status === 'downloading' ||
                    deskState.status === 'ready' ||
                    deskState.status === 'installing') && (
                    <div className="pt-2 border-t border-slate-200 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                        <p>
                          Bản mới:{' '}
                          <strong className="font-mono-tabular text-slate-900">
                            v{deskState.availableVersion}
                          </strong>
                        </p>
                        <p>
                          Dung lượng:{' '}
                          <strong className="font-mono-tabular text-slate-900">
                            {deskState.assetSize ? formatBytes(deskState.assetSize) : '—'}
                          </strong>
                        </p>
                        <p className="inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          Xác minh:{' '}
                          <strong className="text-slate-900 uppercase">
                            {deskState.checksumType || 'Bắt buộc'}
                          </strong>
                        </p>
                        <p>
                          Ngày phát hành:{' '}
                          <strong className="text-slate-900">
                            {deskState.releaseDate ? formatDateTime(deskState.releaseDate) : '—'}
                          </strong>
                        </p>
                      </div>

                      {deskState.releaseNotes && (
                        <div className="bg-white border border-slate-200 rounded px-2.5 py-2 text-[11px] text-slate-700 whitespace-pre-wrap max-h-28 overflow-y-auto">
                          {deskState.releaseNotes}
                        </div>
                      )}
                    </div>
                  )}

                {deskState?.status === 'downloading' && deskState.progress && (
                  <div className="pt-2 space-y-1.5">
                    <div className="h-2 w-full bg-slate-200 rounded overflow-hidden">
                      <div
                        className="h-full bg-teal-700 transition-all duration-150"
                        style={{ width: `${Math.min(100, Math.max(2, deskState.progress.percent))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono-tabular">
                      <span>
                        {formatBytes(deskState.progress.transferred)} /{' '}
                        {deskState.progress.total ? formatBytes(deskState.progress.total) : '...'}
                      </span>
                      <span>
                        {deskState.progress.percent}% ·{' '}
                        {deskState.progress.speedBytesPerSec > 0
                          ? `${formatBytes(deskState.progress.speedBytesPerSec)}/s`
                          : 'Đang kết nối'}
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleDesktopCheck()}
                    disabled={isDeskBusy}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${deskState?.status === 'checking' ? 'animate-spin' : ''}`}
                    />
                    {deskState?.status === 'checking' ? 'Đang kiểm tra...' : 'Kiểm tra bản mới'}
                  </button>

                  {deskState?.status === 'available' && (
                    <button
                      type="button"
                      onClick={() => void handleDesktopDownload()}
                      disabled={!canUpdateSystem || isDeskBusy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Tải bản cập nhật
                    </button>
                  )}

                  {deskState?.status === 'ready' && (
                    <button
                      type="button"
                      onClick={() => void handleDesktopInstall()}
                      disabled={!canUpdateSystem || isDeskBusy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {deskState.isPortable
                        ? 'Sao lưu & mở tệp bản mới'
                        : 'Cài đặt & khởi động lại'}
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-md border border-slate-200 bg-white space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-semibold text-slate-800">
                    Nguồn cập nhật từ xa cho máy khách
                  </p>
                  <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setDeskSource('github')}
                      className={`px-2.5 py-1 text-[11px] font-semibold ${
                        deskSource === 'github'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      GitHub Releases
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeskSource('generic')}
                      className={`px-2.5 py-1 text-[11px] font-semibold border-l border-slate-200 ${
                        deskSource === 'generic'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Server HTTPS riêng
                    </button>
                  </div>
                </div>

                {deskSource === 'github' ? (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Kho GitHub phát hành bản .exe (mặc định: {DEFAULT_REPO})
                    </label>
                    <input
                      type="text"
                      value={deskRepo}
                      onChange={(e) => setDeskRepo(e.target.value)}
                      placeholder={DEFAULT_REPO}
                      disabled={!canUpdateSystem}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:bg-slate-100"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      URL thư mục HTTPS chứa latest.yml &amp; bộ cài .exe
                    </label>
                    <input
                      type="url"
                      value={deskFeedUrl}
                      onChange={(e) => setDeskFeedUrl(e.target.value)}
                      placeholder="https://updates.tenmien.vn/win"
                      disabled={!canUpdateSystem}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:bg-slate-100"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                      <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                      Token truy cập (tuỳ chọn cho repo Private / server riêng)
                    </label>
                    <span
                      className={`text-[11px] font-semibold ${
                        deskConfig?.hasToken ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {deskConfig?.tokenSource === 'local'
                        ? 'Đã lưu mã hoá trên máy'
                        : deskConfig?.tokenSource === 'env'
                          ? 'Đang dùng biến môi trường'
                          : 'Chế độ công khai'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type={showDeskToken ? 'text' : 'password'}
                      value={deskTokenInput}
                      onChange={(e) => setDeskTokenInput(e.target.value)}
                      placeholder={
                        deskConfig?.canEncryptLocalToken
                          ? 'Nhập token mới để mã hoá lưu riêng trên máy...'
                          : 'Máy chưa hỗ trợ mã hoá token cục bộ'
                      }
                      autoComplete="off"
                      disabled={!canUpdateSystem || !deskConfig?.canEncryptLocalToken}
                      className="w-full px-3 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:bg-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDeskToken((v) => !v)}
                      aria-label={showDeskToken ? 'Ẩn token' : 'Hiện token'}
                      className="p-1.5 text-slate-500 hover:text-slate-900 bg-white border border-slate-200 rounded-md shrink-0"
                    >
                      {showDeskToken ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {deskConfig?.tokenSource === 'local' && canUpdateSystem && (
                      <button
                        type="button"
                        onClick={() => void handleDesktopClearToken()}
                        disabled={deskSavingCfg}
                        className="p-1.5 text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 shrink-0"
                        title="Xoá token cục bộ"
                        aria-label="Xoá token cục bộ"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deskAutoCheck}
                      onChange={(e) => setDeskAutoCheck(e.target.checked)}
                      disabled={!canUpdateSystem}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    Tự động kiểm tra bản sửa lỗi mỗi khi mở phần mềm (mỗi 6 giờ)
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deskSilentInstall}
                      onChange={(e) => setDeskSilentInstall(e.target.checked)}
                      disabled={!canUpdateSystem || Boolean(deskState?.isPortable)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    Cài đặt im lặng (không hỏi Next nhiều bước) &amp; tự mở lại ứng dụng
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void handleOpenBackups()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-teal-700" />
                    Bản sao lưu tự động ({backups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDesktopSaveConfig()}
                    disabled={!canUpdateSystem || deskSavingCfg}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {deskSavingCfg ? 'Đang lưu...' : 'Lưu cấu hình cập nhật'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="p-3.5 rounded-md border border-teal-200 bg-teal-50/70 space-y-1.5">
                <p className="text-xs font-semibold text-teal-900">
                  Chế độ web · ưu tiên cập nhật tự động trên bản Windows (.exe)
                </p>
                <p className="text-[11px] text-teal-800 leading-relaxed">
                  Trên máy khách cài tệp <strong className="font-mono-tabular">.exe</strong>, phần
                  mềm sẽ tự kiểm tra bản sửa lỗi từ GitHub Releases hoặc Server HTTPS riêng (
                  <strong className="font-mono-tabular">latest.yml</strong>), xác minh mã SHA-512 /
                  SHA-256, tự sao lưu dữ liệu bán hàng và cài đặt lại chỉ với 1 nút bấm.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px]">
                  <a
                    href={releasesUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-teal-800 hover:underline inline-flex items-center gap-1"
                  >
                    Tải bản Windows (.exe) mới nhất
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  {serverFeedUrl && (
                    <span className="text-slate-600 font-mono-tabular truncate max-w-full">
                      Feed: {serverFeedUrl}
                    </span>
                  )}
                </div>
              </div>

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

                {canSaveAdminEnv ? (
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
                        className="w-full px-3 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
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
                        disabled={savingGithubToken}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingGithubToken ? 'Đang lưu...' : 'Lưu biến'}
                      </button>
                      {hasServerToken && (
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
                ) : (
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Biến <strong className="font-mono-tabular">GITHUB_TOKEN</strong> và{' '}
                    <strong className="font-mono-tabular">UPDATE_FEED_URL</strong> chỉ cho phép thay
                    đổi sau khi Admin mở khoá mục{' '}
                    <strong>Cấu hình Biến môi trường hệ thống</strong> trong Báo cáo &amp; Cài đặt.
                  </p>
                )}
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
                        {checkInfo.remoteVersion
                          ? `v${checkInfo.remoteVersion}`
                          : 'Theo nhánh chính'}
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
                      <strong className="text-slate-900">
                        {checkInfo.latestCommitAuthor ?? '—'}
                      </strong>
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
            </>
          )}

          {isElectronUpdater && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
              >
                Đóng
              </button>
            </div>
          )}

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
