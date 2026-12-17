// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useListenRecorder — the explorer's player tells main what was listened to
 * (doc 199).
 *
 * Hooked on the player's ONE `<audio>` through its own listeners, so the
 * player's markup is untouched. Each start (a queue token) gets a fresh
 * clock (listenClock); when its played time reaches main's threshold, ONE
 * `music:listen` goes out. Main reads the track from the file, judges the
 * numbers again and writes the listen.
 *
 * It returns what the bar shows: the track's count as main last gave it,
 * `null` while unknown (never a 0 standing in for « not read »), and the rule
 * the count follows.
 *
 * A failed answer is logged, never shown as a count.
 *
 * @module components/widgets/explorer/useListenRecorder
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { isDue, lose, startClock, tick, type ListenClock } from './listenClock';
import type { Track } from './musicQueue';

export interface ListenView {
  /** The track's listens, `null` while main has not answered (or refused). */
  count: number | null;
  rule: MusicListenRule | null;
}

const durationOf = (el: HTMLMediaElement): number | null =>
  Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;

export function useListenRecorder(audioRef: RefObject<HTMLAudioElement | null>, track: Track | null, token: number): ListenView {
  const [view, setView] = useState<ListenView>({ count: null, rule: null });
  const clock = useRef<ListenClock>(startClock());
  const ruleRef = useRef<MusicListenRule | null>(null);
  const pathRef = useRef<string | null>(null);
  const seq = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // A new start: a fresh clock, and the track's count as main knows it.
  useEffect(() => {
    clock.current = startClock();
    pathRef.current = track?.path ?? null;
    const mine = ++seq.current;
    setView(v => ({ count: null, rule: v.rule }));
    if (!track) return;
    withIpcTimeout(window.mnemo.music.track({ path: track.path }), 'music.track')
      .then(res => {
        if (mine !== seq.current || !alive.current) return;
        if (!res?.success || !res.data) { console.warn('[Explorer] listens not read:', res?.error); return; }
        ruleRef.current = res.data.rule;
        setView({ count: res.data.count.count, rule: res.data.rule });
      })
      .catch((err: unknown) => console.warn('[Explorer] listens not read:', err));
  }, [track?.path, token]); // eslint-disable-line react-hooks/exhaustive-deps -- a start is a path and a token

  // The element's own events: played time, and the one report per start.
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => {
      if (el.paused) return;
      clock.current = tick(clock.current, el.currentTime);
      const path = pathRef.current;
      const duration = durationOf(el);
      if (!path || !isDue(clock.current, ruleRef.current, duration)) return;
      clock.current = { ...clock.current, reported: true };
      const mine = seq.current;
      withIpcTimeout(window.mnemo.music.listen({ path, durationS: duration, playedS: clock.current.playedS }), 'music.listen')
        .then(res => {
          if (!res?.success || !res.data) { console.warn('[Explorer] listen not recorded:', res?.error); return; }
          if (!res.data.counted) { console.warn('[Explorer] listen refused by main:', res.data.verdict); return; }
          if (mine !== seq.current || !alive.current) return;
          setView({ count: res.data.count.count, rule: res.data.rule });
        })
        .catch((err: unknown) => console.warn('[Explorer] listen not recorded:', err));
    };
    const onBreak = () => { clock.current = lose(clock.current); };
    el.addEventListener('timeupdate', onTime);
    for (const ev of ['pause', 'seeking', 'waiting', 'emptied'] as const) el.addEventListener(ev, onBreak);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      for (const ev of ['pause', 'seeking', 'waiting', 'emptied'] as const) el.removeEventListener(ev, onBreak);
    };
  }, [audioRef]);

  return view;
}
