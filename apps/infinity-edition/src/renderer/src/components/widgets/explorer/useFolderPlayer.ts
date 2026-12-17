// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFolderPlayer — what the explorer window decides about its music
 * (doc 174 §14): which folder plays, from which track, in which order.
 *
 * A click on a sound plays it AT ONCE, as a queue of one, while main lists
 * every sound of the folder behind it; the full list then replaces the queue
 * without restarting the track. A newer request makes the older listing's
 * answer worthless (sequenced, like the wall's pages).
 *
 * The queue belongs to the folder it was started in: opening another folder
 * does not stop the music.
 *
 * @module components/widgets/explorer/useFolderPlayer
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { folderSounds } from './folderSounds';
import {
  jumpTo, moveTo, nextPos, nextRepeat, prevPos, replaceTracks, startQueue, withShuffle,
  type QueueState, type Repeat, type Track,
} from './musicQueue';
import type { ExplorerSort } from './explorerView';

const PREFS_KEY = 'mnemo:explorer-player';
const LIST_TIMEOUT_MS = 30_000;

interface PlayerPrefs { shuffle: boolean; repeat: Repeat }

const readPrefs = (): PlayerPrefs => {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<PlayerPrefs>;
    return {
      shuffle: raw.shuffle === true,
      repeat: raw.repeat === 'all' || raw.repeat === 'one' ? raw.repeat : 'off',
    };
  } catch (err) {
    console.warn('[Explorer] player prefs unreadable:', err);
    return { shuffle: false, repeat: 'off' };
  }
};
const writePrefs = (p: PlayerPrefs): void => {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (err) { console.warn('[Explorer] player prefs not saved:', err); }
};

export interface FolderPlayer {
  queue: QueueState | null;
  fetching: boolean;
  cutAt: number | null;
  /** The sound to play first, and its folder. `null` start = the folder's first sound. */
  play: (folder: string, sort: ExplorerSort, start: Track | null) => void;
  next: (why: 'ended' | 'user') => void;
  prev: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  close: () => void;
}

export function useFolderPlayer(onError: (code: string) => void): FolderPlayer {
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [fetching, setFetching] = useState(false);
  const [cutAt, setCutAt] = useState<number | null>(null);
  const seq = useRef(0);
  const tokenRef = useRef(0);
  const prefsRef = useRef<PlayerPrefs>(readPrefs());
  const queueRef = useRef<QueueState | null>(null);
  queueRef.current = queue;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const set = (q: QueueState | null) => {
    if (q) tokenRef.current = q.token;
    setQueue(q);
  };

  const play = useCallback((folder: string, sort: ExplorerSort, start: Track | null) => {
    const current = queueRef.current;
    // Same folder already queued: move inside it, nothing to list.
    if (start && current && current.folder === folder) {
      const moved = jumpTo(current, start.path);
      if (moved) { set(moved); return; }
    }
    const mine = ++seq.current;
    const opts = { ...prefsRef.current, token: tokenRef.current };
    if (start) set(startQueue(folder, [start], start.path, opts, Math.random));
    setCutAt(null);
    setFetching(true);
    void folderSounds(
      (offset, limit) => withIpcTimeout(
        window.mnemo.explorer.list({ path: folder, offset, limit, sort, kind: 'audio' }),
        'explorer.list', LIST_TIMEOUT_MS,
      ).then(res => (res?.success && res.data
        ? { success: true as const, data: { files: res.data.files, total: res.data.total } }
        : { success: false as const, error: res?.error ?? 'LIST_FAILED' })),
      () => mine !== seq.current || !aliveRef.current,
    ).then(res => {
      if (mine !== seq.current || !aliveRef.current) return;
      setFetching(false);
      if (!res.ok) { onErrorRef.current(res.error); return; }
      if (res.cut) setCutAt(res.tracks.length);
      const now = queueRef.current;
      if (start && now) set(replaceTracks(now, folder, res.tracks, Math.random));
      else set(startQueue(folder, res.tracks, res.tracks[0]?.path ?? '', { ...prefsRef.current, token: tokenRef.current }, Math.random));
    }).catch((err: unknown) => {
      console.error('[Explorer] folder sounds failed:', err);
      if (mine !== seq.current || !aliveRef.current) return;
      setFetching(false);
      onErrorRef.current(err instanceof Error ? err.message : String(err));
    });
  }, []);

  const next = useCallback((why: 'ended' | 'user') => {
    const q = queueRef.current;
    if (!q) return;
    const pos = nextPos(q, why);
    // The end of the queue: the bar stays, on its last track, paused.
    if (pos === null) return;
    set(moveTo(q, pos));
  }, []);

  const prev = useCallback(() => {
    const q = queueRef.current;
    if (q) set(moveTo(q, prevPos(q)));
  }, []);

  const toggleShuffle = useCallback(() => {
    const shuffle = !prefsRef.current.shuffle;
    prefsRef.current = { ...prefsRef.current, shuffle };
    writePrefs(prefsRef.current);
    const q = queueRef.current;
    if (q) set(withShuffle(q, shuffle, Math.random));
  }, []);

  const cycleRepeat = useCallback(() => {
    const repeat = nextRepeat(prefsRef.current.repeat);
    prefsRef.current = { ...prefsRef.current, repeat };
    writePrefs(prefsRef.current);
    const q = queueRef.current;
    if (q) set({ ...q, repeat });
  }, []);

  const close = useCallback(() => {
    seq.current++;
    setFetching(false);
    setCutAt(null);
    set(null);
  }, []);

  return { queue, fetching, cutAt, play, next, prev, toggleShuffle, cycleRepeat, close };
}
