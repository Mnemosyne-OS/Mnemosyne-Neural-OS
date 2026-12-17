// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * gestureTutorialSteps.test.ts — what ticks each walkthrough step.
 *
 * 🚨 `select` ticks on the practice confirm only: the walkthrough covers the
 * dock, so the old « a hold started on a dock icon » could never happen there
 * (doc 106 §27.3, §28.1).
 */
import { describe, it, expect } from 'vitest';
import { buildSteps, succeedsOnStatus, succeedsOnAction } from './gestureTutorialSteps';
import { DEFAULT_GESTURE_ASSIGNMENTS } from '../../../../../shared/gesture/gestureSettingsModel';

describe('the select step', () => {
  it('ticks on the practice confirm', () => {
    expect(succeedsOnAction('select', { kind: 'practice' })).toBe(true);
  });

  it('does not tick on a real launch, nor on a hold that merely started', () => {
    expect(succeedsOnAction('select', { kind: 'launch', id: 'notes' })).toBe(false);
    expect(succeedsOnStatus('select', { kind: 'selecting' })).toBe(false);
  });

  it('a practice ticks nothing else', () => {
    expect(succeedsOnAction('recenter', { kind: 'practice' })).toBe(false);
    expect(succeedsOnAction('desktopSwitch', { kind: 'practice' })).toBe(false);
  });
});

describe('the other steps keep their triggers', () => {
  it('pan and zoom tick on their mode, recentre and desktop on their action', () => {
    expect(succeedsOnStatus('pan', { kind: 'grabbing' })).toBe(true);
    expect(succeedsOnStatus('zoom', { kind: 'zooming' })).toBe(true);
    expect(succeedsOnAction('recenter', { kind: 'recenter', applied: true })).toBe(true);
    expect(succeedsOnAction('desktopSwitch', { kind: 'desktop-step', direction: 1, applied: true })).toBe(true);
  });

  it('the select instruction follows the remap', () => {
    const pinch = buildSteps(DEFAULT_GESTURE_ASSIGNMENTS).find(s => s.id === 'select');
    const open = buildSteps({ ...DEFAULT_GESTURE_ASSIGNMENTS, select: 'openHand' }).find(s => s.id === 'select');
    expect(pinch?.instructionKey).toBe('gestures.tutorial.selectPinch');
    expect(open?.instructionKey).toBe('gestures.tutorial.selectOpen');
  });
});

describe('a step ticks on the gesture RECOGNISED, even when the canvas could not act', () => {
  it('a refused recentre or a lone desktop still means the learner did it right', () => {
    // The walkthrough teaches the gesture; it names a locked canvas itself
    // (tutorial.planeLocked) rather than refusing the step.
    expect(succeedsOnAction('recenter', { kind: 'recenter', applied: false })).toBe(true);
    expect(succeedsOnAction('desktopSwitch', { kind: 'desktop-step', direction: 1, applied: false })).toBe(true);
  });
});
