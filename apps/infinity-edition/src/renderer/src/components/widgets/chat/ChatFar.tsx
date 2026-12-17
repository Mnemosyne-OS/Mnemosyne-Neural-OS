// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatFar — the chat window, from across the board: her orb, and a way in.
 *
 * A conversation is the one thing on this canvas that genuinely cannot be read
 * at a distance. Scaling the text down does not make it a summary, it makes it
 * grey lines. So the far view stops trying to show the conversation and shows
 * the ASSISTANT instead: the orb you chose in Settings, breathing. No line of
 * text under it: the words are read by zooming in on the chat.
 *
 * Pressing it starts a spoken conversation IN PLACE. Not the fullscreen
 * assistant, which hides the whole app while it runs (that is a place you go);
 * this one lives in the widget, so the canvas stays yours while you talk — you
 * can pan, move stickers, open a vault, and keep the conversation running in
 * the corner of the board.
 *
 * The words of that conversation are NOT drawn here: they go to the chat as
 * messages with a voice pill, and zooming in on the window reads them. Zoomed
 * in, this component stays mounted as a single row (`compact`) on top of the
 * chat, which is what keeps the session alive across the zoom.
 *
 * At rest, the light chosen in Settings › Voice can breathe behind her, when
 * « also at rest » is on (off by default: it read as strange on the board,
 * field 2026-10-14). OrbAuraLayer paints it at 30 frames a second, and it
 * stops with the far view.
 *
 * At rest, the orb's ring row sits under her (doc 59 §6.11, the row of doc 31
 * §14): shown while the pointer is on the far view and 1.5 s after it leaves,
 * a held icon offering its choices. The host hands the icons (useChatFarTools);
 * the row is the orb's own component, scaled to her size.
 */
import { useState, useEffect, useRef } from 'react';
import ChatOrbGlyph, { IDLE_ORB_COLOR } from './ChatOrbGlyph';
import { useThemeHex } from '../../../theme/useThemeHex';
import { readLicenseVerdict } from '../wallet/walletShared';
import { farOrbRoom, farOrbSize, farToolsScale } from './orbSizing';
import { HEADER_H } from '../widgetShellInteraction';
import { VoiceAssistant } from '../../shell/voice/VoiceAssistant';
import { OrbAuraLayer } from '../../shell/voice/OrbAuraLayer';
import OrbPinMenu from '../../shell/floatingOrb/OrbPinMenu';
import { LocalLoadModal } from './ChatModelPill';
import type { ModelOption } from './chatModelOptions';
import OrbRingTools from '../../shell/floatingOrb/OrbRingTools';
import { RING_TOOLS_LINGER_MS, type OrbRingTool } from '../../shell/floatingOrb/orbRingToolsModel';
import { onOrbListenRequested, orbListenState, stopOrbListen } from '../../shell/floatingOrb/orbListenStore';
import { ORB_REST_SIZE } from '../../../../../shared/windows/floatingOrbModel';
import { useHoverLinger } from '../../../hooks/useHoverLinger';
import type { VoiceActionItem } from '../../shell/voice/voiceCommands';
import type { VoiceTurn } from '../../shell/voice/VoiceAssistant';

export interface ChatFarProps {
  /** The chat window this view belongs to: its orb menu can keep it on top. */
  widgetId?: string;
  /** Whether the spoken conversation is running in this widget. */
  voiceOpen: boolean;
  onStartVoice: () => void;
  onCloseVoice: () => void;
  /** Actions the spoken session may run ("open the notes"). */
  voiceActions: VoiceActionItem[];
  onVoiceAction: (id: string, opts?: { open?: boolean }) => void;
  /** Each spoken turn, for the chat to write as a message. */
  onVoiceTurn: (turn: VoiceTurn) => void;
  /** Zoomed in: the running session as one row over the chat. */
  compact?: boolean;
  /** The icons under her at rest (doc 59 §6.11), shown on hover. None: no row. */
  tools?: OrbRingTool[];
  lang: string | undefined;
  t: (key: string) => string;
}

export default function ChatFar({
  widgetId, voiceOpen, onStartVoice, onCloseVoice, voiceActions, onVoiceAction, onVoiceTurn,
  compact = false, tools, lang, t,
}: ChatFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  // The orb at rest wears the theme's accent (resolved to hex: the light derives alpha from it).
  const { '--accent': idleOrbColor } = useThemeHex({ '--accent': IDLE_ORB_COLOR });
  const [box, setBox] = useState({ w: 0, h: 0 });
  /** The orb's right-click menu, at the screen point of the press. */
  const [pinMenu, setPinMenu] = useState<{ x: number; y: number } | null>(null);
  // [doc 31 §14.15] A local model picked in the orb's menu: its loading ritual, drawn here (the menu has closed).
  const [loadTarget, setLoadTarget] = useState<ModelOption | null>(null);
  // [DOC-59 §6.11] The pointer is on the far view: the row shows, and stays
  // RING_TOOLS_LINGER_MS after it leaves (the way to an icon crosses the gap).
  const hover = useHoverLinger(RING_TOOLS_LINGER_MS);
  // [DOC-31 §14.14] One microphone, the other way round: a listen asked for
  // from another orb (the one fixed on the screen) ends the spoken session
  // running here, zoomed in or not, as it ends the called orb's (§14.12). On
  // the request's edge: a session opened while a listen starts is not ended.
  const voiceOpenRef = useRef(voiceOpen);
  voiceOpenRef.current = voiceOpen;
  const closeVoiceRef = useRef(onCloseVoice);
  closeVoiceRef.current = onCloseVoice;
  useEffect(() => onOrbListenRequested(() => { if (voiceOpenRef.current) closeVoiceRef.current(); }), []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // The orb takes the room it can without crowding the line under it — and it
  // has no upper cap. There used to be one at 220px, which meant the window
  // stopped having any effect on her past about 400px wide: you resized the box
  // and nothing happened (field 2026-08-28, Tony: "ça redimensionne le widget
  // mais pas l'orbe, aucun contrôle dessus"). The handles ARE the control.
  // [DOC-59 §6.11] With a row over her, she is sized and laid out under the
  // title bar, which fades in over the window's top on the same hover.
  const hasTools = !!tools && tools.length > 0;
  const orbPx = compact ? COMPACT_ORB_PX : farOrbSize(hasTools ? farOrbRoom(box, HEADER_H) : box);

  if (voiceOpen) {
    // Same element at the same place whether compact or not: React keeps the
    // session (mic, history, the turn in flight) across the zoom.
    return (
      <div ref={rootRef} style={compact ? compactRootStyle : rootStyle} data-testid="chat-far">
        <VoiceAssistant
          open
          variant="inline"
          compact={compact}
          onTurn={onVoiceTurn}
          sessionId="chat-canvas"
          orbSize={orbPx}
          onClose={onCloseVoice}
          lang={lang}
          widgets={voiceActions}
          onAction={onVoiceAction}
        />
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      style={hasTools ? { ...rootStyle, paddingTop: ROOT_PAD + HEADER_H } : rootStyle}
      data-testid="chat-far"
      onPointerEnter={hasTools ? hover.onPointerEnter : undefined}
      onPointerLeave={hasTools ? hover.onPointerLeave : undefined}
    >
      <OrbAuraLayer rest phase="idle" color={idleOrbColor} />
      {/* Her and her row: the row is a sibling of the button (a button cannot
          hold buttons), centred on her and scaled to her size. */}
      <div style={{ position: 'relative', width: orbPx + 8, height: orbPx + 8, flexShrink: 0 }}>
      <button
        onClick={() => {
          // One microphone: talking to her ends the listen her row may have started.
          if (orbListenState().phase !== 'off') stopOrbListen('conversation');
          onStartVoice();
        }}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setPinMenu({ x: e.clientX, y: e.clientY }); }}
        data-orb-anchor
        aria-label={t('voiceAgent.tapToSpeak')}
        title={t('voiceAgent.tapToSpeak')}
        style={{
          position: 'relative',
          width: orbPx + 8, height: orbPx + 8, borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: 0, border: 'none', cursor: 'pointer',
          background: 'transparent',
          boxShadow: `0 0 48px ${idleOrbColor}44`,
          animation: 'assistantOrbIdle 3s ease-in-out infinite',
          flexShrink: 0,
        }}
      >
        {/* Same orb as the rolled-up window: the one you press is the one you
            recognise on the board. */}
        <ChatOrbGlyph size={orbPx} />
        <DegradedPip orbPx={orbPx} t={t} />
      </button>
      {tools && tools.length > 0 && (
        <div
          data-testid="chat-far-ring"
          style={{
            ...ringLayerStyle,
            transform: `translate(-50%, -50%) scale(${farToolsScale(orbPx, ORB_REST_SIZE)})`,
          }}
        >
          {/* The choices of a held icon open at screen size, out of the plane:
              drawn on the plane they would be painted at the board's zoom. */}
          <OrbRingTools tools={tools} hovered={hover.hovered} menuAt="screen" />
        </div>
      )}
      </div>
      {pinMenu && <OrbPinMenu x={pinMenu.x} y={pinMenu.y} widgetId={widgetId} onClose={() => setPinMenu(null)} onPickLocal={setLoadTarget} />}
      {loadTarget && <LocalLoadModal option={loadTarget} t={t} onDone={() => setLoadTarget(null)} onClose={() => setLoadTarget(null)} />}

    </div>
  );
}

/** The orb's diameter in the row over the zoomed-in chat. */
const COMPACT_ORB_PX = 26;

/**
 * The ring row's box: the summoned orb's rest disc, centred on her and scaled
 * to her size. It takes no press itself, only its icons do.
 */
const ringLayerStyle: React.CSSProperties = {
  position: 'absolute', left: '50%', top: '50%',
  width: ORB_REST_SIZE, height: ORB_REST_SIZE,
  pointerEvents: 'none',
};


const compactRootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', flexShrink: 0, width: '100%',
};

/** The far view's inner margin. */
const ROOT_PAD = 14;

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
  gap: 14, flex: 1, minHeight: 0, width: '100%',
  // Positioned: the light behind the orb fills this box.
  position: 'relative',
  padding: ROOT_PAD, overflow: 'hidden', background: 'transparent',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};

/**
 * The mark that says this voice is not the whole voice.
 *
 * Without a licence `feature.localTts` refuses, so the cloned and neural voices
 * — the ones worth choosing — are off and the session falls back to the
 * system's. That is a real difference in what she sounds like, and it belongs
 * ON the thing it affects: a person about to speak to her is the only person
 * for whom this is worth saying, and the wallet is not where they are looking.
 *
 * ⚠️ It appears ONLY on a definitive `inactive`. `readLicenseVerdict` returns
 * `unknown` when the wallet has never resolved one, and a pip on `unknown`
 * would accuse someone of being unlicensed because they never opened a widget.
 *
 * Deliberately a pip and not a banner: this is a hint to follow when curious,
 * not an interruption of the thing you came to do.
 */
function DegradedPip({ orbPx, t }: { orbPx: number; t: (key: string) => string }) {
  const [verdict, setVerdict] = useState(readLicenseVerdict);

  // The wallet writes the key; this window may be open long before that lands.
  useEffect(() => {
    const sync = () => setVerdict(readLicenseVerdict());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  if (verdict !== 'inactive') return null;
  const size = Math.max(10, Math.round(orbPx * 0.13));
  return (
    <span
      title={t('wallet.far.degradedWhat')}
      aria-label={t('wallet.far.degraded')}
      style={{
        position: 'absolute',
        top: '6%', right: '6%',
        width: size, height: size, borderRadius: '50%',
        background: 'var(--accent-warning-text)',
        border: '2px solid var(--bg-panel)',
        pointerEvents: 'auto',
      }}
    />
  );
}
