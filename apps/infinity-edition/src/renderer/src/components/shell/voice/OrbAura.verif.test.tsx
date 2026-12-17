// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SONDE de vérification (doc 31 §11, passe du 2026-10-14) — laissée en place.
 *
 * Three rules of §11.3 that jsdom leaves mute in the shipped test:
 *  P4a — off-screen (IntersectionObserver says not intersecting): no paint;
 *  P4b — the backing store never exceeds 2.4 M device pixels (4K at DPR 2);
 *  P4c — prefers-reduced-motion: one frame, no loop.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import type { AuraScene } from './aura/auraKit';

const painted: AuraScene[] = [];
vi.mock('./aura/auraSkins', () => ({ createAuraPainter: () => ({ paint: (_c: unknown, s: AuraScene) => { painted.push({ ...s }); } }) }));
vi.mock('../../widgets/chat/ttsAudio', () => ({ getTtsLevel: () => 0, getTtsSpectrum: () => false }));

import OrbAura from './OrbAura';

let frames: FrameRequestCallback[] = [];
let spies: Array<{ mockRestore: () => void }> = [];
let now = 0;
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

function step(n: number) {
  for (let i = 0; i < n; i++) { const due = frames; frames = []; now += 1000 / 60; for (const cb of due) cb(now); }
}

/** A fake IntersectionObserver that hands its callback back to the test. */
let ioCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
class FakeIO {
  constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) { ioCallback = cb; }
  observe() {} disconnect() {} unobserve() {} takeRecords() { return []; }
}

beforeEach(() => {
  painted.length = 0; frames = []; now = performance.now(); ioCallback = null;
  spies = [
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.push(cb); return frames.length; }),
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frames = []; }),
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400),
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300),
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-orb-anchor') ? rect(50, 25, 50, 50) : rect(0, 0, 200, 150);
    }),
  ];
});
afterEach(() => { for (const s of spies) s.mockRestore(); delete (window as unknown as { IntersectionObserver?: unknown }).IntersectionObserver; });

function Host(props: { maxFps?: number }) {
  return (
    <div style={{ position: 'relative' }}>
      <OrbAura skin="neural" phase="idle" color="#a78bff" maxFps={props.maxFps} />
      <button data-orb-anchor>orb</button>
    </div>
  );
}

describe('P4a — off-screen', () => {
  it('skips every frame while the observer says the canvas is not visible, and paints again once it is', () => {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = FakeIO;
    render(<Host />);
    expect(ioCallback).not.toBeNull();
    ioCallback?.([{ isIntersecting: false }]);
    step(10);
    const whileHidden = painted.length;
    ioCallback?.([{ isIntersecting: true }]);
    step(5);
    console.log(`[P4a] painted while hidden=${whileHidden}, after=${painted.length}`);
    expect(whileHidden).toBe(0);
    expect(painted.length).toBeGreaterThan(0);
  });
});

describe('P4b — the backing store ceiling', () => {
  it('caps a 4000×3000 canvas at DPR 2 under 2.4 M device pixels', () => {
    spies.push(
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(4000),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(3000),
      vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2),
    );
    const { container } = render(<Host />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    console.log(`[P4b] backing store ${canvas.width}×${canvas.height} = ${(canvas.width * canvas.height / 1e6).toFixed(2)} M px`);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(2_400_000);
    expect(canvas.width).toBeGreaterThan(1000); // still a real canvas, not 1×1
  });
});

describe('P4c — prefers-reduced-motion', () => {
  it('paints one frame and starts no loop', () => {
    const had = 'matchMedia' in window;
    const mm = (window as unknown as { matchMedia: unknown }).matchMedia;
    (window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false });
    try {
      render(<Host />);
      step(5);
      console.log(`[P4c] painted=${painted.length} rAF calls=${(window.requestAnimationFrame as unknown as { mock: { calls: unknown[] } }).mock.calls.length}`);
      expect(painted.length).toBe(1);
      expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    } finally {
      if (had) (window as unknown as { matchMedia: unknown }).matchMedia = mm; else delete (window as unknown as { matchMedia?: unknown }).matchMedia;
    }
  });
});
