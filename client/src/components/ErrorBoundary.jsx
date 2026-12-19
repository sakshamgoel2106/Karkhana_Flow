import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error caught by ErrorBoundary:', error?.message, info?.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-espresso-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-espresso-200 shadow-editorial-lg p-8 text-center space-y-5">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-brand-50 border border-brand-200 text-brand-600 flex items-center justify-center">
              <AlertTriangle size={26} />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-extrabold text-espresso-900">Something went wrong</h1>
              <p className="text-sm text-espresso-600 leading-relaxed">
                This screen ran into an unexpected display error. Your saved inventory data is safe.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold shadow-terracotta transition-all"
              >
                <RefreshCw size={14} /> Reload Page
              </button>
              <a
                href="/"
                onClick={this.handleReset}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-espresso-100 hover:bg-espresso-200 text-espresso-800 text-xs font-bold transition-colors"
              >
                <Home size={14} /> Go to Dashboard
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
