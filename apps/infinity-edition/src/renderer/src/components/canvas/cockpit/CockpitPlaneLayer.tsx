// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitPlaneLayer — the cockpit cards laid ON the plane.
 *
 * Mounted inside the world plane, so these cards pan and zoom with the board
 * like a pinned To-do or a sticker. They wear {@link OrnamentFrame}, the one
 * interaction shell every inhabitant of the plane wears: drag, scale, tilt,
 * freeze and the right-click menu come from there, and a card here behaves
 * like everything else around it.
 *
 * One control of its own, in the card header: "keep on screen", which sends
 * the card back to the HUD level under the spot it occupies right now. The
 * frame's menu removes the pin (`onRemove`).
 *
 * Gone in solo mode, like the ornaments: the plane is what solo takes away.
 *
 * 🚨 This is the ANCHORED state. Tony, 2026-09-11: « la tuile est celle de
 * l'état flottante, pas pin sur le canvas » — a card pinned to a desktop lives
 * HERE, on the board that desktop owns, and the HUD is what a card becomes when
 * it is unpinned to follow the human everywhere. A desktop answers for one
 * project (`desktopProject`), so a card whose project belongs to another
 * desktop is not drawn on this one.
 */
import { useCallback, useEffect, useRef } from 'react';
import { ArrowUpFromLine, Pin } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import OrnamentFrame from '../ornaments/OrnamentFrame';
import {
  getCanvasPan, getCanvasZoom, getCanvasViewport, planeLookable, subscribePlaneLookable,
} from '../canvasPan';
import CockpitCardView from './CockpitCardView';
import CockpitFieldMenu from './CockpitFieldMenu';
import {
  useCockpit, pinnedCards, patchPin, unpinCard, placePins, COCKPIT_ARRANGE_EVENT, type PinnedCard,
} from './cockpitStore';
import { stackFor, bindableProject } from './cockpitStack';
import { measureCardHeights, placeArrivals, tidyBoard, cardOrnamentId } from './planeColumn';
import type { RoutableDesktop } from '../desktops/desktopProject';
import { PIN_MIN_SCALE, PIN_MAX_SCALE, planeToHud } from './cockpitModel';
import { releaseCardAttention } from './cardAttention';
import { useCockpitClock } from './useCockpitClock';
import { COCKPIT_CSS } from './cockpitCss';
import OpenSourceButton from './OpenSourceButton';
import { withoutAbsorbed } from './chantierAbsorb';

export interface CockpitPlaneLayerProps {
  /** False in solo mode: the plane is hidden, and these cards are of the plane. */
  showCards: boolean;
  /**
   * The desktops, so a card can find the one that answers for its project.
   *
   * Passed in rather than read from a hook ON PURPOSE: this component is
   * mounted while the app runs, and adding a hook to it changes the hook order
   * React refuses to see change — a live canvas crashes on the spot.
   */
  desktops?: readonly RoutableDesktop[];
  /** The desktop this board IS. Null = unknown, so nothing is filtered out. */
  activeDesktopId?: string | null;
  /**
   * Bind this desktop to a project. Absent = the host offers no such gesture
   * and no menu item is drawn — a control that cannot act must not be shown
   * greyed out, because on a card it reads as broken.
   */
  onBindProject?: (projectKey: string) => void;
}

export default function CockpitPlaneLayer({ showCards, desktops, activeDesktopId, onBindProject }: CockpitPlaneLayerProps) {
  const state = useCockpit();
  // Coding sessions are robots on the Chantier, never cards here (doc 158 §11).
  // Filtered at the source, so placement, the clock and the column keeper all
  // read the same list: a card not drawn must not reserve a place either.
  const cards = withoutAbsorbed(pinnedCards(state, 'plane'));

  /**
   * What this board shows: the cards anchored HERE, plus the ones no desktop
   * has claimed — if this desktop is one that shows those.
   *
   * 🎭 A card anchored to ANOTHER desktop is drawn nowhere here — that is the
   * whole point, and it is also the only way « un dashboard un projet » means
   * anything.
   *
   * 🚨 An unclaimed card used to be drawn on EVERY board, so that it could
   * never vanish with nothing saying why. That was right at three desktops and
   * wrong at thirty: a desktop kept for a client or a trade has no git root and
   * can never be bound to a project, so it was drawn every homeless card there
   * is. `stackFor` now asks the desktop (`showsUnroutedCards`), whose default is
   * still "show them" for EVERY desktop: the box in the rail menu is an opt-OUT,
   * so a board only goes quiet where somebody chose that.
   *
   * 🪤 `desktops` empty is NOT "hide everything": a host that offers no
   * desktops has not answered, and every card is drawn as it was before any of
   * this existed.
   */
  const { anchored, unrouted: unclaimed } = stackFor(cards, desktops ?? [], activeDesktopId ?? null);
  // A null active id is "unknown", as the prop says: nothing is filtered out
  // (sweep 2026-09-23: it emptied the board and the pending placements with it).
  const shown = desktops && desktops.length > 0 && activeDesktopId ? [...anchored, ...unclaimed] : cards;

  /**
   * A card with a pin and no place yet is not DRAWN — it is placed first, by
   * the keeper below, against the camera of this board at this paint, and
   * drawn at the next one. Drawing it at `0 / 0` for one frame would flash it
   * at the world origin, which is the "somewhere" this replaces.
   *
   * 🚨 Plain code, no hook: the layer's hook order is what React refuses to
   * see change while the app runs (see the `desktops` prop). The keeper is a
   * CHILD, with hooks of its own.
   */
  const drawn = shown.filter(item => item.pin.unplaced !== true);
  const pending = shown.filter(item => item.pin.unplaced === true);

  // ⚡ On what is DRAWN, not on what is pinned. « A board with no cockpit card
  // pays nothing » (§4) stopped being true the moment a board could hold cards
  // it does not draw: a desktop that hides them would have repainted elapsed
  // lines every 10 s for nothing, forever.
  // 🚨 Plain code above a hook call, never a hook of its own: the hook ORDER is
  // what React refuses to see change, and this component is mounted while the
  // app runs.
  // ⚠️ NOT covered by a test: there is no `CockpitPlaneLayer.test.tsx` and no
  // test for `useCockpitClock`, so this line is argued, not measured. What it
  // cannot break is the render — one line below, `shown.length === 0` returns
  // null, so `now` is unread in exactly the case this changes.
  const now = useCockpitClock(showCards && drawn.length > 0);

  if (!showCards || shown.length === 0) return null;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: COCKPIT_CSS }} />
      <PlaneColumnKeeper pending={pending} drawn={drawn} />
      {drawn.map(item => {
        const key = onBindProject ? bindableProject(item, desktops, activeDesktopId) : null;
        return (
          <PlaneCard
            key={item.key}
            item={item}
            now={now}
            onBind={key && onBindProject ? () => onBindProject(key) : undefined}
          />
        );
      })}
    </>
  );
}

/**
 * The keeper of the column: gives a place to every card that has none, and
 * lays the board out again when "tidy everything" asks. Renders nothing.
 *
 * 🚨 Placement waits for a camera somebody is looking at. `planeLookable`
 * says no during boot (the layout has not restored the view), behind a
 * maximized window (the store answers `0 / 1`) and before the canvas is
 * measured; the keeper then subscribes and places at the first moment the
 * answer is yes. A card that arrives while the person reads a fullscreen chat
 * is placed when the chat closes, in the view that reappears — not at the
 * world origin.
 *
 * The heights are read from the DOM at that moment, so the step below the
 * last card is the last card's real height (doc 110: an agent card and a
 * folded one differ by a factor of six).
 */
function PlaneColumnKeeper({ pending, drawn }: { pending: PinnedCard[]; drawn: PinnedCard[] }) {
  // The latest lists, for the two listeners below: neither re-subscribes on
  // every snapshot, both read what is current when they fire.
  const pendingRef = useRef(pending);
  const drawnRef = useRef(drawn);
  pendingRef.current = pending;
  drawnRef.current = drawn;

  // Keyed on the SET of cards, not on the snapshots: a publish that changes a
  // line of a drawn card must not re-run the placement of the pending ones.
  const pendingKeys = pending.map(c => c.key).join('\u0000');
  const drawnKeys = drawn.map(c => c.key).join('\u0000');

  useEffect(() => {
    if (pendingRef.current.length === 0) return undefined;
    const attempt = (): boolean => {
      if (!planeLookable()) return false;
      const zoom = getCanvasZoom();
      const spots = placeArrivals(
        pendingRef.current, drawnRef.current,
        measureCardHeights(document, zoom),
        getCanvasPan(), zoom, getCanvasViewport(),
      );
      placePins(spots);
      return true;
    };
    if (attempt()) return undefined;
    let unsub: (() => void) | null = null;
    unsub = subscribePlaneLookable(() => {
      if (attempt() && unsub) { unsub(); unsub = null; }
    });
    return () => { if (unsub) unsub(); };
  }, [pendingKeys, drawnKeys]);

  useEffect(() => {
    const onArrange = () => {
      // Behind a maximized window there is no board to tidy: the press is
      // answered by the windows' grid, and the cards keep their places.
      if (!planeLookable()) return;
      const zoom = getCanvasZoom();
      placePins(tidyBoard(
        drawnRef.current, measureCardHeights(document, zoom),
        getCanvasPan(), zoom, getCanvasViewport(),
      ));
    };
    window.addEventListener(COCKPIT_ARRANGE_EVENT, onArrange);
    return () => window.removeEventListener(COCKPIT_ARRANGE_EVENT, onArrange);
  }, []);

  return null;
}

function PlaneCard({ item, now, onBind }: {
  item: PinnedCard; now: number;
  /** Absent = this card cannot teach the board anything, so no item is drawn. */
  onBind?: () => void;
}) {
  const { t } = useI18n();
  const { key, card, pin, publishedAt } = item;

  const toHud = useCallback(() => {
    // Where the card is on screen NOW, so it stays under the eye when it
    // stops following the board.
    const screen = planeToHud({ x: pin.x, y: pin.y }, getCanvasPan(), getCanvasZoom(), getCanvasViewport());
    patchPin(key, { level: 'hud', x: screen.x, y: screen.y });
  }, [key, pin.x, pin.y]);

  return (
    <OrnamentFrame
      id={cardOrnamentId(key)}
      x={pin.x}
      y={pin.y}
      rot={pin.rot}
      locked={pin.locked}
      title={card.title}
      sizing={{
        mode: 'scale', value: pin.scale, min: PIN_MIN_SCALE, max: PIN_MAX_SCALE,
        onChange: scale => patchPin(key, { scale }),
      }}
      onMove={(x, y) => patchPin(key, { x, y })}
      onRotate={rot => patchPin(key, { rot })}
      onToggleLock={locked => patchPin(key, { locked })}
      onRemove={() => unpinCard(item.sourceId, card.id)}
      menuExtra={(
        <>
          {onBind && (
            <button
              type="button"
              role="menuitem"
              onClick={e => { e.stopPropagation(); onBind(); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                padding: '6px 8px', borderRadius: 6, textAlign: 'left',
                background: 'transparent', border: 'none', cursor: 'pointer',
                fontSize: 12, color: 'var(--text-primary)',
              }}
            >
              <Pin size={13} strokeWidth={2} />
              {t('cockpit.anchorHere')}
            </button>
          )}
          <CockpitFieldMenu />
        </>
      )}
    >
      {() => (
        // A press anywhere on the card is the eye arriving (§9.2), on the plane
        // as on the HUD: the plane is where a card ARRIVES since §14.3, and
        // until this a `waiting` card there flashed the taskbar until the
        // session's next Stop, whatever the human did on it (verifier pass).
        <div onPointerDownCapture={() => { if (card.attention) releaseCardAttention(item.sourceId); }}>
        <CockpitCardView
          card={card}
          publishedAt={publishedAt}
          now={now}
          collapsed={pin.collapsed}
          onToggleCollapsed={() => patchPin(key, { collapsed: !pin.collapsed })}
          controls={(
            <>
            <OpenSourceButton sourceId={item.sourceId} cardId={card.id} />
            <button
              type="button"
              aria-label={t('cockpit.toHud')}
              title={t('cockpit.toHud')}
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); toHud(); }}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: 20, height: 20, padding: 0, borderRadius: 5, flexShrink: 0,
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: 'var(--text-muted)',
              }}
            >
              <ArrowUpFromLine size={13} strokeWidth={2} />
            </button>
            </>
          )}
        />
        </div>
      )}
    </OrnamentFrame>
  );
}
