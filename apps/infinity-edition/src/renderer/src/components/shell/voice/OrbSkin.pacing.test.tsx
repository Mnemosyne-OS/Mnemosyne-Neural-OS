// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbSkin gives the frame back during a drag (orbPacing, 2026-10-21): the
 * moving frame matters more than her light. Pinned on the real SVG with a
 * driven clock: no attribute changes while `mnemo-widget-interacting` is set.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { OrbSkin } from './OrbSkin';

vi.mock('../../widgets/chat/useTextToSpeech', () => ({ getTtsLevel: () => 0.5 }));

let frames: FrameRequestCallback[] = [];
let now = 0;
let spies: Array<{ mockRestore: () => void }> = [];

function step(n: number) {
  for (let i = 0; i < n; i++) {
    const due = frames; frames = [];
    now += 1000 / 60;
    for (const cb of due) cb(now);
  }
}

beforeEach(() => {
  frames = [];
  now = performance.now();
  spies = [
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.push(cb); return frames.length; }),
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frames = []; }),
  ];
});
afterEach(() => {
  for (const s of spies) s.mockRestore();
  document.body.classList.remove('mnemo-widget-interacting');
});

describe('OrbSkin — pacing', () => {
  it('paints nothing while something is dragged, and moves again after the drop', () => {
    const { container } = render(<OrbSkin skin="storm" phase="speaking" color="#a78bff" />);
    step(5);
    const snap = () => container.innerHTML;
    document.body.classList.add('mnemo-widget-interacting');
    const frozen = snap();
    step(30);
    expect(snap()).toBe(frozen);
    document.body.classList.remove('mnemo-widget-interacting');
    step(30);
    expect(snap()).not.toBe(frozen);
  });
});
