// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundLayerOptions.brain.test.tsx — the brain's status line as a person
 * reads it, through the real t().
 *
 * The locale tests compare KEYS and the model test pins keys too, so a
 * sentence written with `{tier}` instead of the house `{{tier}}` passed every
 * check and printed its field names on screen (found by the verification of
 * doc 173).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { BackgroundLayerOptions } from './BackgroundLayerOptions';
import { DEFAULT_BG_CONFIG } from '../../../theme/useBackground';
import { setBrainBackdropStatus } from '../../canvas/brain/brainBackdropStatus';
import type { BrainBackdropStatus } from '@mnemosyne_os/avatar/brainBackdropModel';

afterEach(() => { cleanup(); setBrainBackdropStatus({ state: 'off' }); });

const running: BrainBackdropStatus = { state: 'running', tier: 'lite', reason: 'integrated', gpu: 'x', fps: 59.6, still: false, paused: false };

function lineFor(status: BrainBackdropStatus): string {
  const { getByRole } = render(<BackgroundLayerOptions id="brain" config={DEFAULT_BG_CONFIG} onChange={() => {}} />);
  act(() => { setBrainBackdropStatus(status); });
  return getByRole('status').textContent ?? '';
}

describe('the brain status line, as rendered', () => {
  it.each([
    ['running', running],
    ['measuring', { ...running, fps: null }],
    ['paused', { ...running, paused: true }],
    ['still', { ...running, still: true }],
    ['no WebGL', { state: 'no-webgl' } as const],
    ['off', { state: 'off' } as const],
  ])('%s: no raw placeholder survives', (_name, status) => {
    expect(lineFor(status as BrainBackdropStatus)).not.toMatch(/[{}]/);
  });

  it('names the tier, its reason and the measured rate', () => {
    // English is the test locale.
    expect(lineFor(running)).toBe('Running: reduced quality, integrated graphics, 60 frames per second.');
  });

  it('a paused brain names its tier in words', () => {
    expect(lineFor({ ...running, tier: 'full', paused: true })).toContain('full quality');
  });
});
