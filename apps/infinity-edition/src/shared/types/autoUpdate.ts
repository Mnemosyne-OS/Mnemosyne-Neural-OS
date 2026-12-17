// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/autoUpdate.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/**
 * ## 3. The download is WATCHED, not guessed
 *
 * Between "Download" and "Update ready" sat ~160 MB and no sign of life: the
 * dialog closed, and nothing on screen said the app was doing anything. On a
 * slow line that silence lasts several minutes, which reads exactly like a
 * button that did nothing — the same failure macOS used to have, arriving by a
 * different road.
 *
 * So the updater now streams what it actually knows on `update:progress`, and
 * paints the taskbar/dock bar with it. What it does NOT know it says as
 * nothing: `total` missing means `pct: null` and an indeterminate bar, never a
 * percentage computed out of a zero.
 */
export type UpdatePhase = 'downloading' | 'downloaded' | 'failed';

export interface UpdateProgress {
  version: string;
  phase: UpdatePhase;
  /**
   * 0-100, or null when the feed gave no usable total. A bar parked at 0 %
   * claims a measurement nobody made; an indeterminate bar claims nothing.
   */
  pct: number | null;
  /** Bytes received. Always known — this is the one number we counted. */
  transferred: number;
  /** Null when the feed did not say how big it is. */
  total: number | null;
  /** Null while the rate is unknown (first chunk, stalled link). */
  bytesPerSecond: number | null;
  /** Seconds left — only when BOTH a total and a rate are known. */
  etaSeconds: number | null;
  /** On 'failed': the installed copy refuses our signature, which no retry fixes. */
  blocked?: boolean;
}

/** What a manual "check now" found. The About card says exactly this. */
export type ManualCheckResult =
  /** This build never updates itself (dev, a deb install, MNEMO_AUTOUPDATE=0). */
  | { status: 'inactive' }
  /** An accepted download is in flight: checking again would swap it. */
  | { status: 'downloading'; version: string }
  | { status: 'upToDate'; version: string }
  /** The offer dialog is opening for this version. */
  | { status: 'available'; version: string }
  | { status: 'error'; error: string };
