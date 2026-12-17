// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useWorkChime — "everything finished", once, wherever the readout lives.
 *
 * Pulled out of WorkCard the day the readout gained a second home (the window
 * header). The rule is one rule — ring on the EDGE from working to idle, and
 * only when the human asked for it — and a rule written twice is a rule that
 * will be corrected once.
 *
 * Reusing the To-do's own sound rather than inventing a second one (Tony:
 * "reutilise les notif sound de todo widget") — one app, one voice for "that is
 * finished".
 *
 * 🚨 `active` is not a convenience. Both readouts are mounted at all times and
 * exactly one of them subscribes; the other's task list is empty, so its
 * `working` is false. Switch the placement in the MIDDLE of a wave and the
 * outgoing readout sees working go true → false and rings the "it's done"
 * chime over an ingest that is still running — the app announcing an end it did
 * not observe, which is the one thing this card exists not to do. Inactive, the
 * hook rings nothing and forgets what it saw, so coming back is an arrival and
 * never an ending.
 */
import { useEffect, useRef } from 'react';
import { playCheerChime } from '../widgets/todo/todoChime';
import { shouldRing } from './workCardModel';

export function useWorkChime(
  { working, notify, active }: { working: boolean; notify: boolean; active: boolean },
): void {
  const wasWorking = useRef(false);

  useEffect(() => {
    if (!active) { wasWorking.current = false; return; }
    if (shouldRing({ notify, wasWorking: wasWorking.current, isWorking: working })) {
      try { playCheerChime(); } catch (err) {
        // A sound that cannot play is not worth a broken readout, but it is
        // worth a line: silence here would look like the work never finished.
        console.warn('[WORK-CARD] chime failed:', err);
      }
    }
    wasWorking.current = working;
  }, [working, notify, active]);
}
