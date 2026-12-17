// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbConsent — the orb's consent, live in every window (doc 184).
 *
 * Read at every render from orbConsentModel, never cached at mount: the pinned
 * orb is another window on the same localStorage, and an acceptance made on
 * the board reaches it through the `storage` event alone (same pattern as
 * orbTone).
 *
 * @module components/shell/voice/useOrbConsent
 */
import { useMemo, useSyncExternalStore } from 'react';
import { ORB_CONSENT_EVENT, ORB_CONSENT_VERSION, readOrbConsent, type OrbConsent } from './orbConsentModel';

function subscribe(cb: () => void): () => void {
  window.addEventListener(ORB_CONSENT_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(ORB_CONSENT_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/** A string, so React compares snapshots by value: an object would be new at every read. */
function snapshot(): string {
  const c = readOrbConsent();
  return c ? JSON.stringify(c) : '';
}

/** `due`: the text must be accepted before the orb listens. `consent`: the acceptance on record, if any. */
export function useOrbConsent(): { due: boolean; consent: OrbConsent | null } {
  const snap = useSyncExternalStore(subscribe, snapshot, () => '');
  return useMemo(() => {
    const consent = snap ? JSON.parse(snap) as OrbConsent : null;
    return { due: !consent || consent.version < ORB_CONSENT_VERSION, consent };
  }, [snap]);
}
