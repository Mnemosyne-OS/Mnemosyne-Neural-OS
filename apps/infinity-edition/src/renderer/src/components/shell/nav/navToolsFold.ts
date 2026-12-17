// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * navToolsFold — the arithmetic of folding the rail's system-tools group.
 *
 * 🚨 The fold was written for a COLUMN and never re-read for a ROW. It animates
 * `max-height`, which on a horizontal rail hides the buttons without giving
 * back a single pixel of width: the tools vanish and the gap they left stays
 * reserved, so the dock entries (flex:1) gain nothing. Field verdict, 2026-09-15:
 * "c'est pas un repli si c'est juste caché". A fold is a promise about SPACE,
 * not about visibility — so the property that animates is the one that lies on
 * the rail's own axis.
 *
 * 🎭 The open extent is MEASURED, and an unmeasured box falls back to a constant
 * rather than to zero. A group whose content has never been laid out (first
 * paint, jsdom, a hidden rail) reports 0, and `max-width: 0px` on an OPEN group
 * is the tools disappearing for good — the failure of believing a number nobody
 * measured. Absent is not zero here either.
 *
 * The measurement is also what makes the spring visible: an overshooting ease
 * against a generous constant cap overshoots into slack nobody can see, because
 * the element stops at its content width. Against the real extent, the overshoot
 * is real and the dock entries next to it spring back with it.
 */
import type { CSSProperties } from 'react';

/** Which side of the rail the fold travels along. */
export type FoldAxis = 'width' | 'height';

/**
 * What an open group may be worth when nothing has measured it.
 * Six 36px buttons and their 4px gaps come to 236px; the slack is deliberate,
 * and it is only ever reached when the real extent is unknown.
 */
export const FOLD_FALLBACK_PX = 280;

/** Opening overshoots (back-out); closing does not — a spring into a hard floor
 *  of 0 is clamped away and only reads as a stall. */
export const FOLD_OPEN_EASE = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
export const FOLD_CLOSE_EASE = 'cubic-bezier(0.32, 0, 0.67, 0)';
export const FOLD_OPEN_MS = 420;
export const FOLD_CLOSE_MS = 220;

/** The CSS property the fold animates on this axis. */
export function foldProperty(axis: FoldAxis): 'max-width' | 'max-height' {
  return axis === 'width' ? 'max-width' : 'max-height';
}

/**
 * Did THIS transitionend belong to the fold?
 *
 * 🪤 The guard used to spell 'max-height' literally, so on a horizontal rail it
 * would never match and the group would stay clipped for ever — which is where
 * the presets and display popups live, and they are absolutely positioned.
 */
export function isFoldTransitionEnd(propertyName: string, axis: FoldAxis): boolean {
  return propertyName === foldProperty(axis);
}

/** The open extent in px: what was measured, or the constant when it was not. */
export function foldExtentPx(measured: number | null | undefined): number {
  return typeof measured === 'number' && measured > 0 ? measured : FOLD_FALLBACK_PX;
}

export interface FoldStyleInput {
  open: boolean;
  axis: FoldAxis;
  /** Content extent along the axis, in px. `null` = nobody has measured it. */
  measured: number | null;
  /** True while the size transition is still running. */
  animating: boolean;
  reducedMotion: boolean;
}

/**
 * The group's own style. Overflow is part of it: clipped while it moves,
 * visible once open so the presets and display dropdowns can escape the rail.
 */
export function toolsFoldStyle({
  open, axis, measured, animating, reducedMotion,
}: FoldStyleInput): CSSProperties {
  const extent = open ? `${foldExtentPx(measured)}px` : '0px';
  const prop = foldProperty(axis);
  const motion = open
    ? `${prop} ${FOLD_OPEN_MS}ms ${FOLD_OPEN_EASE}, opacity 200ms ease`
    : `${prop} ${FOLD_CLOSE_MS}ms ${FOLD_CLOSE_EASE}, opacity 140ms ease`;
  return {
    ...(axis === 'width'
      // The cross axis is untouched by the fold and keeps what the group always
      // had: a row fills the rail's height, a column fills its width.
      ? { maxWidth: extent, height: '100%' }
      : { maxHeight: extent, width: '100%' }),
    opacity: open ? 1 : 0,
    overflow: open && !animating ? 'visible' : 'hidden',
    pointerEvents: open ? 'auto' : 'none',
    transition: reducedMotion ? 'none' : motion,
  };
}

/**
 * The inner wrapper keeps its natural size while the outer one is clipped to
 * zero. Without it the buttons are flex children of a 0px box and shrink to
 * nothing, which both breaks the measurement and makes the fold snap instead of
 * slide.
 */
export function foldInnerStyle(axis: FoldAxis): CSSProperties {
  return {
    display: 'flex',
    flexDirection: axis === 'width' ? 'row' : 'column',
    alignItems: 'center',
    gap: '4px',
    ...(axis === 'width' ? { width: 'max-content', height: '100%' } : { height: 'max-content', width: '100%' }),
  };
}
