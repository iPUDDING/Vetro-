import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

/**
 * Prevents unexpected runtime errors from rendering a blank black screen.
 * Preserves user profiles and library data during recovery.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Error inesperado en la interfaz.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Vetro+ ErrorBoundary:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetUiPrefs = () => {
    try {
      localStorage.removeItem('vela_ui_zoom');
      localStorage.removeItem('vela_home_prefs_v1');
      localStorage.removeItem('vela_scale_mode');
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="min-h-screen bg-[#0F1116] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-[24px] bg-white/[0.045] backdrop-blur-2xl border border-white/15 p-7 flex flex-col gap-4 text-center shadow-2xl">
          <h1 className="font-editorial text-2xl text-white">Algo salió mal</h1>
          <p className="text-sm text-white/65 leading-relaxed">
            Vetro+ encontró un problema inesperado. Tus perfiles y biblioteca local siguen guardados.
          </p>
          <p className="text-xs font-mono text-rose-300/90 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2 break-words">
            {this.state.message}
          </p>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 px-5 py-2.5 rounded-full bg-white hover:bg-white/90 text-[#0F1116] text-sm font-semibold transition-colors"
            >
              Recargar Vetro+
            </button>
            <button
              type="button"
              onClick={this.handleResetUiPrefs}
              className="flex-1 px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/85 text-xs font-medium transition-colors"
            >
              Restablecer ajustes de interfaz
            </button>
          </div>
        </div>
      </div>
    );
  }
}
