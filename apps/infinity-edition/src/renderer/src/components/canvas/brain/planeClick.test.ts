// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * planeClick.test.ts — a click on the board's plane (doc 180 §36): on a face a
 * click no longer sends a wave of colours (they mean nothing on a face; a figure
 * keeps them), a double click pulls a grimace, and the board does not travel.
 */
import { describe, it, expect } from 'vitest';
import { planeClickCue } from './brainCues';
import { planeDoubleClickTravels, setFaceOnPlane } from '../canvasPan';

describe('a click on the plane', () => {
  it('a figure lights its wave at each click; a face does nothing on a click and pulls a grimace on a double click', () => {
    expect(planeClickCue(false, false)).toBe('wave');
    expect(planeClickCue(false, true)).toBe('wave');
    expect(planeClickCue(true, false)).toBeNull();
    expect(planeClickCue(true, true)).toBe('grimace');
  });

  it('on a face the board does not travel on a double click (it ended with a window over her face); on a figure it does', () => {
    setFaceOnPlane(true);
    expect(planeDoubleClickTravels()).toBe(false);
    setFaceOnPlane(false);
    expect(planeDoubleClickTravels()).toBe(true);
  });
});
