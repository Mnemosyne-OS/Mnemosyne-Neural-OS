// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFloatingOrb — is the orb out of Mnemosyne, and the switch that takes it
 * out or brings it back (doc 156).
 *
 * `open` is what MAIN says: read once, then followed through the push every
 * other window receives. `null` = not known, never « closed »: a switch drawn
 * off before main answered would read as a fact nobody measured.
 *
 * `unreadable` tells the two « not known » apart: still asking, or main could
 * not answer (refused, or past the deadline). Without it both looked like the
 * same greyed-out choice, forever, with nothing on screen to say why.
 *
 * @module shell/floatingOrb/useFloatingOrb
 */
import { useCallback, useEffect, useState } from 'react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

export interface FloatingOrbState {
  open: boolean | null;
  /** Main could not say whether the orb is out. */
  unreadable: boolean;
  /** Asks main to take the orb out or bring it back; resolves to whether it did. */
  setOpen: (open: boolean) => Promise<boolean>;
}

/** The floating orb's state as main reports it, and the one switch that changes it. */
export function useFloatingOrb(): FloatingOrbState {
  const [open, setOpenState] = useState<boolean | null>(null);
  const [unreadable, setUnreadable] = useState(false);

  useEffect(() => {
    let alive = true;
    withDeadlineCode(window.mnemo.orbFloat.state(), 'ORB_STATE_TIMEOUT')
      .then(r => {
        if (!alive) return;
        if (r.success && r.data) { setOpenState(r.data.open); setUnreadable(false); return; }
        console.warn('[orb] state unreadable:', r.error);
        setUnreadable(true);
      })
      .catch((err: unknown) => {
        console.warn('[orb] state unreadable:', err instanceof Error ? err.message : err);
        if (alive) setUnreadable(true);
      });
    const off = window.mnemo.orbFloat.onChanged(s => { setOpenState(s.open); setUnreadable(false); });
    return () => { alive = false; off(); };
  }, []);

  const setOpen = useCallback(async (next: boolean): Promise<boolean> => {
    try {
      const r = await withDeadlineCode(window.mnemo.orbFloat.set(next), 'ORB_SET_TIMEOUT');
      if (r.success && r.data) {
        setOpenState(r.data.open);
        return r.data.open === next;
      }
      console.warn(`[orb] could not ${next ? 'take the orb out' : 'bring the orb back'}:`, r.error);
      return false;
    } catch (err) {
      console.warn('[orb] switch failed:', err instanceof Error ? err.message : err);
      return false;
    }
  }, []);

  return { open, unreadable, setOpen };
}
