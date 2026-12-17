// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ErrorFallback.test.tsx — the crash screen itself, isolated from the
 * ErrorBoundary that mounts it.
 *
 * ErrorBoundary.test.tsx already exercises this component end to end through
 * a real crash, but only for a thrown Error WITH a message and a mounted
 * BugReportProvider. This file pins the two branches that leaves untouched:
 * a null `error` (unknown-crash fallback text) and the report button's
 * absence when nothing is mounted to answer it — "a dead button is worse
 * than none" is a contract of this component, not just of the boundary.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ErrorFallback from './ErrorFallback';
import { BugReportContext, type BugReportApi } from '../feedback/bugReportContext';
import { setLang } from '../../i18n/useI18n';

afterEach(() => {
  cleanup();
  setLang('en');
});

const baseProps = {
  label: 'Vault Panel',
  surface: 'vault-panel',
  error: new Error('boom'),
  onRetry: vi.fn(),
  onReload: vi.fn(),
};

describe('ErrorFallback', () => {
  it('names the crashed surface and shows the error message', () => {
    render(<ErrorFallback {...baseProps} />);
    expect(screen.getByText('Vault Panel encountered an error')).toBeInTheDocument();
    expect(screen.getByText('boom')).toBeInTheDocument();
    expect(document.querySelector('[data-error-boundary="Vault Panel"]')).toBeInTheDocument();
  });

  it('falls back to an "unknown error" line when no Error was captured', () => {
    render(<ErrorFallback {...baseProps} error={null} />);
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
    // Whatever the exact copy, SOME text stands in for the missing message —
    // the <code> block is never left empty.
    const code = document.querySelector('code');
    expect(code?.textContent).toBeTruthy();
  });

  it('drops Retry when the caller says re-rendering cannot help, and swaps the hint', () => {
    // The hint beside Reload NAMES Retry, so it cannot be the hint shown when
    // Retry is not on screen to be named. Asserted on the real sentence rather
    // than on the key: nothing in the app checks that a key used in code
    // exists, and `t()` on a typo renders whatever getNestedValue returns.
    render(<ErrorFallback {...baseProps} showRetry={false} />);
    expect(screen.queryByTestId('error-boundary-retry')).not.toBeInTheDocument();
    const reload = screen.getByTestId('error-boundary-reload');
    expect(reload.getAttribute('title')).toBe(
      'Restarts this window from scratch. This failure cannot be undone in place: '
      + 'the window has to be reloaded.',
    );
  });

  it('keeps Retry and its own hint by default', () => {
    render(<ErrorFallback {...baseProps} />);
    expect(screen.getByTestId('error-boundary-retry')).toBeInTheDocument();
    expect(screen.getByTestId('error-boundary-reload').getAttribute('title'))
      .toContain('Use it when Retry keeps failing');
  });

  it('Retry calls onRetry', () => {
    const onRetry = vi.fn();
    render(<ErrorFallback {...baseProps} onRetry={onRetry} />);
    fireEvent.click(screen.getByTestId('error-boundary-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('Reload calls onReload', () => {
    const onReload = vi.fn();
    render(<ErrorFallback {...baseProps} onReload={onReload} />);
    fireEvent.click(screen.getByTestId('error-boundary-reload'));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('offers no report control when no provider answers — a dead button is worse than none', () => {
    render(<ErrorFallback {...baseProps} />);
    expect(screen.queryByTestId('error-boundary-report-bug')).not.toBeInTheDocument();
  });

  it('offers the report control, and opens it against the given surface and label, when a provider is mounted', () => {
    const open = vi.fn();
    const api: BugReportApi = { available: true, open };
    render(
      <BugReportContext.Provider value={api}>
        <ErrorFallback {...baseProps} />
      </BugReportContext.Provider>,
    );
    const btn = screen.getByTestId('error-boundary-report-bug');
    fireEvent.click(btn);
    expect(open).toHaveBeenCalledWith({ surface: 'vault-panel', title: 'Vault Panel' });
  });
});
