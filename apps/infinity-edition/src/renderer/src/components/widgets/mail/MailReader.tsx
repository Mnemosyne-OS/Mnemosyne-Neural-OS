// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailReader — one mail (doc 157), shown as HTML when it has HTML, else as text.
 *
 * - « Texte / HTML »: two icons. The HTML view (MailHtmlView, lazy) draws the
 *   mail sanitized in a sandboxed frame with remote images blocked; the text
 *   view is the mail as text (an HTML-only mail through mailText). Neither
 *   makes a request to the sender when the mail opens. An address in the text
 *   is a button that SHOWS that address and opens it only on a click (linkOpen
 *   → the host's openExternal).
 * - In Drafts, « Continuer » opens the draft in the composer (its recipients,
 *   Cc, Bcc, subject, text, thread); saved again or sent, the old one goes to
 *   the Trash (the composer does that, never a deletion).
 * - « Répondre à tous »: everyone the mail went to, minus the account.
 * - Opening marks the mail read, and the window SAYS so, with « Marquer non
 *   lu » next to it. A mark that failed is said too.
 * - Attachments are listed (name, size), « Enregistrer sous… » opens the OS
 *   dialog; never opened, never run. One dialog at a time (a latch, never a
 *   deadline: the person may take their time choosing a folder).
 * - Archive moves to the archive; the trash asks first and MOVES (never a
 *   deletion). A move whose answer was lost is « peut-être déplacé ».
 * - « Garder dans un coffre » (MailKeep, lazy) and Reply / Forward (the
 *   composer, owned by the widget).
 *
 * 🚨 Nothing here passes the mail to a model, the orb or an agent.
 *
 * @module widgets/mail/MailReader
 */
import { type Dispatch, type SetStateAction, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft, ArrowLeft, Archive, CornerUpLeft, Forward, Loader2, Mail, MailOpen, Newspaper, Paperclip, Pencil, ReplyAll, Save, Trash2, Vault,
} from 'lucide-react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { openLink } from '../../canvas/ornaments/linkOpen';
import { mailErrorText } from '../../mail/mailErrors';
import { CHOSEN_GREEN, glassBtn, planIconBtn } from '../../ui/planDialogStyles';
import { MAIL_IPC_MS } from './useMailbox';
import { bodyText, segmentsOf } from './mailText';
import {
  addressFull, forwardDraft, htmlOf, keptFileName, mailToMarkdown, replyAllDraft, replyDraft, resumeDraft, sizeLabel,
  type Draft, type MailListItem, type MailMessage, type MailRole,
} from './mailboxModel';

const MailKeep = lazyWithRetry(() => import('./MailKeep'), { name: 'MailKeep' });
/** Lazy: it carries DOMPurify, which the board's first paint must not. */
const MailHtmlView = lazyWithRetry(() => import('./MailHtmlView'), { name: 'MailHtmlView' });

interface Props {
  role: MailRole;
  uidValidity: string;
  item: MailListItem;
  ownAddress: string | null;
  onBack: () => void;
  onCompose: (d: Draft) => void;
  /** The row is gone from this folder (moved). */
  onMoved: (uid: number) => void;
  /** The row's read state changed. */
  onSeen: (uid: number, unread: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  lang: string;
}

type Load = { k: 'loading' } | { k: 'error'; code: string } | { k: 'ready'; m: MailMessage };

type T = Props['t'];
type Busy = 'seen' | 'archive' | 'trash' | null;
type Note = { text: string; bad: boolean } | null;

const muted = { fontSize: 11, color: 'var(--text-muted)' } as const;
/** A view toggle: the chosen one in the chosen green. */
const toggle = (on: boolean) => ({ ...planIconBtn, ...(on ? { background: `color-mix(in srgb, ${CHOSEN_GREEN} 22%, transparent)`, border: `1px solid ${CHOSEN_GREEN}` } : {}) });

/** One message, read. */
export default function MailReader({ role, uidValidity, item, ownAddress, onBack, onCompose, onMoved, onSeen, t, lang }: Props) {
  const [load, setLoad] = useState<Load>({ k: 'loading' });
  const [seen, setSeen] = useState<MailMessage['seen'] | 'unmarked'>('not-asked');
  const [busy, setBusy] = useState<Busy>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [keepOpen, setKeepOpen] = useState(false);
  /** The person's choice for THIS mail; null = the default (HTML when the mail has HTML). */
  const [asText, setAsText] = useState<boolean | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(function readMessage() {
    setLoad({ k: 'loading' });
    withDeadlineCode(window.mnemo.mail.get({ role, uidValidity, uid: item.uid }), 'TIMEOUT', MAIL_IPC_MS).then((res) => {
      if (!alive.current) return;
      if (!res?.success || !res.data) { setLoad({ k: 'error', code: res?.error ?? 'MAIL_FAILED' }); return; }
      setLoad({ k: 'ready', m: res.data });
      setSeen(res.data.seen);
      if (res.data.seen === 'marked') onSeen(item.uid, false);
    }).catch((err) => {
      if (alive.current) setLoad({ k: 'error', code: err instanceof Error ? err.message : 'MAIL_FAILED' });
    });
    // onSeen is the widget's stable patch; the message is fetched once per uid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, uidValidity, item.uid]);

  const text = useMemo(() => (load.k === 'ready' ? bodyText(load.m) : ''), [load]);
  const segments = useMemo(() => segmentsOf(text), [text]);

  const markUnread = async () => {
    setBusy('seen'); setNote(null);
    try {
      const res = await withDeadlineCode(window.mnemo.mail.setSeen({ role, uidValidity, uid: item.uid, seen: false }), 'TIMEOUT', MAIL_IPC_MS);
      if (!alive.current) return;
      if (!res?.success) { setNote({ text: mailErrorText(res?.error ?? 'MAIL_FAILED', t), bad: true }); return; }
      setSeen('unmarked');
      onSeen(item.uid, true);
    } catch (err) {
      if (alive.current) setNote({ text: mailErrorText(err instanceof Error ? err.message : 'MAIL_FAILED', t), bad: true });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const move = async (to: 'archive' | 'trash') => {
    setBusy(to); setNote(null); setConfirmTrash(false);
    try {
      const res = await withDeadlineCode(window.mnemo.mail.move({ role, uidValidity, uid: item.uid, to }), 'MOVE_UNKNOWN', MAIL_IPC_MS);
      if (!alive.current) return;
      if (!res?.success) { setNote({ text: mailErrorText(res?.error ?? 'MAIL_FAILED', t), bad: true }); return; }
      onMoved(item.uid);
    } catch (err) {
      // A bridge that did not answer may still have moved it: never « not moved ».
      if (alive.current) setNote({ text: mailErrorText(err instanceof Error ? err.message : 'MOVE_UNKNOWN', t), bad: true });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  /** « Enregistrer sous… ». ⚖️ No deadline: the OS dialog waits on a human; a latch stops a second one. */
  const saveAttachment = async (part: string, name: string | null) => {
    if (saving) return;
    setSaving(part); setNote(null);
    try {
      const res = await window.mnemo.mail.saveAttachment({ role, uidValidity, uid: item.uid, part, ...(name ? { suggestedName: name } : {}) });
      if (!alive.current) return;
      if (!res?.success || !res.data) { setNote({ text: mailErrorText(res?.error ?? 'MAIL_FAILED', t), bad: true }); return; }
      if (!res.data.canceled) setNote({ text: t('mailbox.attachmentSaved', { name: name ?? t('mailbox.unnamed') }), bad: false });
    } catch (err) {
      if (alive.current) setNote({ text: mailErrorText(err instanceof Error ? err.message : 'MAIL_FAILED', t), bad: true });
    } finally {
      if (alive.current) setSaving(null);
    }
  };

  const openHref = async (href: string) => {
    const r = await openLink(href, 'os');
    if (!r.ok && alive.current) setNote({ text: t('mailbox.linkFailed', { code: r.error ?? '?' }), bad: true });
  };

  const head = load.k === 'ready' ? load.m : null;
  const html = head ? htmlOf(head) : null;
  const showHtml = !!html && asText !== true;
  const replyAll = head && role !== 'drafts' ? replyAllDraft(head, text, ownAddress, t, lang) : null;

  return (
    <div data-testid="mail-reader" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ReaderBar role={role} head={head} text={text} uidValidity={uidValidity} uid={item.uid} ownAddress={ownAddress} replyAll={replyAll}
        busy={busy} move={move} setConfirmTrash={setConfirmTrash} keepOpen={keepOpen} setKeepOpen={setKeepOpen} onBack={onBack} onCompose={onCompose} t={t} lang={lang} />

      {confirmTrash && <TrashConfirm move={move} setConfirmTrash={setConfirmTrash} t={t} />}

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {load.k === 'loading' && <span style={muted}><Loader2 size={11} className="mnemo-spin" /> {t('mailbox.opening')}</span>}
        {load.k === 'error' && <span role="alert" data-testid="mail-read-error" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{mailErrorText(load.code, t)}</span>}
        {head && (
          <>
            <ReaderHeaders head={head} t={t} lang={lang} />
            {html && <ReaderViewToggle showHtml={showHtml} setAsText={setAsText} t={t} />}
            <ReaderSeen seen={seen} busy={busy} markUnread={markUnread} t={t} />
            {keepOpen && (
              <ErrorBoundary fallbackLabel="MailKeep" surface="mail:MailKeep">
                <Suspense fallback={<span style={muted}><Loader2 size={11} className="mnemo-spin" /></span>}>
                  <MailKeep markdown={mailToMarkdown(head, text, t, lang)} fileName={keptFileName(head)} t={t} />
                </Suspense>
              </ErrorBoundary>
            )}
            {note && <span role={note.bad ? 'alert' : 'status'} data-testid="mail-note" style={{ fontSize: 11.5, color: note.bad ? 'var(--accent-danger)' : 'var(--text-secondary)' }}>{note.text}</span>}
            <ReaderAttachments head={head} saving={saving} saveAttachment={saveAttachment} t={t} />
            <ReaderBody head={head} html={html} showHtml={showHtml} segments={segments} role={role} uidValidity={uidValidity} uid={item.uid} openHref={openHref} t={t} />
          </>
        )}
      </div>
    </div>
  );
}

/** Back, then what can be done with the mail: continue (Drafts) or reply / reply all, forward, archive, trash, keep. */
function ReaderBar({ role, head, text, uidValidity, uid, ownAddress, replyAll, busy, move, setConfirmTrash, keepOpen, setKeepOpen, onBack, onCompose, t, lang }: {
  role: MailRole; head: MailMessage | null; text: string; uidValidity: string; uid: number; ownAddress: string | null; replyAll: Draft | null;
  busy: Busy; move: (to: 'archive' | 'trash') => Promise<void>; setConfirmTrash: Dispatch<SetStateAction<boolean>>;
  keepOpen: boolean; setKeepOpen: Dispatch<SetStateAction<boolean>>; onBack: () => void; onCompose: (d: Draft) => void; t: T; lang: string;
}) {
  // Only offered when it reaches somebody a plain reply does not.
  const offersReplyAll = !!replyAll && !!replyAll.cc;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderBottom: '1px solid var(--border-subtle)', flexWrap: 'wrap' }}>
      <button type="button" data-testid="mail-back" onClick={onBack} aria-label={t('mailbox.back')} title={t('mailbox.back')} style={planIconBtn}><ArrowLeft size={14} /></button>
      <span style={{ flex: 1 }} />
      {head && (
        <>
          {role === 'drafts' ? (
            <button type="button" data-testid="mail-continue" onClick={() => onCompose(resumeDraft(head, text, { uidValidity, uid }))} style={glassBtn}><Pencil size={12} /> {t('mailbox.continue')}</button>
          ) : (
            <>
              <button type="button" data-testid="mail-reply" onClick={() => onCompose(replyDraft(head, text, ownAddress, t, lang))} style={glassBtn}><CornerUpLeft size={12} /> {t('mailbox.reply')}</button>
              {offersReplyAll && replyAll && (
                <button type="button" data-testid="mail-reply-all" onClick={() => onCompose(replyAll)} aria-label={t('mailbox.replyAll')} title={t('mailbox.replyAll')} style={planIconBtn}><ReplyAll size={14} /></button>
              )}
            </>
          )}
          <button type="button" data-testid="mail-forward" onClick={() => onCompose(forwardDraft(head, text, t, lang))} aria-label={t('mailbox.forward')} title={t('mailbox.forward')} style={planIconBtn}><Forward size={14} /></button>
          {role === 'inbox' && (
            <button type="button" data-testid="mail-archive" disabled={busy !== null} onClick={() => void move('archive')} aria-label={t('mailbox.archive')} title={t('mailbox.archive')} style={planIconBtn}>
              {busy === 'archive' ? <Loader2 size={14} className="mnemo-spin" /> : <Archive size={14} />}
            </button>
          )}
          <button type="button" data-testid="mail-trash" disabled={busy !== null} onClick={() => setConfirmTrash(true)} aria-label={t('mailbox.trash')} title={t('mailbox.trash')} style={planIconBtn}>
            {busy === 'trash' ? <Loader2 size={14} className="mnemo-spin" /> : <Trash2 size={14} />}
          </button>
          <button type="button" data-testid="mail-keep-open" aria-pressed={keepOpen} onClick={() => setKeepOpen((v) => !v)} aria-label={t('mailbox.keep.title')} title={t('mailbox.keep.title')} style={planIconBtn}><Vault size={14} /></button>
        </>
      )}
    </div>
  );
}

/** The trash asks first, and moves (never a deletion). */
function TrashConfirm({ move, setConfirmTrash, t }: { move: (to: 'archive' | 'trash') => Promise<void>; setConfirmTrash: Dispatch<SetStateAction<boolean>>; t: T }) {
  return (
    <div role="alertdialog" data-testid="mail-trash-confirm" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderBottom: '1px solid var(--border-subtle)', flexWrap: 'wrap', fontSize: 12 }}>
      <span style={{ flex: 1 }}>{t('mailbox.trashConfirm')}</span>
      <button type="button" data-testid="mail-trash-yes" onClick={() => void move('trash')} style={glassBtn}><Trash2 size={12} /> {t('mailbox.trashYes')}</button>
      <button type="button" data-testid="mail-trash-no" onClick={() => setConfirmTrash(false)} style={glassBtn}>{t('mailbox.cancel')}</button>
    </div>
  );
}

/** The subject, then From, To, Cc, Bcc and the date. */
function ReaderHeaders({ head, t, lang }: { head: MailMessage; t: T; lang: string }) {
  return (
    <>
      <strong data-testid="mail-subject" style={{ fontSize: 14, lineHeight: 1.3 }}>{head.subject || t('mailbox.noSubject')}</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 8, rowGap: 2, fontSize: 11.5 }}>
        <span style={muted}>{t('mailbox.field.from')}</span><span style={{ wordBreak: 'break-all' }}>{addressFull(head.from) ?? t('mailbox.noSender')}</span>
        <span style={muted}>{t('mailbox.field.to')}</span><span style={{ wordBreak: 'break-all' }}>{head.to.map(addressFull).filter(Boolean).join(', ') || '—'}</span>
        {head.cc.length > 0 && (<><span style={muted}>{t('mailbox.field.cc')}</span><span style={{ wordBreak: 'break-all' }}>{head.cc.map(addressFull).filter(Boolean).join(', ')}</span></>)}
        {head.bcc.length > 0 && (<><span style={muted}>{t('mailbox.field.bcc')}</span><span style={{ wordBreak: 'break-all' }}>{head.bcc.map(addressFull).filter(Boolean).join(', ')}</span></>)}
        <span style={muted}>{t('mailbox.field.date')}</span><span>{head.date ? new Date(head.date).toLocaleString(lang) : '—'}</span>
      </div>
    </>
  );
}

/** « HTML / Texte »: two icons, the chosen one green. */
function ReaderViewToggle({ showHtml, setAsText, t }: { showHtml: boolean; setAsText: Dispatch<SetStateAction<boolean | null>>; t: T }) {
  return (
    <div role="group" aria-label={t('mailbox.view')} style={{ display: 'flex', gap: 4 }}>
      <button type="button" data-testid="mail-view-html" aria-pressed={showHtml} onClick={() => setAsText(false)} aria-label={t('mailbox.viewHtml')} title={t('mailbox.viewHtml')} style={toggle(showHtml)}><Newspaper size={14} /></button>
      <button type="button" data-testid="mail-view-text" aria-pressed={!showHtml} onClick={() => setAsText(true)} aria-label={t('mailbox.viewText')} title={t('mailbox.viewText')} style={toggle(!showHtml)}><AlignLeft size={14} /></button>
    </div>
  );
}

/** What opening did to the read mark, and « Marquer non lu ». */
function ReaderSeen({ seen, busy, markUnread, t }: { seen: MailMessage['seen'] | 'unmarked'; busy: Busy; markUnread: () => Promise<void>; t: T }) {
  return (
    <div data-testid="mail-seen" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--text-secondary)' }}>
      {seen === 'marked' && <><MailOpen size={12} /> {t('mailbox.seen.marked')}</>}
      {seen === 'failed' && <span style={{ color: 'var(--accent-danger)' }}>{t('mailbox.seen.failed')}</span>}
      {seen === 'unmarked' && <><Mail size={12} /> {t('mailbox.seen.unmarked')}</>}
      {(seen === 'marked' || seen === 'already') && (
        <button type="button" data-testid="mail-mark-unread" disabled={busy !== null} onClick={() => void markUnread()} style={{ ...glassBtn, padding: '3px 8px', fontSize: 11 }}>
          {busy === 'seen' ? <Loader2 size={11} className="mnemo-spin" /> : <Mail size={11} />} {t('mailbox.markUnread')}
        </button>
      )}
    </div>
  );
}

/** The attachments, listed (name, size), each with « Enregistrer sous… ». */
function ReaderAttachments({ head, saving, saveAttachment, t }: { head: MailMessage; saving: string | null; saveAttachment: (part: string, name: string | null) => Promise<void>; t: T }) {
  if (head.attachments.length === 0) return null;
  return (
    <div data-testid="mail-attachments" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 8, borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
      {head.attachments.map((a) => (
        <div key={a.part} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
          <Paperclip size={12} style={{ flex: '0 0 auto', color: 'var(--text-muted)' }} />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.filename ?? t('mailbox.unnamed')}</span>
          <span style={muted}>{sizeLabel(a.size, a.approx) ?? '—'}</span>
          <button type="button" data-testid="mail-save-attachment" disabled={saving !== null} onClick={() => void saveAttachment(a.part, a.filename)} style={{ ...glassBtn, padding: '3px 8px', fontSize: 11 }}>
            {saving === a.part ? <Loader2 size={11} className="mnemo-spin" /> : <Save size={11} />} {t('mailbox.saveAs')}
          </button>
        </div>
      ))}
    </div>
  );
}

/** The mail itself: the HTML frame, or the text with its addresses as buttons; then what was cut. */
function ReaderBody({ head, html, showHtml, segments, role, uidValidity, uid, openHref, t }: {
  head: MailMessage; html: string | null; showHtml: boolean; segments: ReturnType<typeof segmentsOf>; role: MailRole; uidValidity: string; uid: number;
  openHref: (href: string) => Promise<void>; t: T;
}) {
  return (
    <>
      {showHtml && html ? (
        <ErrorBoundary fallbackLabel="MailHtmlView" surface="mail:MailHtmlView">
          <Suspense fallback={<span style={muted}><Loader2 size={11} className="mnemo-spin" /></span>}>
            <MailHtmlView html={html} role={role} uidValidity={uidValidity} uid={uid} inline={head.inline}
              sender={head.from?.address ?? null} onOpenLink={(href) => void openHref(href)} t={t} />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <div data-testid="mail-body" style={{ fontSize: 12.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', userSelect: 'text' }}>
          {head.bodyKind === 'none' ? <span style={muted}>{t('mailbox.noBody')}</span> : segments.map((s, i) => (
            s.kind === 'text' ? <span key={i}>{s.text}</span> : (
              <button key={i} type="button" data-testid="mail-link" title={t('mailbox.openLink', { url: s.href })} onClick={() => void openHref(s.href)}
                style={{ all: 'unset', cursor: 'pointer', color: 'var(--accent)', textDecoration: 'underline', wordBreak: 'break-all' }}>{s.href}</button>
            )
          ))}
        </div>
      )}
      {(showHtml ? (head.bodyKind === 'html' ? head.truncated : head.htmlTruncated) : head.truncated) && <span data-testid="mail-truncated" style={muted}>{t('mailbox.truncated')}</span>}
      {!showHtml && head.bodyKind === 'html' && <span style={muted}>{t('mailbox.htmlAsText')}</span>}
    </>
  );
}
