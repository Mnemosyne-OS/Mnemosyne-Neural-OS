// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLicensed — "does this install hold an Engramm license", for UI that wants to
 * SAY so before the user clicks.
 *
 * UI ONLY. Every gate is enforced in the main process (`licenseService.has`),
 * which re-checks independently and fails closed. Nothing here grants anything.
 *
 * 🧪 Honours dev mode's "simulate unlicensed" toggle. That flag is the whole
 * reason this hook exists as a shared thing: it was already respected by the
 * wallet, by MnemoHub and by the license-request modal, and every new gated
 * surface had to remember to wire it a fourth time. The first one that forgot
 * (the local-TTS cards) showed a founder no padlock at all with the toggle on,
 * which reads as a gate that was removed. Call this instead of reading
 * `license.getStatus()` directly.
 *
 * ⚠️ The simulation can only ever REMOVE access — it forces the answer to false
 * and never to true. And it is a PREVIEW of the rendering, not a bypass: main
 * still holds the real license, so an action taken behind a simulated padlock
 * will actually go through.
 *
 * Three states on purpose: `null` until the status is known. A lock drawn on an
 * unanswered query is the same mistake as no lock on a locked feature.
 *
 * @module lib/useLicensed
 */
import { useEffect, useState } from 'react';
import { useDevMode, useDevFlag, DEV_FLAG_UNLICENSED } from './devMode';
import { withIpcTimeout } from './ipcTimeout';

/**
 * How often the status is read again, so a license bought from a wall (doc 95
 * §12) lifts its padlock without a restart. Main memoizes the answer for 60 s,
 * so most re-reads cost no chain call; the Hub's useHubLicense reads at the same pace.
 */
export const LICENSE_REREAD_MS = 30_000;

export function useLicensed(): boolean | null {
  const [licensed, setLicensed] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    const read = async () => {
      try {
        const pending = window.mnemo.license?.getStatus();
        const res = pending ? await withIpcTimeout(pending, 'license.getStatus') : undefined;
        if (!alive) return;
        // `unverified`: a wallet is declared but nobody could check it (chain
        // unreachable, no token). That is an unknown, never a refusal: the
        // same reading as the Hub's useHubLicense.
        if (res?.success && res.data) setLicensed(res.data.unverified ? null : !!res.data.licensed);
        else console.warn('[license] status unavailable — showing no lock:', res?.error);
      } catch (err) {
        console.warn('[license] status failed — showing no lock:', err);
      }
    };
    void read();
    const timer = setInterval(() => { void read(); }, LICENSE_REREAD_MS);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const devMode = useDevMode();
  const simUnlicensed = useDevFlag(DEV_FLAG_UNLICENSED);
  return devMode && simUnlicensed ? false : licensed;
}
