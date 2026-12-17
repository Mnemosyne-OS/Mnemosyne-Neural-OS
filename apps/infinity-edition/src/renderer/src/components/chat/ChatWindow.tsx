// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatWindow — a messaging window, whatever carries the messages
 * (doc 101 §18.4).
 *
 * Built for the founder's Messages first, and shaped for what comes after:
 * conversations between two Mnemosyne (doc 107), an agent that writes to the
 * person. The window draws; the SOURCE decides. It hands over conversations
 * (chatTypes.ts), the actions each one allows, what to put under a
 * conversation (a reply box, or nothing), and what the new-conversation pane
 * holds. Nothing in here sends, reads a gate, or knows who the founder is.
 *
 * Layout follows the WINDOW, not the screen (container query in chat.css):
 * wide, the list and the open conversation sit side by side; narrow, they take
 * turns and a back arrow appears. `data-pane` says which one is in front.
 *
 * @module components/chat/ChatWindow
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Loader2, PenLine, Search, ShieldAlert } from 'lucide-react';
import type { ChatAction, ChatConversation, ChatMessage } from './chatTypes';
import { byDay, filterConversations, sortConversations } from './chatModel';
import './chat.css';

/** Every word the window prints, from the source: the module carries no text of its own. */
export interface ChatWindowLabels {
  newConversation: string;
  back: string;
  pick: string;
  search: string;
  noMatch: string;
  unread: (n: number) => string;
}

/** What a source hands the window: conversations, what each allows, and the panes it fills. */
export interface ChatWindowProps {
  conversations: readonly ChatConversation[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** The new-conversation pane is in front. */
  composing: boolean;
  /** Absent = this source cannot start a conversation: no button. */
  onCompose?: () => void;
  onCloseCompose: () => void;
  composeTitle?: string;
  composePane?: ReactNode;
  /** A bar above everything: a status line and the source's switches. */
  topBar?: ReactNode;
  /** The controls of one conversation (delete, mute…). */
  conversationActions?: (c: ChatConversation) => ChatAction[];
  /** A line above the messages of one conversation (an error from its controls). */
  conversationNotice?: (c: ChatConversation) => ReactNode;
  /** What sits under an open conversation (a reply box). Ignored when it is read-only. */
  replyPane?: (c: ChatConversation) => ReactNode;
  labels: ChatWindowLabels;
  /** BCP-47 tag for dates and times. */
  locale: string;
  /** The search box shows from this many conversations. */
  searchFrom?: number;
  testId?: string;
}

/**
 * The window. It never fetches, sends or names who is on the other side: the
 * source does, through the props, so another kind of conversation plugs in
 * without touching this file.
 */
export default function ChatWindow({
  conversations, selectedId, onSelect, composing, onCompose, onCloseCompose, composeTitle, composePane,
  topBar, conversationActions, conversationNotice, replyPane, labels, locale, searchFrom = 5, testId,
}: ChatWindowProps): JSX.Element {
  const [query, setQuery] = useState('');
  const sorted = useMemo(() => sortConversations(conversations), [conversations]);
  const shown = useMemo(() => filterConversations(sorted, query), [sorted, query]);
  const current = composing ? null : sorted.find((c) => c.id === selectedId) ?? null;
  const pane = composing ? 'compose' : current ? 'conversation' : 'list';

  const fmt = useMemo(() => ({
    time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }),
    day: new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }),
    short: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }),
  }), [locale]);
  const listTime = (iso: string): string => {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms);
    return d.toDateString() === new Date().toDateString() ? fmt.time.format(d) : fmt.short.format(d);
  };

  return (
    <div className="chat-root" data-pane={pane} data-testid={testId}>
      {topBar && <div className="chat-topbar">{topBar}</div>}
      <div className="chat-body">
        <nav className="chat-list" aria-label={labels.pick}>
          {onCompose && (
            <button type="button" className={`chat-new${composing ? ' chosen' : ''}`} onClick={onCompose}>
              <PenLine size={13} aria-hidden />
              {labels.newConversation}
            </button>
          )}
          {conversations.length >= searchFrom && (
            <label className="chat-search">
              <Search size={13} aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={labels.search}
                aria-label={labels.search}
              />
            </label>
          )}
          <div role="list" className="chat-items">
            {shown.map((c) => {
              const active = c.id === current?.id;
              return (
                <button
                  key={c.id}
                  role="listitem"
                  type="button"
                  className={`chat-item${active ? ' chosen' : ''}${c.unread > 0 ? ' is-unread' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(c.id)}
                >
                  <span className="chat-item-meta">
                    {c.icon}
                    {c.tag && <span className="chat-tag">{c.tag}</span>}
                    <span className="chat-grow" />
                    <span className="chat-when">{listTime(c.at)}</span>
                    {c.unread > 0 && <span className="chat-dot" aria-label={labels.unread(c.unread)} />}
                  </span>
                  <span className={`chat-item-title${c.titleWarn ? ' is-warn' : ''}`}>
                    {c.titleWarn && <ShieldAlert size={11} aria-hidden />}
                    {c.title}
                  </span>
                  {c.subtitle && <span className="chat-item-sub">{c.subtitle}</span>}
                </button>
              );
            })}
            {shown.length === 0 && query.trim() !== '' && <span className="chat-empty">{labels.noMatch}</span>}
          </div>
        </nav>

        <section className="chat-pane">
          {composing ? (
            <div className="chat-compose">
              <div className="chat-pane-head">
                <button type="button" className="chat-back icon-btn" onClick={onCloseCompose} aria-label={labels.back} title={labels.back}>
                  <ArrowLeft size={13} aria-hidden />
                </button>
                {composeTitle && <h3 className="chat-pane-title">{composeTitle}</h3>}
              </div>
              {composePane}
            </div>
          ) : current ? (
            <Conversation
              conversation={current}
              actions={conversationActions?.(current) ?? []}
              notice={conversationNotice?.(current)}
              reply={current.readOnly ? null : replyPane?.(current) ?? null}
              onBack={() => onSelect(null)}
              backLabel={labels.back}
              fmtTime={(d) => fmt.time.format(d)}
              fmtDay={(d) => fmt.day.format(d)}
            />
          ) : (
            <div className="chat-pick">{labels.pick}</div>
          )}
        </section>
      </div>
    </div>
  );
}

function Conversation({
  conversation, actions, notice, reply, onBack, backLabel, fmtTime, fmtDay,
}: {
  conversation: ChatConversation;
  actions: ChatAction[];
  notice: ReactNode;
  reply: ReactNode;
  onBack: () => void;
  backLabel: string;
  fmtTime: (d: Date) => string;
  fmtDay: (d: Date) => string;
}): JSX.Element {
  const endRef = useRef<HTMLDivElement | null>(null);
  // The newest message in view, on open and when one arrives.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [conversation.id, conversation.messages.length]);

  const days = byDay(conversation.messages);
  return (
    <div className="chat-conversation">
      <div className="chat-pane-head">
        <button type="button" className="chat-back icon-btn" onClick={onBack} aria-label={backLabel} title={backLabel}>
          <ArrowLeft size={13} aria-hidden />
        </button>
        <h3 className={`chat-pane-title${conversation.titleWarn ? ' is-warn' : ''}`}>
          {conversation.titleWarn && <ShieldAlert size={13} aria-hidden />}
          {conversation.title}
        </h3>
        {actions.map((a) => <ActionButton key={a.key} action={a} />)}
      </div>
      {notice && <div className="chat-notice">{notice}</div>}
      <div className="chat-messages">
        {days.map(({ day, messages }) => (
          <div key={day || 'undated'} className="chat-day">
            {day && <div className="chat-day-sep"><span>{fmtDay(new Date(`${day}T12:00:00`))}</span></div>}
            {messages.map((m) => <Bubble key={m.key} message={m} fmtTime={fmtTime} />)}
          </div>
        ))}
        {conversation.messages.length === 0 && conversation.emptyLabel && (
          <span className="chat-empty">{conversation.emptyLabel}</span>
        )}
        <div ref={endRef} />
      </div>
      {reply}
    </div>
  );
}

function Bubble({ message, fmtTime }: { message: ChatMessage; fmtTime: (d: Date) => string }): JSX.Element {
  const ms = Date.parse(message.at);
  const time = Number.isFinite(ms) ? fmtTime(new Date(ms)) : '';
  return (
    <article className={`chat-msg chat-msg--${message.side}${message.warn ? ' is-warn' : ''}`}>
      <span className="chat-msg-meta">
        {message.warn && <ShieldAlert size={11} aria-hidden />}
        <span>{message.author}{time ? ` · ${time}` : ''}</span>
        {message.actions?.map((a) => <ActionButton key={a.key} action={a} small />)}
      </span>
      <div className="chat-bubble">{message.body ?? message.text}</div>
    </article>
  );
}

function ActionButton({ action, small }: { action: ChatAction; small?: boolean }): JSX.Element {
  const cls = [
    'chat-action',
    small ? 'is-small' : '',
    action.danger ? 'is-danger' : '',
    action.pressed ? 'chosen' : '',
  ].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      className={cls}
      onClick={action.onClick}
      disabled={action.disabled || action.busy}
      aria-busy={action.busy || undefined}
      aria-pressed={action.pressed}
      aria-label={action.showLabel ? undefined : action.label}
      title={action.hint ?? action.label}
    >
      {action.busy ? <Loader2 size={12} className="chat-spin" aria-hidden /> : action.icon}
      {action.showLabel && action.label}
    </button>
  );
}
