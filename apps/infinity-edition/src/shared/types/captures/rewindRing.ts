// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/renderer/src/components/captures/rewindRing.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** What the veil learns about a frame before it asks for its bytes. */
export interface RewindFrameInfo { index: number; at: number; width: number; height: number }

export interface RewindStats {
  frames: number;
  bytes: number;
  /** Frames per second actually obtained over the last window, null before two frames. */
  fps: number | null;
  /** Average milliseconds to grab and encode one frame, null before one. */
  msPerFrame: number | null;
  width: number | null;
  height: number | null;
  frozen: boolean;
}
