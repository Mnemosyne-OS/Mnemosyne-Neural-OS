// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HealthSection — the memory health panel (Governance).
 *
 * One line per finding, in the words a human uses, with what to do next attached.
 * It reads; it never repairs. Every fix already lives on a channel that says who is
 * allowed to run it, and a panel that could also delete things is a panel nobody
 * opens.
 *
 * ⚖️ The two groups are the point. "I can fix this" covers pointers, tombstones and
 * index rows: removing one that points at nothing costs nothing. "Your call" covers
 * anything that deletes a chronicle or decides which vault owns a folder. Merging
 * them is how a counter gets driven to zero by throwing memory away.
 *
 * 🎭 A finding whose count is `null` could not be measured and says so. It is never
 * drawn as 0, and it holds the whole report back from claiming to be clean.
 *
 * Handles loading / error / data, and cleans up after itself.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { SettingsLoader } from '../settings/SettingsLoader';
import { copyToClipboard } from '../../utils/clipboard';
import {
  verdictOf, agentFixable, humanOnly, inconclusive, isWorthShowing, buildAgentPrompt,
  type HealthReport, type HealthFinding, type HealthCheckId, type HealthSample,
} from '../../../../shared/health/healthModel';

/** The checks, in the order a human should read them. */
const ORDER: readonly HealthCheckId[] = [
  'contentStale', 'filesGone', 'filesBack', 'movesLost',
  'lexicalOrphans', 'lexicalBacklog', 'foreignCode', 'duplicatedFolders',
];

const cardStyle: React.CSSProperties = {
  padding: '10px 12px', borderRadius: '8px',
  background: 'var(--bg-void, #141416)', border: '1px solid var(--border-subtle)',
};

const btn = (primary: boolean, disabled: boolean): React.CSSProperties => ({
  flexShrink: 0, padding: '7px 14px', borderRadius: '8px', fontSize: '12px',
  cursor: disabled ? 'default' : 'pointer', fontWeight: primary ? 600 : 400,
  background: primary ? 'var(--accent-info-bg)' : 'var(--bg-surface)',
  border: `1px solid ${primary ? 'var(--accent-info-border)' : 'var(--border-subtle)'}`,
  color: primary ? 'var(--accent-info-text)' : 'var(--text-secondary)',
  opacity: disabled ? 0.6 : 1,
});

export default function HealthSection() {
  const { t } = useI18n();
  // 🪤 Re-armed on every mount, not only cleared on unmount: React runs an effect's
  // cleanup when it hides a subtree and re-runs it when it reveals one, so a ref
  // that is only ever set to false stays false for a component on screen and throws
  // every later result away in silence (aliveRefDrift.test.ts).
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Idle by default. The quick pass stats every registry row and the deep pass reads
  // hundreds of megabytes, so neither runs because a page was opened.
  const [busy, setBusy] = useState<false | 'quick' | 'deep'>(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<HealthReport | null>(null);
  const [copied, setCopied] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  /**
   * A clock while it works.
   *
   * 🪤 Measured on the real install: the SAME quick scan took 773 ms with a warm file
   * cache and 41 171 ms cold. Forty seconds behind a frozen label is what "c'est
   * bloqué" looks like — the lesson doc 86 §v8 paid for at almost exactly the same
   * duration, and its answer was this: a percentage that creeps against a guessed
   * ceiling looks stuck, a clock never does.
   *
   * Rule 13: the interval is cleared when the work ends and when the panel goes away.
   */
  useEffect(() => {
    if (busy === false) return;
    setElapsed(0);
    const started = Date.now();
    const id = setInterval(() => { setElapsed(Math.floor((Date.now() - started) / 1000)); }, 1000);
    return () => { clearInterval(id); };
  }, [busy]);

  const busyLabel = (): string =>
    elapsed > 0 ? `${t('health.scanning')} ${elapsed}s` : t('health.scanning');

  const scan = useCallback(async (deep: boolean) => {
    if (alive.current) { setBusy(deep ? 'deep' : 'quick'); setError(null); setCopied(false); }
    try {
      const res = await window.mnemo.health.scan({ deep });
      if (!alive.current) return;
      if (res.success && res.data) setReport(res.data as unknown as HealthReport);
      else setError(res.error ?? t('health.errorScan'));
    } catch (err) {
      if (alive.current) setError(String((err as Error)?.message ?? err));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [t]);

  const copyPrompt = useCallback(async () => {
    if (!report) return;
    // 🪤 NOT `navigator.clipboard.writeText`: it rejects with "Write permission
    // denied" in this renderer whenever the window lacks focus, which is exactly
    // what the field screenshot showed. `copyToClipboard` goes through Electron's
    // own module first — the repo's own helper, written after this was found three
    // times before; this was the fourth.
    const ok = await copyToClipboard(buildAgentPrompt(report));
    if (!alive.current) return;
    if (ok) setCopied(true);
    else setError(t('health.copyFailed'));   // never claim a copy that did not land
  }, [report, t]);

  const verdict = report ? verdictOf(report) : null;
  const shown = report
    ? [...report.findings].filter(isWorthShowing)
      .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
    : [];

  /** A sample reads in the UI's language, never in the words main happened to use. */
  const sampleText = (s: HealthSample): string => {
    if (s.count !== undefined) {
      return t('health.sampleCount').replace('{n}', String(s.count)).replace('{what}', s.label);
    }
    // 🎭 An unreadable date is its own line, not day zero.
    if (s.days === null) return t('health.sampleAgeUnknown').replace('{what}', s.label);
    if (s.days !== undefined) {
      return t('health.sampleDays').replace('{n}', String(s.days)).replace('{what}', s.label);
    }
    return s.label;
  };

  const line = (f: HealthFinding) => {
    const samples = f.samples ?? [];
    return (
    <div key={f.id} style={{ padding: '6px 0' }}>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'baseline' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: 'var(--text-primary)', minWidth: '52px' }}>
          {f.count === null ? '—' : f.count}
        </span>
        <span style={{ fontSize: '13px', color: 'var(--text-primary)' }}>
          {t(`health.check.${f.id}.label`)}
        </span>
      </div>
      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginLeft: '60px' }}>
        {f.count === null
          ? `${t('health.notMeasured')} — ${f.unknownReason ?? ''}`
          : t(`health.check.${f.id}.action`)}
        {f.examined
          ? ` · ${t('health.examined').replace('{seen}', String(f.examined.seen)).replace('{total}', String(f.examined.total))}`
          : ''}
      </div>
      {samples.length > 0 && (
        <ul style={{ margin: '4px 0 0 60px', padding: 0, listStyle: 'none' }}>
          {/* Keyed by POSITION as well as label: main shortens a sample to its last
              two path segments, so two files under different roots arrive with the
              same label and React would draw one of the two examples. */}
          {samples.map((s, i) => (
            <li key={`${i}:${s.label}`} style={{ fontSize: '11px', color: 'var(--text-muted)', opacity: 0.85 }}>
              {sampleText(s)}
            </li>
          ))}
        </ul>
      )}
    </div>
    );
  };

  const group = (title: string, items: readonly HealthFinding[]) => (
    items.length === 0 ? null : (
      <div style={{ marginTop: '10px' }}>
        <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
          {title}
        </div>
        {items.map(line)}
      </div>
    )
  );

  // Findings that belong to neither group: nothing is known about who should act.
  // Not only the `null` counts — a bounded pass that found nothing has no work to
  // hand anybody either, and it is what holds the headline back from "clean", so it
  // has to be the row that explains the headline.
  const unknowns = report ? inconclusive(report) : [];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
        {/* No heading of its own: the window that holds this is titled
            `health.title`, and two identical titles stacked is noise. */}
        <div>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', maxWidth: '540px' }}>
            {t('health.subtitle')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" style={btn(true, busy !== false)} disabled={busy !== false} onClick={() => void scan(false)}>
            {busy === 'quick' ? busyLabel() : report ? t('health.rescan') : t('health.scan')}
          </button>
          <button
            type="button"
            style={btn(false, busy !== false)}
            disabled={busy !== false}
            onClick={() => void scan(true)}
            title={t('health.deepHint')}
          >
            {busy === 'deep' ? busyLabel() : t('health.deep')}
          </button>
        </div>
      </div>

      {busy !== false && <div style={{ marginTop: '10px' }}><SettingsLoader label={busyLabel()} /></div>}

      {error && (
        <div style={{ ...cardStyle, marginTop: '10px', color: 'var(--accent-danger-text, #f87171)', fontSize: '12px' }}>
          {error}
        </div>
      )}

      {!busy && !report && !error && (
        <div style={{ ...cardStyle, marginTop: '10px', fontSize: '12px', color: 'var(--text-muted)' }}>
          {t('health.idle')}
        </div>
      )}

      {report && busy === false && (
        <div style={{ ...cardStyle, marginTop: '10px' }}>
          <div style={{ fontSize: '12.5px', color: 'var(--text-primary)' }}>
            {verdict === 'clean' && `✦ ${t('health.clean')}`}
            {verdict === 'issues' && `⚠ ${t('health.issues').replace('{n}', String(shown.filter(f => f.count !== null).length))}`}
            {verdict === 'unknown' && `? ${t('health.unknown')}`}
            <span style={{ color: 'var(--text-muted)', marginLeft: '8px', fontSize: '11px' }}>
              {(report.durationMs / 1000).toFixed(1)}s
              {report.deep ? '' : ` · ${t('health.quickOnly')}`}
            </span>
          </div>

          {/* `--accent-warning-text`, not `--accent-warn-text`: the second name is
              defined nowhere, so this line — the one that says the numbers above are
              a MINIMUM — painted itself the literal fallback in both themes, and on
              the light paper theme that is a pale yellow on near-white. */}
          {report.unreadableVaults?.length ? (
            <div style={{ fontSize: '11.5px', color: 'var(--accent-warning-text)', marginTop: '6px' }}>
              {t('health.unreadableVaults').replace('{n}', String(report.unreadableVaults.length))}
              {': '}{report.unreadableVaults.join(', ')}
            </div>
          ) : null}

          {group(t('health.canFix'), agentFixable(report))}
          {group(t('health.yourCall'), humanOnly(report))}
          {group(t('health.couldNotCheck'), unknowns)}

          {shown.length > 0 && (
            <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button type="button" style={btn(false, false)} onClick={() => void copyPrompt()}>
                {copied ? t('health.copied') : t('health.copyPrompt')}
              </button>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('health.copyHint')}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
