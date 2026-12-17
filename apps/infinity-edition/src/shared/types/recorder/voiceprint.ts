// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/voiceprint.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { Calibration, VoiceSample } from './voiceprintModel';

/** A sample without its vector. 🚨 No biometric vector ever reaches a window. */
export interface SampleRow {
  id: string;
  addedAt: string;
  label: string;
  durationMs: number;
  source: VoiceSample['source'];
}

export interface NearMissRow {
  id: string;
  seenAt: string;
  score: number;
  durationMs: number;
  sessionId: string;
  text: string;
}

export interface VoiceprintStatus {
  samples: SampleRow[];
  nearMisses: NearMissRow[];
  calibration: Calibration;
  guardActive: boolean;
  /** How many one-time codes are left, so "I have none" is never a surprise. */
  recoveryLeft: number;
}
