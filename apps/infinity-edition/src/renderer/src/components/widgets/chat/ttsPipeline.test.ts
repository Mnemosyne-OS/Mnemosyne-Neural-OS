// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The read-aloud lead, through the function the hook calls (doc 40 §4bis).
 *
 * Verification pass 2026-09-30: « nothing waits under 1.05× » was held by the
 * pure formula only; changing the threshold the hook read survived the suite
 * (M22). The lead loop now lives in `buildReadAloudLead`, driven here by a
 * fake pipeline that reports a chosen realtime factor.
 */
import { describe, it, expect } from 'vitest';
import { buildReadAloudLead, type LeadPipe } from './ttsPipeline';

/** A pipeline whose every chunk is `secPerChunk` of audio, measured at `factor`. */
function fakePipe(factor: number, secPerChunk = 2, failAt = -1) {
  const enqueued = new Set<number>();
  const asked: number[] = [];
  const pipe: LeadPipe = {
    enqueue: (i: number) => { enqueued.add(i); },
    get: async (i: number) => {
      asked.push(i);
      if (i === failAt) return null;
      return { samples: new Float32Array(16_000 * secPerChunk), sampleRate: 16_000 };
    },
    measured: () => ({ factor, secPerChar: 0.1, chars: 20 }),
  };
  return { pipe, enqueued, asked };
}

/** Ten chunks of 20 characters: 20 s of estimated audio at 0.1 s per character. */
const CHUNKS = Array.from({ length: 10 }, () => 'x'.repeat(20));

describe('buildReadAloudLead', () => {
  it('an engine at realtime or faster waits for nothing: no lead, only chunk 0 awaited', async () => {
    for (const f of [0.5, 1, 1.02, 1.05]) {
      const { pipe, asked } = fakePipe(f);
      expect(await buildReadAloudLead(pipe, CHUNKS, 1, () => true), `${f}`).toBe(0);
      expect(asked, `${f}`).toEqual([0]);
    }
  });

  it('a slower engine holds the first sound until enough audio is buffered', async () => {
    // f = 1.5 over 20 s needs 20 × 0.5 / 1.5 ≈ 6.7 s: chunk 0 plus three more of 2 s.
    const { pipe, asked } = fakePipe(1.5);
    expect(await buildReadAloudLead(pipe, CHUNKS, 1, () => true)).toBe(4);
    expect(asked).toEqual([0, 1, 2, 3]);
  });

  it('a single chunk never builds a lead, whatever the engine', async () => {
    const { pipe } = fakePipe(2);
    expect(await buildReadAloudLead(pipe, ['x'.repeat(20)], 1, () => true)).toBe(0);
  });

  it('a failed chunk stops the lead where it is, and playback starts', async () => {
    const { pipe } = fakePipe(1.5, 2, 2);
    expect(await buildReadAloudLead(pipe, CHUNKS, 1, () => true)).toBe(2);
  });

  it('a superseded turn returns null, never a lead to play', async () => {
    const { pipe } = fakePipe(1.5);
    expect(await buildReadAloudLead(pipe, CHUNKS, 1, () => false)).toBeNull();
  });

  it('a fast engine superseded while chunk 0 synthesized returns null too, not 0', async () => {
    // 0 would mean « play now » for a turn that was stopped.
    const { pipe } = fakePipe(1);
    expect(await buildReadAloudLead(pipe, CHUNKS, 1, () => false)).toBeNull();
  });
});
