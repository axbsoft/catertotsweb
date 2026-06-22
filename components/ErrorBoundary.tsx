import { Component, ErrorInfo, ReactNode } from 'react';

// App-wide safety net. Without this, any render-time exception unmounts the whole
// React tree and the user sees a blank white page (only a reload recovers). This
// catches the error, logs it, and shows a friendly "something went wrong" card with
// a reload button instead.
interface Props { children: ReactNode; }
interface State { hasError: boolean; }

class ErrorBoundary extends Component<Props, State> {
  declare props: Props;
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-stone-50">
          <div className="max-w-md w-full bg-white rounded-[2rem] border border-stone-100 shadow-xl p-8 sm:p-10 text-center">
            <div className="w-16 h-16 rounded-2xl bg-rose-100 flex items-center justify-center text-3xl mx-auto mb-5">😕</div>
            <h2 className="text-2xl font-black text-stone-800 font-display mb-2">Something went wrong</h2>
            <p className="text-stone-500 font-medium text-sm leading-relaxed mb-6">
              The page hit an unexpected error. Reloading usually fixes it — your data is safe.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
