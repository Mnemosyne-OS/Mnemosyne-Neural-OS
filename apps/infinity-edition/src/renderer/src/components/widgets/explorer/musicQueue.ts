// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * musicQueue — the explorer's play queue, as pure functions (doc 174 §14).
 *
 * A queue is the sounds of ONE folder, in the order the folder was listed, and
 * a play order over them: the identity when shuffle is off, a shuffle that
 * starts on the current track when it is on. Turning shuffle on or off never
 * changes the track that plays.
 *
 * `token` changes every time a track must START (a click, next, the end of the
 * previous one). The player reads it to load and play; a pause or a seek does
 * not touch it, so they never restart a track.
 *
 * @module components/widgets/explorer/musicQueue
 */

export type Repeat = 'off' | 'all' | 'one';

export interface Track {
  path: string;
  name: string;
}

export interface QueueState {
  /** The folder the tracks were listed from. */
  folder: string;
  tracks: Track[];
  /** Indices into `tracks`, in play order. */
  order: number[];
  /** Position in `order` of the track that plays. */
  pos: number;
  shuffle: boolean;
  repeat: Repeat;
  token: number;
}

type Rand = () => number;

/** A play order over `n` tracks: identity, or a shuffle that starts on `first`. */
export function playOrder(n: number, first: number, shuffle: boolean, rand: Rand): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  if (!shuffle || n < 2) return order;
  const rest = order.filter(i => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j] as number, rest[i] as number];
  }
  return first >= 0 && first < n ? [first, ...rest] : rest;
}

export function currentTrack(q: QueueState | null): Track | null {
  if (!q) return null;
  const i = q.order[q.pos];
  return i === undefined ? null : q.tracks[i] ?? null;
}

/** A new queue that starts on `startPath` (the first track when it is not in the list). */
export function startQueue(
  folder: string, tracks: Track[], startPath: string, opts: { shuffle: boolean; repeat: Repeat; token: number }, rand: Rand,
): QueueState | null {
  if (tracks.length === 0) return null;
  const first = Math.max(0, tracks.findIndex(t => t.path === startPath));
  const order = playOrder(tracks.length, first, opts.shuffle, rand);
  return { folder, tracks, order, pos: order.indexOf(first), shuffle: opts.shuffle, repeat: opts.repeat, token: opts.token + 1 };
}

/**
 * The full list arrived for the queue that plays: the current track stays the
 * one that plays, at the head of a fresh order, and nothing restarts.
 */
export function replaceTracks(q: QueueState, folder: string, tracks: Track[], rand: Rand): QueueState {
  if (folder !== q.folder) return q;
  const playing = currentTrack(q);
  const at = playing ? tracks.findIndex(t => t.path === playing.path) : -1;
  if (at < 0) return q;
  const order = playOrder(tracks.length, at, q.shuffle, rand);
  return { ...q, tracks, order, pos: order.indexOf(at) };
}

/**
 * The position after the current one, or null when the queue is over.
 * `ended`: the track finished by itself (repeat-one plays it again).
 * `user`: the person pressed next (repeat-one does not trap them).
 */
export function nextPos(q: QueueState, why: 'ended' | 'user'): number | null {
  if (why === 'ended' && q.repeat === 'one') return q.pos;
  if (q.pos + 1 < q.order.length) return q.pos + 1;
  return q.repeat === 'off' ? null : 0;
}

export function prevPos(q: QueueState): number {
  if (q.pos > 0) return q.pos - 1;
  return q.repeat === 'all' ? q.order.length - 1 : 0;
}

export function moveTo(q: QueueState, pos: number): QueueState {
  return { ...q, pos, token: q.token + 1 };
}

/** Plays `path` when it is in the queue; null when it is not (the caller starts a new queue). */
export function jumpTo(q: QueueState, path: string): QueueState | null {
  const i = q.tracks.findIndex(t => t.path === path);
  if (i < 0) return null;
  return moveTo(q, q.order.indexOf(i));
}

export function withShuffle(q: QueueState, shuffle: boolean, rand: Rand): QueueState {
  const at = q.order[q.pos] ?? 0;
  const order = playOrder(q.tracks.length, at, shuffle, rand);
  return { ...q, shuffle, order, pos: order.indexOf(at) };
}

const REPEAT_CYCLE: Repeat[] = ['off', 'all', 'one'];
export const nextRepeat = (r: Repeat): Repeat => REPEAT_CYCLE[(REPEAT_CYCLE.indexOf(r) + 1) % REPEAT_CYCLE.length] ?? 'off';

/** « Previous » restarts the track when it has played longer than this. */
export const RESTART_AFTER_S = 3;
