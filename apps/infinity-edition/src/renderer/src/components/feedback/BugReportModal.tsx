// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BugReportModal — write what happened, SEE what leaves, then decide.
 *
 * The preview is the point. "We collect anonymous diagnostics" is a sentence
 * anyone can write; showing the exact object, field by field, is the only
 * version of it that can be checked. It renders what `feedback:diagnostics`
 * returned, and `feedback:submit` rebuilds that same object in main rather than
 * accepting one from here, so the preview is a promise instead of a description.
 *
 * ⚠️ ANONYMISED IS NOT ANONYMOUS, and the panel says so. The report is signed by
 * the sovereign wallet, which is how the gate knows the sender is real, so the
 * address is IN the preview under its own heading. Claiming anonymity while
 * sending an identifier is the one lie this surface could tell.
 *
 * ⚠️ It portals to the body. The canvas is a transformed plane, and anything
 * rendered inside it is painted at the board's zoom (doc 59 §6.7): a dialog left
 * in there would be unreadable at 40 %.
 *
 * ⚠️ It does not close itself on success. A box that disappears is the same
 * failure as a silent one, with an animation (doc 92 §14): the outcome is shown
 * where the send button was, and the human closes it.
 *
 * @module components/feedback/BugReportModal
 */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import { openMessagesWidget } from '../../lib/founderMessages';
import type { BugReportTarget } from './bugReportContext';
import { isStuckQueued, queuedReasonLine } from '../../lib/queuedReasonLine';
import { HostnameKeyRecovery } from '../widgets/wallet/HostnameKeyRecovery';

const MESSAGE_MAX = 2000;

type Phase = 'loading' | 'ready' | 'loadError' | 'sending' | 'sent' | 'queued' | 'cooldown' | 'sendError';

interface Props {
  target: BugReportTarget;
  onClose: () => void;
}

/**
 * The bug report: what the author writes, and above the button the exact
 * payload main will send. Main builds that payload, never this component.
 */
export default function BugReportModal({ target, onClose }: Props): React.JSX.Element {
  const { t, lang } = useI18n();
  const [phase, setPhase] = useState<Phase>('loading');
  const [context, setContext] = useState<Record<string, string | number | boolean>>({});
  /**
   * The failures the app recorded, verbatim.
   *
   * ⚠️ Shown IN FULL, and that is the whole deal this panel offers. A stack
   * carries file paths and can carry a document name, so the only honest form
   * of attaching one is a form its sender read first. Main took this snapshot
   * when the preview opened and sends THAT — nothing arriving in between rides
   * along unseen.
   */
  const [errors, setErrors] = useState<string[]>([]);
  const [wallet, setWallet] = useState<string | undefined>(undefined);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** Why a queued report was kept (main names it); null = no reason given. */
  const [queuedReason, setQueuedReason] = useState<string | null>(null);
  const [retryAfterMs, setRetryAfterMs] = useState(0);
  /**
   * Messages written earlier that never reached the gate.
   *
   * Someone filing a second report deserves to know the first one is still on
   * this machine: without it, a report that seemed to vanish looks like a
   * report that was ignored.
   */
  const [waiting, setWaiting] = useState(0);
  /**
   * The founder may answer this report in the app (doc 101 §14). OFF by
   * default, for the reason the preview exists: what leaves this machine is
   * what the author chose, and being written back to is a choice too.
   */
  const [replyOk, setReplyOk] = useState(false);

  // Three states, none skipped: reading the machine, unable to read it, ready.
  useEffect(() => {
    let alive = true;
    void loadPreview(() => alive, target.surface, lang, { setError, setPhase, setContext, setErrors, setWallet, setWaiting });
    return () => { alive = false; };
  }, [target.surface, lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = useCallback(
    () => submitReport({ message, surface: target.surface, lang, replyOk }, { setPhase, setError, setRetryAfterMs, setQueuedReason }),
    [message, target.surface, lang, replyOk],
  );

  const finished = phase === 'sent' || phase === 'queued' || phase === 'cooldown';
  // A failed send stays sendable, and an emptied box does not: the retry path
  // used to bypass the emptiness check entirely.
  const canSend = (phase === 'ready' || phase === 'sendError') && message.trim() !== '';

  return createPortal(
    <div
      data-testid="bug-report-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 12000,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--overlay-scrim, rgba(0,0,0,0.45))', backdropFilter: 'blur(2px)',
      }}
    >
      <motion.div
        role="dialog"
        aria-label={t('feedback.bug.title')}
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        style={{
          width: 'min(460px, 92vw)', maxHeight: '86vh', overflowY: 'auto',
          display: 'flex', flexDirection: 'column', gap: '12px',
          padding: '16px 18px', borderRadius: '12px', boxSizing: 'border-box',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-panel, 0 18px 50px -20px rgba(0,0,0,0.7))',
        }}
      >
        <header style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span style={{
            fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase',
            letterSpacing: '0.06em', fontFamily: 'var(--font-mono, monospace)',
          }}>
            {t('feedback.bug.title')}
          </span>
          <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            {t('feedback.bug.surface', { surface: target.title || target.surface })}
          </span>
        </header>

        {phase === 'loading' && (
          <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
            {t('feedback.bug.loading')}
          </p>
        )}

        {phase === 'loadError' && (
          <p style={{ fontSize: '11px', color: 'var(--text-danger, #ff6b6b)', margin: 0, lineHeight: 1.4 }}>
            {t('feedback.bug.loadError', { error: error ?? '' })}
          </p>
        )}

        {phase !== 'loading' && phase !== 'loadError' && reportBody({ t, phase, message, setMessage, finished, replyOk, setReplyOk, wallet, context, errors, waiting, error, queuedReason, retryAfterMs })}

        {reportFooter({ t, onClose, finished, phase, send, canSend })}
      </motion.div>
    </div>,
    document.body,
  );
}

const labelStyle: React.CSSProperties = {
  fontSize: '8.5px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase',
  color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)',
};

const ghostButton: React.CSSProperties = {
  padding: '6px 12px', borderRadius: '8px', cursor: 'pointer',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
  color: 'var(--text-secondary)', fontSize: '11.5px', fontFamily: 'var(--font-family)',
};

function PreviewRow({ label, value, mono, muted }: {
  label: string; value: string; mono?: boolean; muted?: boolean;
}) {
  return (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'baseline', fontSize: '10.5px' }}>
      <span style={{
        color: 'var(--text-muted)', minWidth: '78px', flexShrink: 0,
        fontFamily: mono ? 'var(--font-mono, monospace)' : 'var(--font-family)',
      }}>
        {label}
      </span>
      <span style={{
        color: muted ? 'var(--text-muted)' : 'var(--text-secondary)',
        wordBreak: 'break-word', minWidth: 0,
        fontFamily: mono ? 'var(--font-mono, monospace)' : 'var(--font-family)',
        fontStyle: muted ? 'italic' : undefined,
      }}>
        {value}
      </span>
    </div>
  );
}


type Translate = ReturnType<typeof useI18n>['t'];

/** What the report's body reads. */
interface BodyCtx {
  t: Translate;
  phase: Phase;
  message: string;
  setMessage: (v: string) => void;
  finished: boolean;
  replyOk: boolean;
  setReplyOk: (v: boolean) => void;
  wallet: string | undefined;
  context: Record<string, string | number | boolean>;
  errors: string[];
  waiting: number;
  error: string | null;
  queuedReason: string | null;
  retryAfterMs: number;
}

/** What reading the preview sets. */
interface PreviewSink {
  setError: (v: string | null) => void;
  setPhase: (v: Phase) => void;
  setContext: (v: Record<string, string | number | boolean>) => void;
  setErrors: (v: string[]) => void;
  setWallet: (v: string | undefined) => void;
  setWaiting: (v: number) => void;
}

/** Reads the exact payload main will send, then how many earlier reports still wait. */
async function loadPreview(isAlive: () => boolean, surface: BugReportTarget['surface'], lang: string, d: PreviewSink): Promise<void> {
  const { setError, setPhase, setContext, setErrors, setWallet, setWaiting } = d;
  try {
    const res = await window.mnemo.feedback.diagnostics({ surface, language: lang });
    if (!isAlive()) return;
    if (!res?.success || !res.data) {
      setError(res?.error ?? 'UNKNOWN');
      setPhase('loadError');
      return;
    }
    setContext(res.data.context ?? {});
    setErrors(res.data.errors ?? []);
    setWallet(res.data.wallet);
    setPhase('ready');
    try {
      const pending = await window.mnemo.feedback.pending();
      if (isAlive() && pending?.success) setWaiting(pending.data?.waiting ?? 0);
    } catch (err) {
      // An unread queue is not a reason to refuse the report being written.
      console.warn('[BugReport] pending count unavailable:', err);
    }
  } catch (err) {
    if (!isAlive()) return;
    console.error('[BugReport] diagnostics failed:', err);
    setError(err instanceof Error ? err.message : String(err));
    setPhase('loadError');
  }
}

/** Sends the report main rebuilds, and shows how it ended: sent, kept, slowed down or refused. */
async function submitReport(
  r: { message: string; surface: BugReportTarget['surface']; lang: string; replyOk: boolean },
  d: { setPhase: (v: Phase) => void; setError: (v: string | null) => void; setRetryAfterMs: (v: number) => void; setQueuedReason: (v: string | null) => void },
): Promise<void> {
  const { message, surface, lang, replyOk } = r;
  const { setPhase, setError, setRetryAfterMs, setQueuedReason } = d;
  setPhase('sending');
  setError(null);
  try {
    const res = await window.mnemo.feedback.submit({
      kind: 'bug',
      message: message.trim().slice(0, MESSAGE_MAX),
      surface,
      language: lang,
      replyOk,
    });
    if (!res?.success) {
      setError(res?.error ?? 'UNKNOWN');
      setPhase('sendError');
      return;
    }
    const status = res.data?.status ?? 'sent';
    if (status === 'cooldown') {
      setRetryAfterMs(res.data?.retryAfterMs ?? 0);
      setPhase('cooldown');
      return;
    }
    // A queued report carries WHY it was kept; the line below names it.
    setQueuedReason(status === 'queued' ? res.data?.reason ?? null : null);
    setPhase(status === 'queued' ? 'queued' : 'sent');
  } catch (err) {
    console.error('[BugReport] send failed:', err);
    setError(err instanceof Error ? err.message : String(err));
    setPhase('sendError');
  }
}

/** What the author writes, the reply box, the preview in full, and how the send ended. */
function reportBody(c: BodyCtx): JSX.Element {
  const { t, phase, message, setMessage, finished, replyOk, setReplyOk, wallet, context, errors, waiting, error, queuedReason } = c;
  return (
    <>
      <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        <span style={labelStyle}>{t('feedback.bug.what')}</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
          placeholder={t('feedback.bug.placeholder')}
          rows={4}
          disabled={finished}
          autoFocus
          style={{
            width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '8px',
            border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
            color: 'var(--text-primary)', fontSize: '12px', outline: 'none',
            resize: 'vertical', fontFamily: 'var(--font-family)',
          }}
        />
      </label>

      <label style={{
        display: 'flex', alignItems: 'flex-start', gap: '6px', cursor: finished ? 'default' : 'pointer',
        fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.35,
      }}>
        <input
          type="checkbox"
          checked={replyOk}
          disabled={finished}
          onChange={(e) => setReplyOk(e.target.checked)}
          style={{ marginTop: '1px', accentColor: 'var(--success, #3fa66a)' }}
        />
        {t('feedback.replyOk')}
      </label>

      {/* What leaves this machine, in full. */}
      <section style={{
        display: 'flex', flexDirection: 'column', gap: '6px',
        padding: '10px', borderRadius: '9px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      }}>
        <span style={labelStyle}>{t('feedback.bug.preview')}</span>

        <PreviewRow
          label={t('feedback.bug.message')}
          value={message.trim() || t('feedback.bug.emptyValue')}
          muted={message.trim() === ''}
        />
        <PreviewRow
          label={t('feedback.bug.replyLabel')}
          value={replyOk ? t('feedback.bug.replyYes') : t('feedback.bug.replyNo')}
          muted={!replyOk}
        />
        <PreviewRow
          label={t('feedback.bug.identity')}
          value={wallet ?? t('feedback.bug.noWallet')}
          muted={!wallet}
        />
        {Object.entries(context).map(([key, value]) => (
          <PreviewRow key={key} label={key} value={String(value)} mono />
        ))}

        {/* 🎭 A journal with nothing in it says so. Rendering nothing here
            would leave a reader unable to tell "no failure was recorded"
            from "this panel does not collect them". */}
        <PreviewRow
          label={t('feedback.bug.errorsLabel')}
          value={errors.length === 0
            ? t('feedback.bug.errorsNone')
            : t('feedback.bug.errorsCount', { n: errors.length })}
          muted={errors.length === 0}
        />
        {errors.map((entry, i) => (
          <pre
            key={i}
            style={{
              margin: 0, padding: '6px 8px', borderRadius: '6px',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              fontSize: '10px', lineHeight: 1.45, color: 'var(--text-secondary)',
              fontFamily: 'var(--font-mono, monospace)',
              whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              maxHeight: '150px', overflowY: 'auto',
            }}
          >{entry}</pre>
        ))}

        <p style={{
          margin: '2px 0 0', fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.4,
        }}>
          {t('feedback.bug.previewNote')}
        </p>
      </section>

      {waiting > 0 && (
        <p style={{ fontSize: '10.5px', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>
          {t('feedback.bug.waiting', { n: waiting })}
        </p>
      )}

      {phase === 'sendError' && (
        <p style={{ fontSize: '11px', color: 'var(--text-danger, #ff6b6b)', margin: 0, lineHeight: 1.4 }}>
          {t('feedback.bug.error', { error: error ?? '' })}
        </p>
      )}
      {finished && outcomeLine(c)}
      {/* A key this computer cannot open: most often the machine was renamed (license/hostnameRecovery). */}
      {phase === 'queued' && queuedReason === 'KEY_UNREADABLE' && <HostnameKeyRecovery />}
    </>
  );
}

/** The outcome, where the send button was: sent, kept and why, or slowed down. */
function outcomeLine(c: BodyCtx): JSX.Element {
  const { t, phase, queuedReason, replyOk, retryAfterMs } = c;
  return (
    <p style={{ fontSize: '11.5px', color: phase === 'queued' && isStuckQueued(queuedReason) ? 'var(--warning, #e0a030)' : 'var(--text-primary)', margin: 0, lineHeight: 1.4 }}>
      {phase === 'sent' && t('feedback.bug.sent')}
      {phase === 'queued' && queuedReasonLine(t, queuedReason, t('feedback.bug.queued'))}
      {(phase === 'sent' || phase === 'queued') && replyOk && ` ${t('feedback.bug.replyWhere')}`}
      {/* 🎭 A delay nobody reported renders as "shortly", never as
          "0 s", which is a number this side never measured. */}
      {phase === 'cooldown' && (retryAfterMs > 0
        ? t('feedback.bug.cooldown', { seconds: Math.ceil(retryAfterMs / 1000) })
        : t('feedback.bug.cooldownSoon'))}
    </p>
  );
}

/** The founder door, close or cancel, and the send. */
function reportFooter(c: { t: Translate; onClose: () => void; finished: boolean; phase: Phase; send: () => Promise<void>; canSend: boolean }): JSX.Element {
  const { t, onClose, finished, phase, send, canSend } = c;
  return (
    <footer style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '8px' }}>
      {/* Not a bug? The always-available door to writing to the founder:
          this button lives in every window header, the avis panel does not. */}
      <button
        onClick={() => { openMessagesWidget(); onClose(); }}
        style={{ ...ghostButton, marginRight: 'auto', border: 'none', background: 'none', padding: '6px 2px', color: 'var(--text-muted)' }}
      >
        {t('feedback.bug.writeInstead')}
      </button>
      <button onClick={onClose} style={ghostButton}>
        {finished || phase === 'loadError' ? t('feedback.bug.close') : t('feedback.bug.cancel')}
      </button>
      {!finished && phase !== 'loadError' && (
        <button
          onClick={() => { void send(); }}
          disabled={!canSend}
          style={{
            ...ghostButton,
            border: '1px solid transparent',
            background: canSend ? 'var(--accent-violet, #7c4dff)' : 'var(--bg-surface)',
            color: canSend ? 'var(--text-on-accent, #fff)' : 'var(--text-muted)',
            cursor: canSend ? 'pointer' : 'default',
          }}
        >
          {phase === 'sending' ? t('feedback.bug.sending') : t('feedback.bug.send')}
        </button>
      )}
    </footer>
  );
}
