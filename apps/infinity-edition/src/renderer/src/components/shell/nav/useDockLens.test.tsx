// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDockLens — the paint loop's own rules (doc 59 §8.1). jsdom lays nothing
 * out, so every box is stubbed: these hold who the lens listens to and when it
 * stops, not what it looks like (that is measured in a browser).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { useDockLens } from './useDockLens';
import { LENS_ELASTIC_ROOM_PX, LENS_RAIL_BAND_PX } from './dockLens';

/** Animation frames queued by the hook, run by hand. */
let frames: FrameRequestCallback[] = [];
let now = 0;
/** How far the dock is scrolled along the rail, in px: its buttons paint that much earlier. */
let scrolled = 0;
function flush(count = 1): void {
  for (let i = 0; i < count; i++) {
    const run = frames;
    frames = [];
    now += 16;
    run.forEach(cb => cb(now));
  }
}

function box(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/**
 * The painted box of a button at rest at `left` (layout px), under the
 * transform the hook wrote on it (translateX then scale about the centre), in
 * a container drawn at `zoom` (the board's zoom), as a browser reports it.
 */
function painted(el: HTMLElement, left: number, zoom = 1): DOMRect {
  const t = el.style.transform;
  const shift = Number(/translateX\((-?[\d.]+)px\)/.exec(t)?.[1] ?? 0);
  const scale = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
  const size = 36 * scale;
  return box((left + 18 + shift - size / 2) * zoom, (26 - size / 2) * zoom, size * zoom, size * zoom);
}

interface DockProps { enabled?: boolean; motion?: 'smooth' | 'elastic'; blur?: boolean; halo?: boolean; zoom?: number; farBoost?: boolean; count?: number }

/**
 * A bottom dock: 52 px band at y 0..52, three 36 px buttons from x 12, a popup
 * row lying over the band. `zoom` draws it inside a scaled ancestor, as the
 * Settings window is on a zoomed board (its layout width stays 800).
 */
function Dock({ enabled = true, motion = 'smooth', blur = false, halo = false, zoom, farBoost = false, count = 3 }: DockProps) {
  const lens = useDockLens({ vertical: false, enabled, motion, blur, halo, farBoost });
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
      onScroll={lens.onScroll}
    >
      {Array.from({ length: count }, (_, i) => i).map(i => (
        <button
          key={i}
          data-dock-lens=""
          data-testid={`b${i}`}
          ref={el => { if (el) el.getBoundingClientRect = () => painted(el, 12 + 40 * i - scrolled, zoom); }}
        />
      ))}
      <div data-dock-popup=""><span data-testid="row" /></div>
    </div>
  );
}

/** The painted box of a button at rest at `top` in a COLUMN rail (left or right edge). */
function paintedV(el: HTMLElement, top: number): DOMRect {
  const t = el.style.transform;
  const shift = Number(/translateY\((-?[\d.]+)px\)/.exec(t)?.[1] ?? 0);
  const scale = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
  const size = 36 * scale;
  return box(26 - size / 2, top + 18 + shift - size / 2, size, size);
}

/** A left rail: 52 px band at x 0..52, three 36 px buttons from y 12. */
function ColumnDock() {
  const lens = useDockLens({ vertical: true, enabled: true });
  return (
    <div
      data-testid="dock"
      ref={el => {
        lens.ref(el);
        if (el) el.getBoundingClientRect = () => box(0, 0, 52, 800);
      }}
      onPointerMove={lens.onPointerMove}
      onPointerLeave={lens.onPointerLeave}
    >
      {[0, 1, 2].map(i => (
        <button
          key={i}
          data-dock-lens=""
          data-testid={`b${i}`}
          ref={el => { if (el) el.getBoundingClientRect = () => paintedV(el, 12 + 40 * i); }}
        />
      ))}
    </div>
  );
}

const transforms = () => [0, 1, 2].map(i => (screen.getByTestId(`b${i}`) as HTMLElement).style.transform);
const filters = () => [0, 1, 2].map(i => (screen.getByTestId(`b${i}`) as HTMLElement).style.filter);

beforeEach(() => {
  frames = [];
  now = 0;
  scrolled = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.push(cb); return frames.length; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frames = []; });
});
afterEach(() => { vi.restoreAllMocks(); });

describe('useDockLens', () => {
  it('swells the button under the pointer', () => {
    render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush();
    expect(transforms()[1]).toMatch(/scale\(/);
  });

  it('ignores a pointer inside a folder popup, even where the popup lies over the rail', () => {
    render(<Dock />);
    // Same point as above, inside the rail band: only the target says it is the popup.
    fireEvent.pointerMove(screen.getByTestId('row'), { clientX: 70, clientY: 26 });
    flush();
    expect(transforms()).toEqual(['', '', '']);
  });

  it('ignores a finger: touch has no hover', () => {
    render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26, pointerType: 'touch' });
    flush();
    expect(transforms()).toEqual(['', '', '']);
  });

  it('settles back to no transform at all once the pointer leaves, and stops asking for frames', () => {
    render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(40);
    fireEvent.pointerLeave(screen.getByTestId('dock'));
    flush(60);
    expect(transforms()).toEqual(['', '', '']);
    expect(frames).toHaveLength(0);
  });

  it('drops straight back to rest when disabled (reduced motion, a drag)', () => {
    const { rerender } = render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(5);
    expect(transforms()[1]).not.toBe('');
    rerender(<Dock enabled={false} />);
    expect(transforms()).toEqual(['', '', '']);
    expect(frames).toHaveLength(0); // the frame already asked for is cancelled
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush();
    expect(transforms()).toEqual(['', '', '']);
  });

  it('paints the ticked effects as a filter while hovering, and none at rest', () => {
    render(<Dock blur halo />);
    expect(filters()).toEqual(['', '', '']);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(40);
    expect(filters()[1]).toMatch(/drop-shadow\(/);
    expect(filters()[1]).not.toMatch(/blur\(/); // the aimed icon is sharp
    fireEvent.pointerLeave(screen.getByTestId('dock'));
    flush(60);
    expect(filters()).toEqual(['', '', '']);
  });

  it('elastic: overshoots on the way in, then settles to no transform and no frame once the pointer leaves', () => {
    render(<Dock motion="elastic" />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    let peak = 1;
    for (let f = 0; f < 90; f++) {
      flush();
      peak = Math.max(peak, Number(/scale\(([\d.]+)\)/.exec(transforms()[1] ?? '')?.[1] ?? 1));
    }
    expect(peak).toBeGreaterThan(1.33);
    expect(36 * peak).toBeLessThanOrEqual(LENS_RAIL_BAND_PX);
    fireEvent.pointerLeave(screen.getByTestId('dock'));
    flush(120);
    expect(transforms()).toEqual(['', '', '']);
    expect(frames).toHaveLength(0);
  });

  it('elastic keeps its bounce margin: the first button never crosses the dock\'s edge and settles inside it by the margin', () => {
    // Dock edge at x 0, first button at rest from x 12: 12 px of room, less LENS_ELASTIC_ROOM_PX for an elastic.
    // The bounce must never carry the first button past the edge, and it
    // settles inside it by the elastic margin.
    render(<Dock motion="elastic" />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    let leftmost = Infinity;
    for (let f = 0; f < 120; f++) {
      flush();
      leftmost = Math.min(leftmost, painted(screen.getByTestId('b0'), 12).left);
    }
    expect(leftmost).toBeGreaterThanOrEqual(0);
    expect(painted(screen.getByTestId('b0'), 12).left).toBeGreaterThanOrEqual(LENS_ELASTIC_ROOM_PX - 0.05);
  });

  it('on a board zoomed to 50 % (the Settings preview), the gaps hold and the aimed button stays under the pointer', () => {
    render(<Dock zoom={0.5} />);
    // b1's centre on screen: (12 + 40 + 18) × 0.5.
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 35, clientY: 13 });
    flush(60);
    const rects = [0, 1, 2].map(i => painted(screen.getByTestId(`b${i}`), 12 + 40 * i, 0.5));
    // Rest gap 4 layout px = 2 screen px; the swell must never eat into it.
    expect(rects[1]!.left - rects[0]!.right).toBeGreaterThanOrEqual(2 - 0.05);
    expect(rects[2]!.left - rects[1]!.right).toBeGreaterThanOrEqual(2 - 0.05);
    expect(rects[1]!.left).toBeLessThanOrEqual(35);
    expect(rects[1]!.right).toBeGreaterThanOrEqual(35);
  });

  it('on a column rail, swells and slides along the column: translateY, never translateX', () => {
    render(<ColumnDock />);
    // Pointer on b1's centre (y 12 + 40 + 18), inside the band across.
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 26, clientY: 70 });
    flush(40);
    const t = transforms();
    expect(t[1]).toMatch(/scale\(/);
    expect(t[0]).toMatch(/translateY\(-/); // the one above makes room upwards
    expect(t[2]).toMatch(/translateY\([\d.]+px\)/); // the one below, downwards
    expect(t.join(' ')).not.toMatch(/translateX/);
    const rects = [0, 1, 2].map(i => paintedV(screen.getByTestId(`b${i}`), 12 + 40 * i));
    expect(rects[1]!.top - rects[0]!.bottom).toBeGreaterThanOrEqual(4 - 0.05);
    expect(rects[2]!.top - rects[1]!.bottom).toBeGreaterThanOrEqual(4 - 0.05);
  });

  it('a pointer beside a column rail, off its band, swells nothing', () => {
    render(<ColumnDock />);
    fireEvent.pointerMove(screen.getByTestId('dock'), { clientX: 60, clientY: 70 });
    flush(10);
    expect(transforms()).toEqual(['', '', '']);
  });

  it('a scroll under a still pointer moves the swell to the icon now under it', () => {
    render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(60);
    expect(frames).toHaveLength(0); // settled: no loop left to notice the scroll
    scrolled = 40; // the wheel brings b2 under the pointer, which did not move
    fireEvent.scroll(screen.getByTestId('dock'));
    flush(60);
    const scale = (i: number) => Number(/scale\(([\d.]+)\)/.exec(transforms()[i] ?? '')?.[1] ?? 1);
    expect(scale(2)).toBeGreaterThan(scale(1));
  });

  it('a scroll with no pointer on the dock asks for no frame', () => {
    render(<Dock />);
    fireEvent.scroll(screen.getByTestId('dock'));
    expect(frames).toHaveLength(0);
  });

  it('drops back to rest at once when an effect is unticked mid-hover', () => {
    const { rerender } = render(<Dock blur />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(10);
    expect(filters().some(f => f !== '')).toBe(true);
    rerender(<Dock blur={false} />);
    expect(filters()).toEqual(['', '', '']);
    expect(transforms()).toEqual(['', '', '']);
  });
});

describe('useDockLens, what the read-back and the loop owe the next frame', () => {
  it('settled, the gaps are exactly the 4 px of rest: the painted size is read back at its scale', () => {
    render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(60);
    const rects = [0, 1, 2].map(i => painted(screen.getByTestId(`b${i}`), 12 + 40 * i));
    expect(rects[1]!.left - rects[0]!.right).toBeCloseTo(4, 1);
    expect(rects[2]!.left - rects[1]!.right).toBeCloseTo(4, 1);
  });

  it('after a reset, the next swell starts from rest, not from the pose it had', () => {
    const { rerender } = render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(60);
    rerender(<Dock blur />); // an option changed mid-hover: all back to rest
    expect(transforms()).toEqual(['', '', '']);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(1);
    // One 16 ms step of the smooth motion from rest covers ~30 % of the way.
    const scale = Number(/scale\(([\d.]+)\)/.exec(transforms()[1] ?? '')?.[1] ?? 1);
    expect(scale).toBeGreaterThan(1);
    expect(scale).toBeLessThan(1.2);
  });

  it('cancels its frame when the dock goes away (rule 13)', () => {
    const { unmount } = render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(1);
    expect(frames).toHaveLength(1);
    unmount();
    expect(frames).toHaveLength(0);
  });

  it('a frame that still runs after the dock went away does nothing and does not throw', () => {
    const { unmount } = render(<Dock />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 70, clientY: 26 });
    flush(1);
    const late = [...frames];
    unmount();
    expect(() => late.forEach(cb => cb(now + 16))).not.toThrow();
  });
});

describe('useDockLens, boosted for a board zoomed out (doc 59 §8.2)', () => {
  const scale = (i: number) => Number(/scale\(([\d.]+)\)/.exec((screen.getByTestId(`b${i}`) as HTMLElement).style.transform)?.[1] ?? 1);

  it('swells past its base on a board at 50 %, only when asked to', () => {
    const { unmount } = render(<Dock zoom={0.5} farBoost />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 35, clientY: 13 });
    flush(60);
    expect(scale(1)).toBeGreaterThan(2);
    unmount();
    render(<Dock zoom={0.5} />);
    fireEvent.pointerMove(screen.getByTestId('b1'), { clientX: 35, clientY: 13 });
    flush(60);
    expect(scale(1)).toBeLessThanOrEqual(1.35 + 1e-6);
  });

  it('marks a SWOLLEN entry for its host (data-lens-on), not one only slid aside', () => {
    render(<Dock count={6} />);
    // Pointer on b0: b4 and b5 lie past the lens radius, slid along, not swollen.
    fireEvent.pointerMove(screen.getByTestId('b0'), { clientX: 30, clientY: 26 });
    flush(60);
    const b = (i: number) => screen.getByTestId(`b${i}`);
    expect(b(0).hasAttribute('data-lens-on')).toBe(true);
    expect(b(5).style.transform).toMatch(/translateX/);
    expect(b(5).hasAttribute('data-lens-on')).toBe(false);
    fireEvent.pointerLeave(screen.getByTestId('dock'));
    flush(120);
    expect([0, 1, 2, 3, 4, 5].some(i => b(i).hasAttribute('data-lens-on'))).toBe(false);
  });
});
