// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * One bubble of the chat message list (ChatMessages): the speaker pills, the
 * scope badge, the dual-response tabs, the text, the actions row, and the
 * notices and sources an answer carries. Split out of ChatMessages' map
 * (CONVENTIONS §4.3); every state and hook stays with the list, which hands
 * each bubble what it reads.
 *
 * @module chat/ChatMessageBubble
 */
import type { CSSProperties } from 'react';
import { Volume2, Square, Loader2, Save, Images, Scissors, Mic, Cpu } from 'lucide-react';
import { splitThinking } from './thinkingBlocks';
import RagSourcesPanel from '../RagSourcesPanel';
import { hasLawArticle } from '../../../../../shared/retrieval/lawSpine';
import WebSourcesPanel from '../WebSourcesPanel';
import { TheiaImagesPanel } from '../TheiaImagesPanel';
import { ImagesWakingLine } from './ImagesWakingLine';
import { ChatGeneratedImage } from './ChatGeneratedImage';
import { STAGE_LABELS, displayedSourcesOf, showsCreditDoors, type ChatVaultEntry, type Message } from './chatTypes';
import { GlyphFolder, GlyphGlobe, GlyphLock, GlyphNote, GlyphOff, GlyphSpark } from './ChatGlyphs';
import { ReplyBody } from './ChatReplyBody';
import type { useTextToSpeech } from './useTextToSpeech';
import { VerificationPanel } from './VerificationPanel';
import ClioMomentChips from './ClioMomentChips';
import SplatObjectChips from './SplatObjectChips';
import { ObsidianExportButton } from './ObsidianExportButton';
import { ChatCreditDoors } from './ChatCreditDoors';
import type { useObsidianVaults } from './obsidianVaults';

/** [ORG-SERVER] Reasons a server space was not read that have their own line (doc 271 §5). */
const ORG_NOT_READ_REASONS = new Set(['route', 'unreachable', 'refused', 'forbidden', 'throttled', 'not-connected', 'error']);

type Translate = (key: string, vars?: Record<string, string | number>) => string;
type RagSourceList = ReturnType<typeof displayedSourcesOf>;

/** What every bubble of one list reads: handed down by ChatMessages, built once per render. */
export interface BubbleContext {
  messages: Message[];
  vaultList: ChatVaultEntry[];
  lang: string | undefined;
  isStreaming: boolean;
  notesVaultId: string | undefined;
  hasDualTabs: (msg: Message) => boolean;
  hoveredIdx: number | null;
  setHoveredIdx: (i: number | null) => void;
  onSwitchTab: (msgIdx: number, tab: 'current' | 'alt') => void;
  onSaveToVault?: (content: string) => void;
  onSendProtectedAnyway?: (msgIdx: number) => Promise<boolean> | void;
  wide: boolean;
  selectedIdx: number | null;
  onSelect?: (msgIdx: number) => void;
  assistantName?: string;
  liveThinking: boolean;
  t: Translate;
  tts: ReturnType<typeof useTextToSpeech>;
  ttsKey: (i: number) => string;
  speechGov: { protectedVaults: string[] } | undefined;
  obsidianVaults: ReturnType<typeof useObsidianVaults>;
  vaultLabel: (key: string) => string;
  vaultNames: (slugs: string[]) => string;
}

interface Badge { icon: JSX.Element; label: string; title: string }

/** Option 1: the scope badge of a reply, before the AUTO spark (null on a question or an unscoped reply). */
function baseBadgeOf(msg: Message, isUser: boolean, ctx: BubbleContext): Badge | null {
  const { t, vaultList, notesVaultId } = ctx;
  if (isUser || !msg.ragScope) return null;
  const { vaultId, vaultIds, auto } = msg.ragScope;
  if (vaultId === 'disabled') {
    return { icon: <GlyphOff size={8} />, label: t('chat.scopeDirect'), title: t('chat.ragDisabledTitle') };
  }
  // Scope AUTO with nothing named: the router could not decide (or was
  // not answered at all) and every vault was read. Said as its own
  // state — « Global » here would credit a choice nobody made.
  if (auto && !vaultId && !(vaultIds && vaultIds.length > 0)) {
    return { icon: <GlyphSpark size={8} />, label: t('chat.scopeAuto'), title: t('chat.ragAutoAllTitle') };
  }
  // A subset of several vaults: the badge counts them and the tooltip
  // names them all. Naming only the first — which is what `vaultId`
  // holds — would credit one vault for an answer three of them fed.
  if (vaultIds && vaultIds.length > 1) {
    const names = vaultIds.map(id => vaultList.find(v => v.id === id)?.name ?? id);
    return {
      icon: <GlyphLock size={8} />,
      label: t('chat.scopeMulti', { n: vaultIds.length }),
      title: names.join(' · '),
    };
  }
  if (notesVaultId && vaultId === notesVaultId) {
    return { icon: <GlyphNote size={8} />, label: t('chat.scopeNotes'), title: t('chat.ragNotesTitle') };
  }
  if (!vaultId) {
    return { icon: <GlyphGlobe size={8} />, label: t('chat.scopeGlobal'), title: t('chat.ragGlobalTitle') };
  }
  const v = vaultList.find(v => v.id === vaultId);
  return { icon: <GlyphLock size={8} />, label: v?.name || t('chat.scopeFocus'), title: t('chat.ragFocusTitle', { name: v?.name || vaultId }) };
}

/** Vaults the MODEL picked wear the spark and say so in the tooltip: a badge that reads the same either way hides who chose. */
function badgeOf(msg: Message, isUser: boolean, ctx: BubbleContext): Badge | null {
  const baseBadge = baseBadgeOf(msg, isUser, ctx);
  return baseBadge && msg.ragScope?.auto && msg.ragScope.vaultId !== 'disabled'
    ? { ...baseBadge, icon: <GlyphSpark size={8} />, title: `${ctx.t('chat.ragAutoPickedTitle')} · ${baseBadge.title}` }
    : baseBadge;
}

/** Option 2: which of the two answers the reader is on, and its text. */
function tabViewOf(msg: Message, notesVaultId: string | undefined) {
  const msgVaultId = msg.ragScope?.vaultId;
  const isCurrentNotes = msgVaultId === notesVaultId;

  const activeTabName = msg.activeTab === 'alt'
    ? (isCurrentNotes ? 'global' : 'notes')
    : (isCurrentNotes ? 'notes' : 'global');

  const displayedContent = activeTabName === 'global'
    ? (isCurrentNotes ? msg.altContent : msg.content)
    : (isCurrentNotes ? msg.content : msg.altContent);
  return { isCurrentNotes, activeTabName, displayedContent };
}

/** The bubble's own box: who speaks, hover, selection, error. */
function bubbleStyle(msg: Message, isUser: boolean, isHovered: boolean, selected: boolean, wide: boolean, displayedContent: string | undefined): CSSProperties {
  return {
    maxWidth: '88%', padding: wide ? '12px 18px' : '10px 14px',
    borderRadius: isUser ? '12px 12px 2px 12px' : '2px 12px 12px 12px',
    background: isUser
      ? 'var(--active-bg)'
      : msg.error
        ? 'rgba(255,68,81,0.08)'
        : isHovered
          ? 'rgba(120,120,180,0.08)'
          : 'var(--bg-surface)',
    border: `1px solid ${
      isUser
        ? 'var(--active-border)'
        : wide && selected
          ? 'var(--accent-violet, #7c4dff)'
        : msg.error
          ? 'rgba(255,68,81,0.25)'
          : isHovered
            ? 'rgba(120,120,180,0.2)'
            : 'var(--border-subtle)'
    }`,
    fontSize: wide ? '14.5px' : '12px', lineHeight: wide ? 1.7 : 1.6,
    color: msg.error
      ? 'hsla(0,70%,65%,1)'
      : isUser
        ? 'var(--text-primary)'
        : 'var(--text-secondary)',
    wordBreak: 'break-word',
    minHeight: (msg.streaming || msg.isGeneratingAlt) && !displayedContent && !msg.content ? '22px' : undefined,
    transition: 'background 180ms, border-color 180ms, box-shadow 180ms',
    boxShadow: isHovered ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
    position: 'relative',
    cursor: wide && !isUser ? 'pointer' : undefined,
  };
}

/** The actions row shows only under a finished answer, and only with an action to offer. */
function showsActions(msg: Message, isUser: boolean, answerContent: string, ctx: BubbleContext): boolean {
  return !!(!isUser && !msg.streaming && !msg.isGeneratingAlt && answerContent && (ctx.tts.available || ctx.onSaveToVault || ctx.obsidianVaults.length > 0));
}

/** The question an answer replies to: the closest user turn above it. */
function questionBefore(messages: Message[], i: number): string | undefined {
  return [...messages.slice(0, i)].reverse().find((m) => m.role === 'user')?.content;
}

/**
 * One message of the list, a question or an answer.
 */
export function MessageBubble({ msg, i, ctx }: { msg: Message; i: number; ctx: BubbleContext }): JSX.Element {
  const { wide, onSelect, assistantName } = ctx;
  const isUser = msg.role === 'user';
  const isHovered = ctx.hoveredIdx === i && !isUser;

  const badgeInfo = badgeOf(msg, isUser, ctx);

  // Option 2: Dual response logic
  const showTabs = ctx.hasDualTabs(msg);
  const { isCurrentNotes, activeTabName, displayedContent } = tabViewOf(msg, ctx.notesVaultId);

  const displayedSources = displayedSourcesOf(msg, ctx.notesVaultId);

  const isAltLoading = msg.isGeneratingAlt && !displayedContent;

  // [THINK] What the reply is, stripped of the model's scratchpad. Rendering
  // folds `<think>` blocks (ReplyBody); everything that CONSUMES the text has
  // to strip them instead, and nothing did:
  //   - read-aloud spoke the deliberation, tags and all;
  //   - "save to vault" wrote it into a note, which is then ingested and
  //     retrieved forever — the scratchpad became memory.
  // Empty while the model is still inside an unterminated block, which also
  // hides the actions row until there is something worth acting on.
  const answerContent = splitThinking(displayedContent ?? '').answer;

  return (
    <div style={{ display: 'flex', justifyContent: isUser ? 'flex-end' : 'flex-start', position: 'relative' }}>
      <div
        className={(msg.streaming || msg.isGeneratingAlt) ? 'streaming-cursor' : undefined}
        onMouseEnter={() => !isUser && ctx.setHoveredIdx(i)}
        onMouseLeave={() => ctx.setHoveredIdx(null)}
        onClick={wide && !isUser && onSelect ? () => onSelect(i) : undefined}
        style={bubbleStyle(msg, isUser, isHovered, ctx.selectedIdx === i, wide, displayedContent)}
      >
        {/* Said aloud in the voice session, not typed. Top-left: the scope
            badge owns the top-right corner of an answer. */}
        {/* The assistant's own name sits beside it on a reply: WHO answered,
            read at a glance, so the vault badge on the right is never taken
            for the speaker (a vault called « Mnemosyne OS » was). */}
        {(msg.spoken || (!isUser && assistantName)) && (
          <SpeakerPills msg={msg} isUser={isUser} assistantName={assistantName} t={ctx.t} />
        )}

        {/* Option 1 Badge */}
        {badgeInfo && <ScopeBadge badgeInfo={badgeInfo} />}

        {/* Option 2 Tabs Bar */}
        {showTabs && (
          <TabsBar msg={msg} i={i} isCurrentNotes={isCurrentNotes} activeTabName={activeTabName} ctx={ctx} />
        )}

        {/* Message Content */}
        <BubbleContent msg={msg} isUser={isUser} isAltLoading={!!isAltLoading} displayedContent={displayedContent} ctx={ctx} />

        {/* Message actions — read aloud (TTS), save to vault, write into Obsidian: one aligned row */}
        {showsActions(msg, isUser, answerContent, ctx) && (
          <MessageActions i={i} answerContent={answerContent} isHovered={isHovered} displayedSources={displayedSources} ctx={ctx} />
        )}

        {/* [VAULT-GOV] The turn was REFUSED because it carried protected memory
            to a cloud model. The first version stopped here, which made the guard
            a dead end: the only way forward was to go change a setting on another
            screen. The human governs — so the decision is offered where the
            refusal is, and consent applies to THIS answer only. */}
        {msg.protectedBlock && !msg.streaming && <ProtectedChoice i={i} ctx={ctx} />}

        {/* The credit gate refused this turn (no grant, spent balance): the
            sentence says why, the doors say how to go on (field 2026-12-10). */}
        {showsCreditDoors(msg) && <ChatCreditDoors />}

        <VaultNotices msg={msg} i={i} ctx={ctx} />
        <ScopeGapNotices msg={msg} ctx={ctx} />
        {/* The image memory exists but could not search for this answer
            (engine loading after a launch, index pass running). Without
            this line a first question after a launch read as « no image »
            (field 2026-12-11: the tower took 85 s). Once it is ready
            the line runs the missed search and shows what it finds. */}
        <ImagesWakingLine msg={msg} />
        <ModelNotices msg={msg} t={ctx.t} />
        <MemorySources msg={msg} displayedSources={displayedSources} ctx={ctx} />
        <WebSources msg={msg} wide={wide} />
      </div>
    </div>
  );
}

/** Top-left: the assistant's name on a reply, the voice pill on a spoken turn. */
function SpeakerPills({ msg, isUser, assistantName, t }: { msg: Message; isUser: boolean; assistantName?: string; t: Translate }): JSX.Element {
  return (
    <span style={{
      position: 'absolute', top: '-8px', left: '12px', zIndex: 10,
      display: 'inline-flex', alignItems: 'center', gap: 4,
      userSelect: 'none',
    }}>
      {!isUser && assistantName && (
        <span
          data-testid="assistant-name-pill"
          style={{
            fontSize: '8px', fontWeight: 600, letterSpacing: '0.5px',
            background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
            borderRadius: '8px', padding: '1px 6px', color: 'var(--text-secondary)',
            maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
        >
          {assistantName}
        </span>
      )}
      {msg.spoken && (
        <span
          data-testid="voice-pill"
          title={t('chat.spokenTitle')}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 3,
            fontSize: '8px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px',
            background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
            borderRadius: '8px', padding: '1px 6px', color: 'var(--text-muted)',
          }}
        >
          <Mic size={8} aria-hidden />
          {t('chat.spokenBadge')}
        </span>
      )}
    </span>
  );
}

/** Top-right: the memory that answered. */
function ScopeBadge({ badgeInfo }: { badgeInfo: Badge }): JSX.Element {
  return (
    <span
      title={badgeInfo.title}
      style={{
        position: 'absolute',
        top: '-8px',
        right: '12px',
        fontSize: '8px',
        fontWeight: 600,
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        background: 'var(--bg-panel, #1e1e1e)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '8px',
        padding: '1px 6px',
        color: 'var(--text-muted)',
        boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
        cursor: 'default',
        userSelect: 'none',
        zIndex: 10,
        display: 'inline-flex', alignItems: 'center', gap: '3px',
      }}
    >
      {badgeInfo.icon}{badgeInfo.label}
    </span>
  );
}

/** The two answers of a reply, Global Brain / Sovereign Notes. */
function TabsBar({ msg, i, isCurrentNotes, activeTabName, ctx }: {
  msg: Message; i: number; isCurrentNotes: boolean; activeTabName: string; ctx: BubbleContext;
}): JSX.Element {
  const { isStreaming, onSwitchTab, t } = ctx;
  return (
    <div style={{
      display: 'flex',
      gap: '6px',
      borderBottom: '1px solid var(--border-subtle)',
      paddingBottom: '6px',
      marginBottom: '8px',
      userSelect: 'none',
    }}>
      <button
        onClick={() => onSwitchTab(i, isCurrentNotes ? 'alt' : 'current')}
        disabled={isStreaming}
        style={{
          background: 'transparent',
          border: 'none',
          padding: '2px 6px',
          fontSize: '9px',
          fontWeight: activeTabName === 'global' ? 700 : 500,
          color: activeTabName === 'global' ? 'var(--text-primary)' : 'var(--text-muted)',
          borderBottom: activeTabName === 'global' ? '2px solid var(--accent-violet, #7c4dff)' : '2px solid transparent',
          cursor: isStreaming ? 'not-allowed' : 'pointer',
          outline: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          transition: 'all 150ms',
        }}
      >
        <GlyphGlobe size={9} /> {t('chat.tabGlobal')}
      </button>

      <button
        onClick={() => onSwitchTab(i, isCurrentNotes ? 'current' : 'alt')}
        disabled={isStreaming}
        style={{
          background: 'transparent',
          border: 'none',
          padding: '2px 6px',
          fontSize: '9px',
          fontWeight: activeTabName === 'notes' ? 700 : 500,
          color: activeTabName === 'notes' ? 'var(--text-primary)' : 'var(--text-muted)',
          borderBottom: activeTabName === 'notes' ? '2px solid var(--accent-orange, #f59e0b)' : '2px solid transparent',
          cursor: isStreaming ? 'not-allowed' : 'pointer',
          outline: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          transition: 'all 150ms',
        }}
      >
        <GlyphNote size={9} /> {t('chat.tabNotes')}
        {msg.isGeneratingAlt && activeTabName === 'notes' && (
          <span style={{
            width: '6px', height: '6px', borderRadius: '50%',
            background: 'var(--accent-orange, #f59e0b)',
            animation: 'cursor-blink 1s ease-in-out infinite',
          }} />
        )}
      </button>
    </div>
  );
}

/** A question's attachments and words. */
function UserContent({ msg }: { msg: Message }): JSX.Element {
  return (
    <>
      {msg.attachments && msg.attachments.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: msg.content ? 6 : 0 }}>
          {msg.attachments.map((a, ai) => (
            a.kind === 'image' && a.dataBase64
              ? (
                  <img
                    key={ai}
                    src={`data:${a.mimeType};base64,${a.dataBase64}`}
                    alt={a.name}
                    style={{ maxWidth: 180, maxHeight: 180, borderRadius: 8, objectFit: 'cover', display: 'block' }}
                  />
                )
              : a.kind === 'video' && a.dataBase64
              ? (
                  <video
                    key={ai}
                    src={`data:${a.mimeType};base64,${a.dataBase64}`}
                    controls
                    style={{ maxWidth: 220, maxHeight: 200, borderRadius: 8, display: 'block', background: '#000' }}
                  />
                )
              : (
                  <span key={ai} style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11,
                    background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
                    borderRadius: 6, padding: '3px 7px', color: 'var(--text-secondary)',
                  }}>📄 {a.name}</span>
                )
          ))}
        </div>
      )}
      {msg.content && <span style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</span>}
    </>
  );
}

/** The text of the bubble: a question, the alt being asked, the answer, or the stage it is at. */
function BubbleContent({ msg, isUser, isAltLoading, displayedContent, ctx }: {
  msg: Message; isUser: boolean; isAltLoading: boolean; displayedContent: string | undefined; ctx: BubbleContext;
}): JSX.Element {
  const { t, lang, liveThinking } = ctx;
  return (
    <>
      {isUser
        ? <UserContent msg={msg} />
        : isAltLoading
          ? (
              <span style={{
                fontSize: '11px', color: 'var(--text-muted)',
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '4px 0',
              }}>
                <span style={{
                  width: '6px', height: '6px', borderRadius: '50%',
                  background: 'var(--accent-orange, #f59e0b)',
                  animation: 'cursor-blink 1s ease-in-out infinite',
                  flexShrink: 0,
                }} />
                {t('chat.queryingAltScope')}
              </span>
            )
          : displayedContent
            ? <ReplyBody text={displayedContent} streaming={!!msg.streaming} liveThinking={liveThinking} t={t} />
            : msg.streaming && msg.pipelineStage
              ? (
                <span style={{
                  fontSize: '11px', color: 'var(--text-muted)',
                  display: 'flex', alignItems: 'center', gap: '6px',
                }}>
                  <span style={{
                    width: '6px', height: '6px', borderRadius: '50%',
                    background: 'var(--accent-violet, #7c4dff)',
                    animation: 'cursor-blink 1s ease-in-out infinite',
                    flexShrink: 0,
                  }} />
                  {(STAGE_LABELS[lang ?? 'en'] ?? STAGE_LABELS['en'])?.[msg.pipelineStage ?? ''] ?? msg.pipelineStage}
                </span>
              )
              : msg.streaming ? ' ' : ''
      }
    </>
  );
}

/** Read aloud, save to a vault, write into Obsidian. */
function MessageActions({ i, answerContent, isHovered, displayedSources, ctx }: {
  i: number; answerContent: string; isHovered: boolean; displayedSources: RagSourceList; ctx: BubbleContext;
}): JSX.Element {
  const { tts, ttsKey, lang, speechGov, onSaveToVault, t, obsidianVaults, messages } = ctx;
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
      {tts.available && (
        <button
          onClick={() => tts.toggle(ttsKey(i), answerContent, lang, speechGov)}
          title={tts.activeKey === ttsKey(i) ? t('chat.stop') : t('chat.readAloud')}
          style={{
            width: 24, height: 24, borderRadius: 6, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: 'none',
            color: tts.activeKey === ttsKey(i) ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
            opacity: isHovered || tts.activeKey === ttsKey(i) ? 1 : 0.45,
            transition: 'all 150ms',
          }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-violet, #7c4dff)')}
          onMouseLeave={e => (e.currentTarget.style.color = tts.activeKey === ttsKey(i) ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)')}
        >
          {tts.loadingKey === ttsKey(i)
            ? <Loader2 size={14} className="mnemo-spin" />
            : tts.activeKey === ttsKey(i) ? <Square size={13} /> : <Volume2 size={15} />}
        </button>
      )}
      {onSaveToVault && (
        <button
          onClick={() => onSaveToVault(answerContent)}
          title={t('chat.saveToVaultTitle')}
          style={{
            width: 24, height: 24, borderRadius: 6, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: 'none', color: 'var(--text-muted)',
            opacity: isHovered ? 1 : 0.45, transition: 'all 150ms',
          }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-violet, #7c4dff)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
        >
          <Save size={14} />
        </button>
      )}
      {/* [DOC-174 §18] The answer as a note in an Obsidian vault, linking its sources. */}
      <ObsidianExportButton
        vaults={obsidianVaults}
        answer={answerContent}
        question={questionBefore(messages, i)}
        sourcePaths={(displayedSources ?? []).map((s) => s.filePath).filter((p): p is string => !!p)}
        visible={isHovered}
      />
    </div>
  );
}

/** [VAULT-GOV] Consent to send THIS turn with its protected memory. */
function ProtectedChoice({ i, ctx }: { i: number; ctx: BubbleContext }): JSX.Element {
  const { onSendProtectedAnyway, isStreaming, t } = ctx;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border-subtle)',
    }}>
      <button
        onClick={() => onSendProtectedAnyway?.(i)}
        disabled={isStreaming || !onSendProtectedAnyway}
        style={{
          padding: '6px 12px', borderRadius: 7, fontSize: 11, fontWeight: 600,
          cursor: isStreaming ? 'not-allowed' : 'pointer',
          background: 'var(--accent-warning-bg)',
          border: '1px solid var(--accent-warning-border)',
          color: 'var(--accent-warning-text)',
        }}
      >
        {t('chat.protectedSendAnyway')}
      </button>
      <span style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.4 }}>
        {t('chat.protectedSendAnywayHint')}
      </span>
    </div>
  );
}

/** Vaults this answer did not read (withheld, provisional, not mounted), and the verdict of its check. */
function VaultNotices({ msg, i, ctx }: { msg: Message; i: number; ctx: BubbleContext }): JSX.Element {
  const { t, vaultNames, wide, messages } = ctx;
  return (
    <>
      {/* [VAULT-GOV] Protected vaults left out of THIS answer.
          Rendered even when there are no sources at all — that is exactly the
          case where the gap is invisible and reads as "I have no memory of
          that". Absent is not nothing, and the user is the one who has to be
          able to tell the difference. */}
      {msg.withheldVaults && msg.withheldVaults.length > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        <div
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            marginTop: 6, fontSize: 11, lineHeight: 1.4,
            color: 'var(--text-muted)',
          }}
          title={t('chat.withheldVaultsHint')}
        >
          <GlyphLock size={11} />
          <span>{t('chat.withheldVaults', { vaults: vaultNames(msg.withheldVaults) })}</span>
        </div>
      )}

      {/* [VAULT-GOV] Provisional vaults left out of THIS answer — an app
          sandbox still walled off, or a scratch vault not yet promoted.
          Its own line rather than a second entry in the one above: the
          reason differs, and so does the way back in (promote it, or name
          it in the scope). */}
      {msg.provisionalVaults && msg.provisionalVaults.length > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        <div
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            marginTop: 6, fontSize: 11, lineHeight: 1.4,
            color: 'var(--text-muted)',
          }}
          title={t('chat.provisionalVaultsHint')}
        >
          <GlyphFolder size={11} />
          <span>{t('chat.provisionalVaults', { vaults: vaultNames(msg.provisionalVaults) })}</span>
        </div>
      )}

      {/* [DOC-129] Verified answers: the second pass's verdict, claim by claim. */}
      {/* The verdict belongs to `msg.content`, the version that was checked: under
          the alternative tab it would sit under text it never read. */}
      {!wide && msg.verification && !msg.streaming && !msg.isGeneratingAlt && (msg.activeTab ?? 'current') === 'current' && (
        <VerificationPanel
          verification={msg.verification}
          answer={splitThinking(msg.content).answer}
          // The question this answer replies to: the closest user turn above it.
          question={questionBefore(messages, i) ?? ''}
        />
      )}

      {/* Scoped vaults that were NOT mounted this turn (an app sandbox
          whose app is closed, a vault still booting). Field 2026-09-02:
          the pill said « 3 coffres », two answered nothing, only the
          journal knew. Named by id → label, like the other notices. */}
      {msg.inactiveVaults && msg.inactiveVaults.length > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        <div
          data-testid="chat-inactive-vaults"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            marginTop: 6, fontSize: 11, lineHeight: 1.4,
            color: 'var(--text-muted)',
          }}
          title={t('chat.inactiveVaultsHint')}
        >
          <GlyphOff size={11} />
          <span>{t('chat.inactiveVaults', { vaults: vaultNames(msg.inactiveVaults) })}</span>
        </div>
      )}
    </>
  );
}

/** What the scope reached but the answer did not hold: server spaces, trimmed memory, images out of scope. */
function ScopeGapNotices({ msg, ctx }: { msg: Message; ctx: BubbleContext }): JSX.Element {
  const { t, vaultNames } = ctx;
  return (
    <>
      {/* [ORG-SERVER] Server spaces of the scope this answer did not read,
          one line per reason (doc 271 §5): the route, an unreachable server,
          a refused token. Silent, the gap would read as "the company has
          no document on that". */}
      {msg.orgNotRead && msg.orgNotRead.length > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        [...new Set(msg.orgNotRead.map(n => n.reason))].map(reason => (
          <div
            key={reason}
            data-testid={`chat-org-not-read-${reason}`}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              marginTop: 6, fontSize: 11, lineHeight: 1.4,
              color: 'var(--text-muted)',
            }}
          >
            <GlyphOff size={11} />
            <span>{t(`orgServer.notRead.${ORG_NOT_READ_REASONS.has(reason) ? reason : 'error'}`, {
              vaults: vaultNames((msg.orgNotRead ?? []).filter(n => n.reason === reason).map(n => n.space)),
            })}</span>
          </div>
        ))
      )}

      {msg.orgTrimmed && msg.orgTrimmed > 0 && !msg.streaming && !msg.isGeneratingAlt ? (
        <div data-testid="chat-org-trimmed" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 11, lineHeight: 1.4, color: 'var(--text-muted)' }}>
          <GlyphOff size={11} />
          <span>{t('orgServer.trimmed', { n: msg.orgTrimmed })}</span>
        </div>
      ) : null}

      {/* Memories the search found that the model's window could not hold.
          Field 2026-10-17: on a 4 096-token Ollama every note was dropped and
          only the console said so, so the answer read as "no such note".
          The next step is printed under the count, never only on hover:
          a tooltip is the one place nobody reads (field 2026-10-18). */}
      {msg.memoryTrimmed && !msg.streaming && !msg.isGeneratingAlt && (
        <div
          data-testid="chat-memory-trimmed"
          style={{
            display: 'flex', alignItems: 'flex-start', gap: 6,
            marginTop: 6, fontSize: 11, lineHeight: 1.4,
            color: 'var(--text-muted)',
          }}
          title={t(msg.memoryTrimmed.declared ? 'chat.memoryTrimmedHintDeclared' : 'chat.memoryTrimmedHint')}
        >
          <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 2 }}><GlyphOff size={11} /></span>
          <span>
            {t('chat.memoryTrimmed', {
              kept: msg.memoryTrimmed.kept,
              found: msg.memoryTrimmed.found,
              window: msg.memoryTrimmed.windowTokens,
            })}
            <span data-testid="chat-memory-trimmed-action" style={{ display: 'block' }}>
              {t(msg.memoryTrimmed.declared ? 'chat.memoryTrimmedActionDeclared' : 'chat.memoryTrimmedAction')}
            </span>
          </span>
        </div>
      )}

      {/* Images exist, but in vaults the scope leaves out. Rendered where
          the thumbnails would be: an empty rail read as "images are
          broken" (field 2026-09-02). */}
      {msg.imagesOutOfScope !== undefined && msg.imagesOutOfScope > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        <div
          data-testid="chat-images-out-of-scope"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            marginTop: 6, fontSize: 11, lineHeight: 1.4,
            color: 'var(--text-muted)',
          }}
          title={t('chat.imagesOutOfScopeHint', { n: msg.imagesOutOfScope })}
        >
          <Images size={11} />
          <span>{t('chat.imagesOutOfScope', { n: msg.imagesOutOfScope })}</span>
        </div>
      )}
    </>
  );
}

/** What the provider or the machine did to this answer: cut it, freed the graphics card for it, drew an image. */
function ModelNotices({ msg, t }: { msg: Message; t: Translate }): JSX.Element {
  return (
    <>
      {/* G21 (2026-09-05): the provider stopped the model before its own
          end. Without this line a cut answer reads as a shorter one —
          the reader never learns there was more, and a cut sentence
          gets memorized as the whole thought. Same rail as the scope
          notices; the provider's own word is in the hint. */}
      {msg.cut && !msg.streaming && !msg.isGeneratingAlt && (
        <div
          data-testid="chat-cut-by-provider"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            marginTop: 6, fontSize: 11, lineHeight: 1.4,
            color: 'var(--text-muted)',
          }}
          title={t('chat.cutHint', { reason: msg.cut.reason })}
        >
          <Scissors size={11} />
          <span>
            {msg.cut.kind === 'length' && t('chat.cutLength')}
            {msg.cut.kind === 'safety' && t('chat.cutSafety')}
            {msg.cut.kind === 'other' && t('chat.cutOther', { reason: msg.cut.reason })}
          </span>
        </div>
      )}

      {/* [DOC-178 §10] What left the graphics card so the local model
          could load. Shown from the load on: it is what the reader is
          waiting through. A product name when the engine has one
          (Qwen3-TTS), the panel's label otherwise. */}
      {msg.gpuFreed && msg.gpuFreed.length > 0 && !msg.isGeneratingAlt && (
        <div
          data-testid="chat-gpu-freed"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            marginTop: 6, fontSize: 11, lineHeight: 1.4,
            color: 'var(--text-muted)',
          }}
          title={t('chat.gpuFreedHint')}
        >
          <Cpu size={11} />
          <span>
            {t('chat.gpuFreed', {
              names: msg.gpuFreed
                .map(f => f.detail ?? t(`devDiagnostics.runtime.kind.${f.kind}` as Parameters<typeof t>[0]))
                .join(', '),
            })}
          </span>
        </div>
      )}

      {msg.generatedImage && <ChatGeneratedImage path={msg.generatedImage.path} model={msg.generatedImage.model} />}
    </>
  );
}

/** Under the bubble in a narrow window: the images, the memory read, the law notice, the chips. */
function MemorySources({ msg, displayedSources, ctx }: { msg: Message; displayedSources: RagSourceList; ctx: BubbleContext }): JSX.Element {
  const { wide, vaultLabel, t } = ctx;
  return (
    <>
      {/* [THEIA][DOC-86 lot 2] Images the memory recalled — typed data,
          never conjured by model text. Not tab-scoped (image retrieval
          runs once per turn, unlike the dual-tab sources). */}
      {!wide && msg.imageResults && msg.imageResults.length > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        <TheiaImagesPanel images={msg.imageResults} allPaths={msg.imageAllPaths} />
      )}

      {/* RAG Sources — collapsible */}
      {!wide && displayedSources && displayedSources.length > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        // The same join as the "not read" lines: a source from an app
        // sandbox reads "MnemoLaw", not "app-mnemosyne-plugins-mnemo-law"
        // (field 2026-10-03). Display only; an unknown name stays as is.
        <RagSourcesPanel sources={displayedSources.map(s => ({ ...s, vault: vaultLabel(s.vault) }))} />
      )}

      {/* [DOC-134] A reply that read a MnemoLaw ordinance carries a fixed
          line, whatever the model wrote: quoted text, not legal advice,
          dated corpus. Decided from the sources shown, never the prose. */}
      {!wide && displayedSources && hasLawArticle(displayedSources.map(s => s.spineType)) && !msg.streaming && !msg.isGeneratingAlt && (
        <div data-testid="law-notice" style={{ marginTop: '6px', fontSize: '10.5px', color: 'var(--text-muted)' }}>
          ⚖️ {t('chat.lawNotice')}
        </div>
      )}

      {/* [DOC-137 lot E] a moment of history MnemoClio poured: open it there */}
      {!wide && displayedSources && displayedSources.length > 0 && !msg.streaming && !msg.isGeneratingAlt && (
        <ClioMomentChips sources={displayedSources} />
      )}

      {/* [DOC-163 §10] a 3D object put in a vault: open it in Objets 3D */}
      {!wide && !msg.streaming && !msg.isGeneratingAlt && (
        <SplatObjectChips sources={displayedSources} images={msg.imageResults} />
      )}
    </>
  );
}

/** Web searches & sources — collapsible (transparency for opt-in web access). */
function WebSources({ msg, wide }: { msg: Message; wide: boolean }): JSX.Element {
  return (
    <>
      {!wide && msg.webSearch && (msg.webSearch.results.length > 0 || msg.webSearch.error || msg.webSearch.decision) && !msg.streaming && !msg.isGeneratingAlt && (
        <WebSourcesPanel query={msg.webSearch.query} originalQuery={msg.webSearch.originalQuery} results={msg.webSearch.results} error={msg.webSearch.error} decision={msg.webSearch.decision} />
      )}
    </>
  );
}
