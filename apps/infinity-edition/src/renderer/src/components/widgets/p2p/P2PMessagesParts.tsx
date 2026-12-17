// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The parts of P2PMessages: the notices, the list of conversations, the
 * archive panel and the composer. Each draws what the screen hands it; the
 * screen owns the mail, every state and every gesture.
 */
import type { Dispatch, KeyboardEvent, MutableRefObject, SetStateAction } from 'react';
import { Send, Reply, Archive, X } from 'lucide-react';
import type { useI18n } from '../../../i18n/useI18n';
import { panelBtn, panelField } from '../../settings/panelStyles';
import { chatTime } from './p2pChatModel';
import { NEW_VAULT, type ArchiveDestination, type ArchiveNote, type Thread } from './p2pMessagesView';

type T = ReturnType<typeof useI18n>['t'];
type Lang = ReturnType<typeof useI18n>['lang'];

/** What went wrong reading the mail, and what the read of the messages file had to say. */
export function P2PNotices({ actionError, error, status, t }: {
  actionError: string | null;
  error: string | null;
  status: P2PStatus | null;
  t: T;
}) {
  return (
    <div className="p2p-chat__notices">
      {error && <p className="p2p-chat__warn">{t('p2p.mail.unavailable')} <span className="p2p-chat__mono">{error}</span></p>}
      {actionError && <p className="p2p-chat__warn" data-testid="p2p-chat-action-error">{t('p2p.chat.actionFailed')} <span className="p2p-chat__mono">{actionError}</span></p>}
      {/* What the read of the messages file had to say — a quarantined or
          trimmed file is SAID here, not only counted in main. */}
      {status?.messagesQuarantined && <p className="p2p-chat__warn" data-testid="p2p-mail-quarantined">{t('p2p.mail.quarantined', { path: status.messagesQuarantined })}</p>}
      {status && status.messagesDropped > 0 && <p className="p2p-chat__warn">{t('p2p.mail.dropped', { n: status.messagesDropped })}</p>}
      {status && status.messagesTrimmed > 0 && <p className="p2p-chat__fine" data-testid="p2p-mail-trimmed">{t('p2p.mail.trimmed', { n: status.messagesTrimmed })}</p>}
    </div>
  );
}

/** The conversations, newest first. */
export function P2PThreadList({ lang, now, openThread, selected, t, threads }: {
  lang: Lang;
  now: Date;
  openThread: (peerId: string) => void;
  selected: string | null;
  t: T;
  threads: Thread[];
}) {
  return (
    <nav className="p2p-chat__list" aria-label={t('p2p.chat.threads')} data-testid="p2p-chat-threads">
      {threads.map((th) => (
        <button
          key={th.peerId} type="button" className="p2p-chat__thread-btn"
          aria-current={th.peerId === selected ? 'true' : undefined}
          data-unread={th.unread > 0 ? 'true' : 'false'}
          onClick={() => openThread(th.peerId)}
        >
          <span className="p2p-chat__thread-name">{th.trusted ? th.name : t('p2p.mail.archiveFormerContact', { name: th.name })}</span>
          <span className="p2p-chat__thread-time">{th.last ? chatTime(th.last.at, lang, now) : ''}</span>
          <span className="p2p-chat__thread-last">
            {th.last ? (th.last.mine ? t('p2p.chat.you', { text: th.last.text }) : th.last.text) : t('p2p.chat.empty')}
          </span>
          {th.unread > 0
            ? <span className="p2p-chat__count" title={t('p2p.mail.unreadBadge', { n: th.unread })}>{th.unread}</span>
            : <span />}
        </button>
      ))}
    </nav>
  );
}

/** Archiving the conversation into a vault: the pick, the gesture and what came of it. */
export function P2PArchivePanel({ archive, archiveNote, archiveVault, archiving, destinations, destinationsError, setArchiveNote, setArchiveVault, t }: {
  archive: () => Promise<void>;
  archiveNote: ArchiveNote | null;
  archiveVault: string;
  archiving: boolean;
  destinations: ArchiveDestination[] | null;
  destinationsError: string | null;
  setArchiveNote: Dispatch<SetStateAction<ArchiveNote | null>>;
  setArchiveVault: Dispatch<SetStateAction<string>>;
  t: T;
}) {
  return (
    <div className="p2p-chat__archive" data-testid="p2p-mail-archive">
      <div className="p2p-chat__archive-row">
        <select aria-label={t('p2p.mail.archiveVault')} value={archiveVault} onChange={(e) => { setArchiveVault(e.target.value); setArchiveNote(null); }} style={panelField}>
          <option value="">{t('p2p.mail.archivePick')}</option>
          {(destinations ?? []).map((d) => <option key={d.workspaceId} value={d.workspaceId}>{d.name}</option>)}
          <option value={NEW_VAULT}>{t('p2p.mail.archiveNewVault')}</option>
        </select>
        <button type="button" style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4 }} disabled={archiving || !archiveVault} onClick={() => { void archive(); }}>
          <Archive size={12} /> {archiving ? t('p2p.mail.archiving') : t('p2p.mail.archiveBtn')}
        </button>
      </div>
      {destinationsError && <p className="p2p-chat__warn">{t('p2p.mail.archiveDestinationsFailed')} <span className="p2p-chat__mono">{destinationsError}</span></p>}
      {destinations && destinations.length === 0 && !destinationsError && <p className="p2p-chat__fine">{t('p2p.mail.archiveNoVaults')}</p>}
      {archiveNote && (
        <p data-testid="p2p-mail-archive-note" className={archiveNote.kind === 'refused' ? 'p2p-chat__warn' : 'p2p-chat__fine'}>
          {archiveNote.kind === 'ok' && t('p2p.mail.archived', { n: archiveNote.n, vault: archiveNote.vault, file: archiveNote.file })}
          {archiveNote.kind === 'cancelled' && t('p2p.mail.archiveCancelled')}
          {archiveNote.kind === 'refused' && (
            <>{t(archiveNote.raw === 'NO_MESSAGES' ? 'p2p.mail.archiveNoMessages' : 'p2p.mail.archiveFailed')}{archiveNote.raw !== 'NO_MESSAGES' && <> <span className="p2p-chat__mono">{archiveNote.raw}</span></>}</>
          )}
        </p>
      )}
    </div>
  );
}

/** The line being written: what it answers, why the last send was refused, and the input. */
export function P2PComposer({ draft, inputRef, onKeyDown, replyTo, send, sendNote, setDraft, setReplyTo, t, thread }: {
  draft: string;
  inputRef: MutableRefObject<HTMLTextAreaElement | null>;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  replyTo: { subject: string; excerpt: string } | null;
  send: () => Promise<void>;
  sendNote: { key: string; raw: string | null } | null;
  setDraft: Dispatch<SetStateAction<string>>;
  setReplyTo: Dispatch<SetStateAction<{ subject: string; excerpt: string } | null>>;
  t: T;
  thread: Thread;
}) {
  return (
    <div className="p2p-chat__composer" data-testid="p2p-mail-compose">
      {replyTo && (
        <div className="p2p-chat__reply" data-testid="p2p-chat-reply">
          <Reply size={12} />
          <span>{t('p2p.chat.replyingTo', { text: replyTo.excerpt })}</span>
          <button type="button" className="p2p-chat__icon-btn" aria-label={t('p2p.chat.cancelReply')} title={t('p2p.chat.cancelReply')} onClick={() => setReplyTo(null)}>
            <X size={12} />
          </button>
        </div>
      )}
      {sendNote && (
        <p className="p2p-chat__warn" data-testid="p2p-mail-send-note">
          {t(sendNote.key)}
          {sendNote.raw && <> <span className="p2p-chat__mono">{sendNote.raw}</span></>}
        </p>
      )}
      {thread.trusted && (
        <div className="p2p-chat__compose-row">
          <textarea
            ref={inputRef} className="p2p-chat__input" rows={1} maxLength={16_000}
            aria-label={t('p2p.mail.body')} placeholder={t('p2p.chat.placeholder', { name: thread.name })}
            value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
          />
          <button
            type="button" className="p2p-chat__icon-btn p2p-chat__send" aria-label={t('p2p.mail.send')} title={t('p2p.mail.send')}
            disabled={!draft.trim()} onClick={() => { void send(); }}
          >
            <Send size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
