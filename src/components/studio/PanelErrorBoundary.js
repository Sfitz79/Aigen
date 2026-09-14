'use client';

import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default class PanelErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || String(error || 'Unknown error') };
  }

  componentDidCatch(error, info) {
    console.error('[PanelErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="border border-rose-500/30 bg-rose-500/10 rounded-xl p-8 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
          <p className="text-sm font-medium text-rose-300">This panel hit a runtime error</p>
          <p className="text-xs text-rose-400/80 font-mono break-all max-w-xl mx-auto">{this.state.message}</p>
          <button
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-medium text-slate-200">
            <RefreshCw className="w-3.5 h-3.5" /> Retry panel
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
