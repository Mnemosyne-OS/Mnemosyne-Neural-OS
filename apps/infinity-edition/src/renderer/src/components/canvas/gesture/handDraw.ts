// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * handDraw — draws the hands of one analysed frame on a 2D canvas: the
 * skeleton with its glow, the joints, and the pinch gap.
 *
 * One drawing for two surfaces: the gesture studio's black stage
 * (ImmersiveHandsStage) and the hand pointer over the board
 * (GestureHandOverlay, 2026-10-01: « utiliser cette représentation de main
 * comme pointeur de souris sur le dashboard »). Two copies would drift, and
 * the hand would not look the same in the studio as on the board.
 *
 * The colour follows the pinch state, the quantity both surfaces teach.
 *
 * @module components/canvas/gesture/handDraw
 */
import { projectHand, isDrawable, HAND_CONNECTIONS, PINCH_TIPS, type ProjectOptions } from './handSkeleton';
import { pinchStateOf } from './frameOwner';
import { DEFAULT_GESTURE_CONFIG } from './gestureIntent';
import type { GestureDebugFrame } from './gestureDebugStatus';

/** Colour of a hand by its pinch state. */
export const HAND_HUE = {
  closed: 'hsl(140, 70%, 60%)',
  open: 'hsl(265, 85%, 72%)',
  between: 'hsl(45, 90%, 62%)',
  unknown: 'hsl(0, 0%, 65%)',
} as const;

/**
 * Grow (or shrink) projected points around the wrist (point 0): the wrist is
 * what the engine aims with, so a bigger drawing stays where the aim is.
 * A wrist that cannot be drawn leaves the points as they are.
 */
export function scaleAroundWrist(pts: readonly { x: number; y: number }[], scale: number): { x: number; y: number }[] {
  const wrist = pts[0];
  if (scale === 1 || !isDrawable(wrist)) return pts.slice();
  return pts.map(p => ({ x: wrist.x + (p.x - wrist.x) * scale, y: wrist.y + (p.y - wrist.y) * scale }));
}

/**
 * Draw every hand of `frame` that carries a skeleton. `opacity` scales the
 * whole drawing (1 = the studio's own look), `scale` its size around the
 * wrist, line widths and dots included.
 *
 * 🎭 A hand without a collected skeleton is not drawn: a dot at its wrist
 * would look like a hand seen badly, when the frame simply came before the
 * request for landmarks reached the engine.
 */
export function drawHands(
  ctx: CanvasRenderingContext2D,
  frame: GestureDebugFrame | null,
  project: ProjectOptions,
  opacity = 1,
  scale = 1,
): void {
  for (const hand of frame?.hands ?? []) {
    if (!hand.landmarks || hand.landmarks.length === 0) continue;
    const pts = scaleAroundWrist(projectHand(hand.landmarks, project), scale);
    const state = pinchStateOf(
      hand.pinch,
      frame?.pinchClose ?? DEFAULT_GESTURE_CONFIG.pinchClose,
      frame?.pinchOpen ?? DEFAULT_GESTURE_CONFIG.pinchOpen,
    );
    const colour = HAND_HUE[state];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // A wide faint pass under a narrow bright one: the glow is what makes a
    // line drawing read as something floating in front of the screen.
    for (const pass of [{ w: 22, a: 0.10 }, { w: 6, a: 0.55 }]) {
      ctx.strokeStyle = colour;
      ctx.globalAlpha = pass.a * opacity;
      ctx.lineWidth = pass.w * scale;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const p = pts[a];
        const q = pts[b];
        if (!isDrawable(p) || !isDrawable(q)) continue;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
    }

    ctx.globalAlpha = 0.75 * opacity;
    ctx.fillStyle = colour;
    for (const p of pts) {
      if (!isDrawable(p)) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // The two fingertips the pinch is measured between, and the gap itself.
    const thumb = pts[PINCH_TIPS.thumb];
    const finger = pts[PINCH_TIPS.index];
    if (isDrawable(thumb) && isDrawable(finger)) {
      ctx.globalAlpha = 0.9 * opacity;
      for (const tip of [thumb, finger]) {
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 11 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 0.5 * opacity;
      ctx.setLineDash([5, 7]);
      ctx.lineWidth = 2 * scale;
      ctx.strokeStyle = colour;
      ctx.beginPath();
      ctx.moveTo(thumb.x, thumb.y);
      ctx.lineTo(finger.x, finger.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }
}

/**
 * Size a canvas to its CSS box at the device pixel ratio, clear it, and
 * return its CSS size. Shared by both surfaces' animation loops.
 */
export function prepareCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): { width: number; height: number } {
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { width, height };
}
