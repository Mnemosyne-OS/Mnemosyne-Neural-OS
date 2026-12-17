// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Scrollable chat message list — renders user/Mnemosyne bubbles with
 * RAG scope badges, dual-response tabs (Global Brain / Sovereign Notes),
 * pipeline-stage indicators, and collapsible RAG sources.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { splitThinking } from './thinkingBlocks';
import { findNotesVault, WIDE_READING_PX, vaultLabelFrom, type ChatVaultEntry, type Message } from './chatTypes';
import { useTextToSpeech } from './useTextToSpeech';
import { useI18n } from '../../../i18n/useI18n';
import { summarizeVaultNames } from './vaultNotice';
import { useObsidianVaults } from './obsidianVaults';
import { MessageBubble, type BubbleContext } from './ChatMessageBubble';

interface ChatMessagesProps {
  messages: Message[];
  vaultList: ChatVaultEntry[];
  lang: string | undefined;
  isStreaming: boolean;
  scrollRef: RefObject<HTMLDivElement>;
  /** Switches a Mnemosyne bubble between its current and alternative response */
  onSwitchTab: (msgIdx: number, tab: 'current' | 'alt') => void;
  /** Persist a Mnemosyne reply as a Markdown note into a vault (write_note_to_vault). */
  onSaveToVault?: (content: string) => void;
  /** Voice mode: read replies aloud automatically when they finish streaming. */
  voiceMode?: boolean;
  /** Conversation id — scopes the auto-speak bookkeeping across conv switches. */
  convId?: string;
  /** The reader scrolled away while an answer is still arriving. */
  showJumpToLatest?: boolean;
  /** Return to the newest content and resume following it. */
  onJumpToLatest?: () => void;
  /**
   * Replay a turn that was refused for carrying protected memory, with consent.
   * Absent = the choice is simply not offered, which is the safe default.
   */
  onSendProtectedAnyway?: (msgIdx: number) => Promise<boolean> | void;
  /**
   * [VAULT-GOV] Protected vaults this conversation is grounded in. Passed to the
   * speech engine so a reply the guard kept on this machine is not then POSTed to a
   * cloud voice to be read aloud.
   */
  protectedLock?: { vaults: string[]; since: string };
  /**
   * The window is full screen: the conversation becomes a centred reading
   * column at a reading size, instead of 12px lines stretched across a monitor.
   */
  wide?: boolean;
  /**
   * Wide only: the answer the side panel describes, and how the reader picks
   * another one (a click on its bubble). The panel holds the sources then, so
   * the folded lines under each bubble are not drawn twice.
   */
  selectedIdx?: number | null;
  onSelect?: (msgIdx: number) => void;
  /**
   * The name the person gave their assistant (profile `ai.name`). Worn top-left
   * on every reply so the speaker is never confused with the vault badge on the
   * right, which names the MEMORY that answered, not who answered. Absent = no
   * name pill (tests and embeds that do not pass it render as before).
   */
  assistantName?: string;
  /** Write a reasoning model's thought out as it streams (Chat toolbox). Absent = off. */
  liveThinking?: boolean;
}

/**
 * Renders the message list of a chat widget.
 */
export function ChatMessages({ messages, vaultList, lang, isStreaming, scrollRef, onSwitchTab, onSaveToVault, voiceMode, convId, showJumpToLatest, onJumpToLatest, onSendProtectedAnyway, protectedLock, wide = false, selectedIdx = null, onSelect, assistantName, liveThinking = false }: ChatMessagesProps) {
  // [DOC-174 §18] Obsidian's vaults, once for the whole list: empty = no button.
  const obsidianVaults = useObsidianVaults();
  // [VAULT-GOV] Stable shape for the speech engine; undefined when nothing is locked.
  // Memoized: it feeds the auto-speak effect's deps, and a fresh object each render
  // would re-run that effect continuously.
  const speechGov = useMemo(
    () => (protectedLock?.vaults.length ? { protectedVaults: protectedLock.vaults } : undefined),
    [protectedLock],
  );
  const { t } = useI18n();

  /**
   * [VAULT-GOV] Slug → product name for the "not read" lines.
   *
   * The main process reports withheld/provisional vaults by manifest
   * displayName, which for an app sandbox is the lowercase folder slug the SDK
   * keys its custom-vault map on. Rendering it raw turned an explanation into
   * noise ("app-mnemosyne-plugins-mnemo-google"), and the whole point of those
   * lines is that the user can tell WHICH memory was left out. vaultList already
   * carries the resolved name — this only joins the two.
   *
   * Display only, and never lossy: a slug with no match falls back to itself
   * rather than disappearing. An absence the user cannot name is the failure
   * mode these lines exist to prevent.
   */
  const vaultLabel = useMemo(() => vaultLabelFrom(vaultList), [vaultList]);

  /**
   * The names of the vaults a line is about — TRIAGED.
   *
   * These lines used to print the whole list. Fine with four vaults, unreadable
   * with forty, and "with 1,200 of them, imagine the mess" (field report) — a notice that grows
   * with the pile stops being a notice and becomes the pile. So: a few names,
   * then a count. The rule and its edges live in `vaultNotice`.
   */
  const vaultNames = useMemo(() => (slugs: string[]): string => {
    const { shown, extra } = summarizeVaultNames(slugs.map(vaultLabel));
    const named = shown.join(' · ');
    return extra > 0 ? `${named} ${t('chat.andMoreVaults', { n: extra })}` : named;
  }, [vaultLabel, t]);

  // Hover state for response bubbles
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  // Read-aloud (TTS) — offline Web Speech; greyed out when no system voices.
  const tts = useTextToSpeech();

  // Conversation-scoped TTS key — indexes alone collide across conversation
  // switches (the message at the same position in a DIFFERENT conversation
  // would read as "currently speaking" if keyed on index only). This is the
  // key both the auto-speak effect below AND the manual 🔊 button use, so
  // `tts.activeKey`/`toggle` stay in agreement about which bubble is playing.
  const ttsKey = (i: number) => `${convId ?? ''}:${i}`;

  // Voice mode: speak a reply the moment it finishes streaming. Only messages
  // SEEN streaming in this session are spoken (loading an old conversation
  // stays silent), each at most once; keys are conversation-scoped so indexes
  // never collide across conversation switches.
  const seenStreamingRef = useRef<Set<string>>(new Set());
  const autoSpokenRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    messages.forEach((msg, i) => {
      if (msg.role !== 'mnemosyne') return;
      const key = `${convId ?? ''}:${i}`;
      if (msg.streaming) { seenStreamingRef.current.add(key); return; }
      if (!seenStreamingRef.current.has(key)) return;
      if (!voiceMode) { seenStreamingRef.current.delete(key); return; } // finished with mode off → never speak later
      if (msg.error || !msg.content || autoSpokenRef.current.has(key)) return;
      // [THINK] The ANSWER, never the scratchpad. `ReplyBody` folds `<think>` blocks
      // away on screen, but this path bypasses rendering entirely — so voice mode
      // read the model's deliberation aloud, tags included. Qwen3.5 is the catalogue
      // default and reasons by default, so this is the common case, not an oddity.
      const spoken = splitThinking(msg.content).answer;
      if (!spoken) return;
      autoSpokenRef.current.add(key);
      tts.speak(key, spoken, lang, speechGov); // same key as the 🔊 button → its stop works
    });
  }, [messages, voiceMode, convId, lang, tts, speechGov]);

  // Switching conversations must not leave the OLD conversation's audio playing
  // over the new one — nor leave `tts.activeKey` pointing at whatever index
  // happens to match in the new conversation, which showed the WRONG bubble as
  // "currently speaking" until the stale audio finished or was clicked off.
  const prevConvIdRef = useRef(convId);
  useEffect(() => {
    if (prevConvIdRef.current !== convId) { tts.stop(); prevConvIdRef.current = convId; }
  }, [convId, tts]);

  const notesVault = findNotesVault(vaultList);
  const notesVaultId = notesVault?.id;

  const hasDualTabs = (msg: Message) => {
    if (msg.role !== 'mnemosyne') return false;
    return !!notesVault && !!msg.ragScope && msg.ragScope.vaultId !== 'disabled';
  };

  const ctx: BubbleContext = {
    messages, vaultList, lang, isStreaming, notesVaultId, hasDualTabs, hoveredIdx, setHoveredIdx,
    onSwitchTab, onSaveToVault, onSendProtectedAnyway, wide, selectedIdx, onSelect, assistantName,
    liveThinking, t, tts, ttsKey, speechGov, obsidianVaults, vaultLabel, vaultNames,
  };

  return (
    // Positioned wrapper so the jump-back pill can float over the list without
    // scrolling away with it.
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
    <div
      ref={scrollRef}
      onPointerDown={e => e.stopPropagation()}
      style={{
        flex: 1, overflowY: 'auto', padding: wide ? '24px 24px 14px' : '14px',
        minHeight: 0,
        // User-controlled text size (set via the quick rail's "A" button).
        zoom: 'var(--chat-zoom, 1)',
      }}
    >
      {/* The scroll spans the whole window (its bar stays at the edge); the
          lines themselves are held to a reading width when there is room. */}
      <div style={{
        display: 'flex', flexDirection: 'column', gap: wide ? '16px' : '10px',
        width: '100%', maxWidth: wide ? WIDE_READING_PX : undefined, margin: '0 auto',
      }}>
      {messages.map((msg, i) => <MessageBubble key={i} msg={msg} i={i} ctx={ctx} />)}
      </div>
    </div>

    {/* Content is still arriving above the fold. Without this the reader has no way to
        know the answer is still growing, nor a way back down. */}
    {showJumpToLatest && (
      <button
        type="button"
        onClick={onJumpToLatest}
        style={{
          position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)',
          display: 'inline-flex', alignItems: 'center', gap: 6,
          padding: '6px 14px', borderRadius: 999, cursor: 'pointer',
          fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)',
          background: 'var(--bg-panel)', backdropFilter: 'blur(14px)',
          border: '1px solid var(--border-subtle)',
          boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
        }}
      >
        <ChevronDown size={13} />
        {t('chat.jumpToLatest') || 'Jump to latest'}
      </button>
    )}
    </div>
  );
}
