// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * rewindRecorder.ts — the loop of the hidden recorder page (doc 220 §9).
 *
 * Every 1/REWIND_FPS second it grabs one frame of the screen stream, encodes
 * it as JPEG and pushes it in the ring; it answers main's asks (freeze, one
 * frame, resume) and reports what it actually gets (fps, ms per frame, MB).
 *
 * The browser is behind {@link RecorderDeps}: the page wires the real stream
 * and canvas, a test drives fakes.
 *
 * @module components/captures/rewindRecorder
 */
import { REWIND_FPS, RewindRing } from './rewindRing';

/** One frame grabbed and ready to encode. */
export interface Grab { width: number; height: number; jpeg: () => Promise<Uint8Array>; close?: () => void }

export interface RecorderDeps {
  /** Grabs the stream's current frame; null when the stream has none (yet). */
  grab: () => Promise<Grab | null>;
  now: () => number;
  /** Sends the readout to main. */
  stats: (s: ReturnType<RewindRing['stats']>) => void;
  /** Answers one of main's asks. */
  reply: (id: number, data: unknown) => void;
}

export type RecorderAsk = { id: number; kind: 'freeze' | 'frame' | 'resume'; index?: number };

/** Readout cadence: often enough to watch, rare enough to cost nothing. */
export const STATS_EVERY = 10;

export class RewindRecorder {
  readonly ring = new RewindRing();
  private busy = false;
  private ticks = 0;
  private failures = 0;

  constructor(private readonly deps: RecorderDeps) {}

  /**
   * One tick of the loop. A tick that comes while the last frame is still
   * encoding is skipped: on a slow machine the rate drops, frames never pile up.
   */
  async tick(): Promise<void> {
    this.ticks += 1;
    if (this.ticks % STATS_EVERY === 0) this.deps.stats(this.ring.stats());
    if (this.busy || this.ring.stats().frozen) return;
    this.busy = true;
    const t0 = this.deps.now();
    try {
      const g = await this.deps.grab();
      if (!g) return;
      try {
        const bytes = await g.jpeg();
        this.ring.push({ at: t0, width: g.width, height: g.height, bytes }, this.deps.now() - t0);
        this.failures = 0;
      } finally {
        g.close?.();
      }
    } catch (err) {
      this.failures += 1;
      // One line per streak, not one per frame.
      if (this.failures === 1 || this.failures % 50 === 0) console.warn(`[rewind] frame not kept (${this.failures}):`, err);
    } finally {
      this.busy = false;
    }
  }

  /** Main's asks: freeze the ring, one frame's bytes, resume. */
  answer(ask: RecorderAsk): void {
    if (!ask || typeof ask.id !== 'number') return;
    if (ask.kind === 'freeze') this.deps.reply(ask.id, this.ring.freeze());
    else if (ask.kind === 'frame') this.deps.reply(ask.id, this.ring.frame(Number(ask.index))?.bytes ?? null);
    else if (ask.kind === 'resume') this.ring.resume();
  }
}

/** The loop's period. */
export const TICK_MS = Math.round(1000 / REWIND_FPS);
