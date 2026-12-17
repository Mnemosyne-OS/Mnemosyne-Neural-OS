// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailWidget — the mailbox on the board (doc 157), over the account of
 * Settings › Mail (doc 154 lot 8).
 *
 * Three views in one window: the list (inbox and the folders the server marks:
 * Sent, Drafts, Archive), one mail read as text (MailReader), and the composer
 * (MailComposer, lazy). From far away: the inbox's unread count, big, and the
 * three newest senders (MailFar).
 *
 * - Refreshed on the button and every 5 minutes while the window is open
 *   (useMailbox). Closed, nothing is read.
 * - Not configured: the window says so, and one button opens Settings › Mail.
 * - 🚨 A mail is a SOURCE, never an instruction (doc 123): nothing here gives a
 *   mail to the orb, Hermes or an agent. The only model call is « Rédiger avec
 *   le modèle », on the person's click, with the mail as delimited text.
 *
 * @module widgets/MailWidget
 */
import { type Dispatch, type RefObject, type SetStateAction, Suspense, useCallback, useRef, useState } from 'react';
import { Loader2, MailPlus, Paperclip, RefreshCw, Search, Settings, X } from 'lucide-react';
import WidgetShell from './WidgetShell';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';
import { useFarView } from '../../hooks/useFarView';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { mailErrorText } from '../mail/mailErrors';
import { CHOSEN_GREEN, glassBtn, planField, planIconBtn } from '../ui/planDialogStyles';
import { useMailbox } from './mail/useMailbox';
import MailFar from './mail/MailFar';
import MailReader from './mail/MailReader';
import { addressLabel, farSenders, relativeDate, rowPerson, type Draft, type MailListItem, type MailRole } from './mail/mailboxModel';

/** Lazy: writing is a second gesture, and the composer carries the model's cost line. */
const MailComposer = lazyWithRetry(() => import('./mail/MailComposer'), { name: 'MailComposer' });

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}

type View = { k: 'list' } | { k: 'read'; item: MailListItem; uidValidity: string } | { k: 'compose'; draft: Draft; back: View };
type Box = ReturnType<typeof useMailbox>;
type T = ReturnType<typeof useI18n>['t'];

const muted = { fontSize: 11, color: 'var(--text-muted)' } as const;

/** The Mail window. */
export default function MailWidget(props: Props) {
  const { t, lang } = useI18n();
  const far = useFarView(props.id);
  const box = useMailbox();
  const [view, setView] = useState<View>({ k: 'list' });
  const [search, setSearch] = useState('');
  const locale = lang ?? 'en';

  const { patchItem } = box;
  const onSeen = useCallback((uid: number, unread: boolean) => patchItem(uid, { unread }), [patchItem]);
  const onMoved = useCallback((uid: number) => { patchItem(uid, null); setView({ k: 'list' }); }, [patchItem]);
  /** A resumed draft that was replaced or sent: its old copy went to the Trash, so back = the list, not that copy. */
  const retired = useRef(false);
  const onRetired = useCallback((uid: number) => { retired.current = true; patchItem(uid, null); }, [patchItem]);

  const ownAddress = box.account.k === 'ok' ? box.account.user : null;
  const fromName = box.account.k === 'ok' ? box.account.fromName : undefined;

  let body;
  if (far) {
    body = <MailFar unread={box.inbox?.unread ?? null} senders={box.inbox ? farSenders(box.inbox.items) : []} read={box.inbox !== null} t={t} />;
  } else if (box.account.k !== 'ok') {
    body = <MailNotReady account={box.account} recheck={box.recheck} t={t} />;
  } else if (view.k === 'read') {
    body = (
      <MailReader key={view.item.uid} role={box.role} uidValidity={view.uidValidity} item={view.item} ownAddress={ownAddress}
        onBack={() => setView({ k: 'list' })} onCompose={(draft) => { retired.current = false; setView({ k: 'compose', draft, back: view }); }}
        onMoved={onMoved} onSeen={onSeen} t={t} lang={locale} />
    );
  } else if (view.k === 'compose') {
    body = (
      <ErrorBoundary fallbackLabel="MailComposer" surface="mail:MailComposer">
        <Suspense fallback={<div style={{ ...muted, padding: 12 }}><Loader2 size={11} className="mnemo-spin" /></div>}>
          <MailComposer draft={view.draft} fromName={fromName} onClose={() => setView(retired.current ? { k: 'list' } : view.back)} onRetired={onRetired} t={t} lang={locale} />
        </Suspense>
      </ErrorBoundary>
    );
  } else {
    body = <MailList box={box} search={search} setSearch={setSearch} setView={setView} t={t} locale={locale} />;
  }

  return (
    <WidgetShell
      {...props}
      icon="✉"
      title={t('mailbox.title').toUpperCase()}
      initW={400}
      initH={560}
      minW={300}
      minH={340}
      canResize
      // Rows are twelve pixels tall: from far away the window says the one number that matters.
      hasFarView
      headerActions={box.account.k === 'ok' && view.k !== 'compose' ? (
        <button type="button" data-testid="mail-new" onClick={() => { retired.current = false; setView({ k: 'compose', draft: { kind: 'new', to: '', subject: '', body: '' }, back: view }); }}
          aria-label={t('mailbox.new')} title={t('mailbox.new')} style={planIconBtn}><MailPlus size={14} /></button>
      ) : undefined}
    >
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', color: 'var(--text-primary)', overflow: 'hidden' }}>
        {body}
      </div>
    </WidgetShell>
  );
}

/** The account is not usable yet: reading it, or what is missing, with Settings › Mail and « check again ». */
function MailNotReady({ account, recheck, t }: { account: Box['account']; recheck: Box['recheck']; t: T }) {
  if (account.k === 'loading') return <span style={muted}><Loader2 size={11} className="mnemo-spin" /> {t('mailbox.readingAccount')}</span>;
  const line = account.k === 'none' ? t('mailbox.notConfigured')
    : account.k === 'no-password' ? t('mailbox.noPassword')
      : account.k === 'unreadable' ? t('mailbox.storeUnreadable') : t('mailbox.accountUnread');
  return (
    <div data-testid="mail-not-configured" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10, padding: 16 }}>
      <span style={{ fontSize: 13 }}>{line}</span>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" data-testid="mail-open-settings" onClick={() => openSettingsAt({ page: 'mail' })} style={glassBtn}>
          <Settings size={12} /> {t('mailbox.openSettings')}
        </button>
        <button type="button" data-testid="mail-recheck" onClick={recheck} style={glassBtn}>
          <RefreshCw size={12} /> {t('mailbox.recheck')}
        </button>
      </div>
    </div>
  );
}

/** The list view: folders, search and refresh above, the rows, the older page, when it was read. */
function MailList({ box, search, setSearch, setView, t, locale }: {
  box: Box; search: string; setSearch: Dispatch<SetStateAction<string>>; setView: Dispatch<SetStateAction<View>>; t: T; locale: string;
}) {
  const s = box.state;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Folders, search, refresh */}
      <MailFolderBar box={box} setSearch={setSearch} t={t} />
      <form onSubmit={(e) => { e.preventDefault(); box.setQuery(search.trim()); }} style={{ display: 'flex', gap: 6, padding: '6px 8px' }}>
        <input data-testid="mail-search" aria-label={t('mailbox.search')} placeholder={t('mailbox.searchPlaceholder')} value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} style={{ ...planField, flex: 1, fontSize: 12 }} />
        <button type="submit" aria-label={t('mailbox.search')} title={t('mailbox.search')} style={planIconBtn}><Search size={14} /></button>
        {box.query && (
          <button type="button" data-testid="mail-search-clear" onClick={() => { setSearch(''); box.setQuery(''); }} aria-label={t('mailbox.searchClear')} title={t('mailbox.searchClear')} style={planIconBtn}><X size={14} /></button>
        )}
      </form>
      {box.query && <span data-testid="mail-search-on" style={{ ...muted, padding: '0 10px 4px' }}>{t('mailbox.searchOn', { query: box.query })}</span>}
      {s.k === 'ready' && s.page.uidValidity === '' && (
        <span role="status" data-testid="mail-no-uidvalidity" style={{ fontSize: 11, color: 'var(--text-secondary)', padding: '0 10px 4px' }}>{t('mailbox.noUidValidity')}</span>
      )}

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <MailRows box={box} setView={setView} t={t} locale={locale} />
      </div>
      {box.refreshedAt !== null && (
        <span data-testid="mail-refreshed" style={{ ...muted, padding: '4px 10px', borderTop: '1px solid var(--border-subtle)' }}>
          {t('mailbox.refreshedAt', { time: new Date(box.refreshedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })}
        </span>
      )}
    </div>
  );
}

/** The folder tabs (the trash is never listed) and the refresh button. */
function MailFolderBar({ box, setSearch, t }: { box: Box; setSearch: Dispatch<SetStateAction<string>>; t: T }) {
  const s = box.state;
  const listable = (box.roles ?? ['inbox']).filter((r): r is MailRole => r !== 'trash');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderBottom: '1px solid var(--border-subtle)', flexWrap: 'wrap' }}>
      <div role="tablist" style={{ display: 'flex', gap: 4, overflowX: 'auto', maxWidth: '100%' }}>
        {listable.map((r) => {
          const on = r === box.role;
          return (
            <button key={r} type="button" role="tab" aria-selected={on} data-testid={`mail-folder-${r}`} onClick={() => { setSearch(''); box.setRole(r); }}
              style={{ ...glassBtn, padding: '3px 9px', fontSize: 11, ...(on ? { background: `color-mix(in srgb, ${CHOSEN_GREEN} 22%, transparent)`, border: `1px solid ${CHOSEN_GREEN}` } : {}) }}>
              {t(`mailbox.folder.${r}`)}
            </button>
          );
        })}
      </div>
      <span style={{ flex: 1 }} />
      <button type="button" data-testid="mail-refresh" onClick={box.refresh} aria-label={t('mailbox.refresh')} title={t('mailbox.refresh')} style={planIconBtn}>
        {s.k === 'loading' ? <Loader2 size={14} className="mnemo-spin" /> : <RefreshCw size={14} />}
      </button>
    </div>
  );
}

/** The scrolled part: reading, the error, the empty folder or search, the rows, and « plus anciens ». */
function MailRows({ box, setView, t, locale }: { box: Box; setView: Dispatch<SetStateAction<View>>; t: T; locale: string }) {
  const s = box.state;
  return (
    <>
      {(s.k === 'idle' || (s.k === 'loading')) && <div style={{ ...muted, padding: 12 }}><Loader2 size={11} className="mnemo-spin" /> {t('mailbox.loading')}</div>}
      {s.k === 'error' && <div role="alert" data-testid="mail-list-error" style={{ fontSize: 12, color: 'var(--accent-danger)', padding: 12 }}>{mailErrorText(s.code, t)}</div>}
      {s.k === 'ready' && s.page.items.length === 0 && (
        <div data-testid="mail-empty" style={{ ...muted, padding: 12 }}>{box.query ? t('mailbox.noMatch') : t('mailbox.emptyFolder')}</div>
      )}
      {s.k === 'ready' && s.page.items.map((it) => (
        <MailRow key={it.uid} it={it} role={box.role} onOpen={() => setView({ k: 'read', item: it, uidValidity: s.page.uidValidity })} t={t} locale={locale} />
      ))}
      {s.k === 'ready' && s.page.hasMore && (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <button type="button" data-testid="mail-older" disabled={box.olderBusy} onClick={() => void box.older()} style={glassBtn}>
            {box.olderBusy && <Loader2 size={12} className="mnemo-spin" />} {t('mailbox.older')}
          </button>
          {box.olderError && <span role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{mailErrorText(box.olderError, t)}</span>}
        </div>
      )}
    </>
  );
}

/** One row: unread dot, who (the recipient in Sent and Drafts), the subject, the attachment clip, when. */
function MailRow({ it, role, onOpen, t, locale }: { it: MailListItem; role: MailRole; onOpen: () => void; t: T; locale: string }) {
  const person = addressLabel(rowPerson(it, role));
  const when = relativeDate(it.date, Date.now(), locale);
  return (
    <button type="button" data-testid="mail-row" onClick={onOpen}
      style={{ all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', display: 'grid', gridTemplateColumns: '10px 1fr auto', columnGap: 8, padding: '7px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
      <span aria-label={it.unread ? t('mailbox.unreadDot') : undefined} data-testid={it.unread ? 'mail-unread-dot' : undefined}
        style={{ width: 7, height: 7, borderRadius: 4, marginTop: 5, background: it.unread ? 'var(--accent)' : 'transparent' }} />
      <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <span style={{ fontSize: 12, fontWeight: it.unread ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {(role === 'sent' || role === 'drafts') && person ? t('mailbox.toPrefix', { who: person }) : person ?? t('mailbox.noSender')}
        </span>
        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.subject || t('mailbox.noSubject')}</span>
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
        {it.hasAttachment && <Paperclip size={11} aria-label={t('mailbox.hasAttachment')} />}
        {when ?? '—'}
      </span>
    </button>
  );
}
