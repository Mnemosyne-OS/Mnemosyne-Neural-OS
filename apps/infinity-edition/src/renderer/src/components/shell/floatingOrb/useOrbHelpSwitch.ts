// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbHelpSwitch — the help card's one switch (doc 159 §8, doc 31 §14.9).
 * Her right-click entry and her ring's « ? » are the same gesture, on the
 * called orb and on the orb fixed on the screen.
 *
 * 🚨 The « ? » is SAVED (Tony, 2026-10-20: « si j'ai cliqué sur ? pour ne pas
 * afficher, ça doit garder la position et pas s'afficher à chaque fois »). It
 * used to set « Fermer », which lasts until the app restarts, so the cards
 * came back at every launch. Off now writes the same choice as « Ne plus
 * afficher »; on undoes both. The card's own « Fermer » (and its ×) stays a
 * session close. The welcome cards follow this switch too (OrbWelcomeCards).
 *
 * @module shell/floatingOrb/useOrbHelpSwitch
 */
import { useCallback } from 'react';
import { useOrbHelpClosed, useOrbHelpHidden } from './orbHelpStore';

/** Whether the card is shown (« Ne plus afficher » and « Fermer » both off), and the switch. */
export function useOrbHelpSwitch(): { shown: boolean; toggle: () => void; close: () => void; never: () => void } {
  const { hidden: never, setHidden: setNever } = useOrbHelpHidden();
  const { closed, setClosed } = useOrbHelpClosed();
  const shown = !never && !closed;
  const toggle = useCallback(() => {
    if (shown) { setNever(true); return; }
    setNever(false);
    setClosed(false);
  }, [shown, setNever, setClosed]);
  const close = useCallback(() => setClosed(true), [setClosed]);
  const neverAgain = useCallback(() => setNever(true), [setNever]);
  return { shown, toggle, close, never: neverAgain };
}
