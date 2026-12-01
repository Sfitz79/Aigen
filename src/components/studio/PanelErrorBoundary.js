'use client';

import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default class PanelErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '', stack: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || String(error || 'Unknown error'), stack: error?.stack || '' };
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
          {this.state.stack && <pre className="mx-auto max-h-40 max-w-2xl overflow-auto text-left text-[10px] leading-relaxed text-rose-300/70">{this.state.stack}</pre>}
          <button
            onClick={() => this.setState({ hasError: false, message: '', stack: '' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-medium text-slate-200">
            <RefreshCw className="w-3.5 h-3.5" /> Retry panel
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
