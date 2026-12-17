// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureTargets.test.ts — the fullscreen neural map is the one that owns
 * the gestures, read live.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { gestureCameraTarget } from './gestureTargets';
import { setCanvasNeutralized } from '../canvasPan';

afterEach(() => setCanvasNeutralized(false));

describe('where the moves go', () => {
  it('to the plane by default, and while another window is fullscreen', () => {
    expect(gestureCameraTarget()).toBe('canvas');
    setCanvasNeutralized(true, 'notes');
    expect(gestureCameraTarget()).toBe('canvas');
  });

  it('to the map while the map is the fullscreen window', () => {
    setCanvasNeutralized(true, 'neural');
    expect(gestureCameraTarget()).toBe('neural');
    setCanvasNeutralized(false);
    expect(gestureCameraTarget()).toBe('canvas');
  });
});
