// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SummonedOrb — the orb the rail's bottom-left button calls onto the board
 * (doc 159 lots A and D). While she talks she publishes the box she covers, so
 * what she opens lands beside her (§7), and a help card sits beside her (§8,
 * §12), never on the rail nor on her answer, where the person dragged it.
 *
 * Tony, 2026-10-15: the empty-desk line had no place left next to the new orb;
 * the button should make the orb appear with her light, and windows should open
 * by voice. The full-screen assistant could not do that: it hides the whole app
 * (`#root` display none) behind a 0.92 veil, so a window opened by voice opened
 * where nobody could see it. This is the orb fixed on the screen (PinnedOrbView,
 * doc 156 lot 3) without the pin: called, then gone when the conversation ends.
 *
 * - Called: the conversation starts at once, the press on the button is the
 *   gesture that opens the microphone.
 * - An empty desktop (Tony, the same day): she rests in the middle with the
 *   microphone CLOSED, until a press on her or on the button.
 * - Never two orbs: an orb already fixed on this screen answers the call itself
 *   (SCREEN_ORB_START_EVENT), and a pinned orb, here or over every app, means no
 *   resting one in the middle.
 * - Her place follows the board (summonedOrbCentre) until the person drags her
 *   by her ring (doc 159 §10, Tony 2026-10-15: « faut pouvoir déplacer
 *   l'orbe »): then she stays where she was left (summonedOrbPlaceStore), and
 *   her right click puts her back. What she opens follows: the box she
 *   publishes is the one she is drawn in, wherever that is.
 *
 * - She and her card live in the free area (orbHelpPlacement, doc 159 §12): the
 *   window minus the title bar and the rail's band. Pushed back inside the
 *   WINDOW, her live box sat on a rail docked at the bottom, and so did the card.
 *
 * Portaled to <body>, like ScreenOrb: anything rendered inside the board is
 * painted at the board's zoom.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp, Eye, EyeOff, Keyboard, LocateFixed, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { ORB_REST_SIZE, orbCentreOf, orbWindowBounds, type OrbShape } from '../../../../../shared/windows/floatingOrbModel';
import { PinnedOrbView, type PinnedOrbMenuItem } from './PinnedOrbView';
import { SCREEN_ORB_START_EVENT, useScreenOrb } from './screenOrbStore';
import { useOrbPin } from './useOrbPin';
import { useOrbBare } from './orbBareStore';
import { useOrbTyped } from './orbTypedStore';
import { useOrbHelpSwitch } from './useOrbHelpSwitch';
import { useSummonedOrbPlace } from './summonedOrbPlaceStore';
import PlacedOrbHelpCard from './PlacedOrbHelpCard';
import { useOrbRingTools } from './useOrbRingTools';
import { ORB_KEEP_EVENT, summonedOrbCentre, summonedOrbPlan, type SummonedOrbPlan } from './summonedOrbModel';
import { useOrbListenActive } from './orbListenStore';
import { orbFreeArea } from './orbHelpPlacement';
import { RING_TOOLS_ROOM_ABOVE, restBoxWithin, ringRowArea } from './orbRingToolsModel';
import OrbWelcomeCards from './OrbWelcomeCards';
import { useNavSide } from '../../../theme/useNavSide';
import { setOrbZone } from '../../canvas/canvasPan';
import { setBodyInteracting } from '../../widgets/widgetShellInteraction';
import { detachOrb, useOrbAttachment } from './orbAttachStore';
import { useAssistantName } from '../../../hooks/useAssistantName';
import OrbTypedField from '../voice/OrbTypedField';
import { resolveEngine } from '../voice/useConversationListen';
import { peekWakeSentence, takeWakeSentence, useWakeSeq } from '../../../lib/wake/wakeHandoff';
import { isScenarioRunning, subscribeScenarioRunning } from '../../../lib/scenarios/scenarioEvents';

/**
 * Can she hear on this machine? `unknown` until the probe answers, and when it
 * fails: an unknown is not a no, so it forces nothing (the listen itself will
 * say what is wrong).
 */
type Hearing = 'unknown' | 'none' | 'ready';

/** Above the plane's windows and the cockpit cards (9150), under the nav rail (11000): ScreenOrb's level. */
const SUMMONED_ORB_Z = 9200;

export interface SummonedOrbProps {
  /** The conversation is asked for: by the rail's button, or by a press on her at rest. */
  summoned: boolean;
  /** The desktop is empty and nothing else holds its middle: she rests there. */
  atRest: boolean;
  /** The desktop is empty: the middle of the window, else the bottom centre. */
  centred: boolean;
  /** A press on the resting orb asks for the conversation. */
  onSummon: () => void;
  /** The conversation ended (Escape, « termine », the menu, another session took the microphone). */
  onDismiss: () => void;
  /**
   * A listen kept her on a board that has windows (doc 31 §14.5): her menu
   * offers « Ranger l'orbe », which calls this. Absent: not offered.
   */
  onPutAway?: () => void;
  /**
   * Her ring's « Fermer l'orbe » (doc 31 §14.9): the board's own way to put her
   * away, offered only where it changes something. Absent: no icon.
   */
  onClose?: () => void;
}

/** The called orb with her help card, or nothing (summonedOrbPlan decides). */
export default function SummonedOrb({ summoned, atRest, centred, onSummon, onDismiss, onPutAway, onClose }: SummonedOrbProps) {
  const { t } = useI18n();
  const { place } = useScreenOrb();
  const pin = useOrbPin();
  const { bare, setBare } = useOrbBare();
  const { typed: typedChosen, setTyped } = useOrbTyped();
  const attached = useOrbAttachment();
  /** A bare conversation brought its words back (a card waits on a click, an error). */
  const [needsWords, setNeedsWords] = useState(false);
  const [hearing, setHearing] = useState<Hearing>('unknown');
  /**
   * A sentence typed while she rested: the first turn of the conversation it
   * opens. Or the sentence a wake word handed over (doc 165 §5), peeked at
   * mount so her first render already has it (taken in the effect below).
   */
  const [firstTyped, setFirstTyped] = useState<string | undefined>(() => peekWakeSentence() ?? undefined);
  /** Bumped to start a fresh conversation for a wake that came while one was open. */
  const [session, setSession] = useState(0);
  // [DOC-159 §8, §12] The help card: « Ne plus afficher » is written, « Fermer »
  // is not and lasts until the app restarts: she is unmounted between two
  // calls, so a state of hers would bring the card back at every call. Its
  // place and drag live in PlacedOrbHelpCard, shared with the pinned orb.
  const help = useOrbHelpSwitch();
  const { side: navSide } = useNavSide();
  // [DOC-159 §10] Where the person put her, and her centre while a drag is in flight.
  const { place: placed, setPlace: setPlaced } = useSummonedOrbPlace();
  // The drag moves this layer by transform, outside React: re-rendering the
  // whole assistant on every pointermove is what made her stutter (2026-10-21).
  const moverRef = useRef<HTMLDivElement>(null);
  /** Removes a drag's window listeners; also run if she leaves mid-drag. */
  const endDragRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { endDragRef.current?.(); }, []);

  // [DOC-159 C] No speech engine: the field shows whatever the choice says, and
  // the microphone stays shut. Asked again at every call, since an engine
  // installed in the meantime must be heard on the next one.
  useEffect(() => {
    let alive = true;
    withIpcTimeout(resolveEngine(), 'orb.speechEngine')
      .then(engine => { if (alive) setHearing(engine ? 'ready' : 'none'); })
      .catch(err => {
        console.warn('[orb] could not tell whether a speech engine is installed — nothing forced:', err instanceof Error ? err.message : err);
        if (alive) setHearing('unknown');
      });
    return () => { alive = false; };
  }, [summoned]);
  const micOff = hearing === 'none';
  const typed = typedChosen || micOff;
  const [view, setView] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));

  // The host's callbacks change identity on every render of the board. The
  // session's « one microphone » effect depends on its onClose, so a fresh
  // identity each render would claim and release the microphone in a loop.
  const summonRef = useRef(onSummon);
  const dismissRef = useRef(onDismiss);
  summonRef.current = onSummon;
  dismissRef.current = onDismiss;
  const start = useCallback(() => summonRef.current(), []);
  const end = useCallback(() => dismissRef.current(), []);

  // [DOC-164 §4] A scenario's panel takes the middle of the board while it runs.
  const displaced = useSyncExternalStore(subscribeScenarioRunning, isScenarioRunning);
  const plan = summonedOrbPlan({
    summoned, atRest,
    screenPinned: place.open,
    floatingPinned: pin.mode === 'desktop',
    displaced,
  });
  // She leaves the board (put away, or the full screen takes her place): the
  // app's attachment ends with her, or it would keep routing with no chip on
  // screen to say so. The TRANSITION only: at her first render after a summon
  // the plan may not be shown yet, and that is not a leaving.
  const shownRef = useRef(false);
  useEffect(() => {
    const shown = plan === 'rest' || plan === 'live';
    // Handed to the orb fixed on the screen: that orb has no chip, so no
    // attachment either (it would route with nothing to say so or to undo it).
    if ((shownRef.current && !shown) || plan === 'handOff') detachOrb();
    shownRef.current = shown;
  }, [plan]);
  // [DOC-31 §14.5, §14.14] A listen keeps her on the board once it is over, but
  // only once she was SHOWN with it. Run from the orb fixed on the screen or with
  // the orb out of Mnemosyne, it never drew her: kept anyway, she came up on a
  // board full of windows the moment that other orb was closed.
  // Her plan reads « not out » until main has answered (useFloatingOrb starts
  // at null on every mount), so she waits for that answer: kept in that instant,
  // she was kept for an orb that was out all along. A main that cannot answer is
  // an unknown, not « hidden »: she is kept then, or stopping would put her away.
  const listening = useOrbListenActive();
  const shown = plan === 'rest' || plan === 'live';
  const pinKnown = pin.mode !== null || pin.unreadable;
  useEffect(() => {
    if (listening && shown && pinKnown) window.dispatchEvent(new CustomEvent(ORB_KEEP_EVENT));
  }, [listening, shown, pinKnown]);

  const pinnedElsewhere = place.open || pin.mode === 'desktop';
  // [DOC-31 §14.14] Taken OUT of Mnemosyne from elsewhere while she talks (the chat's
  // « Sortir »): her plan stays `live` (a call from here still talks here, doc
  // 156 §1.3), so the hidden rule below never sees it, and two orbs talked at
  // once. Read on the EDGE of a known « in » turning « out »: main's first answer
  // after she mounted is not a move, or the rail's call with the orb already
  // out would end at once.
  const outKnown = pin.mode === null ? null : pin.mode === 'desktop';
  const prevOutRef = useRef<boolean | null>(null);
  useEffect(() => {
    const was = prevOutRef.current;
    prevOutRef.current = outKnown;
    if (outKnown === true && was === false && plan === 'live') dismissRef.current();
  }, [outKnown, plan]);
  // [DOC-31 §14.14] Hidden on the board by an orb pinned from elsewhere (the
  // chat's menu) while she was shown: she is replaced, as her own « détacher »
  // ends her. Kept, she came back resting on a board full of windows once that
  // orb was closed. « Shown » means with main's answer in: mounted on a relayed
  // « keep » while the floating orb closes, she may hear « still out » once,
  // and that is not a move she saw.
  // An orb fixed on this screen takes the call: start hers, and this call is
  // done. Unless the screen was pinned DURING her conversation (her « détacher ›
  // Fixer à l'écran », the chat's menu): the conversation ends here, and nobody
  // pressed the pinned orb, so its microphone stays shut.
  const prevPlanRef = useRef<SummonedOrbPlan | null>(null);
  const shownKnownRef = useRef(false);
  useEffect(() => {
    const was = prevPlanRef.current;
    const wasShownKnown = shownKnownRef.current;
    prevPlanRef.current = plan;
    shownKnownRef.current = (plan === 'rest' || plan === 'live') && pinKnown;
    if (plan === 'hidden' && pinnedElsewhere && wasShownKnown) {
      dismissRef.current();
      return;
    }
    if (plan !== 'handOff') return;
    if (was !== 'live') window.dispatchEvent(new CustomEvent(SCREEN_ORB_START_EVENT));
    dismissRef.current();
  }, [plan, pinnedElsewhere, pinKnown]);

  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Words that came back, and a typed first sentence, belong to the conversation that had them.
  useEffect(() => {
    if (plan === 'live') return;
    setNeedsWords(false);
    setFirstTyped(undefined);
  }, [plan]);

  // Typed at rest: that sentence opens the conversation in place of a listen.
  const sendAtRest = useCallback((text: string) => {
    setFirstTyped(text);
    summonRef.current();
  }, []);

  const menu = useMemo<PinnedOrbMenuItem[]>(() => [
    { key: 'bare', label: bare ? t('voice.floatOrb.showWords') : t('voice.floatOrb.bare'), icon: bare ? <Eye size={13} /> : <EyeOff size={13} />, onSelect: () => setBare(!bare) },
    // Forced on where she cannot hear: a switch that changes nothing on screen is not offered.
    ...(micOff ? [] : [{
      key: 'typed',
      label: typedChosen ? t('voice.floatOrb.typedHide') : t('voice.floatOrb.typedShow'),
      icon: <Keyboard size={13} />,
      onSelect: () => setTyped(!typedChosen),
    }]),
    // Only once she has been moved: a « put back » that changes nothing is not offered.
    ...(placed ? [{
      key: 'home',
      label: t('voice.floatOrb.putBack'),
      icon: <LocateFixed size={13} />,
      onSelect: () => setPlaced(null),
    }] : []),
    // [DOC-31 §14.14] The card is text: « orbe seule » shows none in a conversation,
    // but at rest the help is offered (Tony, 2026-10-16: the card must come on a new desktop).
    ...(bare && plan === 'live' ? [] : [{
      key: 'help',
      label: help.shown ? t('voice.help.menuHide') : t('voice.help.menuShow'),
      icon: <CircleHelp size={13} />,
      onSelect: help.toggle,
    }]),
    // [DOC-31 §14.5] Kept on screen by a listen that has ended: the way to put her away.
    ...(onPutAway ? [{
      key: 'putAway',
      label: t('voice.floatOrb.putAway'),
      icon: <X size={13} />,
      onSelect: onPutAway,
    }] : []),
  ], [t, bare, plan, setBare, micOff, typedChosen, setTyped, help.shown, help.toggle, placed, setPlaced, onPutAway]);

  const live = plan === 'live';
  // [DOC-165 §5] A confirmed wake. Its sentence opens the conversation, whole
  // (name included), the way a typed one does. A conversation already open and
  // waiting for a tap starts over, so the sentence is its first turn rather
  // than lost; a name said alone starts a fresh listen.
  const wakeSeq = useWakeSeq();
  const seenWake = useRef(peekWakeSentence() !== null ? wakeSeq - 1 : wakeSeq);
  const wasLive = useRef(false);
  useEffect(() => {
    if (wakeSeq === seenWake.current) { wasLive.current = live; return; }
    if (!live) return; // the board summons her; this runs again once she is live
    seenWake.current = wakeSeq;
    const sentence = takeWakeSentence();
    const before = wasLive.current;
    wasLive.current = true;
    if (sentence !== null) {
      if (sentence !== firstTyped) { setFirstTyped(sentence); setSession(n => n + 1); }
    } else if (before) {
      setSession(n => n + 1);
    }
  }, [wakeSeq, live, firstTyped]);

  // [DOC-31 §14] The icons along her ring: help (the same switch as her menu's), detach, listen.
  const ringTools = useOrbRingTools({
    live, onEnd: end,
    help: bare && live ? undefined : { shown: help.shown, toggle: help.toggle },
    onClose,
    // [DOC-31 §14.14] The gear: the orb studio over the board.
    customize: true,
    // [doc 31 §14.16] The app's model, cloud then local.
    models: true,
  });
  // The box follows what it holds, like ScreenOrb: bare is the size of her light,
  // and a conversation with a field is a conversation with its words.
  const shape: OrbShape = live && (!bare || needsWords || typed) ? 'live' : bare ? 'bare' : 'rest';
  // Raised for the field in both states: a typed sentence must not move her.
  // A place the person chose wins over the board's; a box pushed back inside
  // the free area moves her, so her real centre is the box's.
  const work = useMemo(() => orbFreeArea(view, navSide), [view, navSide]);
  // [DOC-31 §14.10] At rest her ring's row stands OVER her disc: she keeps its
  // room under the free area's top, so the title bar never covers it.
  const boxArea = useMemo(() => (shape === 'rest' ? ringRowArea(work) : work), [shape, work]);
  const centre = placed ?? summonedOrbCentre(view, centred, typed);
  const box = orbWindowBounds(centre.cx, centre.cy, shape, boxArea);

  const startDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const from = orbCentreOf(box, shape);
    const sx = e.clientX, sy = e.clientY;
    let last = from;
    // Her light pauses for the drag (orbPacing reads this flag), like a window's.
    setBodyInteracting(true);
    let ended = false;
    const move = (ev: PointerEvent) => {
      last = { cx: from.cx + ev.clientX - sx, cy: from.cy + ev.clientY - sy };
      // Where she will be SHOWN (the window's edges have their say), as an offset.
      const to = orbWindowBounds(last.cx, last.cy, shape, boxArea);
      const el = moverRef.current;
      if (el) el.style.transform = `translate(${to.x - box.x}px, ${to.y - box.y}px)`;
    };
    const detach = () => {
      if (ended) return;
      ended = true;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setBodyInteracting(false);
      endDragRef.current = null;
    };
    const up = () => {
      detach();
      // Saved where she is SHOWN, after the window's edges had their say.
      setPlaced(orbCentreOf(orbWindowBounds(last.cx, last.cy, shape, boxArea), shape));
    };
    endDragRef.current?.();
    endDragRef.current = detach;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, [box, shape, boxArea, setPlaced]);
  const handle = useMemo(() => ({ onPointerDown: startDrag }), [startDrag]);
  // The drop moved the box itself: the offset goes in the same paint, never a frame later.
  useLayoutEffect(() => {
    if (moverRef.current) moverRef.current.style.transform = '';
  }, [box.x, box.y]);

  // [DOC-159 §7] While she talks, the board knows the box she covers: a window
  // she opens lands beside it, never under her (canvasPan, doc 159 §7).
  useEffect(() => {
    if (!live) return;
    setOrbZone({ x: box.x, y: box.y, w: box.width, h: box.height });
    return () => setOrbZone(null);
  }, [live, box.x, box.y, box.width, box.height]);

  if (plan !== 'rest' && plan !== 'live') return null;


  return createPortal(
    // One layer for the orb and her cards, so a drag moves them together. At rest
    // it has no transform and no size: its fixed children sit on the viewport.
    <div ref={moverRef} data-testid="summoned-orb-layer" style={{ position: 'fixed', left: 0, top: 0, width: 0, height: 0, zIndex: SUMMONED_ORB_Z }}>
    {/* The card is text: « orbe seule, sans texte » shows none. */}
    {/* [DOC-31 §14.14] On an empty desktop: voice and gestures, and the state of the install, on her right. */}
    {/* The welcome is the EMPTY desktop's: a listen that keeps her at rest
        over windows must not land these cards on them. */}
    {atRest && centred && !live && <OrbWelcomeCards box={shape === 'bare' ? restBoxWithin(box) : box} free={work} z={SUMMONED_ORB_Z} />}
    {/* [DOC-31 §14.14] « Orbe seule » hides it in a conversation only; at rest it sits beside her disc. */}
    {(!bare || !live) && <PlacedOrbHelpCard box={shape === 'bare' ? restBoxWithin(box) : box} free={work} roomAbove={shape === 'rest' || shape === 'bare' ? RING_TOOLS_ROOM_ABOVE : 0} atRest={!live} micOff={micOff} z={SUMMONED_ORB_Z} centred={atRest && centred && !live} />}
    <div
      data-testid="summoned-orb"
      data-orb-plan={plan}
      // Bare: a box the size of her light that takes no click; only her ring and the orb do (PinnedOrbView).
      style={{ position: 'fixed', left: box.x, top: box.y, width: box.width, height: box.height, zIndex: SUMMONED_ORB_Z, pointerEvents: shape === 'bare' ? 'none' : undefined }}
    >
      <PinnedOrbView
        key={session}
        live={live} onStart={start} onEnd={end} sessionId="summoned-orb" ring={handle} strip={handle} menu={menu}
        bare={bare} seeThrough needsWords={needsWords} onNeedsWords={setNeedsWords}
        typedField={typed} firstUtterance={firstTyped} micOff={micOff} ringTools={ringTools}
      />
      {/* At rest the field sits under her disc, outside the box's light mask; in
          a conversation it is part of the conversation (VoiceAssistant). */}
      {/* Attached to an app (orb.summon from inside it): its name under her, and × to free her. */}
      {attached && <AttachedChip app={attached.name} live={live} below={ORB_REST_SIZE / 2 + 8 + (typed ? 44 : 0)} />}
      {!live && typed && (
        <div style={{
          position: 'absolute', left: '50%', top: `calc(50% + ${ORB_REST_SIZE / 2 + 8}px)`,
          transform: 'translateX(-50%)', width: 260, display: 'flex', justifyContent: 'center',
        }}>
          <OrbTypedField onSubmit={sendAtRest} />
        </div>
      )}
    </div>
    </div>,
    document.body,
  );
}

/**
 * The app the orb works for, under her, with × to free her. Its own component
 * so the assistant's name is read only while it is shown.
 */
function AttachedChip({ app, live, below }: { app: string; live: boolean; below: number }) {
  const { t } = useI18n();
  const assistantName = useAssistantName();
  return (
    <div
      data-testid="orb-attached"
      title={t('voice.floatOrb.attachedTitle', { name: assistantName, app })}
      style={{
        position: 'absolute', left: '50%', transform: 'translateX(-50%)', pointerEvents: 'auto',
        top: live ? 'calc(100% + 6px)' : `calc(50% + ${below}px)`,
        display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
        padding: '3px 4px 3px 11px', borderRadius: 999, fontSize: 12, fontWeight: 600,
        color: 'var(--text-primary)',
        background: 'color-mix(in srgb, var(--bg-panel) 72%, transparent)',
        border: '1px solid color-mix(in srgb, var(--success) 55%, transparent)',
        backdropFilter: 'blur(14px) saturate(160%)',
      }}
    >
      <span>{app}</span>
      <button
        type="button"
        aria-label={t('voice.floatOrb.detach')}
        title={t('voice.floatOrb.detach')}
        onClick={detachOrb}
        style={{ border: 0, background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', padding: '0 4px', display: 'inline-flex' }}
      >
        <X size={12} />
      </button>
    </div>
  );
}
