// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The 3D map resizes its renderer only when the size really changed.
 *
 * WebGLRenderer.setSize reallocates the drawing buffer even at an identical
 * size (assigning canvas.width clears it): 410-523 ms each on the packaged E43
 * build, the stutter of opening the neural map (renderer profile, 2026-10-06).
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { shouldResizeRenderer } from './neuralGraphWebGLUtils';

const rendererAt = (w: number, h: number) => ({
  getSize: (target: THREE.Vector2) => target.set(w, h),
});

describe('shouldResizeRenderer', () => {
  it('skips the size already applied', () => {
    expect(shouldResizeRenderer(rendererAt(800, 600), 800, 600)).toBe(false);
  });

  it('resizes when either side changed', () => {
    expect(shouldResizeRenderer(rendererAt(800, 600), 801, 600)).toBe(true);
    expect(shouldResizeRenderer(rendererAt(800, 600), 800, 599)).toBe(true);
  });

  it('never resizes to an unmeasured box', () => {
    expect(shouldResizeRenderer(rendererAt(800, 600), 0, 600)).toBe(false);
    expect(shouldResizeRenderer(rendererAt(800, 600), 800, 0)).toBe(false);
    expect(shouldResizeRenderer(rendererAt(800, 600), NaN, 600)).toBe(false);
  });
});
