// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecapMailDialog — the recap mail after a meeting (doc 154 lot 8).
 *
 * 1. WHO: the participants of the linked appointment (lot 1) with an e-mail
 *    the calendar gave; the owner never; one who declined is unticked. The
 *    person ticks, unticks, adds an address.
 * 2. WHAT: « Rédiger » is ONE model call, its size said before, memory off,
 *    over the note already written for this recording, the promises it left
 *    in the To-do and the next appointments with these people. No note, no
 *    draft (the note is what the person read back). The subject and the body
 *    stay editable; the person may also write them by hand.
 * 3. ⛔ Only the person's click sends: « Envoyer » opens a confirmation that
 *    LISTS the recipients, and only « Confirmer l'envoi » calls `mail.send`.
 *    Sent once, the button is gone: no second send by a second click.
 *    « Enregistrer dans Brouillons » puts it in the account's drafts and
 *    sends nothing.
 *
 * Nothing here is written to memory. Never closed by a click outside; closed
 * by ✕, « Fermer », Escape, except while something is in flight.
 *
 * @module widgets/recorder/RecapMailDialog
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, Loader2, Mail, Send, Sparkles, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadlineCode, withIpcTimeout } from '../../../lib/ipcTimeout';
import { creditRefusalOf } from '../../../lib/creditRefusal';
import { CreditPacksWhen } from '../wallet/CreditPacks';
import { useTodoStore } from '../todo/todoStore';
import { useAgendaStore } from '../agenda/agendaStore';
import { readLinkedAttendees } from './meetingAppointments';
import { readDraft } from './summaryStore';
import { roughTokens, type MeasuredCost } from './summaryPlan';
import {
  addRecipient, nextMeetingsWith, parseRecap, promisesOf, recapPrompt, recipientsFrom,
  RECAP_MAX_TOKENS, type Recipient,
} from './recapMailModel';
import { measuredSince, routeText } from '../../model/modelCost';
import { useModelRoute } from '../../model/useModelRoute';
import CostLine from '../../model/CostLine';
import { mailErrorText } from '../../mail/mailErrors';
import { glassBtn, glassPrimary, planBackdrop, planField, planIconBtn, planPanel } from '../../ui/planDialogStyles';

/**
 * One model call, bounded. ⚠️ At this deadline the dialog stops waiting; the
 * call is not cancelled (no per-call abort crosses the IPC), so it may finish
 * and be billed.
 */
const MODEL_TIMEOUT_MS = 120_000;
/** Main bounds each SMTP/IMAP operation at 15 s; this only guards a bridge that never answers. */
const MAIL_IPC_MS = 40_000;

interface Props {
  sessionId: string;
  meetingEventId?: string;
  meetingTitle?: string;
  heldAt: number;
  onClose: () => void;
}

type MailState = { k: 'loading' } | { k: 'unread' } | { k: 'ready'; configured: boolean; fromName?: string; user?: string };
/** A send whose answer never came: the server may have taken it. */
const SEND_UNKNOWN_CODES = ['SEND_UNKNOWN', 'TIMEOUT'];
interface Inferred { success?: boolean; text?: string; error?: string; errorCode?: string }

type T = ReturnType<typeof useI18n>['t'];
const MUTED: React.CSSProperties = { fontSize: 10.5, color: 'var(--text-muted)' };

/** What the model reads: the note, the names (never an address), the promises and next meetings. */
function materialOf({ meetingTitle, heldAt, note, chosen, todo, agenda, sessionId, mail }: {
  meetingTitle: string | undefined; heldAt: number; note: string; chosen: Recipient[];
  todo: Pick<ReturnType<typeof useTodoStore>, 'status' | 'data'>;
  agenda: { status: ReturnType<typeof useAgendaStore>['status']; events: ReturnType<typeof useAgendaStore>['data']['events'] };
  sessionId: string; mail: MailState;
}) {
  return {
    ...(meetingTitle ? { meetingTitle } : {}),
    heldAt,
    note,
    // Names only: an address is not the model's to read (it may be a cloud model).
    people: chosen.filter((r) => r.name).map((r) => r.name as string),
    promises: todo.status === 'ready' ? promisesOf(todo.data, sessionId) : [],
    next: agenda.status === 'ready' ? nextMeetingsWith(agenda.events, chosen.map((r) => r.email), Date.now()) : [],
    ...(mail.k === 'ready' && mail.fromName ? { senderName: mail.fromName } : {}),
  };
}

function DialogHead({ busy, onClose, t }: { busy: boolean; onClose: () => void; t: T }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Mail size={15} />
      <strong style={{ flex: 1, fontSize: 14 }}>{t('recap.title')}</strong>
      <button type="button" data-testid="recap-close" disabled={busy} aria-label={t('routines.close')} title={t('routines.close')} onClick={onClose} style={{ ...planIconBtn, opacity: busy ? 0.4 : 1 }}><X size={15} /></button>
    </div>
  );
}

function MailStateLine({ mail, t }: { mail: MailState; t: T }) {
  return (
    <>
      {mail.k === 'unread' && <span role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger)' }}>{t('recap.mailUnread')}</span>}
      {mail.k === 'ready' && !mail.configured && <span data-testid="recap-no-mail" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('recap.noMail')}</span>}
    </>
  );
}

function RecipientChips({ shown, agendaUnread, meetingEventId, locked, busy, onToggle, t }: {
  shown: Recipient[]; agendaUnread: boolean; meetingEventId: string | undefined; locked: boolean; busy: boolean;
  onToggle: (email: string, checked: boolean) => void; t: T;
}) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {shown.length === 0 && <span data-testid="recap-no-people" style={MUTED}>{agendaUnread ? t('recap.agendaUnread') : meetingEventId ? t('recap.noEmails') : t('recap.noMeeting')}</span>}
      {shown.map((r) => (
        <label key={r.email} data-testid="recap-recipient" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, padding: '3px 8px', borderRadius: 999, border: `1px solid ${r.checked ? 'var(--accent-green)' : 'var(--border-subtle)'}`, cursor: locked ? 'default' : 'pointer' }}>
          <input type="checkbox" checked={r.checked} disabled={locked || busy} onChange={(e) => onToggle(r.email, e.target.checked)} style={{ accentColor: 'var(--accent-green)' }} />
          {r.name ? `${r.name} · ${r.email}` : r.email}
        </label>
      ))}
    </div>
  );
}

function AddRow({ adding, setAdding, setAddRefused, tryAdd, t }: {
  adding: string; setAdding: (v: string) => void; setAddRefused: (v: boolean) => void; tryAdd: () => void; t: T;
}) {
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      <input data-testid="recap-add" aria-label={t('recap.addLabel')} placeholder={t('recap.addPlaceholder')} value={adding}
        onChange={(e) => { setAdding(e.target.value); setAddRefused(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') tryAdd(); }}
        style={planField} />
      <button type="button" data-testid="recap-add-btn" onClick={tryAdd} style={glassBtn}>{t('recap.add')}</button>
    </div>
  );
}

function DraftRow({ note, busy, sent, drafting, draftWithModel, estimateChars, material, routeLine, t }: {
  note: string; busy: boolean; sent: boolean; drafting: boolean; draftWithModel: () => Promise<void>;
  estimateChars: number; material: ReturnType<typeof materialOf>; routeLine: string; t: T;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <button type="button" data-testid="recap-draft" disabled={!note || busy || sent} onClick={() => void draftWithModel()} style={{ ...glassBtn, opacity: !note ? 0.5 : 1 }}>
        {drafting ? <Loader2 size={12} className="mnemo-spin" /> : <Sparkles size={12} />} {t('recap.draft')}
      </button>
      {note
        ? <span data-testid="recap-estimate" style={MUTED}>{t('recap.estimate', { chars: estimateChars, tokens: roughTokens(estimateChars), promises: material.promises.length, next: material.next.length })}{routeLine ? ` · ${routeLine}` : ''}</span>
        : <span data-testid="recap-no-note" style={MUTED}>{t('recap.noNote')}</span>}
    </div>
  );
}

function SentLine({ sent, t }: { sent: { sent: number; refused: number }; t: T }) {
  return (
    <span data-testid="recap-sent" style={{ fontSize: 12, color: 'var(--accent-green)' }}>{sent.refused > 0 ? t('recap.sentPartly', { sent: sent.sent, refused: sent.refused }) : t('recap.sent', { count: sent.sent })}</span>
  );
}

function ConfirmBox({ chosen, count, sending, send, setConfirming, t }: {
  chosen: Recipient[]; count: number; sending: 'send' | 'draft' | null; send: () => Promise<void>; setConfirming: (v: boolean) => void; t: T;
}) {
  return (
    <div data-testid="recap-confirm" role="alertdialog" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 8, border: '1px solid var(--accent-green)' }}>
      <span style={{ fontSize: 12 }}>{t('recap.confirmTitle', { count })}</span>
      <ul data-testid="recap-confirm-list" style={{ margin: 0, paddingLeft: 18, fontSize: 11.5 }}>
        {chosen.map((r) => <li key={r.email}>{r.name ? `${r.name} <${r.email}>` : r.email}</li>)}
      </ul>
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" data-testid="recap-confirm-send" disabled={sending !== null} onClick={() => void send()} style={glassPrimary}>
          {sending === 'send' ? <Loader2 size={12} className="mnemo-spin" /> : <Send size={12} />} {t('recap.confirmSend')}
        </button>
        <button type="button" data-testid="recap-confirm-back" disabled={sending !== null} onClick={() => setConfirming(false)} style={glassBtn}>{t('recap.back')}</button>
      </div>
    </div>
  );
}

function Footer({ sent, maybeSent, canMail, busy, confirming, sending, setConfirming, saveDraft, onClose, t }: {
  sent: boolean; maybeSent: boolean; canMail: boolean; busy: boolean; confirming: boolean; sending: 'send' | 'draft' | null;
  setConfirming: (v: boolean) => void; saveDraft: () => Promise<void>; onClose: () => void; t: T;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
      {!sent && !maybeSent && (
        <button type="button" data-testid="recap-send" disabled={!canMail || busy || confirming} onClick={() => setConfirming(true)} style={{ ...glassPrimary, opacity: !canMail || busy ? 0.5 : 1 }}>
          <Send size={12} /> {t('recap.send')}
        </button>
      )}
      <button type="button" data-testid="recap-save-draft" disabled={!canMail || busy || sent || maybeSent} onClick={() => void saveDraft()} style={glassBtn}>
        {sending === 'draft' ? <Loader2 size={12} className="mnemo-spin" /> : <FileDown size={12} />} {t('recap.saveDraft')}
      </button>
      <span style={{ flex: 1 }} />
      <button type="button" data-testid="recap-cancel" disabled={busy} onClick={onClose} style={glassBtn}>{t('routines.close')}</button>
    </div>
  );
}

/** The dialog. Portaled out of the plane. */
export default function RecapMailDialog({ sessionId, meetingEventId, meetingTitle, heldAt, onClose }: Props) {
  const { t, lang } = useI18n();
  const todo = useTodoStore();
  const agenda = useAgendaStore();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const [mail, setMail] = useState<MailState>({ k: 'loading' });
  const [recipients, setRecipients] = useState<Recipient[] | null>(null);
  const [agendaUnread, setAgendaUnread] = useState(false);
  const [adding, setAdding] = useState('');
  const [addRefused, setAddRefused] = useState(false);
  const route = useModelRoute();
  const [subject, setSubject] = useState(meetingTitle ? t('recap.defaultSubject', { title: meetingTitle }) : t('recap.defaultSubjectBare'));
  const [body, setBody] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [cost, setCost] = useState<MeasuredCost | null | 'unread'>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState<'send' | 'draft' | null>(null);
  const [sent, setSent] = useState<{ sent: number; refused: number } | null>(null);
  const [drafted, setDrafted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The error on screen is a model call refused for want of Mnemosyne credit: the packs show under it. */
  const [creditRefused, setCreditRefused] = useState(false);
  /**
   * 🚨 The answer to a send never came: it may have gone. « Confirmer l'envoi »
   * is gone for THIS draft; a new send means reopening the dialog and
   * confirming again, never a plain retry.
   */
  const [maybeSent, setMaybeSent] = useState(false);
  const busy = drafting || sending !== null;
  const busyRef = useRef(false);
  busyRef.current = busy;

  const note = useMemo(() => readDraft(sessionId)?.note?.trim() ?? '', [sessionId]);

  useEffect(function readMailAndPeople() {
    withIpcTimeout(window.mnemo.mail.status(), 'mail.status').then((res) => {
      if (!alive.current) return;
      if (!res?.success || !res.data) { setMail({ k: 'unread' }); return; }
      const d = res.data;
      setMail({
        k: 'ready', configured: d.state === 'ok' && d.hasPassword,
        ...(d.account?.fromName ? { fromName: d.account.fromName } : {}),
        ...(d.account?.user ? { user: d.account.user.toLowerCase() } : {}),
      });
    }).catch((err) => {
      console.warn('[RECAP] mail status unreadable:', err instanceof Error ? err.message : err);
      if (alive.current) setMail({ k: 'unread' });
    });
    void readLinkedAttendees(meetingEventId).then((r) => {
      if (!alive.current) return;
      setAgendaUnread(r.agendaUnread);
      setRecipients(recipientsFrom(r.attendees));
    }).catch((err) => {
      console.warn('[RECAP] attendees unreadable:', err instanceof Error ? err.message : err);
      if (alive.current) { setAgendaUnread(true); setRecipients([]); }
    });
  }, [meetingEventId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busyRef.current) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 🚨 Never the owner: neither an attendee marked `self` (recipientsFrom) nor the
  // address the mail goes out FROM, which a calendar can list as anyone.
  const owner = mail.k === 'ready' && mail.user ? [mail.user] : [];
  const shown = (recipients ?? []).filter((r) => !owner.includes(r.email));
  const chosen = shown.filter((r) => r.checked);
  const emails = chosen.map((r) => r.email);

  const material = useMemo(() => materialOf({
    meetingTitle, heldAt, note, chosen, todo: { status: todo.status, data: todo.data },
    agenda: { status: agenda.status, events: agenda.data.events }, sessionId, mail,
  }), [meetingTitle, heldAt, note, chosen, todo.status, todo.data, agenda.status, agenda.data.events, sessionId, mail]);
  const prompt = useMemo(() => recapPrompt(material, lang ?? 'en'), [material, lang]);
  const estimateChars = prompt.systemPrompt.length + prompt.prompt.length;

  const draftWithModel = useCallback(async function draftWithModelImpl() {
    if (!note) return;
    setDrafting(true); setError(null); setCreditRefused(false); setCost(null);
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const res = await Promise.race([
        window.mnemo.model.infer({
          prompt: prompt.prompt, systemPrompt: prompt.systemPrompt, stream: false, disableRAG: true,
          temperature: 0.3, maxTokens: RECAP_MAX_TOKENS,
        }) as Promise<Inferred | undefined>,
        new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), MODEL_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
      if (!alive.current) return;
      if (res === 'timeout') throw new Error('TIMEOUT');
      if (!res || res.success === false || typeof res.text !== 'string' || !res.text.trim()) throw new Error(res?.errorCode ?? res?.error ?? 'MODEL_FAILED');
      const parsed = parseRecap(res.text, subject);
      setSubject(parsed.subject);
      setBody(parsed.body);
      const measured = await measuredSince(startedAt, 1);
      if (alive.current) setCost(measured.cost);
    } catch (err) {
      if (!alive.current) return;
      // The thrown message is the raw code (errorCode first): read here, never off the translated line.
      const code = err instanceof Error ? err.message : String(err);
      setError(t('recap.modelFailed', { code }));
      setCreditRefused(creditRefusalOf(code) !== null);
    } finally {
      if (alive.current) setDrafting(false);
    }
  }, [note, prompt, subject, t]);

  const outgoing = { to: emails, subject: subject.trim(), text: body };
  const canMail = mail.k === 'ready' && mail.configured && emails.length > 0 && subject.trim() !== '' && body.trim() !== '';

  const send = async () => {
    setSending('send'); setError(null); setCreditRefused(false);
    try {
      const res = await withDeadlineCode(window.mnemo.mail.send(outgoing), 'SEND_UNKNOWN', MAIL_IPC_MS);
      if (!alive.current) return;
      if (!res?.success || !res.data) {
        const code = res?.error ?? 'MAIL_FAILED';
        if (SEND_UNKNOWN_CODES.includes(code)) { setMaybeSent(true); setConfirming(false); setError(t('recap.sendUnknown')); return; }
        setError(mailErrorText(code, t));
        return;
      }
      setSent(res.data);
      setConfirming(false);
    } catch (err) {
      console.warn('[RECAP] send not served:', err instanceof Error ? err.message : err);
      // ⚠️ A bridge that did not answer (or threw) may still have sent: said as unknown, never as « not sent ».
      if (alive.current) { setMaybeSent(true); setConfirming(false); setError(t('recap.sendUnknown')); }
    } finally {
      if (alive.current) setSending(null);
    }
  };

  const saveDraft = async () => {
    setSending('draft'); setError(null); setCreditRefused(false);
    try {
      const res = await withDeadlineCode(window.mnemo.mail.saveDraft(outgoing), 'TIMEOUT', MAIL_IPC_MS);
      if (!alive.current) return;
      if (!res?.success || !res.data) { setError(mailErrorText(res?.error ?? 'MAIL_FAILED', t)); return; }
      setDrafted(res.data.mailbox);
    } catch (err) {
      console.warn('[RECAP] draft not served:', err instanceof Error ? err.message : err);
      if (alive.current) setError(mailErrorText('TIMEOUT', t));
    } finally {
      if (alive.current) setSending(null);
    }
  };

  const routeLine = route === null || route === 'unread' ? '' : routeText(route, t);

  /** The typed address joins the list, or is refused (not one, the owner, already there). */
  const tryAdd = () => {
    const next = addRecipient(recipients ?? [], adding, owner);
    if (next) { setRecipients(next); setAdding(''); } else setAddRefused(true);
  };
  const toggleRecipient = (email: string, checked: boolean) =>
    setRecipients((l) => (l ?? []).map((x) => (x.email === email ? { ...x, checked } : x)));

  return createPortal(
    <div style={planBackdrop}>
      <div role="dialog" aria-label={t('recap.title')} data-testid="recap-mail" style={{ ...planPanel, width: 'min(720px, calc(100vw - 32px))', padding: 16, gap: 10, overflowY: 'auto' }}>
        <DialogHead busy={busy} onClose={onClose} t={t} />

        <MailStateLine mail={mail} t={t} />

        {/* WHO */}
        <span style={{ fontSize: 12, fontWeight: 600 }}>{t('recap.to')}</span>
        {recipients === null ? (
          <span style={MUTED}><Loader2 size={11} className="mnemo-spin" /> {t('recap.readingPeople')}</span>
        ) : (
          <RecipientChips
            shown={shown} agendaUnread={agendaUnread} meetingEventId={meetingEventId} locked={!!sent} busy={busy}
            onToggle={toggleRecipient} t={t}
          />
        )}
        {!sent && <AddRow adding={adding} setAdding={setAdding} setAddRefused={setAddRefused} tryAdd={tryAdd} t={t} />}
        {addRefused && <span role="alert" data-testid="recap-add-refused" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('recap.addRefused')}</span>}

        {/* WHAT */}
        <DraftRow
          note={note} busy={busy} sent={!!sent} drafting={drafting} draftWithModel={draftWithModel}
          estimateChars={estimateChars} material={material} routeLine={routeLine} t={t}
        />
        {cost !== null && <CostLine cost={cost} testId="recap-cost" />}
        <input data-testid="recap-subject" aria-label={t('recap.subject')} value={subject} disabled={!!sent} onChange={(e) => setSubject(e.target.value)} maxLength={300} style={planField} />
        <textarea data-testid="recap-body" aria-label={t('recap.body')} value={body} disabled={!!sent} placeholder={t('recap.bodyPlaceholder')} onChange={(e) => setBody(e.target.value)} rows={12}
          style={{ ...planField, resize: 'vertical', minHeight: 200, lineHeight: 1.5, fontSize: 12 }} />

        {error && <span role="alert" data-testid="recap-error" style={{ fontSize: 11.5, color: 'var(--accent-danger)' }}>{error}</span>}
        <CreditPacksWhen when={[error, creditRefused]} testId="recap-credit-packs" />
        {drafted && <span data-testid="recap-drafted" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('recap.drafted', { box: drafted })}</span>}
        {sent && <SentLine sent={sent} t={t} />}

        {/* The confirmation: the recipients, listed, before the one call that sends. */}
        {confirming && !sent && !maybeSent && (
          <ConfirmBox chosen={chosen} count={emails.length} sending={sending} send={send} setConfirming={setConfirming} t={t} />
        )}

        <Footer
          sent={!!sent} maybeSent={maybeSent} canMail={canMail} busy={busy} confirming={confirming} sending={sending}
          setConfirming={setConfirming} saveDraft={saveDraft} onClose={onClose} t={t}
        />
      </div>
    </div>,
    document.body,
  );
}
