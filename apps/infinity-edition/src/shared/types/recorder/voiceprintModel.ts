// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/voiceprintModel.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export interface VoiceSample {
  id: string;
  /** ISO 8601. The DATE is load-bearing: it is what makes a floor measurable. */
  addedAt: string;
  /** What the person called this recording of themself ("with a cold", "quiet room"). */
  label: string;
  vector: number[];
  durationMs: number;
  /** Recorded on purpose, or rescued from the near-miss pile by a human. */
  source: 'enrolled' | 'promoted';
}

/** Why a floor could not be measured. Two causes, two different next steps. */
export type CalibrationGap = 'too-few-samples' | 'one-day-only';

export interface Calibration {
  /** Until this is true, NOTHING is labelled. */
  measured: boolean;
  gap: CalibrationGap | null;
  /** The cosine a voice has to reach to be called the owner. */
  floor: number | null;
  /** Lowest agreement between two of the person's OWN samples. */
  worstAgreement: number | null;
  samples: number;
  /** Distinct calendar days the enrolment spans. */
  days: number;
}
