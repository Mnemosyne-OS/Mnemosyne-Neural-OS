// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/models/ffmpegRuntime.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export type FilmEncoder = 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'h264_mf' | 'libvpx-vp9';

/** What a copy under a size will be: the bitrates and the picture's "p". */
export interface SizePlan {
  videoKbps: number;
  /** 0 = the source has no sound, or the copy goes without it. */
  audioKbps: number;
  /**
   * The "p" written (720 for 720p), or null to keep the source's. It is the
   * SHORT side: a vertical Short at 720p is 720 × 1280, never 405 × 720.
   */
  height: number | null;
  /** The source is taller than wide: the short side is its width. */
  portrait?: true;
}
