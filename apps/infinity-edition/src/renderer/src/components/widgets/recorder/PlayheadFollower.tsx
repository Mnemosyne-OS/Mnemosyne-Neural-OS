// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlayheadFollower — the line being heard lights up and comes into view.
 *
 * It renders one hidden marker inside the thread and works on the turns
 * around it (`data-turn-start` / `data-turn-end`), so the transcript itself
 * keeps no state for it: the panel stays as it was, this listens to the one
 * player of the Recorder.
 *
 * The thread is only scrolled when the lit line CHANGES while the recording
 * plays: a person reading elsewhere during a pause is not pulled back.
 *
 * @module widgets/recorder/PlayheadFollower
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getSnapshot, subscribe } from './sessionPlayer';

const LIVE = 'rec-turn-live';

export default function PlayheadFollower({ sessionId }: { sessionId: string }) {
  const marker = useRef<HTMLSpanElement | null>(null);
  const lit = useRef<HTMLElement | null>(null);
  const snap = useSyncExternalStore(subscribe, getSnapshot);

  const mine = snap.sessionId === sessionId && snap.state !== 'idle' && snap.state !== 'error';
  const position = mine ? snap.positionMs : -1;
  const playing = mine && snap.state === 'playing';

  useEffect(() => {
    const thread = marker.current?.parentElement;
    if (!thread) return;
    let next: HTMLElement | null = null;
    if (position >= 0) {
      for (const el of thread.querySelectorAll<HTMLElement>('[data-turn-start]')) {
        const start = Number(el.dataset.turnStart);
        const end = Number(el.dataset.turnEnd);
        if (position >= start && position < end) { next = el; break; }
      }
    }
    if (next === lit.current) return;
    lit.current?.classList.remove(LIVE);
    next?.classList.add(LIVE);
    lit.current = next;
    if (next && playing) {
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
      next.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
    }
  }, [position, playing]);

  /** Nothing stays lit once the follower is gone (rule 10). */
  useEffect(() => () => { lit.current?.classList.remove(LIVE); lit.current = null; }, []);

  return <span ref={marker} hidden aria-hidden data-testid="playhead-follower" />;
}
