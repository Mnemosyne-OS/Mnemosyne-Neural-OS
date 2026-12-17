// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sttCeiling + readTtsVolume — the two ways voice failed silently.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  withCeiling, isSttTimeout, sttTimeoutStep,
  STT_START_CEILING_MS, MIC_CEILING_MS,
} from './sttCeiling';
import { readTtsVolume, TTS_VOLUME_KEY } from './useTextToSpeech';

describe('withCeiling', () => {
  it('passes a value through untouched when it settles in time', async () => {
    await expect(withCeiling(Promise.resolve('ok'), 1000, 'start')).resolves.toBe('ok');
  });

  it('lets the original rejection win — it does not mask a real error', async () => {
    const boom = Promise.reject(new Error('NotAllowedError'));
    await expect(withCeiling(boom, 1000, 'mic')).rejects.toThrow('NotAllowedError');
  });

  it('rejects with the step when nothing ever settles', async () => {
    vi.useFakeTimers();
    try {
      const forever = new Promise(() => { /* the bug: this never resolves */ });
      const raced = withCeiling(forever, 45_000, 'start');
      const assertion = expect(raced).rejects.toThrow('stt-timeout:start');
      await vi.advanceTimersByTimeAsync(45_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears its timer on the happy path', async () => {
    // A 45s handle left behind on every successful listen would keep the
    // renderer awake for nothing.
    const clear = vi.fn();
    const set = vi.fn(() => 'handle' as unknown as ReturnType<typeof setTimeout>);
    await withCeiling(Promise.resolve(1), 45_000, 'start', set as never, clear as never);
    expect(clear).toHaveBeenCalledWith('handle');
  });

  it('names which half hung', () => {
    expect(sttTimeoutStep(new Error('stt-timeout:start'))).toBe('start');
    expect(sttTimeoutStep(new Error('stt-timeout:mic'))).toBe('mic');
    // A model that will not answer and a microphone that will not open send the
    // user to two different places; an unrelated error must not claim either.
    expect(sttTimeoutStep(new Error('NotAllowedError'))).toBeNull();
    expect(isSttTimeout(new Error('stt-timeout:mic'))).toBe(true);
    expect(isSttTimeout('no-speech')).toBe(false);
  });

  it('allows a cold model load — the ceiling is not a latency policy', () => {
    // large-v3-turbo was measured at ~16s from disk to CUDA.
    expect(STT_START_CEILING_MS).toBeGreaterThan(20_000);
    expect(MIC_CEILING_MS).toBeGreaterThan(5_000);
  });

  describe('onOrphan — Promise.race never cancels the loser', () => {
    it('hands the late value to onOrphan when the ceiling wins and the promise resolves anyway', async () => {
      vi.useFakeTimers();
      try {
        let resolveLate!: (v: string) => void;
        const late = new Promise<string>((res) => { resolveLate = res; });
        const onOrphan = vi.fn();
        const raced = withCeiling(late, 1000, 'mic', undefined, undefined, onOrphan);
        const assertion = expect(raced).rejects.toThrow('stt-timeout:mic');
        await vi.advanceTimersByTimeAsync(1000);
        await assertion;
        expect(onOrphan, 'nothing was told the mic/AudioContext arrived late').not.toHaveBeenCalled();
        resolveLate('a live capture handle');
        await vi.waitFor(() => expect(onOrphan).toHaveBeenCalledWith('a live capture handle'));
      } finally {
        vi.useRealTimers();
      }
    });

    it('never fires onOrphan on the happy path (promise wins the race)', async () => {
      const onOrphan = vi.fn();
      await withCeiling(Promise.resolve('fast'), 1000, 'mic', undefined, undefined, onOrphan);
      // Flush microtasks — the .then() attached for orphan tracking must not
      // fire just because the promise it watches happened to resolve normally.
      await Promise.resolve();
      expect(onOrphan).not.toHaveBeenCalled();
    });

    it('never fires onOrphan when the late promise rejects instead of resolving', async () => {
      vi.useFakeTimers();
      try {
        let rejectLate!: (e: Error) => void;
        const late = new Promise<string>((_res, rej) => { rejectLate = rej; });
        const onOrphan = vi.fn();
        const raced = withCeiling(late, 1000, 'mic', undefined, undefined, onOrphan);
        const assertion = expect(raced).rejects.toThrow('stt-timeout:mic');
        await vi.advanceTimersByTimeAsync(1000);
        await assertion;
        rejectLate(new Error('device unplugged'));
        await Promise.resolve(); await Promise.resolve();
        expect(onOrphan).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe('readTtsVolume', () => {
  beforeEach(() => localStorage.clear());

  it('an unset slider is half volume, NOT silence', () => {
    // `Number(null)` is 0, and 0 passes finite / >= 0 / <= 1 — so the fallback
    // was unreachable and every reply was spoken at volume zero.
    expect(readTtsVolume()).toBe(0.5);
  });

  it('an empty string is not silence either', () => {
    localStorage.setItem(TTS_VOLUME_KEY, '');
    expect(readTtsVolume()).toBe(0.5);
  });

  it('a deliberate zero IS honoured — muting must stay possible', () => {
    localStorage.setItem(TTS_VOLUME_KEY, '0');
    expect(readTtsVolume()).toBe(0);
  });

  it('reads a real setting, and rejects out-of-range or junk', () => {
    localStorage.setItem(TTS_VOLUME_KEY, '0.3');
    expect(readTtsVolume()).toBe(0.3);
    localStorage.setItem(TTS_VOLUME_KEY, '4');
    expect(readTtsVolume()).toBe(0.5);
    localStorage.setItem(TTS_VOLUME_KEY, 'loud');
    expect(readTtsVolume()).toBe(0.5);
  });
});
