// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FounderMessagesWidget — the person's conversations with the founder
 * (doc 101 §14, §18): write to the founder, read what the founder answered or
 * wrote first, read the announcements.
 *
 * A WINDOW, not a modal: the answer comes hours later, while the person does
 * something else, and a modal closes and takes the conversation with it.
 *
 * Since §18 this is an ADAPTER over the chat module (`components/chat/`): it
 * turns threads and announcements into conversations, and says what each one
 * allows. The window itself (list, bubbles, days, search, narrow layout) is the
 * module's, ready for the conversations that are not the founder's.
 *
 * ⚠️ IT ASKS THE GATE NOTHING ON ITS OWN. Main listens (feedbackThreads.ts) and
 * pushes; this reads. The refresh control and the founder-messages switch are
 * the exceptions, and both are a human pressing them.
 *
 * 🚨 "The founder" is printed only over words a founder wallet SIGNED, and a
 * founder's subject only when its own signature checks out. What fails is still
 * shown, marked: the gate is a server with a key, and a leaked key must not be
 * able to put words in the founder's mouth.
 *
 * 🎭 A failed check is not an empty inbox: the threads already read stay, and
 * the status line says it could not look.
 *
 * @module components/widgets/FounderMessagesWidget
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Bell, BellOff, Mail, Megaphone, RefreshCw, Trash2 } from 'lucide-react';
import WidgetShell from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { useFarView } from '../../hooks/useFarView';
import { useFounderThreads } from '../../hooks/useFounderThreads';
import { useBroadcasts, broadcastText, plainOf, titleOf } from '../../hooks/useBroadcasts';
import CapturedMarkdown from '../canvas/CapturedMarkdown';
import ChatWindow from '../chat/ChatWindow';
import ChatComposer from '../chat/ChatComposer';
import type { ChatAction, ChatConversation, ChatMessage } from '../chat/chatTypes';
import { ANNOUNCEMENTS_ID, OPEN_MESSAGES_EVENT, peekPendingCompose, peekPendingThread, takePendingCompose, takePendingThread, type OpenMessagesDetail } from '../../lib/founderMessages';
import type { WidgetId } from '../canvas/SpatialCanvas';
import type { WidgetRect } from '../../utils/snapUtils';
import { withDeadlineCode } from '../../lib/ipcTimeout';
import { isStuckQueued, queuedReasonLine } from '../../lib/queuedReasonLine';
import { HostnameKeyRecovery } from './wallet/HostnameKeyRecovery';
import { HairlineToggleVisual } from '../ui/HairlineToggle';

const MESSAGE_MAX = 2000;
/** A subject is one line (the gate cuts at the same length). */
const SUBJECT_MAX = 120;
/** A send or a reply waits this long before the window says it got no answer. */
const SEND_TIMEOUT_MS = 20_000;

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

type SendPhase = 'idle' | 'sending' | 'sent' | 'queued' | 'cooldown' | 'error';

/** The Messages window: the person's conversations with the founder (doc 101 §14, §18). */
export default function FounderMessagesWidget({
  id, initialX, initialY, zIndex, canvasRef, others,
  onFocus, onClose, onDragEnd, onResizeEnd, onGuide,
}: Props): JSX.Element {
  const { t, lang } = useI18n();
  const far = useFarView(id);
  const { view, error: readError } = useFounderThreads();
  // The founder's announcements to every install (doc 101 §15), a read-only
  // pinned conversation at the top of the list.
  const { view: bc } = useBroadcasts();
  // Peek while rendering (an initializer may run twice), clear once mounted.
  const [selected, setSelected] = useState<string | null>(() => peekPendingThread());
  useEffect(() => { takePendingThread(); takePendingCompose(); }, []);
  /** The new-message composer is open (also the default when there is nothing yet). */
  const [composing, setComposing] = useState(() => peekPendingCompose() !== null);
  const [draft, setDraft] = useState(() => peekPendingCompose()?.draft ?? '');
  const [subject, setSubject] = useState(() => peekPendingCompose()?.subject ?? '');
  const [phase, setPhase] = useState<SendPhase>('idle');
  const [sendError, setSendError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // What the person has typed, read by the window listener below (registered once).
  const typedRef = useRef({ subject, draft });
  typedRef.current = { subject, draft };

  // Main looks at the mailbox when this window opens, and every minute while
  // a conversation is live and it stays open (doc 101 §18.10). Read from
  // afar it is not "open": nobody reads the words.
  useEffect(() => {
    if (far) return;
    const say = (open: boolean): void => {
      withDeadlineCode(window.mnemo.feedback.messagesOpen(open), 'IPC_TIMEOUT', SEND_TIMEOUT_MS).catch((err: unknown) => {
        console.warn('[FounderMessages] could not tell main the window is', open ? 'open' : 'closed', err);
      });
    };
    say(true);
    return () => say(false);
  }, [far]);

  // The arrival card opens the window on a thread: honour it when already open.
  useEffect(() => {
    const onOpen = (e: Event): void => {
      const detail = (e as CustomEvent<OpenMessagesDetail>).detail;
      const threadId = detail?.threadId;
      takePendingThread();
      takePendingCompose();
      if (detail?.compose) {
        // A prepared message (the notes' « Become a partner »). It goes in
        // whole or not at all: when the person has typed anything (a reply in
        // a thread, a subject), the window stays as they left it, so no
        // message mixes their words with the template (verification 2026-12-04).
        const typed = typedRef.current;
        if (typed.subject.trim() || typed.draft.trim()) return;
        setSelected(null);
        setComposing(true);
        setPhase('idle'); setSendError(null);
        setSubject(detail.compose.subject);
        setDraft(detail.compose.draft);
        return;
      }
      if (threadId) { setSelected(threadId); setComposing(false); }
    };
    window.addEventListener(OPEN_MESSAGES_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MESSAGES_EVENT, onOpen);
  }, []);

  const threads = useMemo(() => view?.threads ?? [], [view]);
  const announcements = useMemo(() => bc?.items ?? [], [bc]);
  const muted = bc?.muted === true;
  // The entry stays while muted: it is where announcements are turned back on.
  const hasAnnouncementsEntry = announcements.length > 0 || muted;
  const showAnnouncements = selected === ANNOUNCEMENTS_ID && !composing && hasAnnouncementsEntry;
  const current = threads.find((x) => x.id === selected) ?? null;
  const showCompose = composing
    || (view !== null && threads.length === 0 && !showAnnouncements && !hasAnnouncementsEntry);

  // Opening the announcements reads them, never from afar (same rule as a thread).
  useEffect(function readAnnouncementsSeen() {
    if (far || !showAnnouncements) return;
    const unread = announcements.filter((b) => b.unread).map((b) => b.id);
    if (unread.length === 0) return;
    window.mnemo.feedback.broadcastsSeen(unread).catch((err: unknown) => {
      console.warn('[FounderMessages] could not mark the announcements read:', err);
    });
  }, [far, showAnnouncements, announcements]);

  // Opening a thread reads its founder entries. 🚨 From afar the window shows
  // a count, never the words: marking read there swallowed an answer the
  // moment it arrived — no card, no ring, no number (verification 2026-10-12).
  useEffect(function readThreadSeen() {
    if (far || !current || current.unread === 0 || showCompose) return;
    window.mnemo.feedback.threadSeen(current.id).catch((err: unknown) => {
      console.warn('[FounderMessages] could not mark the thread read:', err);
    });
  }, [current, far, showCompose]);

  const resetSend = (): void => { setPhase('idle'); setSendError(null); };
  const select = (next: string | null): void => {
    setSelected(next); setComposing(false); resetSend(); setDraft(''); setSubject('');
  };

  /** Delete announcements on this machine, or turn them off / on. */
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const setPrefs = useCallback(async function setPrefsImpl(input: { hide?: string[]; muted?: boolean }) {
    setPrefsError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.feedback.broadcastsPrefs(input), 'IPC_TIMEOUT', SEND_TIMEOUT_MS);
      if (!res.success) setPrefsError(t('founderMessages.failed', { error: res.error ?? 'UNKNOWN' }));
    } catch (err) {
      console.warn('[FounderMessages] announcement setting failed:', err);
      setPrefsError(t('founderMessages.failed', { error: err instanceof Error ? err.message : String(err) }));
    }
  }, [t]);

  /** The person's switch: the founder may write first, or not (doc 101 §18). */
  const [muteBusy, setMuteBusy] = useState(false);
  const [muteError, setMuteError] = useState<string | null>(null);
  const toggleFounderMuted = useCallback(async function toggleFounderMutedImpl() {
    if (!view) return;
    setMuteBusy(true); setMuteError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.feedback.founderMute(!view.founderMuted), 'IPC_TIMEOUT', SEND_TIMEOUT_MS);
      if (!res.success) setMuteError(switchErrorLine(t, res.error ?? 'UNKNOWN'));
    } catch (err) {
      console.warn('[FounderMessages] founder-messages switch failed:', err);
      setMuteError(switchErrorLine(t, err instanceof Error ? err.message : String(err)));
    } finally {
      setMuteBusy(false);
    }
  }, [view, t]);

  const sendNew = useCallback(async function sendNewImpl() {
    const text = draft.trim().slice(0, MESSAGE_MAX);
    if (!text) return;
    const topic = subject.replace(/\s+/g, ' ').trim().slice(0, SUBJECT_MAX);
    setPhase('sending'); setSendError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.feedback.submit({
        kind: 'message', message: text, replyOk: true, surface: 'founder-messages', language: lang,
        ...(topic ? { subject: topic } : {}),
      }), 'IPC_TIMEOUT', SEND_TIMEOUT_MS);
      if (!res.success) { setSendError(res.error ?? 'UNKNOWN'); setPhase('error'); return; }
      const status = res.data?.status ?? 'sent';
      if (status === 'cooldown') { setPhase('cooldown'); return; }
      setDraft(''); setSubject('');
      // A queued send carries WHY it was kept; the line below names it.
      if (status === 'queued') setSendError(res.data?.reason ?? null);
      setPhase(status === 'queued' ? 'queued' : 'sent');
      if (status === 'sent') {
        // The thread exists on the gate now: show it rather than make the
        // author wait for the next scheduled check to see their own message.
        // 🚨 Its own try: the message IS sent, and a failed re-read reported
        // as a send error invited a second, duplicate send.
        try {
          const fresh = await withDeadlineCode(window.mnemo.feedback.threadsRefresh(), 'IPC_TIMEOUT', SEND_TIMEOUT_MS);
          const newest = fresh.success ? fresh.data?.threads[0] : undefined;
          if (newest) { setSelected(newest.id); setComposing(false); }
        } catch (err) {
          console.warn('[FounderMessages] sent, but the threads could not be re-read:', err);
        }
      }
    } catch (err) {
      console.warn('[FounderMessages] send failed:', err);
      setSendError(err instanceof Error ? err.message : String(err));
      setPhase('error');
    }
  }, [draft, subject, lang]);

  /**
   * Erase this conversation, here AND on the gate (the founder's copy goes too).
   * Two presses: the first arms, the second erases; 5 s later it disarms.
   */
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  /** The erase is on its way: the gate takes a signed round trip (field: « un ptit délai »). */
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!deleteArmed) return;
    const timer = setTimeout(() => setDeleteArmed(false), 5_000);
    return () => clearTimeout(timer);
  }, [deleteArmed]);
  useEffect(() => { setDeleteArmed(false); setDeleteError(null); }, [selected]);
  const deleteCurrent = useCallback(async function deleteCurrentImpl() {
    if (!current) return;
    if (!deleteArmed) { setDeleteArmed(true); return; }
    setDeleteArmed(false);
    setDeleteError(null);
    setDeleting(true);
    try {
      const res = await withDeadlineCode(window.mnemo.feedback.threadDelete(current.id), 'IPC_TIMEOUT', SEND_TIMEOUT_MS);
      if (!res.success) { setDeleteError(t('founderMessages.failed', { error: res.error ?? 'UNKNOWN' })); return; }
      setSelected(null);
    } catch (err) {
      console.warn('[FounderMessages] erase failed:', err);
      setDeleteError(t('founderMessages.failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setDeleting(false);
    }
  }, [current, deleteArmed, t]);

  const sendReply = useCallback(async function sendReplyImpl() {
    const text = draft.trim().slice(0, MESSAGE_MAX);
    if (!text || !current) return;
    setPhase('sending'); setSendError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.feedback.threadReply({ id: current.id, text }), 'IPC_TIMEOUT', SEND_TIMEOUT_MS);
      if (!res.success) { setSendError(res.error ?? 'UNKNOWN'); setPhase('error'); return; }
      setDraft('');
      setPhase('idle');
    } catch (err) {
      console.warn('[FounderMessages] reply failed:', err);
      setSendError(err instanceof Error ? err.message : String(err));
      setPhase('error');
    }
  }, [draft, current]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await withDeadlineCode(window.mnemo.feedback.threadsRefresh(), 'IPC_TIMEOUT', SEND_TIMEOUT_MS);
    } catch (err) {
      // The status line carries the failure main recorded; this is the IPC itself.
      console.warn('[FounderMessages] refresh failed:', err);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const fmtTime = useMemo(() => new Intl.DateTimeFormat(lang, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }), [lang]);
  const when = (iso: string | null | undefined): string => {
    if (!iso) return '';
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? fmtTime.format(new Date(ms)) : '';
  };

  const status = statusLine(t, view, readError, when);

  const sendLine = sendLineOf(t, phase, sendError);
  const sendTone = sendToneOf(phase, sendError);
  // A key this computer cannot open: most often the machine was renamed (license/hostnameRecovery).
  const keyRecovery = phase === 'queued' && sendError === 'KEY_UNREADABLE' ? <HostnameKeyRecovery /> : undefined;

  // ── Threads and announcements, as conversations ───────────────────────────
  const conversations = useMemo<ChatConversation[]>(function buildConversations() {
    const out: ChatConversation[] = [];
    if (hasAnnouncementsEntry) {
      out.push(announcementsConversation({ announcements, bc, lang, muted, setPrefs, t }));
    }
    for (const th of threads) {
      out.push(threadConversation(th, t));
    }
    return out;
  }, [announcements, bc?.unread, hasAnnouncementsEntry, lang, muted, setPrefs, t, threads]);

  const conversationActions = (c: ChatConversation): ChatAction[] => {
    if (c.id === ANNOUNCEMENTS_ID) {
      return [{
        key: 'announcements',
        label: muted ? t('founderMessages.announcementsTurnOn') : t('founderMessages.announcementsOn'),
        showLabel: true,
        icon: muted ? <BellOff size={13} aria-hidden /> : <Bell size={13} aria-hidden />,
        pressed: !muted,
        onClick: () => { void setPrefs({ muted: !muted }); },
      }];
    }
    return [{
      key: 'delete',
      label: deleting ? t('founderMessages.deleting')
        : deleteArmed ? t('founderMessages.deleteThreadConfirm') : t('founderMessages.deleteThread'),
      showLabel: true,
      hint: t('founderMessages.deleteThreadHint'),
      icon: <Trash2 size={12} aria-hidden />,
      danger: deleteArmed || deleting,
      busy: deleting,
      onClick: () => { void deleteCurrent(); },
    }];
  };

  /** Typing clears the last send's line, unless a send is on its way. */
  const typeDraft = (v: string): void => { setDraft(v); if (phase !== 'sending') resetSend(); };

  const topBar = (
    <FounderTopBar
      view={view} status={status} muteError={muteError} muteBusy={muteBusy} refreshing={refreshing}
      toggleFounderMuted={toggleFounderMuted} refresh={refresh} t={t}
    />
  );

  return (
    <WidgetShell
      id={id}
      title={t('founderMessages.title')}
      icon="✉"
      initialX={initialX}
      initialY={initialY}
      initW={760}
      initH={560}
      minW={340}
      minH={360}
      zIndex={zIndex}
      canvasRef={canvasRef}
      others={others}
      onFocus={onFocus}
      onClose={onClose}
      onDragEnd={onDragEnd}
      onResizeEnd={onResizeEnd}
      onGuide={onGuide}
      hasFarView
    >
      {far ? (
        <MessagesFar
          unread={farUnread(view, bc)}
          label={t('founderMessages.farUnread')}
        />
      ) : (
        <ChatWindow
          testId="founder-messages-body"
          conversations={conversations}
          selectedId={showCompose ? null : (showAnnouncements ? ANNOUNCEMENTS_ID : current?.id ?? null)}
          onSelect={select}
          composing={showCompose}
          onCompose={() => { setComposing(true); setSelected(null); resetSend(); setDraft(''); setSubject(''); }}
          onCloseCompose={() => setComposing(false)}
          composeTitle={t('founderMessages.writeTitle')}
          composePane={(
            <ChatComposer
              mode="new"
              value={draft}
              onChange={typeDraft}
              onSubmit={() => { void sendNew(); }}
              subject={{
                value: subject,
                onChange: setSubject,
                placeholder: t('founderMessages.subjectPlaceholder'),
                maxLength: SUBJECT_MAX,
              }}
              placeholder={t('founderMessages.placeholder')}
              sendLabel={t('founderMessages.send')}
              sendingLabel={t('founderMessages.sending')}
              sending={phase === 'sending'}
              maxLength={MESSAGE_MAX}
              status={sendLine || t('founderMessages.promise')}
              statusTone={sendTone}
              extra={keyRecovery}
            />
          )}
          topBar={topBar}
          conversationActions={conversationActions}
          conversationNotice={(c) => (c.id === ANNOUNCEMENTS_ID ? prefsError : deleteError)}
          replyPane={() => (
            <ChatComposer
              mode="reply"
              value={draft}
              onChange={typeDraft}
              onSubmit={() => { void sendReply(); }}
              placeholder={t('founderMessages.replyPlaceholder')}
              sendLabel={t('founderMessages.send')}
              sendingLabel={t('founderMessages.sending')}
              sending={phase === 'sending'}
              maxLength={MESSAGE_MAX}
              status={sendLine}
              statusTone={sendTone}
              extra={keyRecovery}
            />
          )}
          labels={{
            newConversation: t('founderMessages.newMessage'),
            back: t('founderMessages.back'),
            pick: t('founderMessages.pick'),
            search: t('founderMessages.search'),
            noMatch: t('founderMessages.noMatch'),
            unread: (n) => t('founderMessages.unread', { n }),
          }}
          locale={lang}
        />
      )}
    </WidgetShell>
  );
}

type FounderView = NonNullable<ReturnType<typeof useFounderThreads>['view']>;
type BroadcastsView = ReturnType<typeof useBroadcasts>['view'];
type Broadcast = NonNullable<BroadcastsView>['items'][number];
type Tr = (k: string, v?: Record<string, string | number>) => string;

/** The pinned, read-only conversation of the founder's announcements (doc 101 §15). */
function announcementsConversation({ announcements, bc, lang, muted, setPrefs, t }: {
  announcements: Broadcast[]; bc: BroadcastsView; lang: string; muted: boolean;
  setPrefs: (input: { hide?: string[]; muted?: boolean }) => Promise<void>; t: Tr;
}): ChatConversation {
  const first = announcements[0];
  const firstMd = first ? broadcastText(first, lang).text : '';
  return {
    id: ANNOUNCEMENTS_ID,
    pinned: true,
    readOnly: true,
    icon: <Megaphone size={11} aria-hidden />,
    title: t('founderMessages.announcements'),
    subtitle: muted ? t('founderMessages.announcementsOff') : first ? (titleOf(firstMd) ?? plainOf(firstMd)) : undefined,
    at: first?.at ?? '',
    unread: bc?.unread ?? 0,
    emptyLabel: muted ? t('founderMessages.announcementsOffBody') : undefined,
    messages: announcements.map((b): ChatMessage => {
      const { text, fallback } = broadcastText(b, lang);
      return {
        key: b.id,
        side: 'them',
        author: `${t('founderMessages.fromMnemosyne')}${fallback ? ` · ${t('founderMessages.inEnglish')}` : ''}`,
        at: b.at,
        text: plainOf(text),
        // An announcement is written in Markdown and read as a page: the
        // renderer of captured pages, no remote image, links open outside.
        body: <CapturedMarkdown text={text} />,
        actions: [{
          key: 'hide',
          label: t('founderMessages.deleteAnnouncement'),
          icon: <Trash2 size={12} aria-hidden />,
          onClick: () => { void setPrefs({ hide: [b.id] }); },
        }],
      };
    }),
  };
}

/** One feedback thread as a conversation: who opened it, its signed title and tag, its entries. */
function threadConversation(th: FounderView['threads'][number], t: Tr): ChatConversation {
  // Main reads "opened by the founder" from the signed id (feedbackThreads.ts).
  const founderOpened = th.openedBy === 'founder';
  const firstSigned = th.entries[0]?.from === 'founder' && th.entries[0].verified === true;
  const last = th.entries[th.entries.length - 1];
  const origin = th.message || '★'.repeat(th.stars ?? 0);
  const messages: ChatMessage[] = founderOpened ? [] : [{
    key: 'origin', side: 'me', author: t('founderMessages.you'), at: th.createdAt, text: origin,
  }];
  th.entries.forEach((e, i) => {
    messages.push({
      key: `${e.at}-${i}`,
      side: e.from === 'author' ? 'me' : 'them',
      author: e.from === 'author' ? t('founderMessages.you')
        : e.verified ? t('founderMessages.founder') : t('founderMessages.unverified'),
      at: e.at,
      text: e.text,
      warn: e.from === 'founder' && !e.verified,
    });
  });
  return {
    id: th.id,
    // 🚨 A subject nothing backs is never a plain title. The founder's is
    // shown with a warning (the person must see something is off); one on
    // their own message that this install did not send is dropped for
    // their first words (verification 2026-11-14, defect 1).
    title: founderOpened
      ? (th.subject || t('founderMessages.kind.conversation'))
      : ((th.subjectVerified === true ? th.subject : undefined) || origin || t(`founderMessages.kind.${th.kind}`)),
    titleWarn: founderOpened && !!th.subject && th.subjectVerified !== true,
    // "From the founder" only over a first entry the founder signed (defect 2).
    tag: founderOpened
      ? (firstSigned ? t('founderMessages.kind.conversation') : t('founderMessages.unverified'))
      : t(`founderMessages.kind.${th.kind}`),
    subtitle: last
      ? (last.from === 'founder' ? t('founderMessages.lastFounder') : t('founderMessages.lastYou'))
      : t('founderMessages.noAnswerYet'),
    at: th.updatedAt,
    unread: th.unread,
    messages,
    emptyLabel: t('founderMessages.noAnswerYet'),
    searchText: th.subject ? th.message : undefined,
  };
}

/** The mailbox status line: reading, failed, or when main last looked, and whether the founder can write. */
function statusLine(t: Tr, view: FounderView | null, readError: string | null, when: (iso: string | null | undefined) => string): string {
  if (!view) return readError ? t('founderMessages.readFailed', { error: readError }) : t('founderMessages.loading');
  if (view.error) return t('founderMessages.checkFailed');
  // Switch on, but the gate has not registered this install yet (no wallet,
  // a gate from before §18, a failed first read): the UI says what IS.
  const link = !view.founderMuted && !view.canHear ? t('founderMessages.notLinked') : '';
  if (!view.listening) return link;
  const checked = view.checkedAt ? t('founderMessages.checked', { time: when(view.checkedAt) }) : t('founderMessages.neverChecked');
  return link ? `${checked} · ${link}` : checked;
}

/** The far count: threads and announcements together, or null until both were read. */
function farUnread(view: FounderView | null, bc: BroadcastsView): number | null {
  return view && bc ? view.unread + bc.unread : null;
}

/** What the composer says about the last send. */
function sendLineOf(t: Tr, phase: SendPhase, sendError: string | null): string {
  return phase === 'sent' ? t('founderMessages.sent')
    : phase === 'queued' ? queuedReasonLine(t, sendError, t('founderMessages.queued'))
      : phase === 'cooldown' ? t('founderMessages.cooldown')
        : phase === 'error' ? errorLine(t, sendError) : '';
}

/** The tone of that line: a failure in red, a send stuck in the queue in amber. */
function sendToneOf(phase: SendPhase, sendError: string | null): 'muted' | 'danger' | 'warning' {
  return phase === 'error' ? 'danger'
    : phase === 'queued' && isStuckQueued(sendError) ? 'warning' : 'muted';
}

/** The window's top bar: the mailbox status, the founder switch, « refresh ». */
function FounderTopBar({ view, status, muteError, muteBusy, refreshing, toggleFounderMuted, refresh, t }: {
  view: FounderView | null; status: string; muteError: string | null; muteBusy: boolean; refreshing: boolean;
  toggleFounderMuted: () => Promise<void>; refresh: () => Promise<void>; t: Tr;
}): JSX.Element {
  // An on/off switch with a fixed name: the knob says the state, so the label
  // never reads like a sentence about the founder (it did, 2026-11-17).
  const founderSwitch = view && (
    <button
      type="button"
      role="switch"
      className="chat-action"
      onClick={() => { void toggleFounderMuted(); }}
      disabled={muteBusy}
      aria-checked={!view.founderMuted}
      title={view.founderMuted ? t('founderMessages.founderMuteHint') : t('founderMessages.founderOnHint')}
    >
      {view.founderMuted ? <BellOff size={12} aria-hidden /> : <Bell size={12} aria-hidden />}
      {t('founderMessages.founderSwitch')}
      <HairlineToggleVisual on={!view.founderMuted} disabled={muteBusy} />
    </button>
  );

  return (
    <>
      <span className="chat-grow" style={view?.error ? { color: 'var(--accent-warning-text)' } : undefined}>
        {muteError ?? status}
      </span>
      {founderSwitch}
      {view && (view.listening || !view.founderMuted) && (
        <button
          type="button"
          className="icon-btn"
          onClick={() => { void refresh(); }}
          disabled={refreshing}
          title={t('founderMessages.refresh')}
          aria-label={t('founderMessages.refresh')}
        >
          <RefreshCw size={12} className={refreshing ? 'chat-spin' : undefined} aria-hidden />
        </button>
      )}
    </>
  );
}

/** One line from a failed send: a known code gets its sentence, an unknown one is shown raw. */
function errorLine(t: (k: string, v?: Record<string, string | number>) => string, code: string | null): string {
  if (code === 'thread_full') return t('founderMessages.threadFull');
  if (code === 'not_allowed') return t('founderMessages.notAllowed');
  return t('founderMessages.failed', { error: code ?? '' });
}

/**
 * One line from a refused founder switch. Nothing is SENT there, so never
 * "Not sent": the setting did not change. `bad_request` is a gate that does
 * not know the switch yet (what Tony saw on 2026-11-17, gate not redeployed).
 */
function switchErrorLine(t: (k: string, v?: Record<string, string | number>) => string, code: string): string {
  if (code === 'bad_request') return t('founderMessages.switchOutdated');
  if (code === 'IPC_TIMEOUT' || code.startsWith('THREAD_ERROR')) return t('founderMessages.switchOffline');
  return t('founderMessages.switchFailed', { error: code });
}

/** From afar: the unread count at the box's scale, or a dash when not read yet. */
function MessagesFar({ unread, label }: { unread: number | null; label: string }): JSX.Element {
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      <Mail size={64} style={{ color: unread ? 'var(--accent)' : 'var(--text-muted)' }} />
      <span data-testid="founder-messages-far-count" style={{ fontSize: 72, fontWeight: 700, lineHeight: 1, color: 'var(--text-primary)' }}>
        {unread === null ? '—' : unread}
      </span>
      <span style={{ fontSize: 22, color: 'var(--text-muted)' }}>{label}</span>
    </div>
  );
}
