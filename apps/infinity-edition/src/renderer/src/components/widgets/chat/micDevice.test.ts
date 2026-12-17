// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * micDevice.test — the one door, and whether the light behind it is honest.
 *
 * 🚨 The rule that matters: a caller that tears down the way it always did —
 * `stream.getTracks().forEach(t => t.stop())` — must still close the entry.
 * `stop()` does NOT fire `ended`, so a registry that only listened for events
 * would show a microphone as open for the rest of the session, which is how an
 * indicator becomes a light nobody believes. The registry therefore SWEEPS
 * `readyState` rather than rewriting anybody's `stop`.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cutAllMics, openMic, openMics, subscribeMics } from './micDevice';

/** A track that behaves like Chromium's: `stop()` ends it and fires nothing. */
function fakeTrack(): MediaStreamTrack {
  const listeners: (() => void)[] = [];
  const t = {
    readyState: 'live' as MediaStreamTrack['readyState'],
    stop() { (t as { readyState: string }).readyState = 'ended'; },
    addEventListener: (_: string, cb: () => void) => { listeners.push(cb); },
    /** Test-only: the browser ending it by itself (device unplugged). */
    __end() {
      (t as { readyState: string }).readyState = 'ended';
      for (const cb of listeners) cb();
    },
  };
  return t as unknown as MediaStreamTrack;
}

function fakeStream(n = 1): MediaStream {
  const tracks = Array.from({ length: n }, fakeTrack);
  return { getTracks: () => tracks } as unknown as MediaStream;
}

let next: MediaStream;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  next = fakeStream();
  // Close anything a previous test left behind, so counts start at zero.
  cutAllMics();
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: vi.fn(async () => next) } },
  });
});

describe('who has the microphone', () => {
  it('counts an opened one, with what asked for it', async () => {
    await openMic('dictation');
    expect(openMics()).toHaveLength(1);
    // 🎭 The label is the point: "on" says nothing you can act on.
    expect(openMics()[0]!.label).toBe('dictation');
    expect(openMics()[0]!.since).toBeGreaterThan(0);
  });

  it('closes when the caller stops the track, which fires no event', async () => {
    // 🚨 The case a listener-only registry misses forever.
    const stream = await openMic('recorder');
    expect(openMics()).toHaveLength(1);
    stream.getTracks().forEach(t => t.stop());
    // ⚠️ Not instant: the sweep costs up to a second of a light still on after
    // the microphone closed, which is the right direction to be wrong in.
    expect(openMics()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(openMics()).toEqual([]);
  });

  it('leaves everybody elses `stop` exactly as they handed it over', async () => {
    // 🚨 An earlier version wrapped it, which silently replaced the spy four
    // test files hold — the registry observes, it does not rewrite.
    const stream = await openMic('recorder');
    const track = stream.getTracks()[0]!;
    const own = track.stop;
    expect(track.stop).toBe(own);
  });

  it('closes AT ONCE when the device ends it on its own', async () => {
    // The event is the fast path; the sweep is the floor under it.
    const stream = await openMic('assistant');
    (stream.getTracks()[0] as unknown as { __end(): void }).__end();
    expect(openMics()).toEqual([]);
  });

  it('stays open while ONE of its tracks is still live', async () => {
    next = fakeStream(2);
    const stream = await openMic('recorder');
    stream.getTracks()[0]!.stop();
    await vi.advanceTimersByTimeAsync(1_100);
    expect(openMics()).toHaveLength(1);
    stream.getTracks()[1]!.stop();
    await vi.advanceTimersByTimeAsync(1_100);
    expect(openMics()).toEqual([]);
  });

  it('counts two doors separately', async () => {
    const a = await openMic('dictation');
    next = fakeStream();
    await openMic('barge-in');
    expect(openMics().map(m => m.label)).toEqual(['dictation', 'barge-in']);
    a.getTracks().forEach(t => t.stop());
    await vi.advanceTimersByTimeAsync(1_100);
    expect(openMics().map(m => m.label)).toEqual(['barge-in']);
  });

  it('hands out the SAME array until something changes', async () => {
    // 🪤 `useSyncExternalStore` loops forever on a snapshot that is a fresh
    // object every read.
    const before = openMics();
    expect(openMics()).toBe(before);
    await openMic('mic test');
    expect(openMics()).not.toBe(before);
  });

  it('tells its subscribers, and lets them go', async () => {
    const seen = vi.fn();
    const off = subscribeMics(seen);
    await openMic('mic test');
    expect(seen).toHaveBeenCalledTimes(1);
    off();
    next = fakeStream();
    await openMic('voice check');
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('cutting everything', () => {
  it('stops every live track and reports how many it found', async () => {
    const a = await openMic('assistant');
    next = fakeStream();
    const b = await openMic('recorder');
    expect(cutAllMics()).toBe(2);
    expect(openMics()).toEqual([]);
    for (const s of [a, b]) {
      for (const t of s.getTracks()) expect(t.readyState).toBe('ended');
    }
  });

  it('is a no-op, not an error, when nothing is open', () => {
    expect(cutAllMics()).toBe(0);
  });
});

afterEach(() => { vi.useRealTimers(); });
