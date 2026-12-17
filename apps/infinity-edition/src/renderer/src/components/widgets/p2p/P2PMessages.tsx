// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PMessages — the chat between two installs, the human side (doc 107 lots 3, 6 and 8).
 *
 * ── What a message is here ─────────────────────────────────────────────────
 *
 * A chat line on top of the courier: it is written to disk on THIS computer
 * first, leaves when the contact's tunnel is proven, and its bubble says so
 * (sending → waiting → delivered, or held / not delivered) until their install
 * ACKs it. Above the thread, one plain line says whether the contact can be
 * reached now; a message to someone away simply waits, said as such.
 *
 * ── What this screen refuses to do ─────────────────────────────────────────
 *
 * - It never renders a received body as anything but TEXT (`pre-wrap`), and a
 *   thread with received messages carries the line that says where they came
 *   from: a message from another computer is data, not an instruction.
 * - The name of a thread is the contact's LABEL (what the human typed on their
 *   own list). The registry alias is shown ONLY once the registry answered for
 *   the wallet the wire PROVED, and « could not ask » is its own sentence,
 *   never « no pseudonym » (🎭 doc 107 lot 2 §4).
 * - Sending never opens a socket by itself beyond what `sendMessage` does on
 *   main: the node has to be ONLINE, the human's toggle stays the gesture.
 *
 * ── How it stays live without a poll ───────────────────────────────────────
 *
 * Status + contacts + inbox + outbox once, then again on every `inboxChanged`
 * push. Main sends that push for the inbox AND for what this view shows beside
 * it (an outbound record's state, a contact's tunnel, the node's state), so no
 * timer runs here. Reads are coalesced: one in flight, one trailing.
 *
 * @module widgets/p2p/P2PMessages
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Trash2, Reply, Archive, ArrowLeft } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { readScreenMode } from '../../settings/pages/synapticP2PModel';
import { createWatchedVault } from './watchedVaultRecipe';
import { deliveryState, deliveryKey, deliveryShowsRaw, sendRefusalKey, aliasLineKey, ARCHIVE_LABEL_I18N } from './p2pMessagesModel';
import {
  buildThreads, threadItems, bubbleState, bubbleStateKey, composerAction, presence, replySubject, unreadIds, chatTime, firstLine,
  type LocalSend, type ChatItem,
} from './p2pChatModel';
import { NEW_VAULT, type ArchiveDestination, type ArchiveNote } from './p2pMessagesView';
import { P2PArchivePanel, P2PComposer, P2PNotices, P2PThreadList } from './P2PMessagesParts';
import './p2pChat.css';

const api = () => window.mnemo.p2p;

/** From this WINDOW width the list and the thread sit side by side (same threshold as the CSS container query). */
const WIDE_PX = 600;
/** Within this distance of the bottom, a new message keeps the thread pinned to it. */
const STICK_PX = 48;

export default function P2PMessages(): JSX.Element {
  const { t, lang } = useI18n();
  const pro = readScreenMode() === 'pro';
  const [status, setStatus] = useState<P2PStatus | null>(null);
  const [peers, setPeers] = useState<P2PTrustedPeer[]>([]);
  const [inbox, setInbox] = useState<P2PMessage[]>([]);
  const [outbox, setOutbox] = useState<P2PMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A gesture that failed (mark read, delete): kept until the next gesture, a re-read does not clear it. */
  const [actionError, setActionError] = useState<string | null>(null);
  // the conversation
  const [selected, setSelected] = useState<string | null>(null);
  const [locals, setLocals] = useState<LocalSend[]>([]);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<{ subject: string; excerpt: string } | null>(null);
  const [sendNote, setSendNote] = useState<{ key: string; raw: string | null } | null>(null);
  /** wallet → what the registry said. `null` = asked, not answered yet. */
  const [aliases, setAliases] = useState<Record<string, P2PAliasVerdict | null>>({});
  // archive (lot 6)
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [destinations, setDestinations] = useState<ArchiveDestination[] | null>(null);
  const [destinationsError, setDestinationsError] = useState<string | null>(null);
  const [archiveVault, setArchiveVault] = useState('');
  const [archiving, setArchiving] = useState(false);
  const [archiveNote, setArchiveNote] = useState<ArchiveNote | null>(null);

  const mounted = useRef(true);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const draftRef = useRef('');
  const stick = useRef(true);
  const autoPicked = useRef(false);
  const localSeq = useRef(0);
  /**
   * Ids a markRead was ATTEMPTED for since this thread was opened. Kept after
   * the call, failed or not: the effect re-runs on every read, and a markRead
   * that fails while the message still reads unread must not be retried in a
   * loop. Cleared when a conversation is (re)opened.
   */
  const marking = useRef(new Set<string>());
  const reading = useRef<Promise<void> | null>(null);
  const readAgain = useRef(false);

  draftRef.current = draft;

  const all = useMemo(() => [...inbox, ...outbox], [inbox, outbox]);
  const threads = useMemo(() => buildThreads(peers, all), [peers, all]);
  const thread = threads.find((th) => th.peerId === selected) ?? null;
  const items = useMemo(() => (selected ? threadItems(selected, all, locals) : []), [selected, all, locals]);
  const lastInbound = useMemo(function lastInboundImpl() {
    const ins = items.filter((it): it is Extract<ChatItem, { kind: 'record' }> => it.kind === 'record' && it.record.direction === 'in');
    return ins.length ? (ins[ins.length - 1]!.record as P2PMessage) : null;
  }, [items]);

  /** One read of the status and both lists. A list that could not be read is SAID, never left stale. */
  const readMail = useCallback(async function readMailImpl() {
    try {
      const [s, i, o] = await Promise.all([api().status(), api().inbox(), api().outbox()]);
      if (!mounted.current) return;
      const failed: string[] = [];
      if (s.success) setStatus(s.data); else failed.push(s.error);
      if (i.success) setInbox(i.data); else failed.push(i.error);
      if (o.success) setOutbox(o.data); else failed.push(o.error);
      setError(failed.length ? failed.join(' · ') : null);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  /**
   * Coalesced: a burst of pushes (a flush delivers five messages, five pushes)
   * is one read in flight plus ONE trailing read, never five.
   */
  const loadMail = useCallback(function loadMailImpl(): Promise<void> {
    if (reading.current) { readAgain.current = true; return reading.current; }
    const run = (async () => {
      do {
        readAgain.current = false;
        await readMail();
      } while (readAgain.current && mounted.current);
    })().finally(() => { reading.current = null; });
    reading.current = run;
    return run;
  }, [readMail]);

  /** The vaults an archive may go to: those with a watched folder that accepts `.md`. A failed read is SAID, never an empty list. */
  const loadDestinations = useCallback(async function loadDestinationsImpl() {
    try {
      const d = await window.mnemo.capture.destinations();
      if (!mounted.current) return;
      if (!d.success || !d.data) { setDestinationsError(d.error ?? 'unknown'); return; }
      setDestinations(d.data.vaults.filter((v) => v.extensions.includes('.md')).map((v) => ({ workspaceId: v.workspaceId, name: v.name })));
      setDestinationsError(null);
    } catch (err) {
      if (mounted.current) setDestinationsError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadPeers = useCallback(async function loadPeersImpl() {
    try {
      const p = await api().peers();
      if (!mounted.current) return;
      if (p.success) setPeers(p.data); else setError(p.error);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // Rule 10: the push subscription is released on unmount, and the mounted
  // flag keeps a late answer from touching an unmounted tree.
  useEffect(() => {
    mounted.current = true;
    void (async () => {
      await Promise.all([loadPeers(), loadMail(), loadDestinations()]);
      if (mounted.current) setLoaded(true);
    })();
    const off = api().onInboxChanged(() => { void loadMail(); });
    return () => { mounted.current = false; off(); };
  }, [loadPeers, loadMail, loadDestinations]);

  // A wide window opens on the newest conversation; a narrow one shows the list first.
  useEffect(function pickNewestWhenWide() {
    if (!loaded || autoPicked.current) return;
    autoPicked.current = true;
    if ((rootRef.current?.clientWidth ?? 0) >= WIDE_PX && threads[0]) setSelected(threads[0].peerId);
  }, [loaded, threads]);

  // An open thread is a READ thread: what is on screen is marked read (and the
  // contact never meets INBOX_FULL for messages the person has seen).
  useEffect(function markOpenThreadRead() {
    if (!selected) return;
    const ids = unreadIds(selected, inbox).filter((id) => !marking.current.has(id));
    if (ids.length === 0) return;
    for (const id of ids) marking.current.add(id);
    void (async () => {
      const done = new Set<string>();
      for (const id of ids) {
        try {
          const r = await api().markRead(id);
          if (r.success) done.add(id);
          else if (mounted.current) setActionError(r.error);
        } catch (err) {
          if (mounted.current) setActionError(err instanceof Error ? err.message : String(err));
        }
      }
      if (!mounted.current) return;
      // Shown read at once; main's push and the re-read below confirm it.
      const readAt = new Date().toISOString();
      if (done.size) setInbox((list) => list.map((m) => (done.has(m.id) && m.readAt === null ? { ...m, readAt } : m)));
      await loadMail();
    })();
  }, [selected, inbox, loadMail]);

  const resolveAlias = useCallback(async function resolveAliasImpl(wallet: string) {
    if (wallet in aliases) return;
    setAliases((prev) => ({ ...prev, [wallet]: null }));
    try {
      const r = await api().peerAlias(wallet);
      if (!mounted.current) return;
      // A refused call is the same UNKNOWN as an unreachable registry.
      setAliases((prev) => ({ ...prev, [wallet]: r.success ? r.data : { alias: null, source: 'unreachable' } }));
    } catch (err) {
      console.error('[P2PMessages] alias lookup threw:', err);
      if (mounted.current) setAliases((prev) => ({ ...prev, [wallet]: { alias: null, source: 'unreachable' } }));
    }
  }, [aliases]);

  // The name is asked for the wallet the wire PROVED on a received message, never the one typed on the list.
  useEffect(() => {
    if (lastInbound) void resolveAlias(lastInbound.walletAddress);
  }, [lastInbound, resolveAlias]);

  // Newest at the bottom: a thread opens at its end, and a new message keeps it
  // there unless the person scrolled up to read something older.
  const lastKey = items.length ? items[items.length - 1]!.key : '';
  const shownThread = useRef<string | null>(null);
  useLayoutEffect(function keepThreadAtEnd() {
    const el = scrollRef.current;
    if (!el) return;
    if (shownThread.current !== selected) { shownThread.current = selected; stick.current = true; }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [selected, lastKey, items.length]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
  };

  const openThread = (peerId: string) => {
    marking.current.clear();
    setActionError(null);
    setSelected(peerId);
    setReplyTo(null);
    setSendNote(null);
    setArchiveOpen(false);
    setArchiveNote(null);
  };

  /**
   * Enter sends. The bubble appears AT ONCE as « sending » (the dial to a
   * contact who is away can take seconds); main's answer or its push replaces
   * it with the real record. A refusal by name (held, not trusted) removes the
   * bubble and gives the words back to the composer, with the reason.
   */
  const send = async () => {
    const peerId = selected;
    const text = draft.trim();
    if (!peerId || !text || !thread?.trusted) return;
    const subject = replyTo?.subject ?? '';
    localSeq.current += 1;
    const local: LocalSend = { localId: `l${localSeq.current}`, peerId, subject, body: text, startedAt: new Date().toISOString() };
    const reply = replyTo;
    setLocals((ls) => [...ls, local]);
    setDraft('');
    setReplyTo(null);
    setSendNote(null);
    stick.current = true;
    const drop = () => setLocals((ls) => ls.filter((l) => l.localId !== local.localId));
    const refuse = (err: string) => {
      drop();
      // The words come back only into an EMPTY composer: never over what the person typed since.
      if (draftRef.current === '') { setDraft(text); setReplyTo(reply); }
      setSendNote(sendRefusalKey(err));
    };
    try {
      const r = await api().sendMessage(peerId, subject, text);
      if (!mounted.current) return;
      if (!r.success) { refuse(r.error); return; }
      const rec = r.data.message;
      setOutbox((o) => (o.some((m) => m.id === rec.id) ? o.map((m) => (m.id === rec.id ? rec : m)) : [rec, ...o]));
      drop();
      void loadMail();
    } catch (err) {
      if (mounted.current) refuse(err instanceof Error ? err.message : String(err));
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (composerAction({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode }) === 'send') {
      e.preventDefault();
      void send();
    }
  };

  /** Reply: the next line names what it answers (its subject). Nothing is sent. */
  const reply = (m: P2PMessage) => {
    setReplyTo({ subject: replySubject(m), excerpt: m.subject.trim() || firstLine(m.body) });
    setSendNote(null);
    inputRef.current?.focus();
  };

  const remove = async (m: P2PMessage) => {
    const pending = m.direction === 'out' && m.deliveredAt === null;
    if (!window.confirm(t(pending ? 'p2p.mail.deletePendingConfirm' : 'p2p.mail.deleteConfirm'))) return;
    try {
      const r = await api().deleteMessage(m.id, m.direction);
      if (!r.success) { if (mounted.current) setActionError(r.error); return; }
    } catch (err) {
      if (mounted.current) setActionError(err instanceof Error ? err.message : String(err));
      return;
    }
    setActionError(null);
    await loadMail();
  };

  /** Opening the archive recalls where this contact's conversation went last time. */
  const toggleArchive = () => {
    const next = !archiveOpen;
    setArchiveOpen(next);
    setArchiveNote(null);
    if (next && selected) {
      const remembered = peers.find((p) => p.peerId === selected)?.archiveVault;
      setArchiveVault(remembered && destinations?.some((d) => d.workspaceId === remembered) ? remembered : '');
    }
  };

  /**
   * The archive gesture. A NEW vault follows the capture picker's recipe
   * (doc 87): the human picks the FOLDER the vault will watch, the vault is
   * created under the workspace root, the watcher is set, and a set that
   * fails rolls the seconds-old vault back so a retry does not make a twin.
   * Only then is the thread written — by main, into that folder.
   */
  const archive = async () => {
    if (!selected || !thread || !archiveVault || archiving) return;
    const peerId = selected;
    setArchiving(true);
    setArchiveNote(null);
    try {
      let workspaceId = archiveVault;
      if (archiveVault === NEW_VAULT) {
        const folder = await window.mnemo.dialog.selectFolder();
        if (!folder) { setArchiveNote({ kind: 'cancelled' }); return; }
        // The recipe (create under the root, set the watcher, roll back on failure, tell the Vault Pad) is shared with lot 7.
        workspaceId = await createWatchedVault({ displayName: t('p2p.mail.archiveVaultName', { name: thread.name }), folder });
      }
      // Raw templates: main has no t(), it fills the `{{…}}` itself.
      const labels = Object.fromEntries(Object.entries(ARCHIVE_LABEL_I18N).map(([k, key]) => [k, t(key)]));
      const r = await api().archiveConversation(peerId, workspaceId, labels);
      if (!mounted.current) return;
      if (!r.success) { setArchiveNote({ kind: 'refused', raw: r.error }); return; }
      const vaultName = destinations?.find((d) => d.workspaceId === workspaceId)?.name ?? t('p2p.mail.archiveVaultName', { name: thread.name });
      setArchiveNote({ kind: 'ok', n: r.data.messages, vault: vaultName, file: r.data.fileName });
      setArchiveVault(workspaceId);
      // The contact now remembers the vault; a new vault now appears in the list.
      await Promise.all([loadPeers(), loadDestinations()]);
    } catch (err) {
      if (mounted.current) setArchiveNote({ kind: 'refused', raw: err instanceof Error ? err.message : String(err) });
    } finally {
      if (mounted.current) setArchiving(false);
    }
  };

  // ── Three states (rule 11) ────────────────────────────────────────────────
  if (!loaded) {
    return (
      <div data-testid="p2p-mail" className="p2p-chat__notices">
        <p className="p2p-chat__fine">{t('p2p.mail.loading')}</p>
        {error && <p className="p2p-chat__warn">{t('p2p.mail.unavailable')} <span className="p2p-chat__mono">{error}</span></p>}
      </div>
    );
  }

  const now = new Date();
  const where = thread ? presence(status, thread.peerId, thread.trusted) : 'unknown';
  const verdict = lastInbound ? aliases[lastInbound.walletAddress] : undefined;

  const notices = <P2PNotices actionError={actionError} error={error} status={status} t={t} />;

  if (threads.length === 0) {
    return (
      <div data-testid="p2p-mail" className="p2p-chat__notices">
        {notices}
        <p className="p2p-chat__fine">{t('p2p.mail.noContacts')}</p>
      </div>
    );
  }

  const bubble = (it: ChatItem) => {
    if (it.kind === 'local') {
      return (
        <div key={it.key} className="p2p-chat__row" data-mine="true" data-state="sending" data-testid="p2p-chat-bubble">
          <div className="p2p-chat__bubble">
            {it.local.subject && <span className="p2p-chat__subject">{it.local.subject}</span>}
            {it.local.body}
          </div>
          <div className="p2p-chat__meta" data-state="sending">
            {chatTime(it.local.startedAt, lang, now)} · {t(bubbleStateKey('sending'))}
          </div>
        </div>
      );
    }
    const m = it.record as P2PMessage;
    const state = bubbleState(m);
    const mine = state !== 'received';
    const detail = mine ? deliveryState(m) : null;
    return (
      <div key={it.key} className="p2p-chat__row" data-mine={mine ? 'true' : 'false'} data-state={state} data-testid="p2p-chat-bubble">
        {/* Text, only ever text: a received body is data from another machine. */}
        <div className="p2p-chat__bubble" data-testid={mine ? undefined : 'p2p-mail-body'}>
          {m.subject.trim() && <span className="p2p-chat__subject">{m.subject}</span>}
          {m.body}
        </div>
        <div className="p2p-chat__meta" data-state={state} title={detail ? t(deliveryKey(detail)) : undefined}>
          <span>{chatTime(m.createdAt, lang, now)}</span>
          {state !== 'received' && <span>· {t(bubbleStateKey(state))}</span>}
          <span className="p2p-chat__actions">
            {!mine && (
              <button type="button" className="p2p-chat__icon-btn" aria-label={t('p2p.mail.reply')} title={t('p2p.mail.reply')} onClick={() => reply(m)}>
                <Reply size={13} />
              </button>
            )}
            <button type="button" className="p2p-chat__icon-btn" aria-label={t('p2p.mail.delete')} title={t('p2p.mail.delete')} onClick={() => { void remove(m); }}>
              <Trash2 size={13} />
            </button>
          </span>
        </div>
        {/* Held or not delivered: the full sentence, and what was held, by name. */}
        {detail && (state === 'held' || state === 'failed') && (
          <div className="p2p-chat__meta" data-state={state} data-testid="p2p-chat-delivery">
            {t(deliveryKey(detail))}
            {deliveryShowsRaw(detail) && m.lastError && <> <span className="p2p-chat__mono">{m.lastError}</span></>}
          </div>
        )}
        {pro && mine && state === 'pending' && (
          <div className="p2p-chat__meta">{t('p2p.mail.attempts', { n: m.attempts })}{m.lastError && <> · <span className="p2p-chat__mono">{m.lastError}</span></>}</div>
        )}
        {pro && !mine && (
          <div className="p2p-chat__meta">{t('p2p.mail.senderClock', { when: chatTime(m.sentAt, lang, now) })} · <span className="p2p-chat__mono">{m.walletAddress}</span></div>
        )}
      </div>
    );
  };

  return (
    <div ref={rootRef} data-testid="p2p-mail" className="p2p-chat" data-open={thread ? 'thread' : 'list'}>
      {notices}
      <div className="p2p-chat__split">
        {/* ── The conversations ─────────────────────────────────────────── */}
        <P2PThreadList lang={lang} now={now} openThread={openThread} selected={selected} t={t} threads={threads} />

        {/* ── One conversation ──────────────────────────────────────────── */}
        <section className="p2p-chat__thread" data-testid="p2p-chat-thread">
          {!thread ? (
            <>
              <span />
              <span />
              <p className="p2p-chat__empty">{t('p2p.chat.pick')}</p>
              <span />
            </>
          ) : (
            <>
              <header className="p2p-chat__head">
                <button type="button" className="p2p-chat__icon-btn p2p-chat__back" aria-label={t('p2p.chat.back')} title={t('p2p.chat.back')} onClick={() => setSelected(null)}>
                  <ArrowLeft size={16} />
                </button>
                <div className="p2p-chat__head-text">
                  <p className="p2p-chat__head-name">{thread.name}</p>
                  {where !== 'unknown' && (
                    <p className="p2p-chat__presence" data-presence={where} data-testid="p2p-chat-presence">{t(`p2p.chat.presence.${where}`, { name: thread.name })}</p>
                  )}
                  {lastInbound && (
                    <p className="p2p-chat__fine" data-testid="p2p-mail-alias">{t(aliasLineKey(verdict ?? null), { alias: verdict?.alias ?? '' })}</p>
                  )}
                </div>
                <button
                  type="button" className="p2p-chat__icon-btn" aria-pressed={archiveOpen}
                  aria-label={t('p2p.mail.archiveTitle')} title={t('p2p.mail.archiveHint')} onClick={toggleArchive}
                >
                  <Archive size={16} />
                </button>
              </header>

              {archiveOpen ? (
                <P2PArchivePanel archive={archive} archiveNote={archiveNote} archiveVault={archiveVault} archiving={archiving} destinations={destinations} destinationsError={destinationsError} setArchiveNote={setArchiveNote} setArchiveVault={setArchiveVault} t={t} />
              ) : <span />}

              <div ref={scrollRef} className="p2p-chat__scroll" onScroll={onScroll} data-testid="p2p-chat-scroll">
                {lastInbound && <p className="p2p-chat__fine">{t('p2p.mail.untrusted')}</p>}
                {items.length === 0 ? <p className="p2p-chat__empty">{t('p2p.chat.empty')}</p> : items.map(bubble)}
              </div>

              <P2PComposer draft={draft} inputRef={inputRef} onKeyDown={onKeyDown} replyTo={replyTo} send={send} sendNote={sendNote} setDraft={setDraft} setReplyTo={setReplyTo} t={t} thread={thread} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
