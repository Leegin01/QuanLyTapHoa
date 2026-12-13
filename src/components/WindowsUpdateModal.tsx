import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { StoreSettings } from '../types/store';

interface WindowsReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  kind: 'setup_exe' | 'portable_exe' | 'certificate' | 'checksum' | 'other';
}

interface WindowsReleaseInfo {
  tagName: string;
  name: string;
  publishedAt: string | null;
  releaseUrl: string;
  setupExeUrl: string | null;
  portableExeUrl: string | null;
  certificateUrl: string | null;
  checksumUrl: string | null;
  assets: WindowsReleaseAsset[];
}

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
  windowsRelease: WindowsReleaseInfo | null;
  message: string;
}

interface PWAInstallButtonProps {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPrompt: () => Promise<boolean>;
  onOpenInstallModal: () => void;
}

export function PWAInstallButton({
  isInstallable,
  isInstalled,
  isIOS,
  onInstallPrompt,
  onOpenInstallModal,
}: PWAInstallButtonProps) {
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void onInstallPrompt()}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        Cài đặt Windows
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Cài đặt iOS
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Cài đặt trên iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                1. Bấm biểu tượng <strong>Chia sẻ (Share)</strong> trên thanh Safari.
                <br />
                2. Chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpenInstallModal}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 transition-colors whitespace-nowrap"
    >
      <Laptop className="w-3.5 h-3.5" />
      <span className="hidden xl:inline">Cài Windows (.exe)</span>
      <span className="xl:hidden">Windows .exe</span>
    </button>
  );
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
  initialTab?: 'windows' | 'github';
  isInstallable: boolean;
  isInstalled: boolean;
  canUpdateSystem: boolean;
  settings: StoreSettings;
  onUpdateSettings: (next: StoreSettings) => void;
  onTriggerNativeInstall: () => Promise<boolean>;
  onRefreshServiceWorker: () => Promise<void>;
}

export function WindowsUpdateModal({
  isOpen,
  onClose,
  initialTab = 'windows',
  isInstallable,
  isInstalled,
  canUpdateSystem,
  settings,
  onUpdateSettings,
  onTriggerNativeInstall,
  onRefreshServiceWorker,
}: WindowsUpdateModalProps) {
  const DEFAULT_REPO = 'Leegin01/QuanLyTapHoa';
  const [activeTab, setActiveTab] = useState<'windows' | 'github'>(initialTab);
  const [repoInput, setRepoInput] = useState(settings.githubRepo?.trim() || DEFAULT_REPO);
  const [branchInput, setBranchInput] = useState(settings.githubBranch?.trim() || 'main');
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [hasServerToken, setHasServerToken] = useState<boolean | null>(null);
  const [checkInfo, setCheckInfo] = useState<GitHubCheckInfo | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    let cancelled = false;
    fetch('/api/system/github-status')
      .then((r) => r.json())
      .then((data: { hasToken?: boolean; configuredRepo?: string; defaultRepo?: string }) => {
        if (cancelled) return;
        setHasServerToken(Boolean(data.hasToken));
        const fallbackRepo = data.configuredRepo || data.defaultRepo || DEFAULT_REPO;
        if (!repoInput.trim()) {
          setRepoInput(fallbackRepo);
        }
      })
      .catch(() => {
        if (!cancelled) setHasServerToken(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const isElectronDesktop =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { desktopRuntime?: { isElectron?: boolean } }).desktopRuntime
        ?.isElectron
    );

  const saveRepoToSettings = (repoVal: string, branchVal: string) => {
    if (!canUpdateSystem) return;
    onUpdateSettings({
      ...settings,
      githubRepo: repoVal.trim(),
      githubBranch: branchVal.trim() || 'main',
    });
  };

  const handleCheckGitHub = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!repoInput.trim()) {
      setErrorMsg('Vui lòng nhập tên kho GitHub của bạn (VD: ten-cua-ban/quan-ly-tap-hoa).');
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
      const data = (await res.json()) as GitHubCheckInfo & { message?: string };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.message || 'Không kiểm tra được kho GitHub.');
        setCheckInfo(null);
      } else {
        setCheckInfo(data);
        setStatusMsg(data.message);
      }
    } catch {
      setErrorMsg('Không kết nối được tới máy chủ nội bộ để kiểm tra GitHub.');
    } finally {
      setChecking(false);
    }
  };

  const handleApplyGitHubUpdate = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!canUpdateSystem) {
      setErrorMsg('Chỉ tài khoản Chủ cửa hàng / Quản lý mới được cập nhật hệ thống.');
      return;
    }
    if (!repoInput.trim()) {
      setErrorMsg('Vui lòng nhập kho GitHub của bạn trước khi cập nhật.');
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
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: 'git_pull' | 'pwa_refresh';
        check?: GitHubCheckInfo;
        message?: string;
      };
      if (data.check) {
        setCheckInfo(data.check);
      }
      if (!res.ok || !data.ok) {
        setErrorMsg(data.message || 'Cập nhật từ GitHub chưa hoàn tất.');
      } else {
        setStatusMsg(data.message || 'Đã cập nhật xong.');
        await onRefreshServiceWorker();
        if (data.mode === 'git_pull') {
          window.setTimeout(() => {
            window.location.reload();
          }, 1500);
        }
      }
    } catch {
      setErrorMsg('Lỗi mạng khi đồng bộ cập nhật từ GitHub.');
    } finally {
      setApplying(false);
    }
  };

  const handlePushGitHub = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!canUpdateSystem) {
      setErrorMsg('Chỉ tài khoản Chủ cửa hàng / Quản lý mới được đẩy mã lên GitHub.');
      return;
    }
    if (!repoInput.trim()) {
      setErrorMsg('Vui lòng nhập tên kho GitHub đích (VD: trongtin2001/quan-ly-tap-hoa).');
      return;
    }
    setPushing(true);
    try {
      saveRepoToSettings(repoInput, branchInput);
      const res = await fetch('/api/system/github-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repo: repoInput.trim(),
          branch: branchInput.trim() || 'main',
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.message || 'Không thể đẩy mã lên GitHub.');
      } else {
        setStatusMsg(data.message || 'Đã đẩy toàn bộ mã nguồn lên GitHub thành công.');
      }
    } catch {
      setErrorMsg('Lỗi mạng khi đẩy mã nguồn lên GitHub.');
    } finally {
      setPushing(false);
    }
  };

  const winRelease = checkInfo?.windowsRelease ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <Laptop className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Cài đặt Windows (.exe) &amp; Đồng bộ GitHub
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

        <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-2 bg-white">
          <button
            type="button"
            onClick={() => setActiveTab('windows')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'windows'
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            1. Chạy Web &amp; File Windows (.exe)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('github')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'github'
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            2. Đẩy &amp; Cập nhật GitHub
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {activeTab === 'windows' ? (
            <div className="space-y-4">
              {/* Dual Web + Windows EXE info */}
              <div className="p-3.5 rounded-md border border-teal-200 bg-teal-50/70 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="font-semibold text-teal-900 text-sm">
                    Chạy song song trên Web &amp; Cài đặt file Windows (.exe)
                  </p>
                  {isElectronDesktop ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Đang chạy bản Windows Desktop (.exe)
                    </span>
                  ) : isInstalled ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Đang chạy chế độ App độc lập
                    </span>
                  ) : null}
                </div>

                <p className="text-teal-900/90 leading-relaxed">
                  Phần mềm vừa chạy trực tiếp trên trình duyệt web, vừa tự động đóng gói thành bộ
                  cài <strong>Setup .exe</strong> và <strong>Portable .exe</strong> trên GitHub
                  Actions mỗi khi đẩy mã nguồn lên nhánh <code>main</code>.
                </p>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={repoInput}
                    onChange={(e) => setRepoInput(e.target.value)}
                    placeholder="Leegin01/QuanLyTapHoa"
                    className="flex-1 px-3 py-2 text-xs bg-white border border-teal-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCheckGitHub()}
                    disabled={checking}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                    {checking ? 'Đang tìm file .exe...' : 'Tìm bản .exe trên GitHub'}
                  </button>
                </div>

                {winRelease ? (
                  <div className="p-3 bg-white border border-teal-200 rounded-md space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-semibold text-slate-900">
                        Bản phát hành: {winRelease.name} ({winRelease.tagName})
                      </span>
                      <a
                        href={winRelease.releaseUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] font-medium text-teal-800 hover:underline inline-flex items-center gap-1"
                      >
                        Xem trang Release
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {winRelease.setupExeUrl && (
                        <a
                          href={winRelease.setupExeUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Tải bộ cài đặt (.exe)
                        </a>
                      )}
                      {winRelease.portableExeUrl && (
                        <a
                          href={winRelease.portableExeUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Tải bản Portable (.exe)
                        </a>
                      )}
                      {winRelease.certificateUrl && (
                        <a
                          href={winRelease.certificateUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Chứng thư cửa hàng (.cer)
                        </a>
                      )}
                      {winRelease.checksumUrl && (
                        <a
                          href={winRelease.checksumUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                        >
                          SHA-256
                        </a>
                      )}
                    </div>
                  </div>
                ) : checkInfo ? (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                    Kho <strong>{checkInfo.repoSlug}</strong> chưa có bản phát hành <strong>.exe</strong>.
                    Sau khi đẩy mã lên nhánh <code>main</code>, GitHub Actions sẽ tự động đóng gói
                    file <strong>.exe</strong> và hiện nút tải ngay tại đây.
                  </p>
                ) : null}

                {isInstallable && !isElectronDesktop ? (
                  <div className="pt-1 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void onTriggerNativeInstall()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-white border border-teal-300 rounded-md hover:bg-teal-100"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Hoặc cài nhanh App Windows từ trình duyệt
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Direct Local Windows .exe Export (No GitHub needed) */}
              <div className="p-3.5 rounded-md border border-slate-200 bg-white space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="font-semibold text-slate-900">
                    Xuất file .exe trực tiếp trên máy tính Windows (Không cần GitHub)
                  </p>
                  <a
                    href="/api/system/source-zip"
                    download="quan-ly-tap-hoa-source.zip"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Tải bộ đóng gói xuất .exe (.zip)
                  </a>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Vì máy chủ web hiện tại chạy trên hệ điều hành Linux nên không thể tự biên dịch
                  trực tiếp bộ cài Chromium/Electron Windows <code>.exe</code> ngay trên trình duyệt.
                  Để xuất file <strong>Setup .exe</strong> &amp; <strong>Portable .exe</strong> có
                  ký số ngay trên máy Windows của bạn:
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-[11px] text-slate-700 leading-relaxed">
                  <li>
                    Bấm <strong>Tải bộ đóng gói xuất .exe (.zip)</strong> và giải nén vào một thư mục
                    trên Windows (cần có sẵn Node.js LTS).
                  </li>
                  <li>
                    Mở PowerShell tại thư mục vừa giải nén (giữ Shift + chuột phải vào vùng trống →
                    <strong> Open PowerShell window here</strong>) và dán lệnh dưới đây rồi bấm Enter:
                  </li>
                </ol>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded px-2.5 py-2">
                  <code className="flex-1 text-[11px] font-mono-tabular text-slate-900 select-all break-all">
                    powershell -ExecutionPolicy Bypass -File .\scripts\Xuat-File-EXE.ps1
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        'powershell -ExecutionPolicy Bypass -File .\\scripts\\Xuat-File-EXE.ps1'
                      );
                      setCopiedCmd(true);
                      window.setTimeout(() => setCopiedCmd(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedCmd ? 'Đã chép' : 'Chép lệnh'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  3. Sau ~1–2 phút, toàn bộ tệp <strong>QuanLyTapHoa-Setup.exe</strong>,{' '}
                  <strong>QuanLyTapHoa-Portable.exe</strong>, thư mục chạy trực tiếp{' '}
                  <code>win-unpacked</code> và chứng thư ký số <code>.cer</code> sẽ mở sẵn trong
                  thư mục <code>release</code>.
                </p>
              </div>

              {/* Individual Signing Guide */}
              <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50 space-y-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                  <p className="font-semibold text-slate-900">
                    Ký số dành cho cá nhân (Không cần chứng thư công ty)
                  </p>
                </div>
                <ol className="list-decimal pl-4 space-y-1.5 text-slate-700 leading-relaxed">
                  <li>
                    <strong>Tự động ký số SHA-256 miễn phí cho máy quầy cá nhân:</strong> Khi bạn
                    chưa có chứng thư công ty, quy trình đóng gói tự động tạo chữ ký số Authenticode
                    SHA-256 kèm file <code>QuanLyTapHoa-RootCert.cer</code>. Trên máy tính bán hàng
                    của bạn, chỉ cần mở file <code>.cer</code> một lần → chọn{' '}
                    <strong>Install Certificate → Local Machine → Trusted Root Certification Authorities</strong>{' '}
                    để Windows tin cậy vĩnh viễn file <code>.exe</code> của bạn.
                  </li>
                  <li>
                    <strong>Ký số tin cậy công khai cho cá nhân (tuỳ chọn sau này):</strong> Nếu
                    bạn muốn phát hành rộng rãi cho nhiều máy lạ không cần cài <code>.cer</code>,
                    cá nhân có thể dùng dịch vụ <strong>Microsoft Azure Trusted Signing (Individual)</strong>{' '}
                    với chi phí thấp và điền vào GitHub Secrets.
                  </li>
                </ol>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Kho cập nhật GitHub chính thức (mặc định: https://github.com/Leegin01/QuanLyTapHoa)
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
                        className="w-full pl-8 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                  </div>
                  <div className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCheckGitHub()}
                      disabled={checking || applying || pushing}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                      {checking ? 'Đang kiểm tra...' : 'Kiểm tra kho'}
                    </button>
                  </div>
                </div>
              </div>

              {hasServerToken === false && (
                <div className="p-3 rounded-md border border-amber-200 bg-amber-50 text-[11px] text-amber-900 space-y-1">
                  <p className="font-semibold">
                    Máy chủ chưa gắn GITHUB_TOKEN để đẩy trực tiếp:
                  </p>
                  <p className="leading-relaxed">
                    Để bấm nút <strong>Đẩy toàn bộ code lên GitHub</strong> trực tiếp từ đây, hãy
                    thêm biến <code>GITHUB_TOKEN</code> (Personal Access Token quyền{' '}
                    <code>Contents</code> và <code>Workflows</code>) vào mục <strong>Secrets</strong>{' '}
                    hoặc bấm <strong>Tải gói mã nguồn (.zip)</strong> bên dưới để đẩy lên kho GitHub
                    của bạn.
                  </p>
                </div>
              )}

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
                      {checkInfo.hasUpdate ? 'Có bản cập nhật mới' : 'Đã đồng bộ bản mới nhất'}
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
                      Trên GitHub:{' '}
                      <strong className="font-mono-tabular text-slate-900">
                        {checkInfo.remoteVersion ? `v${checkInfo.remoteVersion}` : 'Chưa gắn thẻ'}
                      </strong>
                    </p>
                    <p>
                      Commit mới nhất:{' '}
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

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handlePushGitHub()}
                  disabled={checking || applying || pushing || !canUpdateSystem}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
                >
                  <Upload className={`w-3.5 h-3.5 ${pushing ? 'animate-pulse' : ''}`} />
                  {pushing ? 'Đang đẩy code...' : 'Đẩy toàn bộ code lên GitHub'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleApplyGitHubUpdate()}
                  disabled={checking || applying || pushing || !canUpdateSystem}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${applying ? 'animate-spin' : ''}`} />
                  {applying ? 'Đang cập nhật hệ thống...' : 'Cập nhật hệ thống từ GitHub'}
                </button>

                <a
                  href="/api/system/source-zip"
                  download="quan-ly-tap-hoa-source.zip"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  Tải gói mã nguồn (.zip)
                </a>

                {winRelease?.setupExeUrl && (
                  <a
                    href={winRelease.setupExeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5 text-teal-700" />
                    Tải bộ cài Windows (.exe)
                  </a>
                )}
              </div>

              {!canUpdateSystem && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  Lưu ý: Chỉ tài khoản Chủ cửa hàng / Quản lý mới được phép đẩy hoặc cập nhật hệ thống.
                </p>
              )}
            </div>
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
