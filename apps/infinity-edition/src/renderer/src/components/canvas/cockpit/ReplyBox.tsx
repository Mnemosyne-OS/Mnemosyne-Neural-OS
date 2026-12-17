// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReplyBox — the human's reply to an agent, written into its mailbox by main.
 *
 * Moved out of `CockpitCardView` (doc 158) so the Chantier's robot and the
 * cockpit card answer an agent through ONE component: a copy would drift, and
 * the two surfaces would leave different traces of the same gesture.
 *
 * @module canvas/cockpit/ReplyBox
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/** How long "left in its mailbox" stays on the card after a send. */
const SENT_NOTICE_MS = 3000;

/**
 * The human's message to the agent. Written into the session's mailbox by
 * main; the card only ever reports what main answered. Nothing is kept here
 * once sent — the file is the record, and the agent will say it read it.
 */
export default function ReplyBox({ session, tree, onSent }: {
  session: string; tree: string | null;
  /** Main wrote the message: the IDE Timeline reads its mailbox now, not at its next minute (doc 158 §20). */
  onSent?: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'sent' | 'failed' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; // re-armed on every mount, never only cleared (aliveRefDrift)
    return () => {
      alive.current = false;
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const send = useCallback(async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      // Rule 9: a main that never answers must not leave « Send » inert for good.
      const res = await withIpcTimeout(window.mnemo.cockpit.reply({ session, tree: tree ?? '', text: body }), 'cockpit:reply');
      if (!alive.current) return;
      if (res?.success) {
        setText('');
        setNotice('sent');
        setFailure(null);
        onSent?.();
      } else {
        setNotice('failed');
        setFailure(res?.error ?? null);
      }
    } catch (err) {
      console.error('[COCKPIT] reply failed:', err);
      setNotice('failed');
      setFailure(String(err));
    } finally {
      if (!alive.current) return;
      setBusy(false);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setNotice(null), SENT_NOTICE_MS);
    }
  }, [onSent, text, busy, session, tree]);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div onPointerDown={stop} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {!open ? (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); setOpen(true); }}
          style={{
            alignSelf: 'flex-start', fontSize: 10.5, padding: '3px 8px', borderRadius: 6,
            background: 'transparent', border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)', cursor: 'pointer',
          }}
        >
          {t('cockpit.reply')}
        </button>
      ) : (
        <>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); }
              if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
            }}
            // No mailbox: the module sends it into the agent's terminal now.
            placeholder={t(tree === null ? 'cockpit.replyPlaceholderTerminal' : 'cockpit.replyPlaceholder')}
            aria-label={t('cockpit.reply')}
            rows={3}
            style={{
              width: '100%', boxSizing: 'border-box', resize: 'vertical',
              fontSize: 11, lineHeight: 1.4, padding: '6px 8px', borderRadius: 6,
              background: 'var(--bg-void, var(--bg-panel))', color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={e => { e.stopPropagation(); void send(); }}
              style={{
                fontSize: 10.5, padding: '3px 10px', borderRadius: 6, cursor: busy ? 'wait' : 'pointer',
                background: 'var(--accent)', color: 'var(--text-on-accent, #fff)', border: 'none',
                opacity: busy || !text.trim() ? 0.5 : 1,
              }}
            >
              {t('cockpit.send')}
            </button>
            <button
              type="button"
              onClick={e => { e.stopPropagation(); setOpen(false); }}
              aria-label={t('common.cancel')}
              title={t('common.cancel')}
              style={{
                fontSize: 10.5, padding: '3px 8px', borderRadius: 6, cursor: 'pointer',
                background: 'transparent', color: 'var(--text-muted)', border: 'none',
              }}
            >
              ✕
            </button>
          </div>
        </>
      )}
      {notice === 'sent' && (
        <span data-cockpit-reply-sent="" style={{ fontSize: 10, color: 'var(--accent-success-text)' }}>
          {t('cockpit.replySent')}
        </span>
      )}
      {notice === 'failed' && (
        <span data-cockpit-reply-failed="" style={{ fontSize: 10, color: 'var(--accent-danger)' }}>
          {t('cockpit.replyFailed')}{failure ? ` (${failure})` : ''}
        </span>
      )}
    </div>
  );
}
