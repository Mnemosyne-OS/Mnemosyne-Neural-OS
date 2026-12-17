// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebStatusCard — the single place that answers "does web search actually work?".
 *
 * Never optimistic. The verdict distinguishes five states, including the one a plain
 * connectivity check would hide: a backend that answers `HTTP 200` with results about
 * something else entirely. That is the measured failure mode of the hosted provider
 * (see docs/features/web-search.md), so "reachable" is not allowed to read as "working".
 *
 * @module settings/pages/web/WebStatusCard
 */
import { useI18n } from '../../../../i18n/useI18n';
import { hint } from './webStyles';

/** Outcome of the last connection probe, owned by the parent page. */
export type TestState =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; ok: boolean; relevant: boolean; ms: number; count: number; sample?: string; error?: string };

interface Props {
  /** The selected provider has what it needs (Jina key / SearXNG URL / Hermes consent + install). */
  ready: boolean;
  /** What "not configured" should tell the person to do. Defaults to the
   *  credential sentence, which is wrong for Hermes: it has no credential. */
  notReadyHintKey?: string;
  /** The master switch. */
  enabled: boolean;
  test: TestState;
  onTest: () => void;
}

export function WebStatusCard({ ready, notReadyHintKey = 'web.statusNotConfiguredHint', enabled, test, onTest }: Props): JSX.Element {
  const { t } = useI18n();

  /** Dot colour + headline + detail, derived from config and the last probe. */
  const status = ((): { color: string; label: string; detail: string } => {
    if (!ready) return { color: 'var(--text-muted)', label: t('web.statusNotConfigured'), detail: t(notReadyHintKey) };
    if (!enabled) return { color: 'var(--text-muted)', label: t('web.statusOff'), detail: t('web.statusOffHint') };
    if (test.kind === 'running') return { color: 'var(--accent-link, #4ea1ff)', label: t('web.statusChecking'), detail: '' };
    if (test.kind === 'idle') return { color: 'var(--text-muted)', label: t('web.statusUnknown'), detail: t('web.statusUnknownHint') };
    if (!test.ok) return { color: 'var(--accent-red, #ff1744)', label: t('web.statusError'), detail: test.error ?? '' };
    // Reachable but off topic — the failure this card exists to make visible.
    if (!test.relevant) return { color: 'var(--accent-orange, #f59e0b)', label: t('web.statusOffTopic'), detail: t('web.statusOffTopicHint') };
    return {
      color: 'var(--accent-green, #00e676)',
      label: t('web.statusReady'),
      detail: t('web.statusReadyHint').replace('{ms}', String(test.ms)).replace('{count}', String(test.count)),
    };
  })();

  const canTest = ready && test.kind !== 'running';

  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '14px',
      borderRadius: '10px', border: '1px solid var(--border-subtle)',
      background: 'var(--hint-bg)', marginBottom: '24px',
    }}>
      <span style={{
        width: 8, height: 8, borderRadius: '50%', marginTop: 5, flexShrink: 0,
        background: status.color, boxShadow: `0 0 6px ${status.color}`,
      }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{status.label}</div>
        {status.detail && <div style={{ ...hint, marginTop: '3px' }}>{status.detail}</div>}
        {test.kind === 'done' && test.sample && (
          <div style={{ ...hint, marginTop: '4px', fontStyle: 'italic', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('web.testSample').replace('{title}', test.sample)}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onTest}
        disabled={!canTest}
        style={{
          flexShrink: 0, padding: '7px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: 600,
          background: 'transparent', color: ready ? 'var(--text-primary)' : 'var(--text-muted)',
          border: '1px solid var(--border-subtle)', cursor: canTest ? 'pointer' : 'not-allowed',
        }}
      >
        {test.kind === 'running' ? t('web.testing') : t('web.test')}
      </button>
    </div>
  );
}
