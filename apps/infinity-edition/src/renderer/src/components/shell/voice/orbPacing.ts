// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbPacing — how often the orb's animation loops may paint.
 *
 * The orb's light (OrbSkin, OrbAura) is decoration: when the board is busy it
 * must give the frame back. Three signals, all MEASURED or set by the person,
 * never a guess about which app is « heavy »:
 *
 * - a drag is in progress (`body.mnemo-widget-interacting`, set by a window
 *   drag and by the orb's own drag): paint nothing, the moving frame matters
 *   more than the light;
 * - the board is struggling: the interval between two animation frames,
 *   smoothed, stays above STRAINED_MS (a 3D cartridge such as God's Eye View
 *   eating the GPU shows up here) → cap at STRAINED_FPS until it recovers
 *   below RECOVERED_MS (two thresholds, or the cap flickers on the line);
 * - Light mode (`body.mnemo-perf-lite`, Settings › Performance) → cap at LITE_FPS.
 *
 * The loop keeps calling every rAF either way: the interval it measures is the
 * board's real rate, never the capped one.
 */

/** Smoothed frame interval (ms) above which the board counts as struggling (~45 fps). */
export const STRAINED_MS = 22;
/** Below this the board has recovered (~55 fps). */
export const RECOVERED_MS = 18;
/** The cap while the board struggles: decoration gives most of the frame back. */
export const STRAINED_FPS = 20;
/** The cap in Light mode, a choice the person made. */
export const LITE_FPS = 30;
/** Weight of the newest interval in the smoothing. */
const EMA_ALPHA = 0.08;

export interface OrbPacerSignals {
  interacting: () => boolean;
  lite: () => boolean;
}

export interface OrbPacer {
  /** Every rAF, painted or not: the board's real frame rate is measured here. */
  observe(now: number): void;
  /** About to paint: true = paint now. Only a paint advances the cap's clock. */
  allow(now: number): boolean;
  /** observe + allow, for a loop with no cap of its own. */
  shouldPaint(now: number): boolean;
  /** For tests and logs. */
  readonly strained: boolean;
}

/** The body classes the app already sets. */
export const bodySignals: OrbPacerSignals = {
  interacting: () => document.body.classList.contains('mnemo-widget-interacting'),
  lite: () => document.body.classList.contains('mnemo-perf-lite'),
};

/**
 * One pacer per animation loop. A loop with its own frame cap (OrbAura's
 * maxFps) calls `observe` every rAF and `allow` only past its own gate:
 * asking `allow` first advanced this clock on frames the loop then skipped,
 * and the two caps compounded under either one (verifier, 2026-10-21).
 */
export function createOrbPacer(signals: OrbPacerSignals = bodySignals): OrbPacer {
  let prev: number | null = null;
  let ema: number | null = null;
  let lastPaint = -Infinity;
  let strained = false;
  return {
    get strained() { return strained; },
    observe(now: number): void {
      if (prev !== null) {
        // A hidden tab or a breakpoint is not a slow board: ignore long gaps.
        const gap = now - prev;
        if (gap > 0 && gap < 250) ema = ema === null ? gap : ema + (gap - ema) * EMA_ALPHA;
      }
      prev = now;
      if (ema !== null) {
        if (!strained && ema > STRAINED_MS) strained = true;
        else if (strained && ema < RECOVERED_MS) strained = false;
      }
    },
    allow(now: number): boolean {
      if (signals.interacting()) return false;
      const fps = strained ? STRAINED_FPS : signals.lite() ? LITE_FPS : 0;
      // A frame slightly early still counts (monitors do not tick exactly on the cap).
      if (fps > 0 && now - lastPaint < (1000 / fps) * 0.9) return false;
      lastPaint = now;
      return true;
    },
    shouldPaint(now: number): boolean {
      this.observe(now);
      return this.allow(now);
    },
  };
}
