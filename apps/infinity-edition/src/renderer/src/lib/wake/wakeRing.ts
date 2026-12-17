// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * wakeRing — the last 20 seconds of the wake listener's microphone, in memory
 * only (doc 165 §5).
 *
 * Every sample has an absolute index, counted from the first one the listener
 * sent to the engine. The engine names an utterance by those indices
 * (`start`, `end`), and the ring hands the same samples to the orb, so the
 * sentence « Irina, ouvre l'agenda » arrives whole, name included.
 *
 * 🚨 Nothing here touches the disk (doc 165 rule 3). The ring overwrites
 * itself; an utterance nobody woke for is gone 20 s later.
 *
 * @module lib/wake/wakeRing
 */

import { float32ToInt16, int16ToBytes } from '../guard/guardSignal';

/** 16 kHz mono, the rate the engine and the orb's transcription both read. */
export const WAKE_RATE = 16_000;

/** 20 s cover a long sentence, the engine's verdict and the orb's opening (doc 165 §5). */
export const WAKE_RING_SECONDS = 20;

/** A ring of samples with absolute indices: what came in, by when, never on disk. */
export class WakeRing {
  private readonly buf: Float32Array;
  private written = 0;

  constructor(readonly capacity = WAKE_RATE * WAKE_RING_SECONDS) {
    this.buf = new Float32Array(capacity);
  }

  /** Samples received since the ring was made (or reset). */
  get total(): number {
    return this.written;
  }

  push(samples: Float32Array): void {
    let src = samples;
    // A chunk longer than the ring: only its tail can be kept.
    if (src.length > this.capacity) {
      this.written += src.length - this.capacity;
      src = src.subarray(src.length - this.capacity);
    }
    const at = this.written % this.capacity;
    const first = Math.min(src.length, this.capacity - at);
    this.buf.set(src.subarray(0, first), at);
    if (first < src.length) this.buf.set(src.subarray(first), 0);
    this.written += src.length;
  }

  /**
   * Samples [start, end), or null when part of that span is no longer (or not
   * yet) in the ring. 🎭 Never a shorter slice passed off as the whole: a
   * sentence with its first word cut is a different sentence.
   */
  slice(start: number, end: number): Float32Array | null {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) return null;
    if (end > this.written || start < this.written - this.capacity) return null;
    const out = new Float32Array(end - start);
    const from = start % this.capacity;
    const first = Math.min(out.length, this.capacity - from);
    out.set(this.buf.subarray(from, from + first), 0);
    if (first < out.length) out.set(this.buf.subarray(0, out.length - first), first);
    return out;
  }

  reset(): void {
    this.written = 0;
    this.buf.fill(0);
  }
}

/** Float samples to the 16-bit little-endian PCM the engine reads (the Guard's converter). */
export function toInt16Pcm(samples: Float32Array): ArrayBuffer {
  const bytes = int16ToBytes(float32ToInt16(samples));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
