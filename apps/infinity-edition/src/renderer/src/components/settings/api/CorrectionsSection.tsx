// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CorrectionsSection — Settings › Models › Model, « Corrections ».
 *
 * The person writes the rules the assistant follows when it runs on a local
 * model (main: hermes/correctionJournal, ipc/correctionHandlers). Each rule
 * can be paused or erased. An optional example (what the model answered,
 * what was expected) is kept with the rule and shown under it: it never goes
 * to the prompt, it is the material a per-user adapter would be trained from.
 *
 * Only this screen writes the journal; no agent can through the app.
 *
 * A refusal says what to change, never « unavailable »; a lost answer
 * (timeout) re-reads the journal, since the write may have landed; erasing
 * takes two clicks that a double-click cannot make.
 *
 * @module settings/api/CorrectionsSection
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsCard } from '../SettingsCard';

/** Safety timeout for every call to main (CLAUDE.md rule 9). */
const CALL_TIMEOUT_MS = 15_000;
/** A confirm click sooner than this after arming is the second half of a double-click. */
const CONFIRM_GUARD_MS = 500;
/** An armed erase disarms by itself. */
const CONFIRM_TIMEOUT_MS = 5_000;
/** Refusals main gives for what was typed: each has its own sentence. */
const REFUSALS = ['EMPTY_RULE', 'RULE_TOO_LONG', 'INVALID_EXAMPLE', 'INVALID_RULE'] as const;

/** The call, or a TIMEOUT error after CALL_TIMEOUT_MS; the timer is cleared either way. */
function withTimeout<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('TIMEOUT')), CALL_TIMEOUT_MS); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

const field: React.CSSProperties = {
  flex: 1, minWidth: 0, height: 32, boxSizing: 'border-box', fontSize: 12, padding: '0 10px',
  background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 6,
};
const area: React.CSSProperties = { ...field, height: 64, padding: '6px 10px', resize: 'vertical', fontFamily: 'inherit' };
const button: React.CSSProperties = {
  height: 32, padding: '0 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer', flexShrink: 0,
  background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
};
const muted: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' };
const alert: React.CSSProperties = { fontSize: 11, color: 'var(--accent-danger-text)' };

/** The journal as main reports it. Derived, not named: the interface in global.d.ts sits outside `declare global`. */
export type CorrectionsStateView = NonNullable<Awaited<ReturnType<Window['mnemo']['corrections']['list']>>['data']>;
type Res = { success: boolean; data?: CorrectionsStateView; error?: string };
type Entry = CorrectionsStateView['entries'][number];

/**
 * The « Corrections » card. Writes nothing on its own: every change is one
 * click of the person, sent to main, and the card shows main's answer.
 */
export default function CorrectionsSection() {
  const { t, lang } = useI18n();
  const [state, setState] = useState<CorrectionsStateView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rule, setRule] = useState('');
  const [showExample, setShowExample] = useState(false);
  const [rejected, setRejected] = useState('');
  const [corrected, setCorrected] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const armedAt = useRef(0);
  const alive = useRef(true);
  const ruleInput = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async (): Promise<void> => {
    // A host without this channel (an older preload, a test that swaps window.mnemo) shows the error state.
    if (!window.mnemo?.corrections) { setLoadError('UNAVAILABLE'); return; }
    try {
      const res = await withTimeout(window.mnemo.corrections.list());
      if (!alive.current) return;
      if (res.success && res.data) { setState(res.data); setLoadError(null); }
      else setLoadError(res.error ?? 'UNKNOWN');
    } catch (err) {
      if (alive.current) setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => { alive.current = false; };
  }, [load]);

  // An armed erase disarms after a while, so a later stray click cannot erase.
  useEffect(() => {
    if (!confirmId) return undefined;
    const id = setTimeout(() => setConfirmId(null), CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [confirmId]);

  /** One write. Returns true when main applied it. */
  const run = async (call: () => Promise<Res>): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await withTimeout(call());
      if (!alive.current) return false;
      if (res.success && res.data) { setState(res.data); return true; }
      const code = res.error ?? 'UNKNOWN';
      if ((REFUSALS as readonly string[]).includes(code)) setNotice(t(`corrections.refused.${code}`, { max: String(state?.maxRuleChars ?? 200) }));
      else if (code === 'NOT_FOUND') { setNotice(t('corrections.gone')); await load(); }
      else setNotice(t('corrections.failed', { error: code }));
      return false;
    } catch (err) {
      if (!alive.current) return false;
      const code = err instanceof Error ? err.message : String(err);
      // The write may have landed after all: show the journal as it is.
      if (code === 'TIMEOUT') { setNotice(t('corrections.timeout')); await load(); }
      else setNotice(t('corrections.failed', { error: code }));
      return false;
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const add = async (): Promise<void> => {
    if (!rule.trim()) return;
    // A hidden example is not sent: what is not on screen is not saved.
    const ok = await run(() => window.mnemo.corrections.add({
      rule,
      ...(showExample && rejected.trim() ? { rejected } : {}),
      ...(showExample && corrected.trim() ? { corrected } : {}),
    }));
    if (ok && alive.current) {
      setRule(''); setRejected(''); setCorrected(''); setShowExample(false);
      // The field was disabled during the call: give the keyboard back to it.
      requestAnimationFrame(() => ruleInput.current?.focus());
    }
  };

  const arm = (id: string): void => { armedAt.current = Date.now(); setConfirmId(id); };
  const confirmErase = (id: string): void => {
    if (Date.now() - armedAt.current < CONFIRM_GUARD_MS) return;
    setConfirmId(null);
    void run(() => window.mnemo.corrections.remove({ id }));
  };

  const title = t('corrections.title');
  if (!state && !loadError) {
    return <SettingsCard wide title={title}><div style={muted}>{t('corrections.loading')}</div></SettingsCard>;
  }
  if (!state) {
    return (
      <SettingsCard wide title={title}>
        <div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger-text)' }}>{t('corrections.error', { error: loadError ?? '' })}</div>
        <div><button type="button" style={button} onClick={() => { setLoadError(null); void load(); }}>{t('corrections.retry')}</button></div>
      </SettingsCard>
    );
  }

  const inUse = state.entries.filter(e => e.injected).length;
  const chip = state.brainIsLocal
    ? <span style={muted}>{t('corrections.count', { n: String(inUse), max: String(state.maxInjected) })}</span>
    : <span style={muted}>{t('corrections.notLocal')}</span>;
  const date = (at: string): string => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang);
  };
  const notSentLine = (e: Entry): string | null => {
    if (e.notSent === 'duplicate') return t('corrections.notSentDuplicate');
    if (e.notSent === 'limit') return t('corrections.notInPrompt', { max: String(state.maxInjected) });
    return null;
  };

  return (
    <SettingsCard wide title={title} aside={chip}>
      <div style={muted}>{t('corrections.localOnly')}</div>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        onSubmit={(e) => { e.preventDefault(); void add(); }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            ref={ruleInput}
            aria-label={t('corrections.ruleLabel')}
            placeholder={t('corrections.rulePlaceholder')}
            value={rule}
            maxLength={state.maxRuleChars}
            readOnly={busy}
            onChange={(e) => setRule(e.target.value)}
            style={field}
          />
          <button type="button" style={button} onClick={() => setShowExample(v => !v)} aria-expanded={showExample}>
            {showExample ? t('corrections.hideExample') : t('corrections.example')}
          </button>
          <button type="submit" style={button} disabled={busy || !rule.trim()}>{t('corrections.add')}</button>
        </div>
        {showExample && (
          <div style={{ display: 'flex', gap: 8 }}>
            <textarea aria-label={t('corrections.rejected')} placeholder={t('corrections.rejected')} value={rejected}
              maxLength={20_000} disabled={busy} onChange={(e) => setRejected(e.target.value)} style={area} />
            <textarea aria-label={t('corrections.corrected')} placeholder={t('corrections.corrected')} value={corrected}
              maxLength={20_000} disabled={busy} onChange={(e) => setCorrected(e.target.value)} style={area} />
          </div>
        )}
      </form>
      {notice && <div role="alert" style={alert}>{notice}</div>}

      {state.entries.length === 0 ? (
        <div style={muted}>{t('corrections.empty')}</div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {state.entries.map(e => {
            const why = notSentLine(e);
            const hasExample = e.rejected !== null || e.corrected !== null;
            return (
              <li key={e.id} data-testid="correction-row" style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
                  <input
                    type="checkbox"
                    aria-label={t('corrections.activeFor', { rule: e.rule })}
                    checked={e.active}
                    disabled={busy}
                    onChange={(ev) => { void run(() => window.mnemo.corrections.setActive({ id: e.id, active: ev.target.checked })); }}
                  />
                  <span style={{ flex: 1, minWidth: 0, color: e.active ? 'var(--text-primary)' : 'var(--text-muted)', overflowWrap: 'anywhere' }}>
                    {e.rule}
                    {why && <span style={{ ...muted, marginLeft: 8 }}>{why}</span>}
                  </span>
                  <span style={{ ...muted, flexShrink: 0 }}>{date(e.at)}</span>
                  {confirmId === e.id ? (
                    <button key="confirm" type="button" style={{ ...button, color: 'var(--accent-danger-text)' }} disabled={busy}
                      aria-label={t('corrections.confirmRemoveFor', { rule: e.rule })}
                      onClick={() => confirmErase(e.id)}>
                      {t('corrections.confirmRemove')}
                    </button>
                  ) : (
                    <button key="arm" type="button" style={button} disabled={busy}
                      aria-label={t('corrections.removeFor', { rule: e.rule })}
                      onClick={() => arm(e.id)}>
                      {t('corrections.remove')}
                    </button>
                  )}
                </div>
                {hasExample && (
                  <details style={{ ...muted, marginLeft: 24 }}>
                    <summary style={{ cursor: 'pointer' }}>{t('corrections.exampleShort')}</summary>
                    {e.rejected !== null && <div style={{ whiteSpace: 'pre-wrap' }}>{t('corrections.rejectedLine', { text: e.rejected })}</div>}
                    {e.corrected !== null && <div style={{ whiteSpace: 'pre-wrap' }}>{t('corrections.correctedLine', { text: e.corrected })}</div>}
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}
