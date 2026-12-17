// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  cleanLook, moveForExpression, parseReaction, publishLook, publishReaction, reactionSnapshot, lookSnapshot,
  resetGuardReactionForTests, sentinelAvatar, shouldPlayMove, subscribeReaction,
  REPLAY_GAP_MS, LOOK_EVERY_MS, waveDelayFor, requestTrigger, registerTriggerSink, type GuardReaction,
} from './guardReaction';
import { isMoveId } from '@mnemosyne_os/avatar/faceAnimator';
import { firstBook, type AvatarBook } from '../../theme/useAvatars';
import { startSiren, sirenTone, SIREN_MAX_MS, SIREN_TONES } from './guardSiren';

const R: Omit<GuardReaction, 'n'> = {
  kind: 'open', source: 'sound', effect: 'pulse', expression: 'anger', look: null, alert: null, at: 1_000,
};

describe('the reaction, pure', () => {
  it('every expression but none is a move the face can play', () => {
    for (const e of ['anger', 'surprise', 'fear', 'amused'] as const) {
      const m = moveForExpression(e);
      expect(m && isMoveId(m)).toBe(true);
    }
    expect(moveForExpression('none')).toBeNull();
  });

  it('an opening always plays its move; a later trigger at most every 4 s', () => {
    expect(shouldPlayMove({ kind: 'open', at: 1_000 }, 900)).toBe(true);
    expect(shouldPlayMove({ kind: 'again', at: 1_000 }, null)).toBe(true);
    expect(shouldPlayMove({ kind: 'again', at: 1_000 + REPLAY_GAP_MS - 1 }, 1_000)).toBe(false);
    expect(shouldPlayMove({ kind: 'again', at: 1_000 + REPLAY_GAP_MS }, 1_000)).toBe(true);
  });

  it('the wave across screens: the display that holds the window gives its rank', () => {
    const strip = [{ x: 2560, width: 1920 }, { x: -1920, width: 1920 }, { x: 0, width: 2560 }];
    expect(waveDelayFor(strip, -900, 140)).toBe(0);
    expect(waveDelayFor(strip, 1280, 140)).toBe(140);
    expect(waveDelayFor(strip, 3500, 140)).toBe(280);
    expect(waveDelayFor(strip, 99_999, 140)).toBe(0);
    expect(waveDelayFor(undefined, 1280, 140)).toBe(0);
  });

  it('the chosen avatar watches; a deleted one falls back to the desktop\'s', () => {
    const base = firstBook();
    const other = { ...base.avatars[0]!, id: 'avatar-zz9', name: 'Guard' };
    const book: AvatarBook = { ...base, avatars: [...base.avatars, other], byDesktop: { 'desk-a': 'avatar-zz9' } };
    expect(sentinelAvatar(book, 'avatar-zz9', null).id).toBe('avatar-zz9');
    expect(sentinelAvatar(book, null, 'desk-a').id).toBe('avatar-zz9');
    expect(sentinelAvatar(book, 'avatar-gone', null).id).toBe(base.defaultId);
  });

  it('a gaze is finite and clamped; anything else is none', () => {
    expect(cleanLook({ x: 3, y: -0.5 })).toEqual({ x: 1, y: -0.5 });
    expect(cleanLook({ x: Number.NaN, y: 0 })).toBeNull();
    expect(cleanLook('left')).toBeNull();
  });

  it('a reaction from another window is checked field by field', () => {
    expect(parseReaction({ ...R, n: 3 })).toEqual({ ...R, n: 3 });
    expect(parseReaction({ ...R, n: 3, effect: 'strobe' })).toBeNull();
    expect(parseReaction({ ...R, n: 3, kind: 'disarm' })).toBeNull();
    expect(parseReaction({ ...R, n: 3, source: 'voice' })).toBeNull();
    expect(parseReaction({ type: 'disarm', cause: 'click' })).toBeNull();
    expect(parseReaction({ ...R, n: 3, alert: { title: 'x'.repeat(500), text: 'y' } })?.alert?.title).toHaveLength(120);
  });
});

describe('the bus between windows', () => {
  const posted: unknown[] = [];
  let other: ((e: { data: unknown }) => void) | null = null;
  beforeEach(() => {
    posted.length = 0;
    resetGuardReactionForTests(() => {
      const ch = { postMessage: (m: unknown) => { posted.push(m); }, onmessage: null as ((e: { data: unknown }) => void) | null, close: () => {} };
      queueMicrotask(() => { other = ch.onmessage; });
      return ch;
    });
  });

  it('a published reaction plays here and reaches the other windows; the test stays local', () => {
    const seen = vi.fn();
    subscribeReaction(seen);
    const a = publishReaction(R);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(posted).toEqual([{ type: 'reaction', reaction: a }]);
    const b = publishReaction({ ...R, source: 'test' }, { local: true });
    expect(b.n).toBeGreaterThan(a.n);
    expect(posted).toHaveLength(1);
    expect(reactionSnapshot()).toEqual(b);
  });

  it('a reaction heard from another window is played; junk on the channel is not', async () => {
    const seen = vi.fn();
    subscribeReaction(seen);
    await Promise.resolve();
    other?.({ data: { type: 'reaction', reaction: { ...R, n: 7 } } });
    expect(reactionSnapshot()?.n).toBe(7);
    other?.({ data: { type: 'reaction', reaction: { ...R, n: 8, effect: 'strobe' } } });
    expect(reactionSnapshot()?.n).toBe(7);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('a touch seen in a window with no engine goes to the primary one over the channel (M96)', async () => {
    requestTrigger('touch');
    expect(posted).toEqual([{ type: 'trigger', source: 'touch' }]);
    const sink = vi.fn();
    registerTriggerSink(sink);
    await Promise.resolve();
    requestTrigger('motion');
    expect(sink).toHaveBeenCalledWith('motion');
    expect(posted).toHaveLength(1);
    other?.({ data: { type: 'trigger', source: 'touch' } });
    other?.({ data: { type: 'trigger', source: 'voice' } });
    expect(sink.mock.calls).toEqual([['motion'], ['touch']]);
  });

  it('the gaze crosses windows at most every 200 ms, and its end always does', () => {
    publishLook({ x: 0.2, y: 0 }, 10_000);
    publishLook({ x: 0.3, y: 0 }, 10_000 + LOOK_EVERY_MS - 1);
    publishLook({ x: 0.4, y: 0 }, 10_000 + LOOK_EVERY_MS);
    publishLook(null, 10_000 + LOOK_EVERY_MS + 1);
    expect(posted).toEqual([
      { type: 'look', look: { x: 0.2, y: 0 } },
      { type: 'look', look: { x: 0.4, y: 0 } },
      { type: 'look', look: null },
    ]);
    expect(lookSnapshot()).toBeNull();
  });
});

describe('the siren', () => {
  it('alternates its two tones and never lasts past 8 s', () => {
    expect([sirenTone(0), sirenTone(1), sirenTone(2)]).toEqual([SIREN_TONES[0], SIREN_TONES[1], SIREN_TONES[0]]);
    const freq: number[] = [];
    const stops: number[] = [];
    let closed = 0;
    const param = () => ({ setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() });
    const ctx = {
      currentTime: 0,
      destination: {},
      createOscillator: () => ({
        type: '', frequency: { setValueAtTime: (f: number) => { freq.push(f); } },
        connect: vi.fn(), start: vi.fn(), stop: (t: number) => { stops.push(t); },
      }),
      createGain: () => ({ gain: param(), connect: vi.fn() }),
      close: async () => { closed++; },
    };
    const h = startSiren(60_000, () => ctx as unknown as AudioContext);
    expect(stops).toEqual([SIREN_MAX_MS / 1000]);
    expect(new Set(freq)).toEqual(new Set(SIREN_TONES));
    h.stop();
    h.stop();
    expect(closed).toBe(1);
  });

  it('an audio stack that refuses never throws', () => {
    expect(() => startSiren(1000, () => { throw new Error('no audio'); }).stop()).not.toThrow();
  });
});
