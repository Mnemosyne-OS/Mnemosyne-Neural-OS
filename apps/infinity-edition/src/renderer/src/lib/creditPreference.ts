// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creditPreference — "I have my own APIs, stop offering me free credits."
 *
 * A sovereign-first product that keeps waving a free-credit button at someone who
 * already pays their own provider reads as a nag, and worse: it makes the free
 * rail look like the only supported one. This is the human's declaration that they
 * bring their own keys.
 *
 * Two consequences, both deliberate:
 *  - the wallet stops soliciting (the free ask is replaced by a BYOK line);
 *  - the quest's first milestone accepts THEIR route instead of the sponsored one
 *    (see betaJourney) — otherwise a BYOK tester is stuck at 4/5 forever.
 *
 * It is a PREFERENCE, not an entitlement: it never touches the server-side
 * balance, never revokes credits already granted, and is reversible at any time.
 * Persisted in localStorage with a same-window event, like lib/devMode — the
 * native 'storage' event only fires in OTHER windows.
 *
 * @module lib/creditPreference
 */
import { useEffect, useState } from 'react';

const KEY = 'mnemo:credits_opt_out';

export const CREDIT_PREFERENCE_EVENT = 'mnemo:credit-preference-changed';

/** True when the human declared they bring their own API keys. */
export function isCreditOptOut(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch (err) {
    console.error('[creditPreference] read failed:', err);
    return false;
  }
}

/** Record the declaration and notify every listener in this window. */
export function setCreditOptOut(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch (err) {
    console.error('[creditPreference] write failed:', err);
  }
  try {
    window.dispatchEvent(new CustomEvent(CREDIT_PREFERENCE_EVENT));
  } catch (err) {
    console.error('[creditPreference] notify failed:', err);
  }
}

/** Live flag: re-renders the caller whenever the declaration flips anywhere. */
export function useCreditOptOut(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(isCreditOptOut);
  useEffect(() => {
    const handler = () => setOn(isCreditOptOut());
    window.addEventListener(CREDIT_PREFERENCE_EVENT, handler);
    window.addEventListener('storage', handler); // cross-window changes
    return () => {
      window.removeEventListener(CREDIT_PREFERENCE_EVENT, handler);
      window.removeEventListener('storage', handler);
    };
  }, []);
  return [on, setCreditOptOut];
}
