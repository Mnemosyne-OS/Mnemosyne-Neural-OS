// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ErrorFallback — what a crashed surface shows, and the three ways out of it.
 *
 * Its own function component because the boundary is a class, and the two
 * things this screen needs are hooks: the language, and the bug-report opener
 * every window header already carries (doc 101). A crash is the one moment a
 * person is most willing to file a report, and it used to be the one screen
 * without the control.
 *
 * Three actions, because they answer three different failures:
 *
 * - **Retry** re-renders the subtree. Enough for a one-off throw.
 * - **Reload** restarts the whole window. Needed for a chunk that failed to
 *   fetch (a dev server restarted, a build swapped under the page): the
 *   document's module map remembers the failed url and hands the same
 *   rejection back without a request, so no amount of re-rendering can reach
 *   the network again — measured 2026-09-12, see lib/lazyWithRetry.
 *   For exactly that error class Retry is **absent**, not disabled, on the
 *   same ground as the report control below: a button that cannot work is
 *   worse than none, and this one cost a real reader three minutes of
 *   pressing it. The boundary decides; `showRetry` carries the verdict.
 * - **Report a problem** opens the modal against this surface. The crash is
 *   already in the journal by then — `componentDidCatch` logged it and
 *   `errorCapture` forwards every `console.error` — so the report carries the
 *   stack the reader would ask for first.
 *
 * ⚠️ The report control is absent, not disabled, when no provider is mounted:
 * a button that cannot work is worse than none (see bugReportContext).
 *
 * @module components/ui/ErrorFallback
 */
import { useI18n } from '../../i18n/useI18n';
import { useBugReport } from '../feedback/bugReportContext';

export interface ErrorFallbackProps {
  /** What the human calls the crashed surface. */
  label: string;
  /** Stable id the report travels under (`surface` in the payload). */
  surface: string;
  error: Error | null;
  onRetry: () => void;
  onReload: () => void;
  /**
   * Whether re-rendering the subtree could change anything. Defaults to true —
   * only the caller that recognised an unretryable failure passes false, and
   * then the control is gone rather than dead.
   */
  showRetry?: boolean;
}

/**
 * The crash screen of an error boundary: retry, hard reload, and report the
 * problem. Each control is absent when it cannot work, never dead (doc 101 §11).
 */
export default function ErrorFallback({
  label, surface, error, onRetry, onReload, showRetry = true,
}: ErrorFallbackProps): React.JSX.Element {
  const { t } = useI18n();
  const bugReport = useBugReport();

  return (
    <div
      // Named so a test can tell "this crashed" apart from "this never
      // rendered" — the two look identical from the outside otherwise.
      data-error-boundary={label}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        padding: '2rem',
        gap: '1rem',
        color: 'var(--text-secondary, #999)',
        fontFamily: 'var(--font-mono, monospace)',
        fontSize: '0.85rem',
      }}>
      <div style={{ fontSize: '2rem' }}>⚠️</div>
      <div style={{ fontWeight: 600, color: 'var(--text-primary, #ccc)' }}>
        {t('errorBoundary.title', { label })}
      </div>
      <code style={{
        maxWidth: '80%',
        overflow: 'auto',
        padding: '0.75rem 1rem',
        borderRadius: '8px',
        background: 'var(--bg-surface, rgba(255,255,255,0.05))',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      }}>
        {error?.message ?? t('errorBoundary.unknown')}
      </code>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.5rem' }}>
        {showRetry && (
          <button
            data-testid="error-boundary-retry"
            onClick={onRetry}
            style={buttonStyle}
          >
            {t('errorBoundary.retry')}
          </button>
        )}
        <button
          data-testid="error-boundary-reload"
          onClick={onReload}
          // The hint names Retry, so it cannot be the hint shown when Retry is
          // not on screen to be named.
          title={t(showRetry ? 'errorBoundary.reloadHint' : 'errorBoundary.reloadOnlyHint')}
          style={buttonStyle}
        >
          {t('errorBoundary.reload')}
        </button>
        {bugReport.available && (
          <button
            data-testid="error-boundary-report-bug"
            onClick={() => bugReport.open({ surface, title: label })}
            style={buttonStyle}
          >
            {t('feedback.bug.reportAction')}
          </button>
        )}
      </div>
    </div>
  );
}

const buttonStyle: React.CSSProperties = {
  padding: '0.5rem 1.5rem',
  borderRadius: '6px',
  border: '1px solid var(--border-focus)',
  background: 'var(--bg-surface, rgba(255,255,255,0.08))',
  color: 'var(--text-primary, #ccc)',
  cursor: 'pointer',
  fontSize: '0.85rem',
  fontFamily: 'var(--font-family)',
};
