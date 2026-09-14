'use client';

import { ThemeProvider, createGlobalStyle } from 'styled-components';
import { pctgTheme } from '../theme/pctgTheme';
import { ErrorBoundary } from '../components/ErrorBoundary';

const GlobalStyle = createGlobalStyle`
  :root {
    --pctg-bg: ${({ theme }) => theme.colors.background};
    --pctg-surface: ${({ theme }) => theme.colors.surface};
    --pctg-primary: ${({ theme }) => theme.colors.primary};
    --pctg-secondary: ${({ theme }) => theme.colors.secondary};
    --pctg-accent: ${({ theme }) => theme.colors.accent};
    --pctg-text: ${({ theme }) => theme.colors.textPrimary};
    --pctg-text-muted: ${({ theme }) => theme.colors.textSecondary};
    --pctg-border: ${({ theme }) => theme.colors.border};
    --pctg-shadow: ${({ theme }) => theme.colors.shadow};
  }

  html {
    background: var(--pctg-bg);
    color-scheme: light;
  }

  body {
    background: var(--pctg-bg);
    color: var(--pctg-text);
    font-family: ${({ theme }) => theme.typography.fontFamily};
  }

  h1, h2, h3, h4, h5, h6, .font-display, .dashboard-title {
    font-family: ${({ theme }) => theme.typography.headingFontFamily};
    letter-spacing: 0.02em;
    text-transform: none;
  }

  button, input, textarea, select {
    font-family: ${({ theme }) => theme.typography.fontFamily};
  }

  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-track { background: #f1f1f1; }
  ::-webkit-scrollbar-thumb { background: #B9BFCB; border-radius: 5px; }
  ::-webkit-scrollbar-thumb:hover { background: #A0A7B5; }

  *:focus-visible { outline: 2px solid var(--pctg-primary); outline-offset: 1px; }
`;

export function Providers({ children }) {
  return (
    <ErrorBoundary>
      <ThemeProvider theme={pctgTheme}>
        <GlobalStyle />
        {children}
      </ThemeProvider>
    </ErrorBoundary>
  );
}
