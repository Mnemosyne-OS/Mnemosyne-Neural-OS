// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EngineBenchSection — the community engine bench, Settings › Vaults (doc 291).
 *
 * One button runs the bench in main (a temporary sandbox, the real ingest and
 * retrieval); the section shows the phase while it runs, then the measured
 * numbers, the whole JSON, and Send / Copy. Send asks main to send ITS copy of
 * the result: the page never hands back what leaves the machine.
 *
 * States: idle (the button), running (phase + Stop), error (the reason, in
 * words), result (numbers + actions).
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { SettingsCard } from '../SettingsCard';

/** Main gives the run 15 min; the page waits that and a margin, never forever. */
const RUN_DEADLINE_MS = 16 * 60_000;
const KNOWN_ERRORS = new Set(['EMBED_NOT_LOCAL', 'EMBED_PAUSED', 'EMBED_UNAVAILABLE', 'CANCELLED', 'ALREADY_RUNNING', 'NOT_ISOLATED', 'OTHER_BENCH_RUNNING']);

const col: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 };
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.5, margin: 0 };
const line: React.CSSProperties = { margin: 0, lineHeight: 1.5 };
const warn: React.CSSProperties = { ...line, color: 'var(--accent-warning-text, var(--text-secondary))' };
const button: React.CSSProperties = {
  alignSelf: 'flex-start', padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer',
  background: 'var(--accent)', color: 'var(--text-on-accent)', border: 'none',
};
const ghost: React.CSSProperties = { ...button, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' };
const pre: React.CSSProperties = {
  maxHeight: 240, overflow: 'auto', margin: 0, padding: 10, borderRadius: 8, fontSize: 11,
  background: 'var(--bg-surface-2, var(--bg-surface))', border: '1px solid var(--border-subtle)', whiteSpace: 'pre-wrap',
};

export default function EngineBenchSection() {
  const { t } = useI18n();
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<EngineBenchProgress | null>(null);
  const [result, setResult] = useState<EngineBenchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => window.mnemo.engineBench.onProgress(setProgress), []);

  const sayError = (code: string): string =>
    KNOWN_ERRORS.has(code) ? t(`engineBench.error.${code}`) : t('engineBench.error.generic', { code });

  const run = useCallback(async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    setSent(null);
    setSendError(null);
    setProgress(null);
    try {
      const r = await withDeadlineCode(window.mnemo.engineBench.run(), 'IPC_TIMEOUT', RUN_DEADLINE_MS);
      if (r.success && r.data) setResult(r.data);
      else setError(r.error ?? 'UNKNOWN');
    } catch (err) {
      console.error('[EngineBenchSection] run failed:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }, []);

  const cancel = useCallback(async () => {
    try {
      await withDeadlineCode(window.mnemo.engineBench.cancel(), 'IPC_TIMEOUT');
    } catch (err) {
      console.error('[EngineBenchSection] cancel failed:', err);
    }
  }, []);

  const send = useCallback(async () => {
    setSendError(null);
    setSending(true);
    try {
      const r = await withDeadlineCode(window.mnemo.engineBench.send(), 'IPC_TIMEOUT');
      if (r.success && r.data) setSent(r.data.id);
      else setSendError(r.error ?? 'UNKNOWN');
    } catch (err) {
      console.error('[EngineBenchSection] send failed:', err);
      setSendError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }, []);

  // Through main's clipboard: navigator.clipboard refuses without a word when
  // the settings window is not the focused document (seen 2026-12-04).
  const copy = useCallback(async () => {
    if (!result) return;
    setCopyFailed(false);
    try {
      const r = await withDeadlineCode(window.mnemo.dialog.copyText(JSON.stringify(result, null, 2)), 'IPC_TIMEOUT');
      if (!r.success) throw new Error(r.error ?? 'COPY_FAILED');
      setCopied(true);
    } catch (err) {
      console.error('[EngineBenchSection] copy failed:', err);
      setCopyFailed(true);
    }
  }, [result]);

  const m = result?.benches.memory;

  return (
    <SettingsCard wide title={t('engineBench.title')}>
      <div style={col}>
        <p style={line}>{t('engineBench.why')}</p>
        <p style={muted}>{t('engineBench.intro')}</p>

        {running ? (
          <>
            <p style={line} role="status">
              {progress ? t(`engineBench.phase.${progress.phase}`, { done: progress.done, total: progress.total }) : t('engineBench.phase.prepare')}
            </p>
            <button type="button" style={ghost} onClick={cancel}>{t('engineBench.cancel')}</button>
          </>
        ) : (
          <button type="button" style={button} onClick={run}>{t('engineBench.run')}</button>
        )}

        {error && <p style={warn} role="alert">{sayError(error)}</p>}

        {m && result && (
          <>
            <p style={line}>{t('engineBench.found', { hit5: m.hit5, asked: m.asked, hit1: m.hit1 })}</p>
            <p style={line}>{t('engineBench.ingestSpeed', { rate: m.ingestLinesPerSec })}</p>
            <p style={line}>{t('engineBench.querySpeed', { median: m.queryMsMedian, p95: m.queryMsP95 })}</p>
            <p style={muted}>{t('engineBench.embed', { model: m.embed.model, precision: m.embed.passagePrecision, device: m.embed.passageDevice })}</p>
            {m.textOnly !== 0 && <p style={warn}>{t('engineBench.textOnly', { count: m.textOnly })}</p>}
            {m.semanticUsed < m.asked && <p style={warn}>{t('engineBench.wordsOnly', { count: m.asked - m.semanticUsed })}</p>}
            <details>
              <summary style={{ ...muted, cursor: 'pointer' }}>{t('engineBench.showJson')}</summary>
              <pre style={pre}>{JSON.stringify(result, null, 2)}</pre>
            </details>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={button} onClick={send} disabled={sent !== null || sending}>
                {sending ? t('engineBench.sending') : t('engineBench.send')}
              </button>
              <button type="button" style={ghost} onClick={copy}>{copied ? t('engineBench.copied') : t('engineBench.copy')}</button>
            </div>
            {copyFailed && <p style={warn} role="alert">{t('engineBench.copyFailed')}</p>}
            {sent && <p style={line} role="status">{t('engineBench.sent', { id: sent })}</p>}
            {sendError && <p style={warn} role="alert">{t('engineBench.error.send', { code: sendError })}</p>}
          </>
        )}
      </div>
    </SettingsCard>
  );
}
