// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The storm skin (doc 31 §14.14, Tony 2026-10-16: « une orbe centrale qui
 * correspond à ces effets »). Pinned on the real SVG with a driven clock:
 * while she listens every visible arc ENDS at her core, while she speaks every
 * one STARTS there, at rest the arcs are sparse, and while a model loads the
 * core beats (its size jumps at irregular moments).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { OrbSkin } from './OrbSkin';
import { ORB_PRESET_IDS, coerceOrbFace } from './orbFaceConfig';

vi.mock('../../widgets/chat/useTextToSpeech', () => ({ getTtsLevel: () => 0.5 }));

let frames: FrameRequestCallback[] = [];
let now = 0;
let spies: Array<{ mockRestore: () => void }> = [];

/** Runs `n` frames, 1/60 s apart. */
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
afterEach(() => { for (const s of spies) s.mockRestore(); });

type Pt = [number, number];
/** The visible bolts (white cores of the arcs), as their first and last points. */
function bolts(container: HTMLElement): Array<{ start: Pt; head: Pt }> {
  return [...container.querySelectorAll('path[stroke="#eaf6ff"]')]
    .filter(p => Number(p.getAttribute('opacity')) > 0.05)
    .map(p => {
      const nums = (p.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
      return { start: [nums[0], nums[1]] as Pt, head: [nums[nums.length - 2], nums[nums.length - 1]] as Pt };
    });
}
const fromCore = (p: Pt) => Math.hypot(p[0] - 60, p[1] - 60);

describe('OrbSkin — storm', () => {
  it('is offered with the other orbs, and a stored « storm » survives coercion', () => {
    expect(ORB_PRESET_IDS).toContain('storm');
    expect(coerceOrbFace({ skin: 'storm' }).skin).toBe('storm');
  });

  it('while she listens, every arc ends at her core', () => {
    const { container } = render(<OrbSkin skin="storm" phase="listening" color="#4ea1ff" />);
    let seen = 0, landed = 0;
    for (let f = 0; f < 120; f++) {
      step(1);
      for (const b of bolts(container)) {
        seen++;
        // It runs toward her core, never away from it…
        expect(fromCore(b.head)).toBeLessThan(fromCore(b.start));
        // …and gets there.
        if (fromCore(b.head) < 0.5) landed++;
      }
    }
    expect(seen).toBeGreaterThan(30);
    expect(landed).toBeGreaterThan(10);
  });

  it('while she speaks, every arc starts at her core', () => {
    const { container } = render(<OrbSkin skin="storm" phase="speaking" color="#a78bff" />);
    let seen = 0;
    for (let f = 0; f < 120; f++) {
      step(1);
      for (const b of bolts(container)) {
        seen++;
        expect(fromCore(b.start)).toBeLessThan(0.5);
      }
    }
    expect(seen).toBeGreaterThan(30);
  });

  it('at rest draws fewer arcs than while she speaks', () => {
    const count = (phase: 'idle' | 'speaking') => {
      const { container, unmount } = render(<OrbSkin skin="storm" phase={phase} color="#8b7bff" />);
      let n = 0;
      for (let f = 0; f < 240; f++) { step(1); n += bolts(container).length; }
      unmount();
      return n;
    };
    expect(count('idle')).toBeLessThan(count('speaking') / 2);
  });

  it('while a model loads, the core beats at irregular moments', () => {
    const { container } = render(<OrbSkin skin="storm" phase="loading" color="#f5a623" />);
    const core = () => Number(container.querySelector('circle[fill="#eaf6ff"]')?.getAttribute('r'));
    const jumps: number[] = [];
    let before = core();
    for (let f = 0; f < 600; f++) {
      step(1);
      const r = core();
      if (r - before > 0.8) jumps.push(f);
      before = r;
    }
    expect(jumps.length).toBeGreaterThan(4);
    const gaps = jumps.slice(1).map((j, i) => j - (jumps[i] as number));
    expect(new Set(gaps).size).toBeGreaterThan(2);
  });
});
