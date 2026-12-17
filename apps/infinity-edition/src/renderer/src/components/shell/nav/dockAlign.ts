// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockAlign — where the menu's icons sit along the rail (doc 59 §8.3):
 * at its start, at its end, or on the middle of the WHOLE bar.
 *
 * The icons live in a scroller between the orb and pager on one side and the
 * system tools on the other, and the two sides are not the same length. A
 * `justify-content: center` would centre the icons in the scroller, so off
 * the bar's middle by half the difference. It would also make the start of an overflowing dock
 * unreachable: centred content overflows on both sides, and a scroller only
 * scrolls one way.
 *
 * So the alignment is two empty spacers around the icons, never
 * `justify-content`:
 *  - each spacer grows by the same share of the free room, which centres the
 *    icons in the scroller;
 *  - one of them starts from a measured length, the scroller's offset from
 *    the bar's middle, which moves that centre onto the bar's;
 *  - when the icons do not fit, both shrink to nothing and the dock is the
 *    plain start-aligned scroller it always was. They give way BEFORE any
 *    icon: a flex item shrinks by its basis times its shrink factor, and the
 *    rail's buttons shrink too (a short side rail squeezes them), so with a
 *    factor of 1 a 236 px spacer took a third of every button's size on a
 *    left rail (measured 2026-11-17). On a full rail, centre then looks like
 *    start: there is no room left to move the icons into.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import type { DockAlign } from './dockLensPrefs';

/** Shrink factor of a spacer: far above a button's 1, so the spacer always gives way first. */
export const SPACER_SHRINK = 100000;

/** A span along the rail's axis, in px. */
export interface AxisSpan {
  start: number;
  end: number;
}

/**
 * How much farther the leading spacer must reach than the trailing one so
 * the icons, centred in `content`, land on the middle of `bar`. Negative when
 * the trailing one must reach farther. Whole px: a fraction would re-render
 * the rail on sub-pixel noise.
 *
 * With free room F and spacer bases L and T, the leading spacer gets
 * L + (F − L − T) / 2, so the icons' centre is the content's centre plus
 * (L − T) / 2. Setting that on the bar's centre gives L − T as below.
 */
export function centerOffset(content: AxisSpan, bar: AxisSpan): number {
  return Math.round(bar.start + bar.end - content.start - content.end);
}

/** The two spacers' styles for an alignment, given the measured offset. */
export function dockSpacerStyles(align: DockAlign, offset: number): { lead: CSSProperties | null; trail: CSSProperties | null } {
  // Grow 1 shares the room; the huge shrink factor makes the spacer give way
  // before any button; min 0 lets an overflowing dock take it all back.
  const spacer = (basis: number): CSSProperties => ({ flex: `1 ${SPACER_SHRINK} ${Math.max(0, basis)}px`, minWidth: 0, minHeight: 0 });
  switch (align) {
    case 'end': return { lead: spacer(0), trail: null };
    case 'center': return { lead: spacer(offset), trail: spacer(-offset) };
    default: return { lead: null, trail: null };
  }
}

/** The span of an element's content box along the axis (inside border and padding). */
function contentSpan(el: HTMLElement, vertical: boolean): AxisSpan {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const px = (v: string): number => Number.parseFloat(v) || 0;
  return vertical
    ? { start: r.top + el.clientTop + px(cs.paddingTop), end: r.top + el.clientTop + el.clientHeight - px(cs.paddingBottom) }
    : { start: r.left + el.clientLeft + px(cs.paddingLeft), end: r.left + el.clientLeft + el.clientWidth - px(cs.paddingRight) };
}

function borderSpan(el: HTMLElement, vertical: boolean): AxisSpan {
  const r = el.getBoundingClientRect();
  return vertical ? { start: r.top, end: r.bottom } : { start: r.left, end: r.right };
}

/** What the hook needs of a ResizeObserver. */
type SizeWatch = Pick<ResizeObserver, 'observe' | 'disconnect'>;

const watchSizes = (onChange: () => void): SizeWatch | null =>
  (typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onChange));

/**
 * The live {@link centerOffset} of the dock scroller against its bar, 0 when
 * not centred. Measured again whenever either box changes size: a window
 * resize, the tools group folding (it changes the scroller, not the bar), a
 * desktop added to the pager. `watch` is the ResizeObserver, a parameter only
 * so a test can fire it (the test setup pins a silent one on `window`).
 */
export function useDockCenterOffset(
  dock: HTMLElement | null,
  bar: HTMLElement | null,
  vertical: boolean,
  enabled: boolean,
  watch: (onChange: () => void) => SizeWatch | null = watchSizes,
): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (!enabled || !dock || !bar) { setOffset(0); return undefined; }
    const measure = (): void => setOffset(centerOffset(contentSpan(dock, vertical), borderSpan(bar, vertical)));
    measure();
    const ro = watch(measure);
    if (!ro) return undefined;
    ro.observe(dock);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [dock, bar, vertical, enabled, watch]);
  return offset;
}
