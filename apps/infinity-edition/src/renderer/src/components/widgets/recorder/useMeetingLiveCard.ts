// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMeetingLiveCard — keeps the card « Pendant la réunion » in step with the
 * live view main pushes (doc 154 lot 9).
 *
 * 🚨 Mounted on the CANVAS (MeetingPrepCanvas, primary window only), never in
 * the Recorder widget: the card is a board's thing, and two windows would
 * raise it twice. The live view is STARTED from the Recorder (a gesture: it
 * loads a model); this hook only draws what main says.
 *
 * On mount it asks `recorder.list` once (a window reloaded mid-meeting has
 * missed every push), then follows `recorder.onLive`. A `null` push — the view
 * stopped, or the recording ended — retires the card of the recording it was
 * about. The publisher is imported on demand: it pulls the cockpit store,
 * which the canvas's boot graph does not carry.
 *
 * @module widgets/recorder/useMeetingLiveCard
 */
import { useEffect, useRef } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

type T = (key: string, params?: Record<string, string | number>) => string;

/** What the hook needs from the publisher, as a seam so the tests drive it. */
export interface LiveCardDeps {
  publish: (state: MeetingLiveState, t: T) => void;
  retire: (sessionId: string) => void;
  /** Retire the cards restored for recordings no longer live, keeping `keep`'s. */
  retireStale: (keep: string | null) => void;
}

/** The real publisher, loaded on first use. */
async function realDeps(): Promise<LiveCardDeps> {
  const mod = await import('./meetingLivePublish');
  return {
    publish: (s, t) => { mod.publishLive(s, t); },
    retire: mod.retireLive,
    retireStale: (keep) => { mod.retireStaleLive(keep); },
  };
}

/**
 * Follow the live view and keep its card on the board.
 *
 * @param enabled False on a secondary window: one window raises the card.
 */
export function useMeetingLiveCard({ enabled, t, deps }: { enabled: boolean; t: T; deps?: () => Promise<LiveCardDeps> }): void {
  const tRef = useRef(t);
  tRef.current = t;
  const depsRef = useRef(deps ?? realDeps);
  depsRef.current = deps ?? realDeps;

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    /** The recording whose card is up, so a null push knows what to retire. */
    let current: string | null = null;
    /** Applied in order: a slow first read must not overwrite a newer push. */
    let chain: Promise<void> = Promise.resolve();

    const apply = (state: MeetingLiveState | null) => {
      chain = chain.then(async () => {
        if (!alive) return;
        try {
          const d = await depsRef.current();
          if (!alive) return;
          if (current && (!state || state.sessionId !== current)) {
            d.retire(current);
            current = null;
          }
          if (state) {
            d.publish(state, tRef.current);
            current = state.sessionId;
          }
        } catch (err) {
          // The card did not move; the next push tries again. Said, not hidden.
          console.warn('[MEETING-LIVE] card not updated:', err instanceof Error ? err.message : err);
        }
      });
    };

    /** A push arrived: the mount-time read is older than it and is dropped. */
    let pushed = false;
    const off = window.mnemo.recorder.onLive((state) => { pushed = true; apply(state); });
    void (async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.recorder.list(), 'recorder.list');
        if (!alive || pushed) return;
        if (!res?.success || !res.data) return;
        const live = res.data.live ?? null;
        // A card restored by the cockpit for a recording that is no longer
        // live leaves; only an ANSWERED read may decide that.
        chain = chain.then(async () => {
          if (!alive) return;
          try { (await depsRef.current()).retireStale(live?.sessionId ?? null); }
          catch (err) { console.warn('[MEETING-LIVE] stale cards not retired:', err instanceof Error ? err.message : err); }
        });
        if (live) apply(live);
      } catch (err) {
        console.warn('[MEETING-LIVE] could not read the live view at mount:', err instanceof Error ? err.message : err);
      }
    })();

    return () => {
      alive = false;
      off();
    };
  }, [enabled]);
}
