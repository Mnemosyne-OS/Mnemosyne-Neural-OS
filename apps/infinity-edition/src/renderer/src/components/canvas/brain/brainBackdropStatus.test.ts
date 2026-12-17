// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * brainBackdropStatus.test.ts — the settings line said from the backdrop's status.
 */
import { describe, it, expect } from 'vitest';
import { describeStatus } from './brainBackdropStatus';

describe('describeStatus', () => {
  const running = { state: 'running' as const, tier: 'lite' as const, reason: 'integrated' as const, gpu: 'x', fps: 59.6, still: false, paused: false };

  it('names the tier, its reason and the measured rate', () => {
    expect(describeStatus(running)).toEqual({
      key: 'appearance.brain.statusRunning', tierKey: 'appearance.brain.tierLite',
      reasonKey: 'appearance.brain.reason.integrated', fps: 60,
    });
  });

  it('never shows a rate that was not measured', () => {
    expect(describeStatus({ ...running, fps: null }).fps).toBeUndefined();
    expect(describeStatus({ ...running, fps: null }).key).toBe('appearance.brain.statusMeasuring');
  });

  it('a still or paused brain says so before any rate', () => {
    expect(describeStatus({ ...running, still: true }).key).toBe('appearance.brain.statusStill');
    expect(describeStatus({ ...running, paused: true }).key).toBe('appearance.brain.statusPaused');
  });

  it('missing WebGL and an unmounted layer are two sentences', () => {
    expect(describeStatus({ state: 'no-webgl' }).key).toBe('appearance.brain.statusNoWebgl');
    expect(describeStatus({ state: 'off' }).key).toBe('appearance.brain.statusOff');
  });
});
