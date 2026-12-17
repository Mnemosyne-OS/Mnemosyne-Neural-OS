// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDockLens — paints the dock lens (`dockLens.ts`) on the entries of the
 * dock scroller that carry `data-dock-lens` (doc 59 §8.1).
 *
 * Imperative on purpose: the poses are written straight to `style.transform`
 * and `style.filter` from a requestAnimationFrame loop, never through React
 * state, or every pointer move would re-render the whole NavBar. React never
 * owns those two properties on these buttons, so a re-render leaves them alone.
 *
 * The rest position of an entry is READ BACK from its painted box: the painted
 * centre is the rest centre plus the shift this hook wrote, and the painted
 * size is the rest size times the scale. That holds only because nothing else
 * animates `transform` on these buttons (their CSS transition is limited to
 * colours) and the transform is a translate plus a scale about the centre
 * (a filter does not change the box). It keeps the hook stateless about the
 * layout: a reordered, scrolled or resized dock is measured fresh every frame.
 *
 * Two motions (Settings › Appearance › Style, Icons card): `smooth` chases the target
 * with an exponential ease, `elastic` with a damped spring per value.
 *
 * The loop runs only while a pose is still moving, and stops once every entry
 * is at its target and still: a dock under a still pointer costs nothing.
 */
import { useCallback, useEffect, useRef } from 'react';
import {
  LENS_MAX_SCALE, LENS_REST, SPRING_STILL,
  elasticRooms, lensElasticMax, lensFilter, lensMaxForZoom, lensPoses, lensRooms, lensTransform, pointerOnAxis, stepDock,
  type LensPose, type LensSlot, type SpringState,
} from './dockLens';

/** Frame length assumed for the first frame of a run, which has no previous one. */
const FIRST_FRAME_MS = 16;

/** The entries the lens acts on, in DOM order (= the rail's order). */
function lensEntries(box: HTMLElement | null): HTMLElement[] {
  return box ? Array.from(box.querySelectorAll<HTMLElement>('[data-dock-lens]')) : [];
}

/**
 * The zoom a container is drawn at, from its painted length against its
 * layout length along the axis: 1 on the rail, the board's zoom for a window
 * on the board (Settings). 1 where nothing is laid out (jsdom).
 */
export function layoutZoom(box: HTMLElement, vertical: boolean): number {
  const rect = box.getBoundingClientRect();
  const layoutLength = vertical ? box.offsetHeight : box.offsetWidth;
  const paintedLength = vertical ? rect.height : rect.width;
  return layoutLength > 0 && paintedLength > 0 ? paintedLength / layoutLength : 1;
}

/**
 * Writes a pose on an entry. A SWOLLEN entry (scale above 1) also carries
 * `data-lens-on`: a style hook for a host that must put a ground under it (the
 * Settings list, whose rows swell out over the page when the board is zoomed
 * out). Not one only slid aside: it stays in its column, and a ground there
 * would show (the glass theme's column is a wash, measured 2026-11-17).
 */
function paint(el: HTMLElement, pose: LensPose, vertical: boolean): void {
  el.style.transform = lensTransform(pose, vertical);
  el.style.filter = lensFilter(pose);
  el.toggleAttribute('data-lens-on', pose.scale > 1);
}

/**
 * An entry's state and its REST slot, read back from its painted box (in
 * layout px): the painted centre minus the shift written, the painted size
 * over the scale written.
 */
function measureEntry(el: HTMLElement, states: WeakMap<HTMLElement, SpringState>, isVertical: boolean, zoom: number) {
  const state = states.get(el) ?? { pose: LENS_REST, velocity: SPRING_STILL };
  const r = el.getBoundingClientRect();
  const paintedCenter = (isVertical ? r.top + r.height / 2 : r.left + r.width / 2) / zoom;
  const paintedSize = (isVertical ? r.height : r.width) / zoom;
  const slot: LensSlot = { center: paintedCenter - state.pose.shift, size: paintedSize / state.pose.scale };
  return { el, state, slot };
}

/** The options a frame reads, as the hook last rendered them. */
interface FrameOptions {
  vertical: boolean;
  motion: 'smooth' | 'elastic';
  blur: boolean;
  halo: boolean;
  farBoost: boolean;
}

/** The pose each entry aims at under the pointer (none off the dock), in layout px. */
function dockTargets(
  box: HTMLElement, boxRect: DOMRect, slots: LensSlot[], p: { x: number; y: number } | null, zoom: number,
  { vertical: isVertical, motion: how, blur: withBlur, halo: withHalo, farBoost: boosted }: FrameOptions,
): LensPose[] {
  const onAxis = p ? pointerOnAxis(p, boxRect, isVertical) : null;
  const along = onAxis === null ? null : onAxis / zoom;
  // The scroller's visible span along the rail: its padding box, inside the border.
  const viewportStart = (isVertical ? boxRect.top : boxRect.left) / zoom + (isVertical ? box.clientTop : box.clientLeft);
  const viewportEnd = viewportStart + (isVertical ? box.clientHeight : box.clientWidth);
  const rooms = lensRooms(slots, viewportStart, viewportEnd);
  const maxScale = boosted ? lensMaxForZoom(zoom) : LENS_MAX_SCALE;
  return lensPoses(slots, along, {
    ...(how === 'elastic' ? elasticRooms(rooms) : rooms),
    // The elastic aims lower, on the rail AND on a far-boosted list: its
    // overshoot carries it back up to the magnify's maximum (lensElasticMax).
    max: how === 'elastic' ? lensElasticMax(maxScale) : maxScale,
    effects: { blur: withBlur, halo: withHalo },
  });
}

/**
 * What the dock container wires in: its ref and three listeners. Nothing else
 * comes back, on purpose: the poses live on the buttons' style, never in React.
 */
export interface DockLens {
  ref: (el: HTMLDivElement | null) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeave: () => void;
  onScroll: () => void;
}

export interface DockLensOptions {
  vertical: boolean;
  /** Off = everything at rest at once (setting off, reduced motion, a drag). */
  enabled: boolean;
  motion?: 'smooth' | 'elastic';
  blur?: boolean;
  halo?: boolean;
  /**
   * Swell more the farther the board is zoomed out ({@link lensMaxForZoom}):
   * for a lens drawn on the board, such as the Settings list. Never for the
   * rail (it is not on the board) nor the preview strip (its 51 px band would
   * cut a bigger swell).
   */
  farBoost?: boolean;
}

/**
 * The lens on one dock container (the rail, or the Settings preview strip).
 * It writes `transform` and `filter` on the `[data-dock-lens]` buttons inside,
 * outside React state so a pointer move re-renders nothing, and it animates
 * nothing else: the read-back of the rest position depends on it.
 */
export function useDockLens({ vertical, enabled, motion = 'smooth', blur = false, halo = false, farBoost = false }: DockLensOptions): DockLens {
  const scroller = useRef<HTMLDivElement | null>(null);
  /** Last pointer position in client px, or null when it is off the dock. */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  /** The pose last written on each entry, and how fast it moves (elastic). */
  const states = useRef(new WeakMap<HTMLElement, SpringState>());
  const raf = useRef<number | null>(null);
  const lastFrame = useRef<number | null>(null);
  const opts = useRef({ vertical, motion, blur, halo, farBoost });
  opts.current = { vertical, motion, blur, halo, farBoost };

  /** Everything back at rest NOW, no ease: for a drag, a disabled lens, a changed option. */
  const resetNow = useCallback(() => {
    if (raf.current !== null) { cancelAnimationFrame(raf.current); raf.current = null; }
    lastFrame.current = null;
    for (const el of lensEntries(scroller.current)) paint(el, LENS_REST, false);
    states.current = new WeakMap();
  }, []);

  const frame = useCallback((now: number) => {
    raf.current = null;
    const box = scroller.current;
    if (!box) return;
    const { vertical: isVertical, motion: how, blur: withBlur, halo: withHalo, farBoost: boosted } = opts.current;
    const els = lensEntries(box);

    // 🚨 Screen px against layout px. Boxes and the pointer come in screen px;
    // the translate written below is in the element's own px. On the rail they
    // are the same. In the Settings preview they are not: Settings is a window
    // ON THE BOARD, drawn at the board's zoom, and a slide worked out in screen
    // px lands at zoom × itself, so at 50 % the neighbours ran into each other.
    // Every measure is brought back to layout px; the maths then never sees
    // the zoom. offsetWidth is 0 where nothing is laid out (jsdom): zoom 1.
    const boxRect = box.getBoundingClientRect();
    const zoom = layoutZoom(box, isVertical);

    const measured = els.map(el => measureEntry(el, states.current, isVertical, zoom));
    const slots = measured.map(m => m.slot);

    const targets = dockTargets(box, boxRect, slots, pointer.current, zoom, {
      vertical: isVertical, motion: how, blur: withBlur, halo: withHalo, farBoost: boosted,
    });

    // A hidden window pauses the loop; its first frame back may claim seconds,
    // which springStep caps (LENS_MAX_FRAME_MS).
    const dt = lastFrame.current === null ? FIRST_FRAME_MS : now - lastFrame.current;
    lastFrame.current = now;

    // The whole dock in one step: it lands on its targets only all together.
    const { states: next, moving } = stepDock(measured.map(m => m.state), targets, dt, how);
    measured.forEach(({ el }, i) => {
      const state = next[i] ?? { pose: LENS_REST, velocity: SPRING_STILL };
      paint(el, state.pose, isVertical);
      states.current.set(el, state);
    });

    if (moving) raf.current = requestAnimationFrame(frame);
    else lastFrame.current = null;
  }, []);

  const kick = useCallback(() => {
    if (raf.current === null) raf.current = requestAnimationFrame(frame);
  }, [frame]);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // A finger has no hover: on touch the dock just takes the tap.
    if (!enabledRef.current || e.pointerType === 'touch') return;
    // A folder popup is a DOM child of the dock, and on a bottom rail its last
    // rows lie over the rail: geometry alone would swell the icons under it.
    const target = e.target as Element | null;
    pointer.current = target?.closest?.('[data-dock-popup]') ? null : { x: e.clientX, y: e.clientY };
    kick();
  }, [kick]);

  const onPointerLeave = useCallback(() => {
    pointer.current = null;
    if (enabledRef.current) kick();
  }, [kick]);

  const onScroll = useCallback(() => {
    if (enabledRef.current && pointer.current) kick();
  }, [kick]);

  // Disabled (setting off, reduced motion, a drag in progress): straight back
  // to rest. During a drag the in-between drop zones sit at the REST layout, so
  // a swollen dock would draw the insertion line beside the icons it falls between.
  useEffect(() => {
    if (!enabled) { pointer.current = null; resetNow(); }
  }, [enabled, resetNow]);
  // Another axis, motion or effect: start from rest. A spring state carried
  // into the smooth motion, or a blur left on when it is unticked, would stay
  // painted until the next pointer move.
  useEffect(() => { resetNow(); }, [vertical, motion, blur, halo, farBoost, resetNow]);

  // Rule 13: the loop dies with the rail.
  useEffect(() => () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
  }, []);

  const ref = useCallback((el: HTMLDivElement | null) => { scroller.current = el; }, []);

  return { ref, onPointerMove, onPointerLeave, onScroll };
}
