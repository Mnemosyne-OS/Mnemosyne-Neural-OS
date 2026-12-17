// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * internetCut — does the renderer see « no internet »? True when the browser
 * says it is offline, or when the person cut Mnemosyne OS off the internet
 * with the title-bar switch (doc 284 §13). A screen that skips a doomed
 * download on `navigator.onLine === false` asks this instead, so the cut
 * behaves like a real disconnection.
 *
 * A read of the cut that fails or times out answers « not cut »: main still
 * refuses the request if it is, and the screen then shows that failure.
 *
 * @module lib/internetCut
 */
import { withIpcTimeout } from './ipcTimeout';

/** True when the internet is unreachable for the app: the browser's offline flag, or the cut. */
export async function internetLooksOff(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  try {
    const r = await withIpcTimeout(window.mnemo.egress.modes(), 'egress.modes');
    return r?.success === true && r.data?.cut?.enabled === true;
  } catch (err) {
    console.warn('[internetCut] the cut could not be read, treated as not cut:', err instanceof Error ? err.message : String(err));
    return false;
  }
}
