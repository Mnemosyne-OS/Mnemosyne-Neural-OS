// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PinnedOrbView — the orb when it is pinned somewhere of its own (doc 156): out
 * of Mnemosyne in its own window, or fixed on Mnemosyne's screen.
 *
 * Fills its positioned parent. At rest: the orb alone, moved by its RING and
 * pressed to talk; a right click opens the host's menu. Live: the conversation
 * runs in a dark panel with a strip on top to move it by. « Orb only » (`bare`,
 * §6): no panel and no word in either state, the ring painted only under the
 * pointer, and the conversation stays the orb alone unless it needs words.
 *
 * The host decides how the ring moves the orb (its own window through main, or
 * its place on the app's screen) and what the menu offers; everything else is
 * the same orb in both places.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Square } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import ChatOrbGlyph, { IDLE_ORB_COLOR } from '../../widgets/chat/ChatOrbGlyph';
import { useThemeHex } from '../../../theme/useThemeHex';
import { OrbAuraLayer } from '../voice/OrbAuraLayer';
import { VoiceAssistant, type VoiceTurn } from '../voice/VoiceAssistant';
import { ALL_ACTIONS, requestVoiceAction } from '../../../lib/keybindings';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { useHoverLinger } from '../../../hooks/useHoverLinger';
import { FLOATING_ORB_PX, ORB_BARE_FADE_FROM, ORB_LIVE_CENTRE_Y, ORB_REST_SIZE } from '../../../../../shared/windows/floatingOrbModel';
import OrbRingTools from './OrbRingTools';
import { RING_TOOLS_LINGER_MS, type OrbRingTool } from './orbRingToolsModel';
import { onOrbListenRequested, stopOrbListen } from './orbListenStore';
import { createOrbConversationRecorder, type OrbConversationRecorder } from './orbConversationRecorder';

/** The widgets a spoken « ouvre … » may name, as on the board. */
const WIDGETS = ALL_ACTIONS.filter(a => a.group === 'widget').map(a => ({ id: a.id, label: a.label ?? a.id }));

/** One entry of the pinned orb's menu. `disabled` until the host knows enough to act. */
export interface PinnedOrbMenuItem {
  key: string;
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
}

/** How a handle moves the orb: a pointer handler (a native drag region never took in the transparent window). */
export interface OrbHandle {
  onPointerDown?: (e: ReactPointerEvent<HTMLDivElement>) => void;
}

/** What a host hands the view: how it moves, what its menu offers, and the conversation's two ends. */
export interface PinnedOrbViewProps {
  live: boolean;
  onStart: () => void;
  onEnd: () => void;
  sessionId: string;
  ring: OrbHandle;
  strip: OrbHandle;
  menu: PinnedOrbMenuItem[];
  /** « Orb only » (doc 156 §6): no panel and no word, the ring shown only under the pointer. */
  bare?: boolean;
  /**
   * No fill behind the conversation: the board shows through (Tony, 2026-10-31).
   * For the orb ON the board only; the detached window keeps its dark stage, or
   * her words would sit on whatever app is behind it.
   */
  seeThrough?: boolean;
  /** A bare conversation brought its words back (a card waits on a click, an error): the host made room. */
  needsWords?: boolean;
  onNeedsWords?: (needs: boolean) => void;
  /**
   * False for an orb that is never dragged (the one the rail calls, doc 159):
   * no move cursor and no drag hint, since a cursor that promises a move nothing
   * makes is a control that lies. Defaults to true, the two pinned orbs.
   */
  movable?: boolean;
  /** The conversation's text field, its first typed sentence, and no microphone (doc 159 C; see VoiceAssistant). */
  typedField?: boolean;
  firstUtterance?: string;
  micOff?: boolean;
  /**
   * The icons along the bottom of the ring (doc 31 §14), shown while the
   * pointer is on the ring. Where there is no ring (a conversation in its
   * panel, moved by its strip), there are no icons.
   */
  ringTools?: OrbRingTool[];
}

/**
 * Does this press belong to the ring? Not when it lands on the orb, in the
 * menu or on one of the ring's icons (they sit inside the ring and keep their
 * own press); anywhere else in it, the light behind the orb included, it moves her.
 */
function isRingPress(e: ReactPointerEvent<HTMLDivElement>): boolean {
  return e.target instanceof Element && e.target.closest('[data-orb-anchor],[role="menu"],[data-orb-tool]') === null;
}

/** The same orb in both places it is pinned: its own window, or Mnemosyne's screen. */
export function PinnedOrbView({
  live, onStart, onEnd, sessionId, ring, strip, menu, bare = false, seeThrough = false, needsWords = false, onNeedsWords, movable = true,
  typedField = false, firstUtterance, micOff = false, ringTools,
}: PinnedOrbViewProps) {
  const moveCursor = movable ? 'move' : 'default';
  const { t, lang } = useI18n();
  // The orb at rest wears the theme's accent (resolved to hex: the light derives alpha from it).
  const { '--accent': idleOrbColor } = useThemeHex({ '--accent': IDLE_ORB_COLOR });
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Escape, or a press anywhere else (on the board, for the orb fixed on the screen).
  useDismissOnOutside(menuOpen, () => setMenuOpen(false), [rootRef]);
  // [DOC-31 §14] One microphone, one sidecar stream: a conversation that opens
  // ends the continuous listen (its note keeps everything heard so far).
  useEffect(() => { if (live) stopOrbListen('conversation'); }, [live]);
  // [DOC-31 §14.12] And the other way round, whoever asked for the listen (her
  // own icon, or the chat's far view, which has no conversation to end): a
  // listen that starts ends the conversation running here. Two listeners in
  // one window would have the newer one silence this one without a word.
  // [§14.14] On the request's edge, never on the `starting` phase: pressed
  // while a listen was still starting, she ended the conversation just opened.
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => onOrbListenRequested(() => { if (liveRef.current) endRef.current(); }), []);
  // One conversation, one file in the conversation store and its mirror in
  // memory, as the chat does (orbConversationRecorder). Its end writes what is
  // still pending: « Terminer », a goodbye, or the window closing.
  // [DOC-178 §9] A write that did not reach the disk is said on screen. Only
  // the file: the mirror in memory may wait for the voice to let go of the card.
  const [notSaved, setNotSaved] = useState(false);
  const recorderRef = useRef<OrbConversationRecorder | null>(null);
  useEffect(() => {
    if (!live) return;
    setNotSaved(false);
    const recorder = createOrbConversationRecorder({ onSaveState: saved => setNotSaved(!saved) });
    recorderRef.current = recorder;
    return () => {
      recorder.flush();
      if (recorderRef.current === recorder) recorderRef.current = null;
    };
  }, [live]);
  const onRecord = useCallback((turn: VoiceTurn) => { recorderRef.current?.record(turn); }, []);
  // « Orb only » has no word to say it with: an unsaved conversation brings
  // the words back, as an error of the session does. The session's own report
  // and this one are folded into the one answer the host hears, so neither
  // overwrites the other.
  const notSavedShown = bare && live && notSaved;
  const sessionNeedsRef = useRef(false);
  const notSavedShownRef = useRef(false);
  const onNeedsWordsRef = useRef(onNeedsWords);
  onNeedsWordsRef.current = onNeedsWords;
  const onSessionNeedsWords = useCallback((needs: boolean) => {
    sessionNeedsRef.current = needs;
    onNeedsWordsRef.current?.(needs || notSavedShownRef.current);
  }, []);
  useEffect(() => {
    if (!notSavedShown && !notSavedShownRef.current) return;
    notSavedShownRef.current = notSavedShown;
    onNeedsWordsRef.current?.(sessionNeedsRef.current || notSavedShown);
  }, [notSavedShown]);
  // [DOC-31 §14] The pointer is on the ring: its icons show. [§14.4] Leaving it
  // hides them only RING_TOOLS_LINGER_MS later: the way to an icon crosses a gap
  // that is not the ring (useHoverLinger, shared with the chat's far view).
  const { hovered: ringHover, ...hover } = useHoverLinger(RING_TOOLS_LINGER_MS);
  const tools = ringTools && ringTools.length > 0 ? <OrbRingTools tools={ringTools} hovered={ringHover} /> : null;

  // Without words there is no « Terminer » on screen: the menu offers it.
  const wordless = bare && !needsWords;
  const items: PinnedOrbMenuItem[] = live && wordless
    ? [...menu, { key: 'end', label: t('voice.floatOrb.endTalk'), icon: <Square size={11} />, onSelect: onEnd }]
    : menu;
  const pills = items.map(item => (
    <button
      key={item.key}
      role="menuitem"
      disabled={item.disabled}
      onClick={e => { e.stopPropagation(); if (item.disabled) return; setMenuOpen(false); item.onSelect(); }}
      style={item.disabled ? { ...menuPill, opacity: 0.45, cursor: 'default' } : menuPill}
    >
      {item.icon} {item.label}
    </button>
  ));

  if (live) {
    // One tree for both looks: a switch between them (the person's toggle, or
    // words coming back for a card) restyles it and never remounts the session.
    return (
      <div
        ref={rootRef}
        data-testid="pinned-orb-live"
        // The menu stays reachable while she talks: without this the right click
        // went nowhere once a conversation had started (field 2026-10-14).
        // [DOC-31 §14.14] Except on an icon of her row: there the icon's own
        // right click is its choices, as at rest (OrbRingTools).
        onContextMenuCapture={e => {
          if (e.target instanceof Element && e.target.closest('[data-orb-tool]')) return;
          e.preventDefault(); e.stopPropagation(); setMenuOpen(true);
        }}
        style={wordless
          ? bareStage
          : { position: 'absolute', inset: 0, borderRadius: 22, overflow: 'hidden', background: seeThrough ? 'transparent' : 'var(--voice-stage)' }}
      >
        <div onPointerDown={wordless ? undefined : strip.onPointerDown} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 10, zIndex: 2, cursor: moveCursor }} />
        {/* Without words the ring is a disc of her size, UNDER the session: a
            press on the orb stays the orb's, a press around it moves her. */}
        {wordless ? (
          <div
            data-testid="orb-ring"
            className="pinned-orb-ring-bare"
            onPointerDown={e => { if (isRingPress(e)) ring.onPointerDown?.(e); }}
            {...hover}
            style={{ ...ringDisc, cursor: moveCursor }}
          >
            {tools}
          </div>
        ) : null}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
          <VoiceAssistant
            open
            variant="inline"
            sessionId={sessionId}
            orbSize={FLOATING_ORB_PX}
            onClose={onEnd}
            lang={lang}
            widgets={WIDGETS}
            onAction={requestVoiceAction}
            onRecord={onRecord}
            bare={bare}
            onNeedsWords={onNeedsWords ? onSessionNeedsWords : undefined}
            typedField={typedField}
            firstUtterance={firstUtterance}
            micOff={micOff}
          />
        </div>
        {notSaved && !wordless && (
          <div role="alert" data-testid="orb-not-saved" style={notSavedLine}>
            {t('voice.floatOrb.notSaved')}
          </div>
        )}
        {menuOpen && (
          <div
            role="menu"
            aria-label={t('voice.floatOrb.menu')}
            onClick={() => setMenuOpen(false)}
            style={wordless
              ? { ...ringDisc, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, zIndex: 3 }
              : { position: 'absolute', inset: 0, zIndex: 3, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: 6, paddingTop: ORB_LIVE_CENTRE_Y - 24, background: 'var(--voice-scrim)' }}
          >
            {pills}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={rootRef} style={bare ? bareStage : { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {/* [DOC-31 §14.14] Her light centred on her by layout, a sphere turning:
          the measured one was drawn beside her on the board (field 2026-10-16). */}
      <OrbAuraLayer rest phase="idle" color={idleOrbColor} around={FLOATING_ORB_PX + 8} listenStore />
      {/*
        The ring: the one place the orb is moved by, a disc you can see. The orb
        and the menu sit INSIDE it: a press on them bubbles here and is told
        apart by its target, so only the ring itself starts a drag (field
        2026-10-14: the ring was first a native drag region, which swallowed
        the orb's clicks, then never moved this transparent window at all).
      */}
      <div
        data-testid="orb-ring"
        // A press on the orb or a menu item bubbles here: only the ring itself starts a drag.
        onPointerDown={e => { if (isRingPress(e)) ring.onPointerDown?.(e); }}
        {...hover}
        // « Orb only » shows no word, not even a tooltip; the ring appears under the pointer (globals.css).
        className={bare ? 'pinned-orb-ring-bare' : undefined}
        title={bare || !movable ? undefined : t('voice.floatOrb.drag')}
        style={{
          // A visible disc, not a transparent band: the white rim people grab is
          // the orb's own skin, inside the button, and moves nothing.
          // Bare: a disc of her size in the middle of a window made for her light.
          ...(bare ? ringDisc : { position: 'absolute', inset: 0, borderRadius: '50%' }), cursor: moveCursor,
          ...(bare ? {} : { background: 'var(--voice-orb-ring)', border: '2px solid var(--voice-orb-ring-edge)' }),
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <button
          data-orb-anchor
          onClick={() => { setMenuOpen(false); onStart(); }}
          onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setMenuOpen(true); }}
          aria-label={t('voiceAgent.tapToSpeak')}
          title={bare ? undefined : t('voiceAgent.tapToSpeak')}
          style={{
            position: 'relative',
            width: FLOATING_ORB_PX + 8, height: FLOATING_ORB_PX + 8, borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 0, border: 'none', cursor: 'pointer', background: 'transparent',
            boxShadow: `0 0 24px ${idleOrbColor}55`,
          }}
        >
          <ChatOrbGlyph size={FLOATING_ORB_PX} />
        </button>
        {menuOpen && (
          <div
            role="menu"
            aria-label={t('voice.floatOrb.menu')}
            onClick={() => setMenuOpen(false)}
            onContextMenu={e => e.preventDefault()}
            // A press beside the pills lands here, not on the ring: it closes the menu, never moves the orb.
            style={ringMenu}
          >
            {pills}
          </div>
        )}
        {tools}
      </div>
    </div>
  );
}

/**
 * « Orb only » (doc 156 §6): her light fades out before the window's edge, so
 * no size ever draws a square (field 2026-10-14: « cet effet carré »). The
 * mask is on the box that holds the light AND the orb (OrbAura finds the orb in
 * its own parent), opaque out to ORB_BARE_FADE_FROM of the half-side, where the
 * orb and her ring are far inside. The box takes no click: only the ring, the
 * orb and the menu do, so the app behind keeps the rest.
 */
const BARE_FADE = `radial-gradient(circle closest-side, black ${ORB_BARE_FADE_FROM * 100}%, transparent 100%)`;
const bareStage: CSSProperties = {
  position: 'absolute', inset: 0, pointerEvents: 'none',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  maskImage: BARE_FADE, WebkitMaskImage: BARE_FADE,
};

/** The ring of a bare orb: a disc of her rest size, centred, the only part of the box that takes a press. */
const ringDisc: CSSProperties = {
  position: 'absolute', left: '50%', top: '50%',
  width: ORB_REST_SIZE, height: ORB_REST_SIZE, marginLeft: -ORB_REST_SIZE / 2, marginTop: -ORB_REST_SIZE / 2,
  borderRadius: '50%', pointerEvents: 'auto',
};

/** The menu laid over the orb's disc, at rest and in a conversation without words. */
const ringMenu: CSSProperties = {
  position: 'absolute', inset: 0, borderRadius: '50%',
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6,
};

/** The line that says a write did not reach the disk: under the strip, taking no press. */
const notSavedLine: CSSProperties = {
  position: 'absolute', top: 14, left: 12, right: 12, zIndex: 2, pointerEvents: 'none',
  padding: '4px 10px', borderRadius: 8, fontSize: 11, textAlign: 'center',
  background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', color: 'var(--accent-danger-text)',
};

const menuPill: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, maxWidth: 156,
  padding: '6px 10px', borderRadius: 999, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  boxShadow: '0 6px 20px rgba(0,0,0,0.4)',
};
