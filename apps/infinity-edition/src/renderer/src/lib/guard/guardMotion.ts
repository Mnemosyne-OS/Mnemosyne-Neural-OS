// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardMotion.ts — when the camera saw a movement, and where
 * (doc 152 §21.5). Pure: small grey frames in, a verdict out, so a test plays
 * a person walking across a room in a few lines.
 *
 *  - A frame is the camera's image reduced to {@link MOTION_W} × {@link MOTION_H}
 *    grey levels. The background is a slow running average of the frames.
 *  - Light: a lamp switched on shifts EVERY pixel the same way, a person
 *    changes a ZONE. The mean shift of the frame against the background is
 *    taken out before a pixel is judged changed.
 *  - A trigger = the share of changed pixels above the sensitivity's floor on
 *    {@link CONSECUTIVE} frames in a row, after {@link WARMUP_FRAMES} frames
 *    spent learning the room (the camera's own exposure settles meanwhile).
 *  - Where: the centre of the changed pixels. 🪤 The webcam's image is NOT a
 *    mirror: someone standing at the screen's left (seen from the room) is on
 *    the image's RIGHT. The avatar faces the room, so it looks at
 *    `x = -imageX` (tested).
 *  - The background learns fast where nothing moved and slowly where something
 *    did: someone standing still is not absorbed in two seconds.
 *
 * @module lib/guard/guardMotion
 */
/* eslint-disable @typescript-eslint/no-non-null-assertion -- typed-array hot loops over a whole frame: every index is bounded by the loop, and a `?? 0` per pixel would only hide a size error the feed() check already throws on. */

export const MOTION_W = 160;
export const MOTION_H = 90;
/** Frames spent learning the room before anything is judged (~2 s at 5 frames a second). */
export const WARMUP_FRAMES = 10;
/** Frames in a row above the floor that make a trigger. */
export const CONSECUTIVE = 2;
/** How fast the background follows where nothing moved, and where something did. */
const LEARN_STILL = 0.05;
const LEARN_MOVED = 0.005;
/** Below this share of changed pixels, the gaze is not worth sending. */
export const GAZE_FLOOR = 0.003;

/** A pixel is changed past `pixel` grey levels; a frame moved past `share` of its pixels. */
export const SENSITIVITY: Record<GuardSettings['motionSensitivity'], { pixel: number; share: number }> = {
  low: { pixel: 34, share: 0.05 },
  medium: { pixel: 24, share: 0.02 },
  high: { pixel: 16, share: 0.008 },
};

export interface MotionVerdict {
  /** Share of the frame that changed, 0..1. */
  share: number;
  /** Where the avatar looks (-1..1 each, x towards the screen's right, y up), or null when too little moved. */
  look: { x: number; y: number } | null;
  /** A trigger, this frame. */
  triggered: boolean;
}

/** RGBA (ImageData) to grey levels, Rec. 601 luma, integer math. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, out: Uint8Array = new Uint8Array(rgba.length / 4)): Uint8Array {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (rgba[i]! * 77 + rgba[i + 1]! * 150 + rgba[i + 2]! * 29) >> 8;
  }
  return out;
}

/**
 * Where the avatar looks for motion centred at (u, v) of the image (0..1,
 * u left→right, v top→bottom): mirrored on x, y turned upwards.
 */
export function gazeFromImage(u: number, v: number): { x: number; y: number } {
  const c = (n: number) => Math.max(-1, Math.min(1, n));
  return { x: c(-(2 * u - 1)), y: c(1 - 2 * v) };
}

export class MotionDetector {
  private bg: Float32Array | null = null;
  private frames = 0;
  private above = 0;

  constructor(private readonly cfg: { pixel: number; share: number }, private readonly w = MOTION_W, private readonly h = MOTION_H) {}

  feed(gray: Uint8Array): MotionVerdict {
    const n = this.w * this.h;
    if (gray.length !== n) throw new Error(`MOTION_FRAME_SIZE ${gray.length} != ${n}`);
    if (!this.bg) {
      this.bg = Float32Array.from(gray);
      this.frames = 1;
      return { share: 0, look: null, triggered: false };
    }
    const bg = this.bg;
    // The frame's mean shift against the background: the light, not a person.
    let shift = 0;
    for (let i = 0; i < n; i++) shift += gray[i]! - bg[i]!;
    shift /= n;

    let changed = 0, sx = 0, sy = 0;
    for (let i = 0; i < n; i++) {
      const d = gray[i]! - bg[i]! - shift;
      const moved = d > this.cfg.pixel || d < -this.cfg.pixel;
      if (moved) {
        changed++;
        sx += i % this.w;
        sy += (i / this.w) | 0;
      }
      bg[i] = bg[i]! + (gray[i]! - bg[i]!) * (moved ? LEARN_MOVED : LEARN_STILL);
    }
    this.frames++;
    const share = changed / n;
    const look = share >= GAZE_FLOOR && changed > 0
      ? gazeFromImage((sx / changed + 0.5) / this.w, (sy / changed + 0.5) / this.h)
      : null;
    if (this.frames <= WARMUP_FRAMES) return { share, look: null, triggered: false };
    this.above = share >= this.cfg.share ? this.above + 1 : 0;
    const triggered = this.above === CONSECUTIVE;
    return { share, look, triggered };
  }
}
