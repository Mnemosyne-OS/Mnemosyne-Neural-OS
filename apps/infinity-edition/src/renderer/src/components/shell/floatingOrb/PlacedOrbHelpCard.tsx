// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlacedOrbHelpCard — the help card beside an orb's box, dragged by its header
 * and kept where it was left (doc 159 §12), for every orb of this window.
 *
 * Moved out of SummonedOrb unchanged so the orb fixed on the screen shows the
 * same card (doc 31 §14.9, Tony 2026-10-16: « ? » must open the help from the
 * pinned orb too). One place and one drag for both: the card's place is the
 * shared store's (useOrbHelpPlace), drawn pushed off whichever box it is beside.
 *
 * Renders nothing while the card is hidden (« Fermer », « Ne plus afficher »).
 * The host decides whether a card can show at all (never in « orbe seule »).
 *
 * @module shell/floatingOrb/PlacedOrbHelpCard
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import OrbHelpCard from './OrbHelpCard';
import { useOrbHelpPlace } from './orbHelpStore';
import { useOrbHelpSwitch } from './useOrbHelpSwitch';
import { HELP_CARD_DRAG_PX, HELP_CARD_W, clampHelpCard, placeHelpCard, type PlaceBox } from './orbHelpPlacement';
import { centredBand, entranceStyle } from './orbWelcomeModel';

export interface PlacedOrbHelpCardProps {
  /** The orb's box on the screen. */
  box: PlaceBox;
  /** The free area: the window minus the title bar and the rail (orbFreeArea). */
  free: PlaceBox;
  /** She waits for a press: the card says how to start. */
  atRest: boolean;
  /** No speech engine: she is written to, never spoken to. */
  micOff: boolean;
  /** Her right-click menu offers the text field (the called orb does, the pinned one does not). */
  typedOffered?: boolean;
  /** The orb's own level: the card sits under her once dropped, over her while dragged. */
  z: number;
  /**
   * How far her ring's row stands over the box (doc 31 §14.10): counted as part
   * of her, so a card placed above her never lands on the row.
   */
  roomAbove?: number;
  /**
   * [DOC-31 §14.14] The empty desktop's composition: until the person moves the
   * card, it stands level with her middle (centredBand), like the welcome cards
   * on her other side.
   */
  centred?: boolean;
}

/** The card beside her box, or nothing while it is hidden. */
export default function PlacedOrbHelpCard({ box, free, atRest, micOff, typedOffered = true, z, roomAbove = 0, centred = false }: PlacedOrbHelpCardProps) {
  const { t } = useI18n();
  const help = useOrbHelpSwitch();
  const { place: helpPlaced, setPlace: setHelpPlaced } = useOrbHelpPlace();
  const [helpDragged, setHelpDragged] = useState<{ x: number; y: number } | null>(null);
  const endHelpDragRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { endHelpDragRef.current?.(); }, []);

  // [DOC-159 §12] The card is dragged by its header, the pattern of the
  // cockpit's screen cards (CockpitHudLayer): a press that does not travel is a
  // click and moves nothing, the pointer is captured, the place is written once,
  // on release, where the person dropped it inside the free area.
  const helpPlaceShown = useMemo(
    () => placeHelpCard(free, { x: box.x, y: box.y - roomAbove, width: box.width, height: box.height + roomAbove }, helpPlaced),
    [free, box.x, box.y, box.width, box.height, roomAbove, helpPlaced],
  );
  const startHelpDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // A press on the cross is the cross's.
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    endHelpDragRef.current?.();
    const el = e.currentTarget;
    const pointerId = e.pointerId;
    const sx = e.clientX, sy = e.clientY;
    // Where the card IS: a centred card is not at the place computed for its top.
    // A box with no size was never laid out (a test): its holder's own place stands in.
    const shownAt = el.closest('[data-testid="orb-help"]')?.getBoundingClientRect();
    const holder = el.closest<HTMLElement>('[data-testid="orb-help-holder"]');
    const from = shownAt && shownAt.height > 0
      ? { x: shownAt.left, y: shownAt.top }
      : { x: parseFloat(holder?.style.left ?? '') || helpPlaceShown.x, y: parseFloat(holder?.style.top ?? '') || helpPlaceShown.y };
    let moved = false;
    let last = from;
    try { el.setPointerCapture(pointerId); } catch (err) { console.warn('[orb] help card: pointer capture unavailable:', err instanceof Error ? err.message : err); }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < HELP_CARD_DRAG_PX) return;
      moved = true;
      last = clampHelpCard({ x: from.x + dx, y: from.y + dy }, free);
      setHelpDragged(last);
    };
    const detach = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      try { el.releasePointerCapture(pointerId); } catch { /* already released with the pointer */ }
      endHelpDragRef.current = null;
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      detach();
      setHelpDragged(null);
      if (moved) setHelpPlaced(last);
    };
    endHelpDragRef.current = detach;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, [helpPlaceShown.x, helpPlaceShown.y, free, setHelpPlaced]);
  const helpHandle = useMemo(() => ({
    onPointerDown: startHelpDrag,
    title: t('voice.help.drag'),
    style: { cursor: helpDragged ? 'grabbing' : 'grab', touchAction: 'none' as const },
  }), [startHelpDrag, t, helpDragged]);

  if (!help.shown) return null;
  const helpAt = helpDragged ?? helpPlaceShown;
  // Level with her middle until the person places it: a band centred on her, the card centred in it.
  if (centred && !helpPlaced && !helpDragged) {
    const band = centredBand(box, free);
    return (
      <div data-testid="orb-help-holder" style={{
        position: 'fixed', left: helpAt.x, top: band.top, height: band.height, width: HELP_CARD_W, zIndex: z,
        display: 'flex', flexDirection: 'column', justifyContent: 'safe center', pointerEvents: 'none',
      }}>
        {/* [DOC-31 §14.14] The empty desktop's entrance: the help lands first, from her left. */}
        <div className="orb-welcome-in" style={{ ...entranceStyle('help'), borderRadius: 12 }}>
        <OrbHelpCard
          atRest={atRest} micOff={micOff} typedOffered={typedOffered}
          onClose={help.close}
          onNever={help.never}
          headerProps={helpHandle}
          maxHeight={band.height}
        />
        </div>
      </div>
    );
  }
  return (
    // Exactly the card's box, nothing around it: a click beside the card
    // reaches what is under it. Over her while dragged, under her once dropped
    // (the drop is pushed off her box when drawn).
    <div data-testid="orb-help-holder" style={{
      position: 'fixed', left: helpAt.x, top: helpAt.y, width: HELP_CARD_W,
      zIndex: helpDragged ? z + 1 : z,
    }}>
      <OrbHelpCard
        atRest={atRest} micOff={micOff} typedOffered={typedOffered}
        onClose={help.close}
        onNever={help.never}
        headerProps={helpHandle}
        maxHeight={helpPlaceShown.maxHeight}
      />
    </div>
  );
}
