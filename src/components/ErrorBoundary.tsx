import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Đã xảy ra lỗi hiển thị không mong muốn.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App ErrorBoundary caught:', error, info);
  }

  handleReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch {
      // Ignore cleanup errors and proceed with reload
    } finally {
      window.location.reload();
    }
  };

  handleRecoverView = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-red-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="font-display text-base font-bold text-slate-900">
                Phần mềm gặp sự cố tạm thời
              </h1>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Dữ liệu bán hàng, tồn kho và sổ nợ của cửa hàng vẫn được lưu an toàn trên thiết bị.
              Bạn có thể bấm tải lại trang để tiếp tục bán hàng ngay.
            </p>
            {this.state.errorMessage && (
              <p className="text-xs font-mono-tabular bg-slate-50 border border-slate-200 rounded p-2.5 text-slate-700 break-words">
                {this.state.errorMessage}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={this.handleRecoverView}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
              >
                Thử khôi phục
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Tải lại phần mềm
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
