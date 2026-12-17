// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { runningBuildOf } from './buildCloseGuard';

const job = (over: Partial<SplatJobView>): SplatJobView => ({
  id: 'job-1', video: 'C:/v.mp4', quality: 'full', scope: 'object', step: 'train', startedAt: 0, stepStartedAt: 0,
  framesTotal: null, framesKept: null, posesPlaced: null, coverageDeg: null, placer: null, blurRead: null, redoOf: null,
  framesMatted: null, matteTotal: null, trainStep: null, trainStepAt: null, trainSteps: 30_000, cuda: true,
  outDir: 'C:/splats/job-1', error: null, source: 'video', framesSeen: null, colmap: null, liveStep: null, ...over,
});

describe('runningBuildOf', () => {
  it('nothing runs: no job, or a job that ended or waits on the person', () => {
    expect(runningBuildOf(null)).toBeNull();
    for (const step of ['done', 'failed', 'cancelled', 'needsConfirm'] as const) expect(runningBuildOf(job({ step }))).toBeNull();
  });

  it('before the training, the close would lose the run: it cannot be paused', () => {
    for (const step of ['frames', 'poses', 'coverage', 'matte'] as const) {
      expect(runningBuildOf(job({ step }))).toMatchObject({ step: null, canPause: false });
    }
    expect(runningBuildOf(job({ step: 'train', trainStep: null }))?.canPause).toBe(false);
  });

  it('a step written past where it started can be kept, as main keeps it', () => {
    expect(runningBuildOf(job({ trainStep: 1_000 }))).toMatchObject({ step: 1_000, of: 30_000, canPause: true, place: false });
    // A resume starts at its pause: nothing new to keep until Brush writes past it.
    expect(runningBuildOf(job({ trainStep: 4_000, trainFrom: 4_000 }))?.canPause).toBe(false);
    expect(runningBuildOf(job({ trainStep: 5_000, trainFrom: 4_000, scope: 'place' }))).toMatchObject({ canPause: true, place: true });
  });
});
