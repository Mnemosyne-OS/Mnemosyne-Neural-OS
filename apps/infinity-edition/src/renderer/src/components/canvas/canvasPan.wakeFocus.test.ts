// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { FOCUS_WAKE_ZOOM, fitView, wakeFocusFit } from './canvasPan';
import { decideFarView, LOD_FAR_EXIT } from '../../lib/canvasLod';

// Field 2026-11-10: an alert dragged towards the Agenda flew the camera to it,
// but a tall window fitted whole lands between LOD_FAR_ENTER and LOD_FAR_EXIT,
// keeps its far dial, and offers no day to drop on.
describe('wakeFocusFit', () => {
  const view = { w: 2000, h: 1110 };
  const tall = { x: 300, y: -200, w: 900, h: 1300 };

  it('lifts a trip that would land too far to wake the window, and the window wakes', () => {
    const framed = fitView([tall], view.w, view.h, 72)!;
    // The premise: the plain fit leaves it in the hysteresis gap, still far.
    expect(framed.zoom).toBeLessThan(LOD_FAR_EXIT);
    expect(decideFarView(framed.zoom, true, 'attended')).toBe(true);

    const fit = wakeFocusFit(framed, tall, view.w, view.h);
    expect(fit.zoom).toBe(FOCUS_WAKE_ZOOM);
    expect(decideFarView(fit.zoom, true, 'attended')).toBe(false);
    // Centred on the window: its middle is the screen's middle.
    expect((tall.x + tall.w / 2) * fit.zoom + fit.x).toBeCloseTo(view.w / 2);
    expect((tall.y + tall.h / 2) * fit.zoom + fit.y).toBeCloseTo(view.h / 2);
  });

  it('leaves a trip that already lands awake exactly as framed', () => {
    const small = { x: 0, y: 0, w: 600, h: 500 };
    const framed = fitView([small], view.w, view.h, 72)!;
    expect(wakeFocusFit(framed, small, view.w, view.h)).toBe(framed);
  });
});
