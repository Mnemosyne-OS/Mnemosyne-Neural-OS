// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/bootOnce.ts — the renderer entry runs once per page (doc 194 §1.2).
 *
 * `main.tsx` has no exports, so Vite's React plugin makes it accept its own hot
 * updates: a save of a module it imports statically re-ran it inside the live
 * page, and its `render()` mounted a SECOND App on the same container while the
 * first kept its timers and its `beforeunload` writer. On 2026-11-02 at 21:58
 * one of those writes left the layout file with 1 desktop out of 9.
 *
 * The HMR `data` object survives the re-run, so the second run sees the mark
 * the first one left and reloads the page instead, like Ctrl+R: the one App
 * writes its board at `beforeunload`, and the next page boots clean.
 *
 * @module lib/bootOnce
 */

/** Runs `boot` on the first run of the entry; on a hot re-run, `reload` instead. */
export function bootOnce(
  hotData: Record<string, unknown> | undefined,
  boot: () => void,
  reload: () => void,
): 'booted' | 'reloaded' {
  if (hotData?.booted) {
    reload();
    return 'reloaded';
  }
  if (hotData) hotData.booted = true;
  boot();
  return 'booted';
}
