// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCockpitClock — the shared tick behind "seen N ago" and the silence line.
 *
 * Its own module so the two layer files export components only (a component
 * file that also exports a hook is not a Fast Refresh boundary, and every save
 * above it would reload the whole canvas).
 *
 * ⚡ Ticks only while `active`: a board with no cockpit card pays nothing.
 */
import { useEffect, useState } from 'react';

/** Between two repaints of the elapsed lines. Ten seconds reads as live and
 *  costs nothing a person could notice. */
export const COCKPIT_TICK_MS = 10_000;

export function useCockpitClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), COCKPIT_TICK_MS);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}
