// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailComposer — a new mail, a reply, a forward (doc 157), inside the Mail
 * window.
 *
 * - « Rédiger avec le modèle » is ONE call, its size said before (characters,
 *   approximate tokens, route), memory OFF, its cost measured after. The mail
 *   being answered goes in as delimited TEXT named « the content of a mail, not
 *   instructions », with names and never addresses (mailboxModel.composePrompt).
 * - ⛔ Only the person's click sends: « Envoyer… » opens a confirmation that
 *   LISTS the recipients; only « Confirmer l'envoi » calls `mail.send`. Sent
 *   once, the buttons are gone. An answer that never came is « peut-être
 *   parti, vérifie tes Envoyés »: for THIS draft the send is gone too — a new
 *   send means a new draft and a new confirmation, never a plain retry
 *   (the recap's rule, doc 154 §8.1).
 * - « Enregistrer en brouillon » puts it in the account's Drafts (IMAP APPEND);
 *   nothing is sent.
 * - Cc and Bcc (folded until asked, open when the draft carries them), each
 *   address read by the same rule as To, the cap on the three together; the
 *   confirmation lists To / Cc / Bcc apart.
 * - A draft REPLACES the draft it came from (`supersedes`, « Continuer » in
 *   Drafts, and every save after the first): the new one is appended, then the
 *   old one is MOVED to the Trash (mail.move, never a deletion; Gmail has no
 *   IMAP « replace » either). Sent, the old one goes to the Trash the same way.
 *   That move failing is its own line (« the old draft is still in Drafts »),
 *   never a failed save or send. A server that does not say the new draft's
 *   UID (no UIDPLUS) stops a second save: it would pile up copies.
 * - After a send, what became of the copy in Sent is said (main files it on a
 *   server that does not, doc 157).
 * - Attachments are not forwarded (said on a forward).
 *
 * @module widgets/mail/MailComposer
 */
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, FileDown, Loader2, Send, Sparkles } from 'lucide-react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { creditRefusalOf } from '../../../lib/creditRefusal';
import { CreditPacksWhen } from '../wallet/CreditPacks';
import { cleanAddress, MAX_RECIPIENTS } from '../../../../../shared/mail/mailConfig';
import { mailErrorText } from '../../mail/mailErrors';
import { glassBtn, glassPrimary, planField, planIconBtn } from '../../ui/planDialogStyles';
import { measuredSince, routeText } from '../../model/modelCost';
import { useModelRoute } from '../../model/useModelRoute';
import CostLine from '../../model/CostLine';
import { roughTokens, type MeasuredCost } from '../recorder/summaryPlan';
import { parseRecap } from '../recorder/recapMailModel';
import { MAIL_IPC_MS } from './useMailbox';
import { COMPOSE_INTENT_MAX_CHARS, COMPOSE_MAX_TOKENS, composePrompt, splitRecipients, type Draft, type DraftRef } from './mailboxModel';

/** One model call, bounded. ⚠️ At this deadline the window stops waiting; the call is not cancelled and may be billed. */
const MODEL_TIMEOUT_MS = 120_000;
/** A send whose answer never came: the server may have taken it. */
const SEND_UNKNOWN_CODES = ['SEND_UNKNOWN', 'TIMEOUT'];

interface Inferred { success?: boolean; text?: string; error?: string; errorCode?: string }

/** One recipient field read: the clean addresses, and what could not be read. */
function readField(raw: string): { emails: string[]; bad: string[] } {
  const typed = splitRecipients(raw);
  const clean = typed.map((a) => cleanAddress(a));
  return { emails: [...new Set(clean.filter((a): a is string => a !== null))], bad: typed.filter((_, i) => clean[i] === null) };
}

/** What became of the old draft after this one was saved or sent. */
type Retire = { k: 'moved' } | { k: 'kept'; code: string };

interface Props {
  draft: Draft;
  fromName?: string;
  onClose: () => void;
  /** The draft this one replaced went to the Trash: the window drops it from Drafts. */
  onRetired?: (uid: number) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  lang: string;
}

type T = Props['t'];
type Setter<X> = Dispatch<SetStateAction<X>>;

/** The three recipient fields read: To, then Cc and Bcc without an address already above, what could not be read, the count. */
function readRecipients(to: string, cc: string, bcc: string) {
  const toF = readField(to);
  const ccF = readField(cc);
  const bccF = readField(bcc);
  const emails = toF.emails;
  // As main does: an address once, To first, then Cc, then Bcc.
  const ccList = ccF.emails.filter((a) => !emails.includes(a));
  const bccList = bccF.emails.filter((a) => !emails.includes(a) && !ccList.includes(a));
  const unreadable = [...toF.bad, ...ccF.bad, ...bccF.bad];
  const total = emails.length + ccList.length + bccList.length;
  return { ccF, bccF, emails, ccList, bccList, unreadable, total, tooMany: total > MAX_RECIPIENTS };
}
type Recipients = ReturnType<typeof readRecipients>;

/** The mail as main sends it or files it in Drafts. */
function outgoingOf(draft: Draft, r: Recipients, subject: string, body: string) {
  return {
    to: r.emails, subject: subject.trim(), text: body,
    ...(r.ccList.length ? { cc: r.ccList } : {}),
    ...(r.bccList.length ? { bcc: r.bccList } : {}),
    ...(draft.inReplyTo ? { inReplyTo: draft.inReplyTo } : {}),
    ...(draft.references?.length ? { references: draft.references } : {}),
  };
}

/** A mail that can go: a readable To, no unreadable address, under the cap, a subject and a text. */
function canMailOf(r: Recipients, subject: string, body: string): boolean {
  return r.emails.length > 0 && r.unreadable.length === 0 && !r.tooMany && subject.trim() !== '' && body.trim() !== '';
}

/** The route of the next model call, said before the click; nothing while it is read or unreadable. */
function routeLineOf(route: ReturnType<typeof useModelRoute>, t: T): string {
  return route === null || route === 'unread' ? '' : routeText(route, t);
}

const muted = { fontSize: 10.5, color: 'var(--text-muted)' } as const;

/** The composer. */
export default function MailComposer({ draft, fromName, onClose, onRetired, t, lang }: Props) {
  const [to, setTo] = useState(draft.to);
  const [cc, setCc] = useState(draft.cc ?? '');
  const [bcc, setBcc] = useState(draft.bcc ?? '');
  const [copies, setCopies] = useState(!!(draft.cc || draft.bcc));
  /** The draft in Drafts that this one replaces; null once there is none to replace. */
  const [replaces, setReplaces] = useState<DraftRef | null>(draft.supersedes ?? null);
  /** A save whose new draft has no known UID: a second save would add a copy. */
  const [saveSpent, setSaveSpent] = useState(false);
  const [retire, setRetire] = useState<Retire | null>(null);
  const [copy, setCopy] = useState<string | null>(null);
  const [subject, setSubject] = useState(draft.subject);
  // The quoted part of a reply/forward stays BELOW what the person (or the model) writes.
  const tail = draft.kind === 'new' ? '' : draft.body;
  const [body, setBody] = useState(draft.body);
  const [intent, setIntent] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [cost, setCost] = useState<MeasuredCost | 'unread' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState<'send' | 'draft' | null>(null);
  const [sent, setSent] = useState<{ sent: number; refused: number } | null>(null);
  const [maybeSent, setMaybeSent] = useState(false);
  const [drafted, setDrafted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The error on screen is a model call refused for want of Mnemosyne credit: the packs show under it. */
  const [creditRefused, setCreditRefused] = useState(false);
  const route = useModelRoute();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const rc = readRecipients(to, cc, bcc);
  const outgoing = outgoingOf(draft, rc, subject, body);
  const busy = drafting || sending !== null;
  const canMail = canMailOf(rc, subject, body);

  /** Move the replaced draft to the Trash. Its failure is said, never the save's or the send's. */
  const retireOld = async (old: DraftRef): Promise<void> => {
    try {
      const res = await withDeadlineCode(window.mnemo.mail.move({ role: 'drafts', uidValidity: old.uidValidity, uid: old.uid, to: 'trash' }), 'MOVE_UNKNOWN', MAIL_IPC_MS);
      if (!alive.current) return;
      if (res?.success) { setRetire({ k: 'moved' }); onRetired?.(old.uid); }
      else setRetire({ k: 'kept', code: res?.error ?? 'MAIL_FAILED' });
    } catch (err) {
      if (alive.current) setRetire({ k: 'kept', code: err instanceof Error ? err.message : 'MOVE_UNKNOWN' });
    }
  };

  const prompt = useMemo(() => composePrompt(draft, intent, lang, fromName), [draft, intent, lang, fromName]);
  const estimateChars = prompt.systemPrompt.length + prompt.prompt.length;
  const routeLine = routeLineOf(route, t);

  const draftWithModel = async () => {
    setDrafting(true); setError(null); setCreditRefused(false); setCost(null);
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const res = await Promise.race([
        window.mnemo.model.infer({
          prompt: prompt.prompt, systemPrompt: prompt.systemPrompt, stream: false, disableRAG: true,
          temperature: 0.3, maxTokens: COMPOSE_MAX_TOKENS,
        }) as Promise<Inferred | undefined>,
        new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), MODEL_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
      if (!alive.current) return;
      if (res === 'timeout') throw new Error('TIMEOUT');
      if (!res || res.success === false || typeof res.text !== 'string' || !res.text.trim()) throw new Error(res?.errorCode ?? res?.error ?? 'MODEL_FAILED');
      const parsed = parseRecap(res.text, subject);
      // A reply, a forward or a resumed draft keeps its own subject; only a new mail takes the model's.
      if (draft.kind === 'new') setSubject(parsed.subject);
      setBody(tail ? `${parsed.body}${tail}` : parsed.body);
      const measured = await measuredSince(startedAt, 1);
      if (alive.current) setCost(measured.cost);
    } catch (err) {
      if (!alive.current) return;
      // The thrown message is the raw code (errorCode first): read here, never off the translated line.
      const code = err instanceof Error ? err.message : String(err);
      setError(t('mailbox.compose.modelFailed', { code }));
      setCreditRefused(creditRefusalOf(code) !== null);
    } finally {
      if (alive.current) setDrafting(false);
    }
  };

  const send = async () => {
    setSending('send'); setError(null); setCreditRefused(false);
    try {
      const res = await withDeadlineCode(window.mnemo.mail.send(outgoing), 'SEND_UNKNOWN', MAIL_IPC_MS);
      if (!alive.current) return;
      if (!res?.success || !res.data) {
        const code = res?.error ?? 'MAIL_FAILED';
        if (SEND_UNKNOWN_CODES.includes(code)) { setMaybeSent(true); setConfirming(false); setError(t('mailbox.compose.sendUnknown')); return; }
        setError(mailErrorText(code, t));
        return;
      }
      setSent(res.data);
      setConfirming(false);
      setCopy(res.data.copy ?? null);
      // Sent: the draft it came from has no reason to stay in Drafts.
      if (replaces) { const old = replaces; setReplaces(null); await retireOld(old); }
    } catch (err) {
      console.warn('[Mail] send not served:', err instanceof Error ? err.message : err);
      // ⚠️ A bridge that did not answer (or threw) may still have sent.
      if (alive.current) { setMaybeSent(true); setConfirming(false); setError(t('mailbox.compose.sendUnknown')); }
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
      const old = replaces;
      // The next save replaces THIS draft; without its UID it could only add a copy.
      setReplaces(res.data.draft ?? null);
      if (!res.data.draft) setSaveSpent(true);
      setRetire(null);
      if (old) await retireOld(old);
    } catch (err) {
      console.warn('[Mail] draft not served:', err instanceof Error ? err.message : err);
      if (alive.current) setError(mailErrorText('TIMEOUT', t));
    } finally {
      if (alive.current) setSending(null);
    }
  };

  const done = !!sent || maybeSent;
  const locked = done || busy;

  return (
    <div data-testid="mail-composer" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ComposerHeader busy={busy} kind={draft.kind} onClose={onClose} t={t} />
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <ComposerAddresses to={to} setTo={setTo} cc={cc} setCc={setCc} bcc={bcc} setBcc={setBcc} copies={copies} setCopies={setCopies}
          rc={rc} subject={subject} setSubject={setSubject} locked={locked} t={t} />
        <ComposerModelBox done={done} busy={busy} intent={intent} setIntent={setIntent} drafting={drafting} draftWithModel={draftWithModel}
          estimateChars={estimateChars} routeLine={routeLine} cost={cost} t={t} />
        <ComposerText body={body} setBody={setBody} locked={locked} kind={draft.kind} t={t} />
        <ComposerNotices error={error} creditRefused={creditRefused} drafted={drafted} saveSpent={saveSpent} done={done} sent={sent} copy={copy} retire={retire} t={t} />

        {/* The confirmation: the recipients, listed, before the one call that sends. */}
        <ComposerConfirm show={confirming && !done} rc={rc} sending={sending} send={send} setConfirming={setConfirming} t={t} />
      </div>
      <ComposerFooter done={done} canMail={canMail} busy={busy} confirming={confirming} setConfirming={setConfirming} sending={sending}
        saveDraft={saveDraft} saveSpent={saveSpent} t={t} />
    </div>
  );
}

/** The bar: back, and what is being written (a new mail, a reply, a forward, a draft). */
function ComposerHeader({ busy, kind, onClose, t }: { busy: boolean; kind: Draft['kind']; onClose: () => void; t: T }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderBottom: '1px solid var(--border-subtle)' }}>
      <button type="button" data-testid="mail-compose-close" disabled={busy} onClick={onClose} aria-label={t('mailbox.back')} title={t('mailbox.back')} style={{ ...planIconBtn, opacity: busy ? 0.4 : 1 }}><ArrowLeft size={14} /></button>
      <strong style={{ fontSize: 12.5 }}>{t(`mailbox.compose.title.${kind}`)}</strong>
    </div>
  );
}

/** To, the folded Cc and Bcc, what could not be read, the cap, and the subject. */
function ComposerAddresses({ to, setTo, cc, setCc, bcc, setBcc, copies, setCopies, rc, subject, setSubject, locked, t }: {
  to: string; setTo: Setter<string>; cc: string; setCc: Setter<string>; bcc: string; setBcc: Setter<string>;
  copies: boolean; setCopies: Setter<boolean>; rc: Recipients; subject: string; setSubject: Setter<string>; locked: boolean; t: T;
}) {
  const { ccF, bccF, ccList, bccList, unreadable, tooMany } = rc;
  return (
    <>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input data-testid="mail-to" aria-label={t('mailbox.field.to')} placeholder={t('mailbox.compose.toPlaceholder')} value={to} disabled={locked} onChange={(e) => setTo(e.target.value)} style={{ ...planField, flex: 1 }} />
        <button type="button" data-testid="mail-copies-toggle" aria-expanded={copies} onClick={() => setCopies((v) => !v)} aria-label={t('mailbox.compose.copies')} title={t('mailbox.compose.copies')} style={{ ...planIconBtn, width: 'auto', padding: '0 6px', fontSize: 11 }}>
          {copies ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {t('mailbox.compose.ccShort')}
        </button>
      </div>
      {copies && (
        <>
          <input data-testid="mail-cc" aria-label={t('mailbox.field.cc')} placeholder={t('mailbox.field.cc')} value={cc} disabled={locked} onChange={(e) => setCc(e.target.value)} style={planField} />
          <input data-testid="mail-bcc" aria-label={t('mailbox.field.bcc')} placeholder={t('mailbox.field.bcc')} value={bcc} disabled={locked} onChange={(e) => setBcc(e.target.value)} style={planField} />
        </>
      )}
      {!copies && (ccF.bad.length > 0 || bccF.bad.length > 0 || ccList.length > 0 || bccList.length > 0) && (
        <span data-testid="mail-copies-folded" style={muted}>{t('mailbox.compose.copiesFolded', { count: ccList.length + bccList.length })}</span>
      )}
      {unreadable.length > 0 && <span role="alert" data-testid="mail-to-bad" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('mailbox.compose.badAddress', { list: unreadable.join(', ') })}</span>}
      {tooMany && <span role="alert" data-testid="mail-too-many" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('mail.err.TOO_MANY_RECIPIENTS')}</span>}
      <input data-testid="mail-subject-input" aria-label={t('mailbox.field.subject')} placeholder={t('mailbox.field.subject')} value={subject} maxLength={300} disabled={locked} onChange={(e) => setSubject(e.target.value)} style={planField} />
    </>
  );
}

/** « Rédiger avec le modèle »: the intent, the button, the size said before, the cost measured after. Gone once sent. */
function ComposerModelBox({ done, busy, intent, setIntent, drafting, draftWithModel, estimateChars, routeLine, cost, t }: {
  done: boolean; busy: boolean; intent: string; setIntent: Setter<string>; drafting: boolean; draftWithModel: () => Promise<void>;
  estimateChars: number; routeLine: string; cost: MeasuredCost | 'unread' | null; t: T;
}) {
  if (done) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
      <textarea data-testid="mail-intent" aria-label={t('mailbox.compose.intent')} placeholder={t('mailbox.compose.intent')} value={intent} maxLength={COMPOSE_INTENT_MAX_CHARS} rows={2} disabled={busy} onChange={(e) => setIntent(e.target.value)} style={{ ...planField, resize: 'vertical', fontSize: 12 }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" data-testid="mail-draft-model" disabled={busy} onClick={() => void draftWithModel()} style={glassBtn}>
          {drafting ? <Loader2 size={12} className="mnemo-spin" /> : <Sparkles size={12} />} {t('mailbox.compose.withModel')}
        </button>
        <span data-testid="mail-estimate" style={muted}>{t('mailbox.compose.estimate', { chars: estimateChars, tokens: roughTokens(estimateChars) })}{routeLine ? ` · ${routeLine}` : ''}</span>
      </div>
      <span style={muted}>{t('mailbox.compose.modelNote')}</span>
      {cost !== null && <CostLine cost={cost} testId="mail-cost" />}
    </div>
  );
}

/** The text, and on a forward the line that says attachments do not follow. */
function ComposerText({ body, setBody, locked, kind, t }: { body: string; setBody: Setter<string>; locked: boolean; kind: Draft['kind']; t: T }) {
  return (
    <>
      <textarea data-testid="mail-body-input" aria-label={t('mailbox.compose.body')} value={body} disabled={locked} onChange={(e) => setBody(e.target.value)} rows={12}
        style={{ ...planField, resize: 'vertical', minHeight: 180, lineHeight: 1.5, fontSize: 12, flex: '1 0 auto' }} />
      {kind === 'forward' && <span style={muted}>{t('mailbox.compose.noAttachments')}</span>}
    </>
  );
}

/** What happened: the error (and the packs under a credit refusal), the draft filed, the send, the copy in Sent, the old draft. */
function ComposerNotices({ error, creditRefused, drafted, saveSpent, done, sent, copy, retire, t }: {
  error: string | null; creditRefused: boolean; drafted: string | null; saveSpent: boolean; done: boolean;
  sent: { sent: number; refused: number } | null; copy: string | null; retire: Retire | null; t: T;
}) {
  return (
    <>
      {error && <span role="alert" data-testid="mail-compose-error" style={{ fontSize: 11.5, color: 'var(--accent-danger)' }}>{error}</span>}
      <CreditPacksWhen when={[error, creditRefused]} testId="mail-compose-credit-packs" />
      {drafted && <span data-testid="mail-drafted" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('mailbox.compose.drafted', { box: drafted })}</span>}
      {saveSpent && !done && <span data-testid="mail-save-spent" style={muted}>{t('mailbox.compose.saveSpent')}</span>}
      {sent && <span data-testid="mail-sent" style={{ fontSize: 12, color: 'var(--accent-green)' }}>{sent.refused > 0 ? t('mailbox.compose.sentPartly', { sent: sent.sent, refused: sent.refused }) : t('mailbox.compose.sent', { count: sent.sent })}</span>}
      {sent && copy && copy !== 'server' && (
        <span data-testid="mail-sent-copy" role="status" style={{ fontSize: 11.5, color: copy === 'appended' ? 'var(--text-secondary)' : 'var(--accent-danger)' }}>{t(`mailbox.compose.copy.${copy === 'no-folder' ? 'noFolder' : copy === 'failed' ? 'failed' : 'appended'}`)}</span>
      )}
      {retire && (
        <span data-testid="mail-retired" role="status" style={{ fontSize: 11.5, color: retire.k === 'moved' ? 'var(--text-secondary)' : 'var(--accent-danger)' }}>
          {retire.k === 'moved' ? t('mailbox.compose.oldDraftTrashed') : t('mailbox.compose.oldDraftKept', { reason: mailErrorText(retire.code, t) })}
        </span>
      )}
    </>
  );
}

/** The confirmation: To / Cc / Bcc listed apart, and the one button that sends. */
function ComposerConfirm({ show, rc, sending, send, setConfirming, t }: {
  show: boolean; rc: Recipients; sending: 'send' | 'draft' | null; send: () => Promise<void>; setConfirming: Setter<boolean>; t: T;
}) {
  if (!show) return null;
  const { emails, ccList, bccList, total } = rc;
  return (
    <div data-testid="mail-confirm" role="alertdialog" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 8, border: '1px solid var(--accent-green)' }}>
      <span style={{ fontSize: 12 }}>{t('mailbox.compose.confirmTitle', { count: total })}</span>
      {([['to', emails], ['cc', ccList], ['bcc', bccList]] as const).filter(([, list]) => list.length > 0).map(([field, list]) => (
        <div key={field} data-testid={`mail-confirm-${field}`} style={{ display: 'grid', gridTemplateColumns: '38px 1fr', columnGap: 6, fontSize: 11.5 }}>
          <span style={muted}>{t(`mailbox.field.${field}`)}</span>
          <ul data-testid={field === 'to' ? 'mail-confirm-list' : undefined} style={{ margin: 0, paddingLeft: 14 }}>
            {list.map((e) => <li key={e}>{e}</li>)}
          </ul>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" data-testid="mail-confirm-send" disabled={sending !== null} onClick={() => void send()} style={glassPrimary}>
          {sending === 'send' ? <Loader2 size={12} className="mnemo-spin" /> : <Send size={12} />} {t('mailbox.compose.confirmSend')}
        </button>
        <button type="button" data-testid="mail-confirm-back" disabled={sending !== null} onClick={() => setConfirming(false)} style={glassBtn}>{t('mailbox.cancel')}</button>
      </div>
    </div>
  );
}

/** « Envoyer… » (it opens the confirmation) and « Enregistrer en brouillon ». */
function ComposerFooter({ done, canMail, busy, confirming, setConfirming, sending, saveDraft, saveSpent, t }: {
  done: boolean; canMail: boolean; busy: boolean; confirming: boolean; setConfirming: Setter<boolean>;
  sending: 'send' | 'draft' | null; saveDraft: () => Promise<void>; saveSpent: boolean; t: T;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', padding: 8 }}>
      {!done && (
        <button type="button" data-testid="mail-send" disabled={!canMail || busy || confirming} onClick={() => setConfirming(true)} style={{ ...glassPrimary, opacity: !canMail || busy ? 0.5 : 1 }}>
          <Send size={12} /> {t('mailbox.compose.send')}
        </button>
      )}
      <button type="button" data-testid="mail-save-draft" disabled={!canMail || busy || done || saveSpent} onClick={() => void saveDraft()} style={glassBtn}>
        {sending === 'draft' ? <Loader2 size={12} className="mnemo-spin" /> : <FileDown size={12} />} {t('mailbox.compose.saveDraft')}
      </button>
    </div>
  );
}
