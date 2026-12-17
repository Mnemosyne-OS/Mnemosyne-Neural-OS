// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Conversation lifecycle hook for the Chat widget.
 *
 * Owns conversation identity (id/title), the saved-conversation list,
 * debounced auto-save, and the new/load/delete/rename operations.
 * Cross-widget sync is done via the `conv:changed` window event.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { genConvId, type Message } from './chatTypes';
import { legacyScopeValue, needsListForm, scopeFromStored } from './chatScopeSelection';
import { resolvePending } from './verificationOutcomes';

/** Persisted open/closed state of the chat history sidebar. */
const HISTORY_OPEN_KEY = 'mnemo:chat_history_open';

interface ConversationManagerOptions {
  messages: Message[];
  setMessages: Dispatch<SetStateAction<Message[]>>;
  isStreaming: boolean;
  vecMode: VectorizationMode;
  setVecMode: (mode: VectorizationMode) => void;
  targetVaultId: string;
  setTargetVaultId: (id: string) => void;
  ragScopeVaultIds: string[];
  setRagScopeVaultIds: (ids: string[]) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  t: (key: string) => string;
}

interface ConversationManager {
  convId: string;
  convTitle: string;
  convList: ConversationMeta[];
  showHistory: boolean;
  setShowHistory: Dispatch<SetStateAction<boolean>>;
  newConversation: () => void;
  loadConversation: (id: string) => Promise<void>;
  deleteConversation: (id: string, forgetMemory?: boolean) => Promise<void>;
  renameConversation: (id: string, newTitle: string) => Promise<void>;
  setConversationColor: (id: string, color: string | undefined) => Promise<void>;
  togglePinned: (id: string) => Promise<void>;
  /**
   * [VAULT-GOV] Protected vaults this conversation has been grounded in, or
   * undefined while it has read none.
   */
  protectedLock: { vaults: string[]; since: string } | undefined;
  /** Records that an answer here read these protected vaults. Additive, never resets. */
  lockProtected: (vaults: string[], nowIso: string) => void;
  /** The human lifting the lock. The only thing that can. */
  clearProtectedLock: () => void;
}

/**
 * A conversation's CONTENT identity — role + text of every settled message.
 *
 * Autosave fires on any `messages` change, and loading a conversation IS such a change.
 * Saving stamps `updatedAt`, and the history list sorts on it, so merely OPENING a
 * conversation used to jump it to the top of the list. Comparing signatures makes the
 * save a no-op when nothing was actually written, which leaves the list where the user
 * left it — pinning stays the only deliberate way to promote a conversation.
 *
 * @param messages - The widget's message list
 * @returns A stable string that changes only when content does
 */
export function conversationSignature(messages: Array<{ role: string; content: string; streaming?: boolean }>): string {
  return messages
    .filter(m => m.content && !m.streaming)
    .map(m => `${m.role}\u0001${m.content}`)
    .join('\u0000');
}

/**
 * What "already on disk" means for the ACTIVE conversation: its content AND
 * its protected-vault lock, which can change without a single message doing so.
 *
 * 🚨 ONE helper for the three places that compare it. Until 2026-09-08 the
 * autosave effect and `loadConversation` glued the lock on with two control
 * characters — typed as raw bytes in the source — while the immediate save
 * (rename/recolor/pin) glued it on with nothing. Same content, two spellings:
 * after every rename the effect saw a signature that never matched, and
 * scheduled a second, redundant write of the whole file. The redundancy also
 * hid that a REFUSED immediate save was being marked as done (see
 * `saveActiveConversationNow`).
 */
export function activeSignature(
  messages: Array<{ role: string; content: string; streaming?: boolean; verification?: { status: string } }>,
  lock: { vaults: string[] } | undefined,
): string {
  // A verdict lands seconds after its answer and changes no content: without it in
  // the signature the displayed conversation kept "pending" on disk for good
  // (field 2026-09-28: checked at 03:28:03, file last written at 03:28:01).
  const verdicts = messages.map((m) => m.verification?.status ?? '').join('\u0001');
  return `${conversationSignature(messages)}\u0002${(lock?.vaults ?? []).join('\u0001')}\u0002${verdicts}`;
}

/** What the on-disk snapshot of the ACTIVE conversation is built from. */
interface SnapshotInputs {
  convId: string; convTitle: string; messages: Message[]; vecMode: VectorizationMode;
  targetVaultId: string; ragScopeVaultIds: string[]; convColor: string | undefined;
  convPinned: boolean; protectedLock: { vaults: string[]; since: string } | undefined;
  t: (key: string) => string;
}

/** One settled message as the conversation file stores it. */
function toStoredMessage(m: Message): ConversationData['messages'][number] {
  return {
    role: m.role,
    content: m.content,
    timestamp: new Date().toISOString(),
    ragScope: m.ragScope,
    // The memory the answer read. Only the alt tab's list was kept, so a
    // reopened answer showed its images and none of its texts (field 2026-10-31).
    ragSources: m.ragSources,
    altContent: m.altContent,
    altRagSources: m.altRagSources,
    activeTab: m.activeTab ?? 'current',
    focusedNode: m.focusedNode,
    spoken: m.spoken || undefined,
    command: m.command || undefined,
    aside: m.aside || undefined,
    imageResults: m.imageResults?.map(({ thumbDataUrl: _t, ...rest }) => ({ ...rest, thumbDataUrl: null })),
    imageAllPaths: m.imageAllPaths,
    // A picture the forge drew: its path, read again on reopen.
    generatedImage: m.generatedImage,
    // [DOC-129] A verdict is worth reading again, and it is what the export
    // button stands on. Omitted, it vanished on every reload.
    verification: m.verification,
  };
}

/**
 * Builds the on-disk shape of the ACTIVE conversation from LIVE state — the
 * single place both the debounced autosave and an immediate metadata-only
 * write (rename/recolor/pin of the conversation currently open) build from,
 * so neither can write a stale snapshot of a field the other owns.
 *
 * `overrides` lets a caller apply a field it just changed before the state
 * setter that owns it (setConvTitle/setConvColor/setConvPinned) has
 * necessarily re-rendered this closure yet.
 */
function buildSnapshot(s: SnapshotInputs, overrides?: {
  title?: string; color?: string; pinned?: boolean;
}): ConversationData {
  const { convId, convTitle, messages, vecMode, targetVaultId, ragScopeVaultIds, convColor, convPinned, protectedLock, t } = s;
  // Auto-title from the first user message while the conversation has none.
  // 🪤 `convTitle` is the empty STRING before a title exists, never undefined —
  // chaining it with `??` (2026-09-04) meant the fallback was unreachable and
  // every new conversation was saved as "untitled" for as long as it lived.
  const autoTitle = messages.find(m => m.role === 'user')?.content.slice(0, 60) ?? '';
  const title = overrides?.title ?? (convTitle || autoTitle);
  return {
    id: convId,
    title: title || t('chat.untitled'),
    messages: messages
      .filter(m => m.content && !m.streaming)
      .map(toStoredMessage),
    updatedAt: new Date().toISOString(),
    vectorizationMode: vecMode,
    targetVaultId: targetVaultId || undefined,
    ragScopeVaultId: legacyScopeValue(ragScopeVaultIds) || undefined,
    ragScopeVaultIds: needsListForm(ragScopeVaultIds) ? ragScopeVaultIds : undefined,
    color: overrides && 'color' in overrides ? overrides.color : convColor,
    pinned: (overrides?.pinned ?? convPinned) || undefined,
    protectedLock,
  };
}

/** What opening a conversation sets, and the guard it runs under. */
interface OpenKit {
  isStreaming: boolean;
  flushPendingSave: () => void;
  activeConvId: { current: string };
  savedSignature: { current: string };
  setConvId: (id: string) => void;
  setConvTitle: (title: string) => void;
  setConvColor: (color: string | undefined) => void;
  setConvPinned: (pinned: boolean) => void;
  setProtectedLock: (lock: { vaults: string[]; since: string } | undefined) => void;
  setVecMode: (mode: VectorizationMode) => void;
  setTargetVaultId: (id: string) => void;
  setRagScopeVaultIds: (ids: string[]) => void;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}

/** One stored message as the widget shows it again. */
function toLiveMessage(m: ConversationData['messages'][number]): Message {
  return {
    role: m.role,
    content: m.content,
    ragScope: m.ragScope,
    ragSources: m.ragSources,
    altContent: m.altContent,
    altRagSources: m.altRagSources,
    activeTab: m.activeTab ?? 'current',
    focusedNode: m.focusedNode,
    spoken: m.spoken || undefined,
    command: m.command || undefined,
    aside: m.aside || undefined,
    // [THEIA] Metadata survives reload (thumb pixels do not — name chips render).
    imageResults: m.imageResults,
    imageAllPaths: m.imageAllPaths,
    generatedImage: m.generatedImage,
    // A check that finished while this conversation was away comes back with it.
    verification: resolvePending(m.verification),
  };
}

/** Load an existing conversation */
async function openConversation(k: OpenKit, id: string): Promise<void> {
  const { isStreaming, flushPendingSave, activeConvId, savedSignature, setConvId, setConvTitle, setConvColor, setConvPinned, setProtectedLock, setVecMode, setTargetVaultId, setRagScopeVaultIds, setMessages, inputRef } = k;
  if (isStreaming) return;
  // Left pending, the old conversation's timer fired after the switch and gave
  // the opened one its title; or the opened one saved at once (a verdict
  // resolved on load), cleared that timer, and the old one's last reply never
  // reached the disk. Run BEFORE the await: the same id clicked again, main
  // handles the save before the read, so `get` returns what was just written.
  flushPendingSave();
  const conv = await window.mnemo.conversation.get(id);
  if (!conv) return;
  activeConvId.current = conv.id;
  setConvId(conv.id);
  setConvTitle(conv.title);
  setConvColor(conv.color);
  setConvPinned(!!conv.pinned);
  setProtectedLock(conv.protectedLock);
  savedSignature.current = activeSignature(conv.messages, conv.protectedLock);
  setVecMode(conv.vectorizationMode);
  if (conv.targetVaultId) setTargetVaultId(conv.targetVaultId);
  // What the conversation was SAVED with. What is done with it is the
  // widget's call (`setScopeFromConversation`): which vaults answer is the
  // attention's to say now, and opening a conversation is not a human edit of
  // it — only memory OFF, which no attention can express, is restored as-is.
  setRagScopeVaultIds(scopeFromStored(conv.ragScopeVaultIds, conv.ragScopeVaultId));
  setMessages(conv.messages.map(toLiveMessage));
  // Keep the history panel open — selecting a conversation should not hide
  // the list (its open-state is user-controlled and persisted).
  requestAnimationFrame(() => inputRef.current?.focus());
}

/** The lock after an answer read `vaults`: additive, its date never restamped. */
function mergeLock(
  prev: { vaults: string[]; since: string } | undefined, vaults: string[], nowIso: string,
): { vaults: string[]; since: string } {
  const merged = [...new Set([...(prev?.vaults ?? []), ...vaults])];
  if (prev && merged.length === prev.vaults.length) return prev; // nothing new
  return { vaults: merged, since: prev?.since ?? nowIso };
}

/**
 * Manages conversation persistence and history for a chat widget instance.
 *
 * @param options - Wiring to the widget's message/vectorization state
 * @returns Conversation state and CRUD actions
 */
export function useConversationManager(options: ConversationManagerOptions): ConversationManager {
  const { messages, setMessages, isStreaming, vecMode, setVecMode, targetVaultId, setTargetVaultId, ragScopeVaultIds, setRagScopeVaultIds, inputRef, t } = options;

  const [convId, setConvId] = useState<string>(genConvId);
  const [convTitle, setConvTitle] = useState('');
  const [convList, setConvList] = useState<ConversationMeta[]>([]);
  // History panel open-state is persisted, so it survives selecting a
  // conversation, starting a new one, and reopening the chat widget.
  const [showHistory, setShowHistory] = useState<boolean>(() => {
    try { return localStorage.getItem(HISTORY_OPEN_KEY) === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem(HISTORY_OPEN_KEY, showHistory ? '1' : '0'); } catch { /* localStorage unavailable */ }
  }, [showHistory]);
  // Color/pinned of the ACTIVE conversation — preserved across debounced autosaves
  // (autosave rewrites the whole conversation file, so these must be carried along).
  const [convColor, setConvColor] = useState<string | undefined>(undefined);
  const [convPinned, setConvPinned] = useState<boolean>(false);
  // [VAULT-GOV] See ConversationData.protectedLock. Held here rather than on a
  // message because it is a property of the CONVERSATION: the rolling history is
  // what carries protected memory into a later turn, whichever message produced it.
  const [protectedLock, setProtectedLock] = useState<{ vaults: string[]; since: string } | undefined>(undefined);
  /** Signature of what is already on disk for the ACTIVE conversation — an autosave
   *  whose signature matches is skipped, so opening a conversation never rewrites it. */
  const savedSignature = useRef<string>('');
  /**
   * The id on screen, written in the SAME call that switches conversations, never
   * at render: a save's `.then` is a microtask and the re-render comes later, so a
   * ref copied at render would still name the old conversation when it runs.
   */
  const activeConvId = useRef(convId);
  /**
   * Bumped when an immediate save (rename/recolor/pin) FAILS, so the autosave
   * effect below runs again and puts the change back on the disk's queue. A
   * failed write that nobody re-arms is a change the screen shows and the file
   * never gets.
   */
  const [saveRetry, setSaveRetry] = useState(0);

  // Load conversation list on mount + listen for cross-widget sync
  const refreshConvList = useCallback(() => {
    window.mnemo.conversation.list().then(setConvList).catch((err: unknown) => {
      // The list keeps what it showed; the failure is said, never swallowed (rule 7).
      console.error('[conversations] list refresh failed:', err);
    });
  }, []);

  useEffect(() => {
    refreshConvList();
    // Listen for changes from other chat widgets
    const onChanged = () => refreshConvList();
    window.addEventListener('conv:changed', onChanged);
    return () => window.removeEventListener('conv:changed', onChanged);
  }, [refreshConvList]);

  /** Notify all chat widgets that conversations changed */
  const broadcastConvChange = useCallback(() => {
    window.dispatchEvent(new CustomEvent('conv:changed'));
  }, []);

  const buildActiveConversationSnapshot = useCallback((overrides?: {
    title?: string; color?: string; pinned?: boolean;
  }): ConversationData => buildSnapshot({
    convId, convTitle, messages, vecMode, targetVaultId, ragScopeVaultIds, convColor, convPinned, protectedLock, t,
  }, overrides), [convId, convTitle, messages, vecMode, targetVaultId, ragScopeVaultIds, convColor, convPinned, protectedLock, t]);

  // Auto-save current conversation after messages change (skip initial greeting)
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The function the pending timer will run. Its closure belongs to the
   * conversation that scheduled it: leaving that conversation inside the 500 ms
   * window must either run it now (a new conversation: the last reply still
   * reaches the disk, and its `setConvTitle` lands BEFORE the reset) or drop it
   * (a delete: running it would write the deleted file back). Left alone, it
   * fired against the next conversation and gave it the old title.
   */
  const pendingSave = useRef<(() => void) | null>(null);
  const dropPendingSave = () => {
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    pendingSave.current = null;
  };
  const flushPendingSave = () => {
    const pending = pendingSave.current;
    dropPendingSave();
    pending?.();
  };
  useEffect(() => {
    // Only save if there are user messages (not just the greeting)
    const hasUserMessage = messages.some(m => m.role === 'user');
    if (!hasUserMessage) return;
    // Don't save while streaming
    if (messages.some(m => m.streaming)) return;

    // Nothing changed since the load or the last save → do not touch the file. This is
    // what stops a mere click in the history from reordering the list.
    // The lock is part of what has to reach disk, and it can change WITHOUT any
    // message content changing — the signature would then match and the autosave
    // would skip, losing a governance decision in silence. Folded into the signature
    // rather than special-cased, so the same guard covers both.
    const signature = activeSignature(messages, protectedLock);
    if (signature === savedSignature.current) return;

    // Debounce save (500ms)
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    const save = () => {
      // Once started it is no longer pending: a later flush must not run it twice.
      pendingSave.current = null;
      const conv = buildActiveConversationSnapshot();
      const title = conv.title;
      window.mnemo.conversation.save(conv).then(ok => {
        // 🚨 `false` is a write that did not happen. Marking it saved would
        // make every later autosave skip this content, and the reply on screen
        // would never reach the disk. Left unmarked, the next change retries.
        if (!ok) {
          console.error('[CONV] autosave refused by main — the conversation is not on disk yet:', convId);
          return;
        }
        // `savedSignature` describes the conversation on screen. A save flushed
        // by a switch answers after it: its signature belongs to the one it left,
        // and stamped on the next one it made a later identical content look
        // already written.
        if (activeConvId.current === convId) savedSignature.current = signature;
        broadcastConvChange(); // sync all widgets
        // [LIVE-MEMORY] 'live' mode finally DOES something: once the exchange
        // is complete (not mid-stream), mirror the conversation into the
        // target vault. Cheap by construction: the main handler skips
        // unchanged content (no embed) and supersedes the previous mirror,
        // so the vault always holds exactly ONE chronicle per conversation.
        // An empty target is fine: the main process routes it to the dedicated
        // Conversations vault (created on first use).
        if (vecMode === 'live' && !isStreaming && messages.some(m => m.role === 'user')) {
          window.mnemo.conversation.vectorize(convId, targetVaultId || '').catch(err => {
            console.warn('[LIVE-MEMORY] live vectorization failed:', err);
          });
        }
      }).catch(err => {
        console.error('[CONV] autosave failed — the conversation is not on disk yet:', err);
      });
      if (!convTitle) setConvTitle(title);
    };
    pendingSave.current = save;
    autoSaveTimer.current = setTimeout(save, 500);
    // t/broadcastConvChange omitted on purpose: t is recreated every render and
    // would reset the debounce timer on each render; deps mirror the original
    // widget. isStreaming IS a dep: the live vectorization must re-fire when
    // the stream ends, even if the message list settled a render earlier.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, convId, convTitle, vecMode, targetVaultId, ragScopeVaultIds, convColor, convPinned, protectedLock, isStreaming, saveRetry]);

  /** Start a new conversation */
  const newConversation = useCallback(() => {
    if (isStreaming) return;
    flushPendingSave();
    const nextId = genConvId();
    activeConvId.current = nextId;
    setConvId(nextId);
    setConvTitle('');
    setConvColor(undefined);
    setConvPinned(false);
    // A NEW conversation starts unlocked — it has read nothing yet. This is the
    // supported way back to the cloud route, and why the lock never needs to expire.
    setProtectedLock(undefined);
    savedSignature.current = '';
    setVecMode('live'); // memorization ON by default — see ChatWidget's vecMode init
    setRagScopeVaultIds([]); // new chat → federated read scope by default
    setMessages([]); // opens empty, like the first chat (ChatWidget's messages init)
    requestAnimationFrame(() => inputRef.current?.focus());
    // Setters and refs are stable; deps mirror the original widget.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStreaming]);

  /** Load an existing conversation */
  const loadConversation = useCallback((id: string): Promise<void> => openConversation({
    isStreaming, flushPendingSave, activeConvId, savedSignature, setConvId, setConvTitle, setConvColor, setConvPinned,
    setProtectedLock, setVecMode, setTargetVaultId, setRagScopeVaultIds, setMessages, inputRef,
  }, id),
  // Setters and refs are stable; deps mirror the original widget.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [isStreaming]);

  /**
   * Records that an answer in this conversation read these protected vaults.
   *
   * Additive and idempotent: a second turn on the same vault must not restamp the
   * date, or "protected since" would drift forward and stop meaning anything.
   */
  const lockProtected = useCallback((vaults: string[], nowIso: string) => {
    if (!vaults.length) return;
    setProtectedLock(prev => mergeLock(prev, vaults, nowIso));
  }, []);

  /** The human lifting the lock — the only thing that can. */
  const clearProtectedLock = useCallback(() => {
    setProtectedLock(undefined);
    console.warn('[VAULT-GOV] conversation lock LIFTED by the user — later turns may go to the cloud');
  }, []);

  /** Delete a conversation. Confirmation is handled by the UI (themed modal in
   *  ChatSidebar) — this performs the deletion unconditionally. forgetMemory
   *  also purges the conversation's mirrored chronicle from the vaults. */
  const deleteConversation = useCallback(async (id: string, forgetMemory?: boolean) => {
    // Same guard as newConversation()/loadConversation(): deleting the ACTIVE
    // conversation while its stream is still writing would delete the file out
    // from under it, then newConversation() below swaps `messages` out for a
    // fresh greeting — the stream's in-flight setMessages(prev => prev.map(...))
    // calls index into whatever array is active at that point, so its writes
    // would land in the NEW conversation instead, corrupting it with a stray
    // reply that was never asked for there.
    if (id === convId && isStreaming) return;
    // Dropped BEFORE the await: a timer firing while the delete is in flight
    // would write the file back right behind it.
    if (id === convId) dropPendingSave();
    await window.mnemo.conversation.delete(id, forgetMemory);
    broadcastConvChange(); // sync all widgets
    // If we deleted the active one, start fresh
    if (id === convId) newConversation();
  }, [convId, isStreaming, newConversation, broadcastConvChange]);

  /**
   * Writes a metadata-only change (rename/recolor/pin) for the ACTIVE
   * conversation immediately, built from LIVE state — never from a `get()`
   * snapshot, which races the independent 500ms-debounced autosave: fetching
   * on-disk content while a stream is still settling reads a STALE copy, and
   * saving it back can either clobber a just-streamed reply that had not yet
   * reached disk, or, once the already-scheduled autosave timer later fires
   * with its own OLDER closured title/color/pinned, silently revert this very
   * change. Cancelling the pending timer and writing from the same state both
   * read from removes the race entirely for the conversation currently open.
   */
  const saveActiveConversationNow = useCallback(async (overrides: {
    title?: string; color?: string; pinned?: boolean;
  }) => {
    // The pending function goes too: kept, the next new conversation would run
    // its pre-rename closure and write the old title back over this one.
    dropPendingSave();
    const conv = buildActiveConversationSnapshot(overrides);
    // Marked as saved BEFORE the IPC round-trip settles, not after: the metadata
    // change (e.g. a rename) also flips React state (setConvTitle), which
    // re-renders and re-runs the autosave effect while this call is still
    // awaiting. If savedSignature.current were only updated on success, that
    // in-between effect run would see message content unchanged from what THIS
    // save already covers, but a signature that still looks stale, and schedule
    // a redundant duplicate autosave 500ms later purely from that timing gap.
    savedSignature.current = activeSignature(messages, protectedLock);
    let ok = false;
    try {
      ok = await window.mnemo.conversation.save(conv);
    } catch (err) {
      console.error('[CONV] immediate save threw:', err);
    }
    if (ok) {
      broadcastConvChange();
      return true;
    }
    // 🚨 The optimistic mark above now describes a write that did NOT happen,
    // and every caller (rename/recolor/pin) discards this result: left as is,
    // the reply AND the rename stayed on screen and never reached the disk,
    // with nothing scheduled to try again. Un-mark, and re-arm the autosave —
    // it rebuilds from live state, so it carries the change that failed here.
    console.error('[CONV] immediate save refused by main — re-arming the autosave:', convId);
    savedSignature.current = '';
    setSaveRetry(n => n + 1);
    return false;
  }, [buildActiveConversationSnapshot, messages, protectedLock, broadcastConvChange, convId]);

  /** Rename a conversation */
  const renameConversation = useCallback(async (id: string, newTitle: string) => {
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle) return;

    if (id === convId) {
      setConvTitle(trimmedTitle);
      await saveActiveConversationNow({ title: trimmedTitle });
      return;
    }

    const conv = await window.mnemo.conversation.get(id);
    if (conv) {
      conv.title = trimmedTitle;
      await window.mnemo.conversation.save(conv);
      broadcastConvChange(); // sync all widgets
    }
  }, [convId, broadcastConvChange, saveActiveConversationNow]);

  /** Set (or clear, with undefined) the accent color of a conversation */
  const setConversationColor = useCallback(async (id: string, color: string | undefined) => {
    if (id === convId) {
      setConvColor(color);
      await saveActiveConversationNow({ color });
      return;
    }

    const conv = await window.mnemo.conversation.get(id);
    if (conv) {
      conv.color = color;
      await window.mnemo.conversation.save(conv);
      broadcastConvChange(); // sync all widgets
    }
  }, [convId, broadcastConvChange, saveActiveConversationNow]);

  /** Toggle the pinned flag of a conversation */
  const togglePinned = useCallback(async (id: string) => {
    if (id === convId) {
      const next = !convPinned;
      setConvPinned(next);
      await saveActiveConversationNow({ pinned: next });
      return;
    }

    const conv = await window.mnemo.conversation.get(id);
    if (!conv) return;
    conv.pinned = !conv.pinned;
    await window.mnemo.conversation.save(conv);
    broadcastConvChange(); // sync all widgets
  }, [convId, convPinned, broadcastConvChange, saveActiveConversationNow]);

  return {
    convId,
    convTitle,
    convList,
    showHistory,
    setShowHistory,
    newConversation,
    loadConversation,
    deleteConversation,
    renameConversation,
    setConversationColor,
    togglePinned,
    protectedLock,
    lockProtected,
    clearProtectedLock,
  };
}
