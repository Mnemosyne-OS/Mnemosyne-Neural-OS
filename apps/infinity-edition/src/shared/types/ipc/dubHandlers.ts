// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/dubHandlers.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** What the window needs before a dub can start. */
export interface DubStatus {
  /** False on Linux and macOS: the voice engine of a dub exists for Windows only. */
  supported: boolean;
  ffmpeg: boolean;
  qwen3: boolean;
  /** An installed GPU Whisper model, the one a dub transcribes with. */
  whisper: boolean;
  /** The person recorded their own voice sample. */
  ownVoice: boolean;
  /** Named voices of the library, the person's own sample excluded. */
  clones: string[];
  targets: string[];
  /** The local model a dub would translate with, or null. */
  localModel: string | null;
  running: string | null;
}
