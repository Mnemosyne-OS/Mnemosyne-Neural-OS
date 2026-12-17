// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * musicQueue.test.ts — the explorer's play queue and the folder fetch behind it (doc 174 §14).
 */
import { describe, it, expect } from 'vitest';
import {
  currentTrack, jumpTo, nextPos, nextRepeat, playOrder, prevPos, replaceTracks, startQueue, withShuffle,
  type QueueState, type Track,
} from './musicQueue';
import { folderSounds, SOUNDS_MAX, SOUNDS_PAGE, type ListSounds } from './folderSounds';

const tr = (n: number): Track => ({ path: `C:\\Music\\${n}.mp3`, name: `${n}.mp3` });
const five = [1, 2, 3, 4, 5].map(tr);
/** A deterministic « random » that walks a fixed list. */
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length] as number; };
const q0 = (over: Partial<QueueState> = {}): QueueState =>
  ({ ...startQueue('C:\\Music', five, five[0]!.path, { shuffle: false, repeat: 'off', token: 0 }, Math.random)!, ...over });

describe('playOrder', () => {
  it('is the identity without shuffle', () => {
    expect(playOrder(4, 2, false, Math.random)).toEqual([0, 1, 2, 3]);
  });
  it('starts on the chosen track and keeps every track once', () => {
    const o = playOrder(5, 3, true, seq(0.1, 0.9, 0.5, 0.3));
    expect(o[0]).toBe(3);
    expect([...o].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('startQueue', () => {
  it('starts on the clicked track and bumps the token', () => {
    const q = startQueue('C:\\Music', five, five[2]!.path, { shuffle: false, repeat: 'off', token: 7 }, Math.random)!;
    expect(currentTrack(q)?.name).toBe('3.mp3');
    expect(q.token).toBe(8);
  });
  it('has no queue without tracks', () => {
    expect(startQueue('C:\\Music', [], 'x', { shuffle: false, repeat: 'off', token: 0 }, Math.random)).toBeNull();
  });
});

describe('next and previous', () => {
  it('stops at the end with repeat off, wraps with repeat all', () => {
    const last = q0({ pos: 4 });
    expect(nextPos(last, 'user')).toBeNull();
    expect(nextPos({ ...last, repeat: 'all' }, 'user')).toBe(0);
  });
  it('repeat one replays on the end of the track, never on « next »', () => {
    const q = q0({ pos: 1, repeat: 'one' });
    expect(nextPos(q, 'ended')).toBe(1);
    expect(nextPos(q, 'user')).toBe(2);
  });
  it('previous stays on the first track unless repeat all', () => {
    expect(prevPos(q0())).toBe(0);
    expect(prevPos(q0({ repeat: 'all' }))).toBe(4);
    expect(prevPos(q0({ pos: 3 }))).toBe(2);
  });
  it('cycles repeat off → all → one → off', () => {
    expect([nextRepeat('off'), nextRepeat('all'), nextRepeat('one')]).toEqual(['all', 'one', 'off']);
  });
});

describe('the track that plays never changes under a reorder', () => {
  it('shuffle on and off keeps the current track', () => {
    const q = q0({ pos: 2 });
    const s = withShuffle(q, true, seq(0.7, 0.2, 0.9, 0.4));
    expect(currentTrack(s)?.name).toBe('3.mp3');
    expect(s.pos).toBe(0);
    expect(s.token).toBe(q.token);
    const back = withShuffle(s, false, Math.random);
    expect(currentTrack(back)?.name).toBe('3.mp3');
    expect(back.order).toEqual([0, 1, 2, 3, 4]);
  });
  it('the full list replaces the single clicked track without a restart', () => {
    const single = startQueue('C:\\Music', [five[3]!], five[3]!.path, { shuffle: false, repeat: 'off', token: 0 }, Math.random)!;
    const full = replaceTracks(single, 'C:\\Music', five, Math.random);
    expect(currentTrack(full)?.name).toBe('4.mp3');
    expect(full.tracks).toHaveLength(5);
    expect(full.token).toBe(single.token);
    expect(nextPos(full, 'user')).toBe(4);
  });
  it('a list from another folder is ignored', () => {
    const q = q0();
    expect(replaceTracks(q, 'C:\\Other', five.slice(0, 2), Math.random)).toBe(q);
  });
});

describe('jumpTo', () => {
  it('moves inside the queue and restarts the token', () => {
    const q = q0();
    const j = jumpTo(q, five[4]!.path)!;
    expect(currentTrack(j)?.name).toBe('5.mp3');
    expect(j.token).toBe(q.token + 1);
  });
  it('is null for a track outside the queue', () => {
    expect(jumpTo(q0(), 'C:\\Elsewhere\\x.mp3')).toBeNull();
  });
});

describe('folderSounds', () => {
  const lister = (total: number, calls: number[] = []): ListSounds => async (offset, limit) => {
    calls.push(offset);
    const n = Math.max(0, Math.min(limit, total - offset));
    return { success: true, data: { total, files: Array.from({ length: n }, (_, i) => ({ path: `p${offset + i}`, name: `n${offset + i}` })) } };
  };

  it('pages through the whole folder', async () => {
    const calls: number[] = [];
    const res = await folderSounds(lister(950, calls));
    expect(res.ok && res.tracks.length).toBe(950);
    expect(calls).toEqual([0, SOUNDS_PAGE, SOUNDS_PAGE * 2]);
    expect(res.ok && res.cut).toBe(false);
  });
  it('says when it cut the folder', async () => {
    const res = await folderSounds(lister(SOUNDS_MAX + 30));
    expect(res.ok && res.tracks.length).toBe(SOUNDS_MAX);
    expect(res.ok && res.cut).toBe(true);
  });
  it('carries main’s refusal', async () => {
    const res = await folderSounds(async () => ({ success: false, error: 'OUTSIDE_PLACES' }));
    expect(res).toEqual({ ok: false, error: 'OUTSIDE_PLACES' });
  });
  it('stops on an empty page before the total', async () => {
    let first = true;
    const res = await folderSounds(async () => {
      const files = first ? [{ path: 'a', name: 'a' }] : [];
      first = false;
      return { success: true, data: { total: 10, files } };
    });
    expect(res.ok && res.tracks.length).toBe(1);
  });
  it('drops an answer for a request that was cancelled', async () => {
    const res = await folderSounds(lister(10), () => true);
    expect(res).toEqual({ ok: false, error: 'CANCELLED' });
  });
});
