// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/captures/captureSession.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { OfferedAgent } from './captureAgents';
import type { CaptureAgent, FolderSummary } from './captureStore';
import type { RewindFrameInfo } from './rewindRing';

/** What the veil reads once it is open. */
export interface CaptureSnapshot {
  token: string;
  png: Uint8Array;
  width: number;
  height: number;
  scaleFactor: number;
  folders: FolderSummary[];
  agents: OfferedAgent[];
  /** False when `agents` is the last list read, not this capture's: ask `captures:agents` again. */
  agentsFresh: boolean;
  last: { folder: string; agentSessionId: string | null; agent: CaptureAgent | null };
  /** The rewind's frames before « now », oldest first; [] when there is no rewind on this screen. */
  frames: RewindFrameInfo[];
  /** Epoch ms of the hotkey: the frames say how long before it they were taken. */
  takenAt: number;
}

export interface FinishInput {
  token: string;
  region: { x: number; y: number; w: number; h: number };
  marked: Uint8Array | null;
  marks: unknown;
  title?: string;
  note?: string;
  folder: string;
  forAgent: OfferedAgent | null;
  /** A frame of the rewind (its index); absent = « now », the picture of the hotkey. */
  frameIndex?: number;
}
