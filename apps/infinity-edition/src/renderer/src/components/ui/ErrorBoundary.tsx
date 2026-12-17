// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import ErrorFallback from './ErrorFallback';
import { isModuleLoadError } from '../../lib/lazyWithRetry';

interface Props {
  children: ReactNode;
  fallbackLabel?: string;
  /**
   * Stable id a bug report filed from the crash screen travels under.
   * Defaults to the label, slugified — good enough for a widget, but the
   * shell-level boundaries name theirs so reports group with the window's own.
   */
  surface?: string;
  /**
   * How "Reload" restarts the window. Defaults to a full page reload, which is
   * the only thing that clears a `React.lazy` chunk whose fetch failed (the
   * rejected promise is cached; a re-render replays the rejection). Injectable
   * so a test can prove the button is wired without navigating jsdom.
   */
  onReload?: () => void;
  /**
   * Where the crash screen is drawn, when it is not simply where the children
   * were. A boundary around one window of the spatial canvas needs its screen
   * inside that window's rectangle — the children position themselves, the
   * fallback cannot — so the caller that knows the rectangle wraps it. Left
   * out, the fallback is returned as it always was.
   */
  wrapFallback?: (fallback: ReactNode) => ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

function slug(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'component';
}

/**
 * ErrorBoundary — Catches unhandled errors in the React component tree
 * and shows a recovery UI instead of a blank white screen.
 *
 * The screen itself lives in ErrorFallback (a function component, because it
 * needs hooks: the language and the bug-report opener).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Reaches the journal through errorCapture, so the report filed from the
    // fallback carries this stack.
    console.error(
      `[ErrorBoundary] ${this.props.fallbackLabel ?? 'Component'} crashed:`,
      error,
      info.componentStack,
    );
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
  };

  handleHardReload = () => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const label = this.props.fallbackLabel ?? 'Component';
      const fallback = (
        <ErrorFallback
          label={label}
          surface={this.props.surface ?? slug(label)}
          error={this.state.error}
          onRetry={this.handleReload}
          onReload={this.handleHardReload}
          // Re-rendering cannot reach a module the browser has already written
          // off, so the control that re-renders is not offered for it.
          showRetry={!isModuleLoadError(this.state.error)}
        />
      );
      return this.props.wrapFallback ? this.props.wrapFallback(fallback) : fallback;
    }

    return this.props.children;
  }
}
