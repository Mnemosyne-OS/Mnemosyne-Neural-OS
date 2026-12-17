// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatQuickRail — the chat's fold-out settings panel.
 *
 * A slim vertical strip of one-click toggles for the most-used chat settings
 * (thinking mode, RAG mode, web, open mind), without opening the full toolbox.
 * Each button cycles its setting; a themed tooltip (to the left) shows the value.
 *
 * It lives INSIDE the chat frame, hinged on the right edge: a full-height handle
 * that folds the panel in and out, and nothing else. The open/closed state is
 * persisted.
 *
 * A "detached" mode used to exist — a draggable panel portalled to <body>. It is
 * gone, and the reasons are worth keeping: portalled to the document, it drifted
 * away from the window it belongs to, kept its screen position while the chat was
 * moved or resized, and floated over whatever was behind it. It was also the only
 * escape from a docked rail that overlapped the text — so the app shipped two bad
 * options and asked the user to arrange around them. Fixing the overlap (the panel
 * now occupies a real gutter) removed the reason for the second one.
 *
 * Presentational + props-driven: all setting state lives in ChatWidget.
 */
import { useState, useEffect } from 'react';
import { THINKING_MODES, getThinkingMode, type ThinkingMode } from './thinkingModes';
import {
  GlyphMode, GlyphGlobe, GlyphMind, GlyphVerify, GlyphVoice, GlyphSkills, GlyphGallery,
  GlyphNewChat, GlyphNewWindow, GlyphHistory,
} from './ChatGlyphs';
import { useHoverTip } from './useHoverTip';
import { useChatFontScale } from './useChatFontScale';
import { LensPicker } from './LensPicker';
import type { MbtiLens } from './mbtiLens';

export interface ChatQuickRailProps {
  t: (key: string) => string;
  /** Start a fresh conversation in this window. */
  newConversation: () => void;
  /** Open another chat window on the canvas. */
  onSpawnChat?: () => void;
  showHistory: boolean;
  onShowHistory: React.Dispatch<React.SetStateAction<boolean>>;
  /**
   * The full settings panel's trigger (ChatToolbox), rendered by ChatWidget and
   * handed over whole: it needs a dozen props this component has no business
   * knowing about, and threading them through would make the rail a passthrough.
   */
  toolbox: React.ReactNode;
  thinkingMode: ThinkingMode;
  onThinkingMode: (mode: ThinkingMode, lambda: number) => void;
  queryMode: 'HYBRID' | 'UNIFIED';
  onQueryMode: (m: 'HYBRID' | 'UNIFIED') => void;
  webMode: 'off' | 'auto' | 'on';
  onWebMode: (m: 'off' | 'auto' | 'on') => void;
  webConfigured: boolean;
  openMind: boolean;
  onOpenMind: (v: boolean) => void;
  /** [DOC-129] Verified answers: a second pass checks each claim against the sources. */
  verifyMode: boolean;
  onVerifyMode: (v: boolean) => void;
  /** Voice mode: replies written for the ear + read aloud automatically. */
  voiceMode: boolean;
  onVoiceMode: (v: boolean) => void;
  /** [MBTI-LENS] How the assistant thinks right now — distinct from the Soul, which is who it is. */
  mbtiLens: MbtiLens;
  onMbtiLens: (lens: MbtiLens) => void;
  /**
   * [THEIA][DOC-86 lot 2] Whether a turn also questions the image memory.
   *
   * This button used to open the gallery. It stopped being the right thing to
   * put here: the gallery is a place you GO (and the dock already takes you
   * there), while the rail is where you say what a turn should DO — and the
   * visual channel, answering every single question, was the one thing in this
   * chat you could not tell to stay quiet.
   */
  imageRecall: boolean;
  onImageRecall: (v: boolean) => void;
}

const WEB_CYCLE: Array<'off' | 'auto' | 'on'> = ['off', 'auto', 'on'];
const WEB_LABEL: Record<'off' | 'auto' | 'on', string> = {
  off: 'chat.webModeOff', auto: 'chat.webModeAuto', on: 'chat.webModeOn',
};

const COLLAPSED_KEY = 'mnemo:chat_quickrail_collapsed';

/** Left behind by the removed detached mode — cleared once so no dead state lingers. */
const RETIRED_KEYS = ['mnemo:chat_quickrail_detached', 'mnemo:chat_quickrail_pos'];

/** Open width of the icon column. Closed, only the handle remains. */
const PANEL_W = 42;
const HANDLE_W = 13;
/**
 * Button side. 26 rather than 30 since the column went from 8 buttons to 12:
 * four more at 30px pushed the rail past the height of a comfortably-sized chat,
 * and the alternative — scrolling — is what clipped the panels (see the panel's
 * overflow note). Twelve buttons now stack in ~370px.
 */
const BTN = 26;

export function ChatQuickRail(props: ChatQuickRailProps) {
  const { t } = props;
  const tip = useHoverTip();
  const { scale: fontScale, cycle: cycleFontScale } = useChatFontScale();
  const [lensOpen, setLensOpen] = useState(false);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
  });
  const setCollapsedPersist = (v: boolean) => {
    setCollapsed(v);
    try { localStorage.setItem(COLLAPSED_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  };

  // One-time sweep of the detached mode's leftovers. Harmless if absent.
  useEffect(() => {
    try { for (const k of RETIRED_KEYS) localStorage.removeItem(k); } catch { /* ignore */ }
  }, []);

  const mode = getThinkingMode(props.thinkingMode);
  const webActive = props.webMode !== 'off';

  // ── Labels (shared by hover + click refresh) ──────────────────────────────
  const modeLabel = (m: ThinkingMode) => `${t('chat.toolbox_thinking') || 'Mode de pensée'} — ${t(getThinkingMode(m).labelKey)}`;
  const ragLabel = (m: 'HYBRID' | 'UNIFIED') => `${t('chat.queryModeLabel') || 'Mode RAG'} — ${m === 'HYBRID' ? (t('chat.queryMode_hybrid') || 'Hybride') : (t('chat.queryMode_unified') || 'Unifié')}`;
  const webLabel = (m: 'off' | 'auto' | 'on') => `${t('chat.webSearch') || 'Recherche web'} — ${props.webConfigured ? t(WEB_LABEL[m]) : (t('chat.webNotConfigured') || 'Not configured')}`;
  const verifyLabel = (on: boolean) => (on ? t('chat.verifyModeOn') : t('chat.verifyModeOff'));
  const mindLabel = (on: boolean) => `${t('chat.openMind') || 'Open mind'} — ${on ? 'ON' : 'OFF'}`;
  const voiceLabel = (on: boolean) => `${t('chat.voiceMode') || 'Voice mode'} — ${on ? 'ON' : 'OFF'}`;
  const imageLabel = (on: boolean) => `${t('chat.imageRecall') || 'Search my images'} — ${on ? 'ON' : 'OFF'}`;

  // ── Setting cyclers (each refreshes its tooltip to the new value) ──────────
  const cycleMode = (e: React.MouseEvent) => {
    const ids = THINKING_MODES.map(m => m.id);
    const i = ids.indexOf(props.thinkingMode);
    const nextId: ThinkingMode = ids[(i + 1) % ids.length] ?? 'balanced';
    const next = getThinkingMode(nextId);
    props.onThinkingMode(next.id, next.lambda);
    tip.show(e, modeLabel(nextId), 'left');
  };
  const cycleWeb = (e: React.MouseEvent) => {
    if (!props.webConfigured) return;
    const i = WEB_CYCLE.indexOf(props.webMode);
    const next = WEB_CYCLE[(i + 1) % WEB_CYCLE.length] ?? 'off';
    props.onWebMode(next);
    tip.show(e, webLabel(next), 'left');
  };
  const toggleRag = (e: React.MouseEvent) => {
    const next = props.queryMode === 'HYBRID' ? 'UNIFIED' : 'HYBRID';
    props.onQueryMode(next);
    tip.show(e, ragLabel(next), 'left');
  };
  const toggleMind = (e: React.MouseEvent) => {
    const next = !props.openMind;
    props.onOpenMind(next);
    tip.show(e, mindLabel(next), 'left');
  };
  const toggleVerify = (e: React.MouseEvent) => {
    const next = !props.verifyMode;
    props.onVerifyMode(next);
    tip.show(e, verifyLabel(next), 'left');
  };
  const toggleVoice = (e: React.MouseEvent) => {
    const next = !props.voiceMode;
    props.onVoiceMode(next);
    tip.show(e, voiceLabel(next), 'left');
  };
  const toggleImages = (e: React.MouseEvent) => {
    const next = !props.imageRecall;
    props.onImageRecall(next);
    tip.show(e, imageLabel(next), 'left');
  };

  // ── Styles ────────────────────────────────────────────────────────────────
  const btn = (active: boolean): React.CSSProperties => ({
    width: BTN, height: BTN, borderRadius: 7, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 14, lineHeight: 1,
    background: active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)' : 'var(--bg-surface)',
    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    transition: 'all 150ms',
  });

  const panel = (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{
        display: 'flex', flexDirection: 'column', gap: 4,
        padding: `4px ${(PANEL_W - BTN) / 2}px`,
        // Centred in the frame's height rather than pinned to a corner: the panel
        // is a peer of the conversation, not a floating tool.
        justifyContent: 'center',
        // ⚠️ NO `overflow` here, on either axis. The lens picker and the settings
        // panel open SIDEWAYS out of this column (`right: calc(100% + 8px)`), and
        // CSS gives no way to clip one axis alone: setting `overflow-y: auto`
        // computes `overflow-x` to `auto` too, which sliced the settings panel
        // down to the rail's 42px and made it look empty. The height is handled
        // by the widget's minH instead — see ChatWidget.
        width: PANEL_W, height: '100%', boxSizing: 'border-box',
      }}
    >
      {/* ── Actions ────────────────────────────────────────────────────────
          The settings panel, then new conversation, new window, history. They
          used to sit in the widget header, alongside a toolbox that exposed the
          SAME thinking mode, RAG mode, web and open-mind toggles this rail
          offers in one click. Two control surfaces for one set of settings;
          this is the one that survives.

          The cog leads: it is the way into everything the rail abbreviates, so
          it reads as the column's title rather than as one more toggle. */}
      {props.toolbox}

      <button
        onClick={props.newConversation}
        onMouseEnter={e => tip.show(e, t('chat.newConversation'), 'left')}
        onMouseLeave={tip.hide}
        style={btn(false)}
      ><GlyphNewChat size={13} /></button>

      <button
        onClick={() => props.onSpawnChat?.()}
        onMouseEnter={e => tip.show(e, t('chat.newWindow'), 'left')}
        onMouseLeave={tip.hide}
        style={btn(false)}
      ><GlyphNewWindow size={13} /></button>

      <button
        onClick={() => { tip.hide(); props.onShowHistory(p => !p); }}
        onMouseEnter={e => tip.show(e, t('chat.history'), 'left')}
        onMouseLeave={tip.hide}
        style={btn(props.showHistory)}
      ><GlyphHistory size={13} /></button>

      {/* Actions above, settings below — one hairline says which is which. */}
      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 3px' }} />

      {/* Thinking mode — cycles Rigorous → Balanced → Visionary */}
      <button
        onClick={cycleMode}
        onMouseEnter={e => tip.show(e, modeLabel(props.thinkingMode), 'left')}
        onMouseLeave={tip.hide}
        style={btn(true)}
      ><GlyphMode id={mode.id} size={13} /></button>

      {/* Cognitive lens — opens the sixteen archetypes */}
      <div style={{ position: 'relative' }}>
        <button
          onClick={() => { tip.hide(); setLensOpen(o => !o); }}
          onMouseEnter={e => tip.show(e, props.mbtiLens === 'off'
            ? (t('chat.lensOffLabel') || 'No cognitive lens')
            : `${t('chat.lensTitle') || 'Lens'} — ${props.mbtiLens}`, 'left')}
          onMouseLeave={tip.hide}
          style={{ ...btn(props.mbtiLens !== 'off'), fontSize: 9, fontWeight: 700, letterSpacing: '0.02em' }}
        >{props.mbtiLens === 'off' ? '❋' : props.mbtiLens}</button>
        {lensOpen && (
          <LensPicker value={props.mbtiLens} onChange={props.onMbtiLens} onClose={() => setLensOpen(false)} t={t} />
        )}
      </div>

      {/* RAG query mode — Hybrid ↔ Unified */}
      <button
        onClick={toggleRag}
        onMouseEnter={e => tip.show(e, ragLabel(props.queryMode), 'left')}
        onMouseLeave={tip.hide}
        style={{ ...btn(false), fontSize: 12, fontWeight: 700 }}
      >{props.queryMode === 'HYBRID' ? 'H' : 'U'}</button>

      {/* Web — off → auto → on */}
      <button
        onClick={cycleWeb}
        onMouseEnter={e => tip.show(e, webLabel(props.webMode), 'left')}
        onMouseLeave={tip.hide}
        style={{ ...btn(webActive), opacity: props.webConfigured ? 1 : 0.4, cursor: props.webConfigured ? 'pointer' : 'not-allowed' }}
      ><GlyphGlobe size={13} /></button>

      {/* Open mind — on/off */}
      <button
        onClick={toggleMind}
        onMouseEnter={e => tip.show(e, mindLabel(props.openMind), 'left')}
        onMouseLeave={tip.hide}
        style={btn(props.openMind)}
      ><GlyphMind size={13} /></button>

      {/* Verified answers — on/off (doc 129) */}
      <button
        onClick={toggleVerify}
        aria-pressed={props.verifyMode}
        aria-label={verifyLabel(props.verifyMode)}
        onMouseEnter={e => tip.show(e, verifyLabel(props.verifyMode), 'left')}
        onMouseLeave={tip.hide}
        style={btn(props.verifyMode)}
      ><GlyphVerify size={13} /></button>

      {/* Voice mode — replies written for the ear + auto read-aloud */}
      <button
        onClick={toggleVoice}
        onMouseEnter={e => tip.show(e, voiceLabel(props.voiceMode), 'left')}
        onMouseLeave={tip.hide}
        style={btn(props.voiceMode)}
      ><GlyphVoice size={13} /></button>

      {/* Text size — cycles the chat zoom */}
      <button
        onClick={(e) => { cycleFontScale(); tip.show(e, `${t('chat.textSize') || 'Text size'} — ${Math.round(fontScale * 100)}%`, 'left'); }}
        onMouseEnter={e => tip.show(e, `${t('chat.textSize') || 'Text size'} — ${Math.round(fontScale * 100)}%`, 'left')}
        onMouseLeave={tip.hide}
        style={{ ...btn(fontScale !== 1), fontWeight: 700, fontSize: 13, letterSpacing: '-0.5px' }}
      >A<span style={{ fontSize: 9 }}>A</span></button>

      {/* Skills wiki — opens the Skills widget (built-in + composed skills) */}
      <button
        onClick={(e) => { window.dispatchEvent(new CustomEvent('mnemo:open-skills')); tip.show(e, t('skills.title') || 'Skills', 'left'); }}
        onMouseEnter={e => tip.show(e, t('skills.open') || 'Skills', 'left')}
        onMouseLeave={tip.hide}
        style={btn(false)}
      ><GlyphSkills size={13} /></button>

      {/* [THEIA] Image recall — on/off. OFF removes the visual channel from the
          turn (no query, no thumbnails, nothing about images in the prompt),
          it does not merely hide the results. The gallery this button used to
          open lives in the dock, where a place to GO belongs. */}
      <button
        onClick={toggleImages}
        onMouseEnter={e => tip.show(e, imageLabel(props.imageRecall), 'left')}
        onMouseLeave={tip.hide}
        style={btn(props.imageRecall)}
      ><GlyphGallery size={13} /></button>

    </div>
  );

  // The fold-out shell: [ panel ][ handle ], hinged on the chat's right edge.
  //
  // In the flow, never over it. As an overlay (`position: absolute; right: 8`)
  // it took no space in the layout, so every message and the first-run card ran
  // underneath and lost their right edge to a panel the reader could not push
  // aside. Here it costs real width when open, and a 13px handle when not.
  //
  // The panel is conditionally rendered rather than clipped to width 0: the lens
  // picker opens leftwards out of its own bounds (`right: calc(100% + 8px)`),
  // and an `overflow: hidden` wrapper would slice it in half. Only the container
  // width animates, so the conversation reflows smoothly either way.
  return (
    <div
      data-rail
      onPointerDown={e => e.stopPropagation()}
      style={{
        display: 'flex', alignSelf: 'stretch', flexShrink: 0,
        width: collapsed ? HANDLE_W : PANEL_W + HANDLE_W,
        transition: 'width 180ms ease',
        borderLeft: '1px solid var(--border-subtle)',
        background: 'var(--bg-surface)',
      }}
    >
      {!collapsed && panel}

      {/* Handle — full height, always present, the only way in and out. */}
      <button
        type="button"
        onClick={() => { tip.hide(); setCollapsedPersist(!collapsed); }}
        onMouseEnter={e => tip.show(e, collapsed
          ? (t('chat.rail_expand') || 'Quick settings')
          : (t('chat.rail_collapse') || 'Collapse'), 'left')}
        onMouseLeave={tip.hide}
        style={{
          width: HANDLE_W, flexShrink: 0, padding: 0, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'transparent', border: 'none',
          borderLeft: collapsed ? 'none' : '1px solid var(--border-subtle)',
          color: 'var(--text-muted)',
          transition: 'background 150ms, color 150ms',
        }}
        onFocus={e => (e.currentTarget.style.color = 'var(--text-primary)')}
        onBlur={e => (e.currentTarget.style.color = 'var(--text-muted)')}
      >
        <svg width="7" height="11" viewBox="0 0 7 11" fill="none" aria-hidden="true"
          style={{ transform: collapsed ? 'none' : 'rotate(180deg)', transition: 'transform 180ms ease' }}>
          <path d="M5.2 1L1.4 5.5L5.2 10" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {tip.node}
    </div>
  );
}
