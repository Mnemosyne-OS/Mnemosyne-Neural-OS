// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useHubLicense — the Engramm license status that drives MnemoHub's locked/unlocked
 * card affordances (and the founder-only surfaces).
 *
 * UI ONLY: the gate is enforced in the main process — and, for publishing, on
 * the server (api/submissions.ts checks balanceOf). This just reflects it and
 * re-polls every 30s. Extracted from MnemohubWidget.
 *
 * 🧪 Honours dev mode's "simulate unlicensed" toggle, like the wallet already
 * did. Without it the flag only reached the wallet, so the hub kept showing a
 * founder as licensed and its license-gated surfaces could not be seen at all.
 *
 * 🎭 `licensed` is `null` until main has answered once: an unread license is
 * not "no license". Read as `false`, it locked every premium card and showed
 * "quota reached" to licensed people while loading, or forever after a failed
 * read. Callers lock only on `=== false`; main and the gate enforce anyway.
 *
 * The simulation can only ever REMOVE access: it forces licensed to false and
 * never to true. Nothing here can grant anything — main and the gate both
 * re-check independently, so this is a preview, not a bypass.
 *
 * @module mnemohub/useHubLicense
 */
import { useState, useEffect } from 'react';
import { useDevMode, useDevFlag, DEV_FLAG_UNLICENSED } from '../../../lib/devMode';

export function useHubLicense(): { licensed: boolean | null; isFounder: boolean } {
  const [licensed, setLicensed] = useState<boolean | null>(null);
  const [isFounder, setIsFounder] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const refreshLicense = async () => {
      try {
        const res = await window.mnemo.license?.getStatus();
        if (!active) return;
        if (res?.success) {
          // `unverified`: no chain answer and no offline token, so NOTHING was
          // checked. Main still refuses a premium launch on it (fail-closed),
          // but the card must not tell a licensed person offline that they
          // need a licence: an unread verdict stays unknown here.
          setLicensed(res.data?.unverified ? null : !!res.data?.licensed);
          setIsFounder(!!res.data?.isFounder);
        } else {
          console.error('[MnemoHub] License status refused:', res?.error);
        }
      } catch (err) {
        console.error('[MnemoHub] Error reading license status:', err);
      }
    };
    refreshLicense();
    const interval = setInterval(refreshLicense, 30_000);
    return () => { active = false; clearInterval(interval); };
  }, []);

  // Founder status is deliberately untouched: the toggle simulates a wallet
  // without a LICENSE, and conflating the two would hide founder surfaces Tony
  // needs while testing the very screens this exists to preview.
  const devMode = useDevMode();
  const simUnlicensed = useDevFlag(DEV_FLAG_UNLICENSED);

  return { licensed: devMode && simUnlicensed ? false : licensed, isFounder };
}
