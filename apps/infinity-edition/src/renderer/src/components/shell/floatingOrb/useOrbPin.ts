// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbPin — where the orb is pinned, as ONE choice (doc 156): nowhere, on
 * Mnemosyne's screen, or out of Mnemosyne above every app.
 *
 * Two of them show an orb of their own, so they are exclusive: choosing one
 * puts the other away. `mode` is null until main has said whether the floating
 * orb is out, never a guess. Showing an orb waits for that answer (a guess
 * could leave two orbs); putting one AWAY never does (main mute must not leave
 * an orb nobody can remove).
 *
 * 🚨 Going out of Mnemosyne takes the orb off the screen only once main
 * CONFIRMED the floating orb is open. The first version cleared the screen
 * first: with main mute or refusing, the person was left with no orb anywhere
 * and a console line (verifier pass, 2026-10-14).
 *
 * @module shell/floatingOrb/useOrbPin
 */
import { useCallback } from 'react';
import { useFloatingOrb } from './useFloatingOrb';
import { useScreenOrb } from './screenOrbStore';

export type OrbPinMode = 'none' | 'screen' | 'desktop';

/**
 * The pin mode as one exclusive choice, and the way to change it. `choose`
 * resolves true once the asked place is in effect (the orb taken out only
 * when main confirmed it), false when it is not: a caller that ends something
 * on the move (the ring's « détacher », doc 31 §14) waits for it.
 */
export function useOrbPin(): { mode: OrbPinMode | null; unreadable: boolean; choose: (mode: OrbPinMode) => Promise<boolean> } {
  const floating = useFloatingOrb();
  const screen = useScreenOrb();
  const mode: OrbPinMode | null = floating.open === null ? null
    : floating.open ? 'desktop'
    : screen.place.open ? 'screen'
    : 'none';

  const choose = useCallback(async (next: OrbPinMode): Promise<boolean> => {
    // Showing an orb on a guess could leave two of them: wait for main.
    if (next !== 'none' && floating.open === null) return false;
    if (next === 'desktop') {
      if (floating.open) return true;
      const ok = await floating.setOpen(true);
      if (ok && screen.place.open) screen.setPlace({ ...screen.place, open: false });
      return ok;
    }
    if (screen.place.open !== (next === 'screen')) screen.setPlace({ ...screen.place, open: next === 'screen' });
    // The floating orb put away is waited for too: « in effect » means one orb.
    if (floating.open === true) return floating.setOpen(false);
    return true;
  }, [floating, screen]);

  return { mode, unreadable: floating.unreadable, choose };
}
