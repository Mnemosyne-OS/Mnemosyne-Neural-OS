// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQuietMode — « do not disturb » while an appointment is under way (doc
 * 154 lot 4).
 *
 * 🚨 Mounted on the CANVAS (DailyAssistantCanvas, primary window only): an
 * appointment silences the app whether or not the Agenda window is open.
 *
 * Every TICK_MS, and whenever the agenda or the choice changes, it asks
 * `quietWindow` until when the app keeps quiet, and says it in three places:
 *  - `notificationPrefs.setQuietUntil`, read by every sound the app makes on
 *    its own (todoChime) and by the briefing, which waits;
 *  - main (`daily:setQuiet`), for the one sound main makes: a cartridge
 *    watch's desktop notification;
 *  - the indicator, through the value this hook returns.
 * Entering the quiet cuts a ring already sounding (`stopRing`); the ring's
 * visual alert stays.
 *
 * ⛔ Nothing visual is silenced: the alert rails, the cards, their pulse and
 * the taskbar flash stay. A request the person makes to the orb is served.
 *
 * @module widgets/agenda/useQuietMode
 */
import { useEffect, useRef, useState } from 'react';
import { useAgendaStore } from './agendaStore';
import { DAILY_PREFS_EVENT, readDailyPrefs } from './dailyPrefs';
import { quietWindow, type QuietWindow } from './quietModel';
import { setQuietUntil } from '../../../lib/notificationPrefs';
import { stopRing } from '../todo/todoChime';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/** How often the clock is read. A meeting ends on a minute; 20 s is close enough. */
const QUIET_TICK_MS = 20_000;

/** Tells main until when to keep quiet. A refusal is logged: main's one sound then plays. */
async function tellMain(until: number | null): Promise<void> {
  try {
    const res = await withIpcTimeout(window.mnemo.daily.setQuiet({ until }), 'daily.setQuiet');
    if (!res?.success) console.warn('[QUIET] main did not take the quiet window:', res?.error ?? 'NO_ANSWER');
  } catch (err) {
    console.warn('[QUIET] main did not take the quiet window:', err instanceof Error ? err.message : err);
  }
}

/**
 * The quiet engine, for the life of the canvas.
 *
 * @param opts.enabled False on a secondary window: one window decides.
 * @returns The quiet window in force, or null.
 */
export function useQuietMode(opts: { enabled: boolean; now?: () => number }): QuietWindow | null {
  const { data, status } = useAgendaStore();
  const eventsRef = useRef(data.events);
  eventsRef.current = data.events;
  const statusRef = useRef(status);
  statusRef.current = status;
  const nowRef = useRef(opts.now ?? Date.now);
  nowRef.current = opts.now ?? Date.now;
  const [win, setWin] = useState<QuietWindow | null>(null);
  const tickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!opts.enabled) return;
    let alive = true;
    let applied: number | null = null;

    const tick = () => {
      if (!alive) return;
      // An agenda not read yet says nothing about meetings: no quiet is invented.
      const next = statusRef.current === 'ready'
        ? quietWindow(eventsRef.current, nowRef.current(), readDailyPrefs().quietMode)
        : null;
      const until = next?.until ?? null;
      setWin((prev) => (prev?.until === next?.until && prev?.title === next?.title ? prev : next));
      if (until === applied) return;
      const entering = applied === null && until !== null;
      applied = until;
      setQuietUntil(until);
      // A reminder already ringing as the meeting starts stops making a sound.
      if (entering) stopRing();
      console.info(until === null ? '[QUIET] off' : `[QUIET] on until ${new Date(until).toISOString()}`);
      void tellMain(until);
    };

    tickRef.current = tick;
    tick();
    const id = window.setInterval(tick, QUIET_TICK_MS);
    window.addEventListener(DAILY_PREFS_EVENT, tick);
    return () => {
      alive = false;
      tickRef.current = null;
      window.clearInterval(id);
      window.removeEventListener(DAILY_PREFS_EVENT, tick);
      // The canvas going takes its quiet with it: nobody would ever lift it.
      if (applied !== null) {
        setQuietUntil(null);
        void tellMain(null);
      }
    };
  }, [opts.enabled]);

  // The agenda changing (a sync, an appointment moved) must not wait a tick.
  useEffect(() => {
    tickRef.current?.();
  }, [data.events, status]);

  return opts.enabled ? win : null;
}
