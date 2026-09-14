'use client';

import React from 'react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '2rem',
          margin: '1rem',
          borderRadius: '8px',
          background: 'rgba(255,50,50,0.08)',
          border: '1px solid rgba(255,50,50,0.3)',
          color: '#ff6b6b',
          fontFamily: 'system-ui, sans-serif',
        }}>
          <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>Something went wrong</h2>
          <p style={{ margin: 0, fontSize: '0.85rem', opacity: 0.8 }}>
            {this.state.error?.message || 'An unexpected error occurred.'}
          </p>
          <button
            onClick={() => this.setState({ hasError: false, error: null })}
            style={{
              marginTop: '1rem',
              padding: '0.4rem 1rem',
              borderRadius: '6px',
              border: '1px solid rgba(255,50,50,0.4)',
              background: 'rgba(255,50,50,0.1)',
              color: '#ff6b6b',
              cursor: 'pointer',
              fontSize: '0.8rem',
            }}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
