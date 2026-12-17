// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * rewindRing.ts — the last seconds of the screen, in memory (doc 220 §9).
 *
 * The rewind keeps a ring of JPEG frames so a moment that passed can be
 * annotated afterwards. Pure: no DOM, no timer, no capture. The recorder page
 * pushes frames, main freezes the ring at the hotkey and reads frames by index.
 *
 *  - Bounded twice: a number of frames (seconds × rate) and a number of bytes,
 *    the oldest frames leave first.
 *  - Frozen at the hotkey: no frame is added while the veil shows it, so the
 *    indexes the veil holds stay true and the ring never fills with pictures
 *    of the veil itself.
 *  - Never on disk: the bytes live here and nowhere else.
 *
 * @module components/captures/rewindRing
 */

import type { RewindFrameInfo, RewindStats } from '../../../../shared/types/captures/rewindRing';
export type { RewindFrameInfo, RewindStats } from '../../../../shared/types/captures/rewindRing';

export interface RewindFrame {
  /** Epoch ms when the frame was grabbed. */
  at: number;
  width: number;
  height: number;
  /** JPEG bytes. */
  bytes: Uint8Array;
}

export const REWIND_SECONDS = 10;
export const REWIND_FPS = 5;
/** 80 MB: about 130 frames of a 4K screen at JPEG 0.8, well over the 50 kept. */
export const REWIND_MAX_BYTES = 80 * 1024 * 1024;

export class RewindRing {
  private frames: RewindFrame[] = [];
  private total = 0;
  private frozen = false;
  private encodeMs: number[] = [];

  constructor(
    private readonly maxFrames = REWIND_SECONDS * REWIND_FPS,
    private readonly maxBytes = REWIND_MAX_BYTES,
  ) {}

  /** Adds a frame unless frozen; drops the oldest past either bound. */
  push(frame: RewindFrame, encodeMs?: number): boolean {
    if (this.frozen || !frame.bytes.length) return false;
    this.frames.push(frame);
    this.total += frame.bytes.length;
    while (this.frames.length > this.maxFrames || (this.total > this.maxBytes && this.frames.length > 1)) {
      const old = this.frames.shift();
      if (old) this.total -= old.bytes.length;
    }
    if (encodeMs !== undefined && Number.isFinite(encodeMs)) {
      this.encodeMs.push(encodeMs);
      if (this.encodeMs.length > 20) this.encodeMs.shift();
    }
    return true;
  }

  /** Stops the intake and lists the frames, oldest first. */
  freeze(): RewindFrameInfo[] {
    this.frozen = true;
    return this.frames.map((f, index) => ({ index, at: f.at, width: f.width, height: f.height }));
  }

  /** The intake starts again (the veil closed). */
  resume(): void {
    this.frozen = false;
  }

  /** A frame's bytes by its index in the last freeze; null when out of range. */
  frame(index: number): RewindFrame | null {
    return Number.isInteger(index) && index >= 0 && index < this.frames.length ? this.frames[index] ?? null : null;
  }

  /** Forgets every frame (the rewind was switched off). */
  clear(): void {
    this.frames = [];
    this.total = 0;
    this.encodeMs = [];
    this.frozen = false;
  }

  stats(): RewindStats {
    const n = this.frames.length;
    const first = this.frames[0];
    const last = this.frames[n - 1];
    const span = n >= 2 && first && last ? (last.at - first.at) / 1000 : 0;
    const ms = this.encodeMs.length ? this.encodeMs.reduce((a, b) => a + b, 0) / this.encodeMs.length : null;
    return {
      frames: n,
      bytes: this.total,
      fps: span > 0 ? Math.round(((n - 1) / span) * 10) / 10 : null,
      msPerFrame: ms === null ? null : Math.round(ms),
      width: last?.width ?? null,
      height: last?.height ?? null,
      frozen: this.frozen,
    };
  }
}
