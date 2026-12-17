// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useHoverLinger — "the pointer is here", held a moment after it leaves.
 *
 * The orb's ring found the rule first (doc 31 §14.4, Tony 2026-10-16: « pas le
 * temps d'arriver à elles pour cliquer, elles disparaissent »): icons shown
 * only under the pointer sit a few pixels outside the zone that shows them, so
 * the way from the zone to an icon crosses ground that is not the zone. Hiding
 * them on the first pixel of that ground hides them under the pointer that was
 * going to press them. The chat's far view puts the same row under its orb
 * (doc 59 §6.11), so the timing lives here once for both.
 *
 * - Back in the zone before the delay runs out: still shown, nothing redrawn.
 * - The delay restarts on every leave, never stacks.
 * - Unmounted with a delay in flight: the timer goes with it.
 *
 * @module hooks/useHoverLinger
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** The handlers to spread on the zone, and whether it counts as hovered. */
export interface HoverLinger {
  hovered: boolean;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}

/**
 * @param lingerMs - How long the zone stays hovered once the pointer has left it
 */
export function useHoverLinger(lingerMs: number): HoverLinger {
  const [hovered, setHovered] = useState(false);
  const timer = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
  }, []);
  useEffect(() => clear, [clear]);

  const onPointerEnter = useCallback(() => { clear(); setHovered(true); }, [clear]);
  const onPointerLeave = useCallback(() => {
    clear();
    timer.current = window.setTimeout(() => { timer.current = null; setHovered(false); }, lingerMs);
  }, [clear, lingerMs]);

  return { hovered, onPointerEnter, onPointerLeave };
}
