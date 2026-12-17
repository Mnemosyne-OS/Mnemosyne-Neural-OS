// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScreenOrb — the orb fixed on Mnemosyne's screen (doc 156 lot 3).
 *
 * The same orb as the one taken out of Mnemosyne (PinnedOrbView), but inside
 * this window and above the board: it follows neither the pan nor the zoom,
 * stays over every window of the plane, and is dragged by its ring with the
 * pointer. A conversation grows its box around the orb, inside the window,
 * except in « orb only » (orbBareStore) where it keeps her size unless the
 * conversation needs its words back.
 *
 * Portaled to <body>: anything rendered inside the board is painted at the
 * board's zoom, and a `position: fixed` under a transformed ancestor is fixed
 * to that ancestor, not to the screen.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp, Eye, EyeOff, PictureInPicture2, Sparkles, X } from 'lucide-react';
import { useOrbFreeTone } from '../voice/orbTone';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { ORB_REST_SIZE, defaultOrbCentre, orbCentreOf, orbWindowBounds, type OrbShape } from '../../../../../shared/windows/floatingOrbModel';
import { PinnedOrbView, type PinnedOrbMenuItem } from './PinnedOrbView';
import { SCREEN_ORB_START_EVENT, useScreenOrb } from './screenOrbStore';
import { useOrbPin } from './useOrbPin';
import { useOrbBare } from './orbBareStore';
import { useOrbRingTools } from './useOrbRingTools';
import { useOrbHelpSwitch } from './useOrbHelpSwitch';
import PlacedOrbHelpCard from './PlacedOrbHelpCard';
import { orbFreeArea } from './orbHelpPlacement';
import { RING_TOOLS_ROOM_ABOVE, restBoxWithin, ringRowArea } from './orbRingToolsModel';
import { ORB_KEEP_EVENT, SUMMONED_ORB_FIELD_ROOM } from './summonedOrbModel';
import { stopOrbListen, useOrbListenActive } from './orbListenStore';
import { useNavSide } from '../../../theme/useNavSide';
import OrbTypedField from '../voice/OrbTypedField';
import { resolveEngine } from '../voice/useConversationListen';

/** Above the plane's windows and the cockpit cards (9150), under the nav rail (11000). */
const SCREEN_ORB_Z = 9200;

/** The orb fixed on this window's screen, or nothing when it is not pinned there. */
export default function ScreenOrb() {
  const { t } = useI18n();
  const { place, setPlace } = useScreenOrb();
  const pin = useOrbPin();
  const [live, setLive] = useState(false);
  const { bare, setBare } = useOrbBare();
  /** A bare conversation brought its words back (a card waits on a click, an error). */
  const [needsWords, setNeedsWords] = useState(false);
  // [DOC-31 §14.14, doc 159 C] Can she hear on this machine? Asked each time she
  // is pinned, like the called orb asks at each call. No engine: the written
  // field, as the called orb shows it (Tony, 2026-10-16), never « press to
  // speak » over a press that can only fail. A probe that fails is an unknown,
  // and an unknown forces nothing.
  const [hearing, setHearing] = useState<'unknown' | 'none' | 'ready'>('unknown');
  useEffect(() => {
    if (!place.open) return;
    let alive = true;
    withIpcTimeout(resolveEngine(), 'orb.speechEngine')
      .then(engine => { if (alive) setHearing(engine ? 'ready' : 'none'); })
      .catch(err => {
        console.warn('[orb] could not tell whether a speech engine is installed — nothing forced:', err instanceof Error ? err.message : err);
        if (alive) setHearing('unknown');
      });
    return () => { alive = false; };
  }, [place.open]);
  const micOff = hearing === 'none';
  /** A sentence typed at rest: the first turn of the conversation it opens. */
  const [firstTyped, setFirstTyped] = useState<string | undefined>(undefined);
  // The box follows what it holds, like the floating window: bare is the size of
  // her light, and a conversation with a field is a conversation with its words.
  const shape: OrbShape = live && (!bare || needsWords || micOff) ? 'live' : bare ? 'bare' : 'rest';
  const [view, setView] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  /** The centre while a drag is in flight (saved once, on release). */
  const [dragged, setDragged] = useState<{ cx: number; cy: number } | null>(null);
  /** Removes a drag's window listeners; also run if the orb leaves mid-drag. */
  const endDragRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { endDragRef.current?.(); }, []);

  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const work = useMemo(() => ({ x: 0, y: 0, width: view.w, height: view.h }), [view]);
  const { side: navSide } = useNavSide();
  const free = useMemo(() => orbFreeArea(view, navSide), [view, navSide]);
  // [DOC-31 §14.10] At rest her ring's row stands OVER her disc: she keeps its
  // room under the free area's top (the title bar), the rest of the window is hers.
  // [§14.14] With the written field under her disc (no speech engine), she also
  // keeps its room above the window's bottom edge, as the called orb rises by
  // it (SUMMONED_ORB_FIELD_ROOM): at her default place it was cut by the edge.
  const boxArea = useMemo(() => {
    if (shape !== 'rest') return work;
    const top = ringRowArea(free).y;
    const field = micOff ? SUMMONED_ORB_FIELD_ROOM : 0;
    return { x: work.x, y: top, width: work.width, height: Math.max(0, work.y + work.height - top - field) };
  }, [shape, work, free, micOff]);
  const centre = dragged
    ?? (place.cx !== null && place.cy !== null ? { cx: place.cx, cy: place.cy } : defaultOrbCentre(work));
  // A box pushed back inside the window moves the orb: its real centre is the box's.
  const box = orbWindowBounds(centre.cx, centre.cy, shape, boxArea);

  const startDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const from = orbCentreOf(box, shape);
    const sx = e.clientX, sy = e.clientY;
    let last = from;
    const move = (ev: PointerEvent) => {
      last = { cx: from.cx + ev.clientX - sx, cy: from.cy + ev.clientY - sy };
      setDragged(last);
    };
    const detach = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      endDragRef.current = null;
    };
    const up = () => {
      detach();
      setDragged(null);
      // Saved where it is SHOWN, after the window's edges had their say.
      const shown = orbCentreOf(orbWindowBounds(last.cx, last.cy, shape, boxArea), shape);
      setPlace({ open: true, cx: shown.cx, cy: shown.cy });
    };
    endDragRef.current?.();
    endDragRef.current = detach;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, [box, shape, boxArea, setPlace]);

  const handle = useMemo(() => ({ onPointerDown: startDrag }), [startDrag]);
  const start = useCallback(() => setLive(true), []);
  const end = useCallback(() => setLive(false), []);

  // [DOC-31 §14.14] Put away while she talks (her menu, « Fermer l'orbe »,
  // « Ramener », another window), her conversation ends with her. This
  // component stays mounted with the board: a `live` left on would open the
  // microphone the next time she is pinned, a pin that nobody meant as a press.
  useEffect(() => {
    if (place.open) return;
    setLive(false);
    setNeedsWords(false);
  }, [place.open]);
  // A typed first sentence belongs to the conversation it opened.
  useEffect(() => { if (!live) setFirstTyped(undefined); }, [live]);
  /** Typed at rest: that sentence opens the conversation in place of a listen. */
  const sendAtRest = useCallback((text: string) => {
    setFirstTyped(text);
    setLive(true);
  }, []);

  // [DOC-159 A] The rail's button calls the orb, and when she is fixed here it
  // is she who answers (never a second orb on the same screen). Listened to
  // whether she is out or not, read against the place at the moment of the call:
  // a call that lands while she is put away must not start her the next time
  // she is pinned.
  const openRef = useRef(place.open);
  openRef.current = place.open;
  useEffect(() => {
    const onCall = () => { if (openRef.current) setLive(true); };
    window.addEventListener(SCREEN_ORB_START_EVENT, onCall);
    return () => window.removeEventListener(SCREEN_ORB_START_EVENT, onCall);
  }, []);

  // [DOC-31 §14.12, §14.14] Her menu greys « Sortir » during a listen, as the
  // called orb's ring greys « above every app »: out of Mnemosyne she wears no
  // icon, and the called orb is hidden while she is out, so the listen's only
  // switch would go with her.
  const listening = useOrbListenActive();
  // [DOC-31 §14.9, §14.14] One card, one switch, both gestures: her right click
  // shows and hides the help like her « ? » (and like the called orb's menu).
  const help = useOrbHelpSwitch();
  // [DOC-159 §14] The model's own tone: the same stored switch as the board orb's menu.
  const [freeTone, setFreeTone] = useOrbFreeTone();
  const menu = useMemo<PinnedOrbMenuItem[]>(() => [
    // Putting her away never waits for main; showing her elsewhere does (useOrbPin).
    { key: 'remove', label: t('voice.floatOrb.unpinScreen'), icon: <X size={13} />, onSelect: () => pin.choose('none') },
    {
      key: 'out',
      label: listening ? t('voice.ringTools.detachListening') : t('voice.floatOrb.takeOut'),
      icon: <PictureInPicture2 size={13} />,
      onSelect: () => pin.choose('desktop'),
      disabled: pin.mode === null || listening,
    },
    { key: 'bare', label: bare ? t('voice.floatOrb.showWords') : t('voice.floatOrb.bare'), icon: bare ? <Eye size={13} /> : <EyeOff size={13} />, onSelect: () => setBare(!bare) },
    { key: 'tone', label: freeTone ? t('voice.floatOrb.freeToneOff') : t('voice.floatOrb.freeTone'), icon: <Sparkles size={13} />, onSelect: () => setFreeTone(!freeTone) },
    // [DOC-31 §14.14] The card is text: « orbe seule » shows none in a conversation,
    // but at rest the help is offered.
    ...(bare && live ? [] : [{
      key: 'help',
      label: help.shown ? t('voice.help.menuHide') : t('voice.help.menuShow'),
      icon: <CircleHelp size={13} />,
      onSelect: help.toggle,
    }]),
  ], [t, pin, bare, setBare, listening, live, help.shown, help.toggle, freeTone, setFreeTone]);

  /** Back onto the board: unpinned, and the board keeps the called orb resting there. */
  const bringBack = useCallback(() => {
    void pin.choose('none').then(ok => {
      if (ok) window.dispatchEvent(new CustomEvent(ORB_KEEP_EVENT));
      else console.warn('[orb] could not unpin the orb from the screen, she stays');
    });
  }, [pin]);
  /**
   * Her ring's « Fermer l'orbe »: the way her right-click « Retirer l'orbe de
   * l'écran » takes her off, and her listen stops with her (the menu entry
   * leaves a listen running: the called orb takes up its icon, doc 31 §14.14).
   */
  const close = useCallback(() => {
    stopOrbListen('person');
    void pin.choose('none');
  }, [pin]);
  // [DOC-31 §14.9] Her ring's icons (Tony, 2026-10-16: « fixer l'orbe à l'écran
  // fait que l'icône disparaît, reste que record »): help, back onto the board
  // in place of « détacher », the listen, and « Fermer l'orbe ».
  const ringTools = useOrbRingTools({
    live, onEnd: end, detach: false, bringBack, onClose: close,
    help: bare && live ? undefined : { shown: help.shown, toggle: help.toggle },
    // [DOC-31 §14.14] The gear: the orb studio over the board.
    customize: true,
    // [doc 31 §14.16] The app's model, cloud then local. Read only while she is shown.
    models: place.open,
  });

  if (!place.open) return null;
  return createPortal(
    <>
    {/* The card is text: « orbe seule, sans texte » shows none. Her menu offers no text field. */}
    {(!bare || !live) && <PlacedOrbHelpCard box={shape === 'bare' ? restBoxWithin(box) : box} free={free} roomAbove={shape === 'rest' || shape === 'bare' ? RING_TOOLS_ROOM_ABOVE : 0} atRest={!live} micOff={micOff} typedOffered={false} z={SCREEN_ORB_Z} />}
    <div
      data-testid="screen-orb"
      // Bare: a box the size of her light that takes no click; only her ring and the orb do (PinnedOrbView).
      style={{ position: 'fixed', left: box.x, top: box.y, width: box.width, height: box.height, zIndex: SCREEN_ORB_Z, pointerEvents: shape === 'bare' ? 'none' : undefined }}
    >
      <PinnedOrbView
        live={live} onStart={start} onEnd={end} sessionId="screen-orb" ring={handle} strip={handle} menu={menu}
        bare={bare} needsWords={needsWords} onNeedsWords={setNeedsWords} ringTools={ringTools}
        typedField={micOff} firstUtterance={firstTyped} micOff={micOff}
      />
      {/* At rest the field sits under her disc, as on the called orb (SummonedOrb). */}
      {!live && micOff && (
        <div style={{
          position: 'absolute', left: '50%', top: `calc(50% + ${ORB_REST_SIZE / 2 + 8}px)`,
          transform: 'translateX(-50%)', width: 260, display: 'flex', justifyContent: 'center',
        }}>
          <OrbTypedField onSubmit={sendAtRest} />
        </div>
      )}
    </div>
    </>,
    document.body,
  );
}
