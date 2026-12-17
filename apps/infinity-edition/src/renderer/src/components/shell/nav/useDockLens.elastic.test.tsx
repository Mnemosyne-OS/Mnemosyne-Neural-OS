// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The elastic motion on the two inputs a single hover from rest never gives it
 * (doc 59 §8.2, §8.6):
 *  1. the Settings list, far-boosted, where the bounce must stay inside the
 *     260 px the list is widened by;
 *  2. the rail when the pointer comes back while the spring still swings,
 *     where the bounce must stay inside the 51 px band.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { useDockLens } from './useDockLens';
import { LENS_RAIL_BAND_PX } from './dockLens';

let frames: FrameRequestCallback[] = [];
let now = 0;
function flush(count = 1, each?: () => void): void {
  for (let i = 0; i < count; i++) {
    const run = frames;
    frames = [];
    now += 16;
    run.forEach(cb => cb(now));
    each?.();
  }
}
function box(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}
function painted(el: HTMLElement, left: number, zoom = 1): DOMRect {
  const t = el.style.transform;
  const shift = Number(/translateX\((-?[\d.]+)px\)/.exec(t)?.[1] ?? 0);
  const scale = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
  const size = 36 * scale;
  return box((left + 18 + shift - size / 2) * zoom, (26 - size / 2) * zoom, size * zoom, size * zoom);
}
function Dock({ zoom, farBoost = false, count = 7 }: { zoom?: number; farBoost?: boolean; count?: number }) {
  const lens = useDockLens({ vertical: false, enabled: true, motion: 'elastic', farBoost });
  return (
    <div
      data-testid="dock"
      ref={el => {
        lens.ref(el);
        if (!el) return;
        el.getBoundingClientRect = () => box(0, 0, 800 * (zoom ?? 1), 52 * (zoom ?? 1));
        if (zoom !== undefined) Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 800 });
      }}
      onPointerMove={lens.onPointerMove}
      onPointerLeave={lens.onPointerLeave}
    >
      {Array.from({ length: count }, (_, i) => i).map(i => (
        <button key={i} data-dock-lens="" data-testid={`b${i}`}
          ref={el => { if (el) el.getBoundingClientRect = () => painted(el, 12 + 40 * i, zoom); }} />
      ))}
    </div>
  );
}
const scaleOf = (i: number) => Number(/scale\(([\d.]+)\)/.exec((screen.getByTestId(`b${i}`) as HTMLElement).style.transform)?.[1] ?? 1);

beforeEach(() => {
  frames = []; now = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the elastic on the far-boosted Settings list (doc 59 §8.2, §8.6)', () => {
  for (const zoom of [0.5, 0.65, 0.78]) {
    it(`board at ${zoom * 100} %: the bounce never reaches past the room over the page`, () => {
      render(<Dock zoom={zoom} farBoost />);
      const x = (12 + 40 * 3 + 18) * zoom;
      let peak = 1; let low = 1;
      fireEvent.pointerMove(screen.getByTestId('b3'), { clientX: x, clientY: 13 * zoom });
      flush(90, () => { peak = Math.max(peak, scaleOf(3)); });
      fireEvent.pointerLeave(screen.getByTestId('dock'));
      flush(150, () => { low = Math.min(low, scaleOf(3)); });
      const out = 159 * (peak - 1);
      // §8.2: no row cut, magnify or elastic. The list is widened by 260 px
      // and the row starts 10 px in: 270 px of room.
      expect(out).toBeLessThanOrEqual(270);
      // Before lensElasticMax the 50 % row reached 304 px; it now lands near
      // the magnify's own maximum.
      expect(peak).toBeGreaterThan(1.5);
      // The release dip is the elastic's: it lands back on rest.
      expect(low).toBeLessThan(1);
      expect(scaleOf(3)).toBe(1);
    });
  }
});

describe('the elastic on the rail when the pointer comes back while the spring swings (§8.6)', () => {
  it('one hover alone stays inside the band (the case the suite holds)', () => {
    render(<Dock />);
    let peak = 1;
    fireEvent.pointerMove(screen.getByTestId('b3'), { clientX: 150, clientY: 26 });
    flush(120, () => { peak = Math.max(peak, scaleOf(3)); });
    expect(36 * peak).toBeLessThanOrEqual(LENS_RAIL_BAND_PX);
  });

  for (const cycles of [1, 4]) {
    it(`in 224 ms, out 224 ms, ${cycles} time(s), then in again`, () => {
      render(<Dock />);
      let peak = 1;
      const track = () => { peak = Math.max(peak, scaleOf(3)); };
      for (let c = 0; c < cycles; c++) {
        fireEvent.pointerMove(screen.getByTestId('b3'), { clientX: 150, clientY: 26 });
        flush(14, track);
        fireEvent.pointerLeave(screen.getByTestId('dock'));
        flush(14, track);
      }
      fireEvent.pointerMove(screen.getByTestId('b3'), { clientX: 150, clientY: 26 });
      flush(120, track);
      expect(36 * peak).toBeLessThanOrEqual(LENS_RAIL_BAND_PX);
    });
  }
});
