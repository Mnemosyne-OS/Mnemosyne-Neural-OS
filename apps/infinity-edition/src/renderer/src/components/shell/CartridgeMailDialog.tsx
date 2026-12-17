// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CartridgeMailDialog — the host's own window for e-mails an app asks to send
 * (doc 198 §18.2, lib/cartridgeMailOutbox).
 *
 * 1. WHAT LEAVES: every message of the batch, as the host holds it and will
 *    send it: the recipient, the subject, the whole text. The app's name and
 *    the address they leave from are in the title.
 * 2. ⛔ Only the person's click sends: « Envoyer » here approves the batch, and
 *    no `mail.send` can be called before it. Each message then leaves when the
 *    app asks for the next one, one at a time, and its state is shown here.
 * 3. « Arrêter » keeps what has not left. A send with no answer in time ends
 *    the batch: it may have gone, so nothing else leaves on a doubt.
 *
 * Never closed by a click outside. Closed by ✕, « Ne pas envoyer », « Fermer »,
 * Escape; closing a running batch stops it first.
 *
 * Mounted once, lazily, by SpatialCanvas.
 *
 * @module shell/CartridgeMailDialog
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Mail, Send, Square, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withDeadlineCode } from '../../lib/ipcTimeout';
import {
  CARTRIDGE_MAIL_EVENT, outboxStore, type OutboxAnswer, type OutboxRequestDetail, type OutboxStatus, type SendOne,
} from '../../lib/cartridgeMailOutbox';
import { mailErrorText } from '../mail/mailErrors';
import { glassBtn, glassPrimary, planBackdrop, planIconBtn, planPanel } from '../ui/planDialogStyles';

/** Main bounds each SMTP/IMAP operation at 15 s; this only guards a bridge that never answers. */
const MAIL_IPC_MS = 40_000;
/**
 * Writing a line in a local file. Short on purpose: it runs between the send
 * and its answer to the app, whose own wait for one message is 60 s; a slow
 * disk must not turn a message that left into a doubt on the app's side.
 */
const RECORD_MS = 5_000;
/** No answer in time is never « not sent »: the server may have taken the message. */
const SEND_UNKNOWN_CODES = ['SEND_UNKNOWN', 'TIMEOUT'];

/**
 * Writes down that the host sent to this address for this app: it is what
 * bounds the app's later question « did one of these write back? ». A line
 * that could not be written changes nothing to the send, which happened: that
 * address will simply never be asked about, and the log says so.
 */
async function noteSent(app: string, address: string, messageId: string | undefined): Promise<void> {
  try {
    // The Message-ID goes with it: an answer to THAT message is then found whoever sent it.
    const res = await withDeadlineCode(window.mnemo.mailOutbox.record({ app, address, ...(messageId ? { messageId } : {}) }), 'TIMEOUT', RECORD_MS);
    if (!res?.success) console.warn(`[CARTRIDGE-MAIL] a sent message was not written down (${res?.error ?? 'unknown'}): its answer will not be looked for`);
  } catch (err) {
    console.warn('[CARTRIDGE-MAIL] a sent message was not written down:', err instanceof Error ? err.message : err);
  }
}

/** ONE message, to ONE recipient, exactly as the host showed it. */
const sendOne: SendOne = async (m, pluginId) => {
  try {
    const res = await withDeadlineCode(window.mnemo.mail.send({ to: [m.to], subject: m.subject, text: m.text }), 'SEND_UNKNOWN', MAIL_IPC_MS);
    if (!res?.success || !res.data) {
      const code = res?.error ?? 'MAIL_FAILED';
      return SEND_UNKNOWN_CODES.includes(code) ? { status: 'unknown' } : { status: 'failed', error: code };
    }
    if (res.data.sent <= 0) return { status: 'refused' };
    await noteSent(pluginId, m.to, res.data.messageId);
    return { status: 'sent' };
  } catch (err) {
    console.warn('[CARTRIDGE-MAIL] send not served:', err instanceof Error ? err.message : err);
    // ⚠️ A bridge that did not answer (or threw) may still have sent.
    return { status: 'unknown' };
  }
};

const STATUS_COLOR: Record<OutboxStatus, string> = {
  waiting: 'var(--text-muted)',
  sending: 'var(--accent-info-text)',
  sent: 'var(--accent-success-text)',
  refused: 'var(--accent-danger-text)',
  failed: 'var(--accent-danger-text)',
  unknown: 'var(--accent-warning-text)',
  skipped: 'var(--text-muted)',
};

/** Shows the batch an app handed in, lets the person approve it, then follows each send. */
export default function CartridgeMailDialog() {
  const { t } = useI18n();
  const batch = useSyncExternalStore((fn) => outboxStore.subscribe(fn), () => outboxStore.current());
  const settleRef = useRef<((a: OutboxAnswer) => void) | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    outboxStore.setSender(sendOne);
    const onRequest = (e: Event) => {
      const detail = (e as CustomEvent<OutboxRequestDetail>).detail;
      if (!detail || typeof detail.settle !== 'function') return;
      detail.heard = true;
      // One batch on screen at a time: a second one is refused, never queued behind an unanswered one.
      const opened = outboxStore.open(detail.pluginId, detail.appName, detail.account, detail.messages);
      if (!opened.ok) { detail.settle({ approved: false, reason: 'BUSY' }); return; }
      settleRef.current = detail.settle;
      setOpenId(opened.batch.messages[0]?.id ?? null);
    };
    window.addEventListener(CARTRIDGE_MAIL_EVENT, onRequest);
    return () => {
      window.removeEventListener(CARTRIDGE_MAIL_EVENT, onRequest);
      // A caller still waiting must not wait forever on a host that is gone, and nothing is sent without this dialog.
      settleRef.current?.({ approved: false, reason: 'CANCELLED' });
      settleRef.current = null;
      outboxStore.close();
      outboxStore.setSender(null);
    };
  }, []);

  const approve = () => {
    const b = outboxStore.current();
    if (!b || b.phase !== 'asking') return;
    outboxStore.approve();
    settleRef.current?.({ approved: true, batchId: b.id });
    settleRef.current = null;
  };
  const close = () => {
    settleRef.current?.({ approved: false, reason: 'CANCELLED' });
    settleRef.current = null;
    outboxStore.close();
  };

  useEffect(() => {
    if (!batch) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [batch !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!batch) return null;
  const total = batch.messages.length;
  const count = (s: OutboxStatus) => batch.messages.filter((m) => batch.status[m.id] === s).length;
  const sent = count('sent');
  const settled = total - count('waiting') - count('sending');
  const doubt = batch.messages.find((m) => batch.status[m.id] === 'unknown');

  return createPortal(
    <div style={planBackdrop} data-testid="cartridge-mail-backdrop">
      <div role="dialog" aria-modal="true" aria-label={t('cartridgeMail.title', { app: batch.appName, count: total })} data-testid="cartridge-mail" style={{ ...planPanel, padding: 16, gap: 10, width: 'min(680px, calc(100vw - 32px))' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Mail size={15} />
          <strong style={{ flex: 1, fontSize: 14 }}>{t('cartridgeMail.title', { app: batch.appName, count: total })}</strong>
          <button type="button" data-testid="cartridge-mail-close" aria-label={t('routines.close')} title={t('routines.close')} onClick={close} style={planIconBtn}><X size={15} /></button>
        </div>
        <span data-testid="cartridge-mail-from" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('cartridgeMail.from', { account: batch.account })}</span>

        {/* WHAT LEAVES: the host's own copies, the whole text of each. */}
        <ul data-testid="cartridge-mail-list" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto', minHeight: 0 }}>
          {batch.messages.map((m) => {
            const status = batch.status[m.id] ?? 'waiting';
            const mailCode = batch.errors[m.id];
            const shown = openId === m.id;
            return (
              <li key={m.id} data-testid="cartridge-mail-item" style={{ border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
                <button type="button" aria-expanded={shown} onClick={() => setOpenId(shown ? null : m.id)}
                  style={{ display: 'flex', alignItems: 'baseline', gap: 8, width: '100%', padding: '7px 10px', border: 0, background: 'none', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12, overflowWrap: 'anywhere' }}>
                    <strong>{m.to}</strong>{m.label ? ` · ${m.label}` : ''}<br />
                    <span style={{ color: 'var(--text-secondary)' }}>{m.subject}</span>
                  </span>
                  <span data-testid="cartridge-mail-status" style={{ fontSize: 11, color: STATUS_COLOR[status], whiteSpace: 'nowrap' }}>
                    {status === 'failed' && mailCode ? mailErrorText(mailCode, t) : t(`cartridgeMail.status.${status}`)}
                  </span>
                </button>
                {shown && (
                  <pre data-testid="cartridge-mail-text" style={{ margin: 0, padding: '0 10px 10px', fontFamily: 'inherit', fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</pre>
                )}
              </li>
            );
          })}
        </ul>

        {doubt && <span role="alert" data-testid="cartridge-mail-unknown" style={{ fontSize: 11.5, color: 'var(--accent-warning-text)' }}>{t('cartridgeMail.unknown', { to: doubt.to })}</span>}
        {batch.phase === 'approved' && <span role="status" data-testid="cartridge-mail-progress" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('cartridgeMail.progress', { done: settled, count: total })}</span>}
        {batch.phase === 'ended' && batch.end !== 'cancelled' && <span role="status" data-testid="cartridge-mail-ended" style={{ fontSize: 12 }}>{/* A doubt has its own line above: it is not counted here as « not sent ». */}{t('cartridgeMail.ended', { sent, left: total - sent - count('unknown') })}</span>}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
          {batch.phase === 'asking' && (
            <>
              <button type="button" data-testid="cartridge-mail-confirm-send" onClick={() => approve()} style={glassPrimary}>
                <Send size={12} /> {t('cartridgeMail.confirm', { count: total })}
              </button>
              <button type="button" data-testid="cartridge-mail-cancel" onClick={close} style={glassBtn}>{t('cartridgeMail.cancel')}</button>
            </>
          )}
          {batch.phase === 'approved' && (
            <button type="button" data-testid="cartridge-mail-stop" onClick={() => outboxStore.stop()} style={glassBtn}><Square size={12} /> {t('cartridgeMail.stop')}</button>
          )}
          {batch.phase === 'ended' && (
            <button type="button" data-testid="cartridge-mail-done" onClick={close} style={glassBtn}>{t('routines.close')}</button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
