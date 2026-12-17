// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceMemoryGate.test.ts — the gate in front of the orb, and its refusals.
 *
 * Pressing the orb was the only model-loading entry point in the app with no
 * gate at all. Adding one is easy; adding one that does not LIE is the work,
 * and every case below is about the lying:
 *
 *  - an unread sensor must not become a refusal (an absent measurement is not
 *    a small measurement);
 *  - a floor must never be inferred from the pieces that declare nothing;
 *  - and a machine with room must not be stopped, or the warning becomes noise
 *    and stops being read at all.
 */
import { describe, it, expect } from 'vitest';
import { voiceFloorGb, voiceMemoryVerdict, MEMORY_HEADROOM, gb } from './voiceMemoryGate';

/** A plan with nothing declared — each test names only what it is about. */
const nothing = { sttFloorGb: null, ttsFloorGb: null };

describe('voiceFloorGb', () => {
  it('adds up what is actually about to start', () => {
    expect(voiceFloorGb({ sttFloorGb: 1.6, ttsFloorGb: 5 })).toBeCloseTo(6.6);
  });

  it('counts only the pieces that declare a size', () => {
    expect(voiceFloorGb({ ...nothing, sttFloorGb: 1.6 })).toBe(1.6);
    // The voice engine is the biggest single cost of a press and the one that
    // used to arrive after the answer, invisible.
    expect(voiceFloorGb({ ...nothing, ttsFloorGb: 5 })).toBe(5);
  });

  it('is null when nothing about to start declares one', () => {
    // The default install: web-speech voice, whisper-small in the process we
    // are already running, cloud replies. There is nothing to warn about, and
    // inventing a number here would warn on every press forever.
    expect(voiceFloorGb(nothing)).toBeNull();
  });

  it('ignores a nonsense declaration rather than folding it in', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(voiceFloorGb({ ...nothing, sttFloorGb: bad }), String(bad)).toBeNull();
    }
  });
});

describe('voiceMemoryVerdict', () => {
  it('warns when the machine is short of the floor plus its headroom', () => {
    const v = voiceMemoryVerdict(2, 3);
    expect(v.kind).toBe('short');
  });

  it('lets a machine with room through', () => {
    const v = voiceMemoryVerdict(12, 3);
    expect(v.kind).toBe('ok');
  });

  it('keeps headroom past the floor, because weights are not the whole cost', () => {
    // Exactly the floor free is how you land in swap: the runtime also holds a
    // graph, a KV cache and an interpreter around those weights.
    expect(voiceMemoryVerdict(3, 3).kind).toBe('short');
    expect(voiceMemoryVerdict(3 * MEMORY_HEADROOM, 3).kind).toBe('ok');
  });

  it('treats an unread measurement as unknown, never as a refusal', () => {
    // The failure this exists to prevent: a sensor that could not be read
    // turning into a feature that does not work.
    for (const free of [null, Number.NaN, -1]) {
      expect(voiceMemoryVerdict(free as number | null, 3).kind, String(free)).toBe('unknown');
    }
  });

  it('says nothing when nothing declares a requirement', () => {
    for (const floor of [null, 0, Number.NaN]) {
      expect(voiceMemoryVerdict(1, floor as number | null).kind, String(floor)).toBe('unknown');
    }
  });

  it('carries the two numbers it judged on, so the dialog quotes and never recomputes', () => {
    const v = voiceMemoryVerdict(2, 3);
    expect(v).toMatchObject({ kind: 'short', freeGb: 2, floorGb: 3 });
  });

  it('reads a machine with zero free as short, not as unmeasured', () => {
    // 0 free IS a measurement, and the one that matters most.
    expect(voiceMemoryVerdict(0, 3).kind).toBe('short');
  });
});

describe('gb', () => {
  it('keeps one decimal and does not invent precision', () => {
    expect(gb(3.456)).toBe('3.5');
    expect(gb(12)).toBe('12');
  });
});
