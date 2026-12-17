// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDockLens, pinned before it is split (CONVENTIONS §4.3).
 *
 * A dock of stubbed boxes (jsdom lays nothing out), horizontal or vertical,
 * smooth or elastic, with and without blur, halo and the far-board boost,
 * driven by scripted pointer moves, leaves, scrolls, touch, a popup row, a
 * switch off and on, an option change and an unmount mid-animation. After
 * every step and every hand-run frame: each button's transform, filter and
 * lens attribute, and the journal of frames asked and cancelled.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, screen, cleanup } from '@testing-library/react';
import { join } from 'node:path';
import { useDockLens, type DockLensOptions } from './useDockLens';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

let frames: Array<{ id: number; cb: FrameRequestCallback }> = [];
let now = 0;
let nextId = 1;
const journal: unknown[] = [];

function box(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/** The painted box of a button at rest at `at` along the rail, under the pose written on it. */
function painted(el: HTMLElement, at: number, vertical: boolean, zoom: number): DOMRect {
  const t = el.style.transform;
  const shift = Number((vertical ? /translateY\((-?[\d.]+)px\)/ : /translateX\((-?[\d.]+)px\)/).exec(t)?.[1] ?? 0);
  const scale = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
  const size = 36 * scale;
  const along = (at + 18 + shift - size / 2) * zoom;
  const across = (26 - size / 2) * zoom;
  return vertical ? box(across, along, size * zoom, size * zoom) : box(along, across, size * zoom, size * zoom);
}

interface DockProps extends DockLensOptions { zoom?: number; count?: number }

function Dock({ zoom, count = 4, ...opts }: DockProps) {
  const lens = useDockLens(opts);
  const z = zoom ?? 1;
  return (
    <div
      data-testid="dock"
      ref={(el) => {
        lens.ref(el);
        if (!el) return;
        el.getBoundingClientRect = () => (opts.vertical ? box(0, 0, 52 * z, 600 * z) : box(0, 0, 800 * z, 52 * z));
        if (zoom !== undefined) Object.defineProperty(el, opts.vertical ? 'offsetHeight' : 'offsetWidth', { configurable: true, value: opts.vertical ? 600 : 800 });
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
          ref={(el) => { if (el) el.getBoundingClientRect = () => painted(el, 12 + 40 * i, !!opts.vertical, z); }}
        />
      ))}
      <div data-dock-popup=""><span data-testid="row" /></div>
    </div>
  );
}

function poses(count: number): unknown[] {
  return Array.from({ length: count }, (_, i) => {
    const el = screen.queryByTestId(`b${i}`);
    return el ? [el.style.transform, el.style.filter, el.hasAttribute('data-lens-on')] : null;
  });
}

function runFrames(n: number): void {
  for (let i = 0; i < n; i++) {
    const q = frames;
    frames = [];
    now += 16;
    for (const f of q) f.cb(now);
  }
}

type Step = { label: string; run: (c: { rerender: (p: DockProps) => void; unmount: () => void; props: DockProps }) => void; frames?: number };
interface Scenario { name: string; props: DockProps; steps: Step[] }
const S = (label: string, run: Step['run'], n = 0): Step => ({ label, run, frames: n });
const move = (x: number, y: number, n = 3, extra: Record<string, unknown> = {}): Step =>
  S(`move ${x},${y}`, () => { fireEvent.pointerMove(screen.getByTestId('dock'), { clientX: x, clientY: y, pointerType: 'mouse', ...extra }); }, n);
const leave = (n = 3): Step => S('leave', () => { fireEvent.pointerLeave(screen.getByTestId('dock')); }, n);
const scroll = (n = 3): Step => S('scroll', () => { fireEvent.scroll(screen.getByTestId('dock')); }, n);
const settle = (n: number): Step => S(`frames ${n}`, () => {}, n);
const props = (p: Partial<DockProps>): Step => S(`props ${JSON.stringify(p)}`, (c) => { c.props = { ...c.props, ...p }; c.rerender(c.props); }, 2);

const H: DockProps = { vertical: false, enabled: true };
const SCENARIOS: Scenario[] = [
  { name: 'smooth bottom rail: approach, sweep, leave', props: H, steps: [move(30, 26, 1), settle(5), move(90, 26), move(130, 20), scroll(), leave(), settle(30)] },
  { name: 'elastic bottom rail with blur and halo', props: { ...H, motion: 'elastic', blur: true, halo: true }, steps: [move(50, 26, 2), settle(10), move(140, 26, 4), leave(2), settle(80)] },
  { name: 'left rail, smooth then elastic', props: { vertical: true, enabled: true }, steps: [move(26, 70, 4), props({ motion: 'elastic' }), move(26, 70, 6), settle(60)] },
  { name: 'far-board boost on a zoomed list', props: { ...H, farBoost: true, zoom: 0.5 }, steps: [move(30, 13, 6), settle(20), props({ zoom: 1.5 }), move(90, 39, 6)] },
  { name: 'zoomed without the boost', props: { ...H, zoom: 0.5 }, steps: [move(45, 13, 6)] },
  { name: 'touch and the popup row are ignored', props: H, steps: [move(60, 26, 3, { pointerType: 'touch' }), S('over popup', () => { fireEvent.pointerMove(screen.getByTestId('row'), { clientX: 60, clientY: 26, pointerType: 'mouse' }); }, 3), move(60, 26, 3)] },
  { name: 'scroll without a pointer does nothing', props: H, steps: [scroll(), move(60, 26, 2), leave(0), scroll()] },
  { name: 'disabled: at rest at once, then nothing listens', props: H, steps: [move(60, 26, 4), props({ enabled: false }), move(60, 26, 3), leave(2), scroll(), props({ enabled: true }), move(60, 26, 3)] },
  { name: 'an option change rests everything', props: H, steps: [move(60, 26, 4), props({ blur: true }), move(100, 26, 3), props({ halo: true }), props({ vertical: false, farBoost: true })] },
  { name: 'unmounted mid-animation', props: { ...H, motion: 'elastic' }, steps: [move(60, 26, 2), S('unmount', c => c.unmount(), 3)] },
  { name: 'a dock with no buttons', props: { ...H, count: 0 }, steps: [move(60, 26, 3), leave(3)] },
];

function play(s: Scenario): unknown {
  frames = [];
  now = 1000;
  nextId = 1;
  journal.length = 0;
  const out: unknown[] = [];
  const view = render(<Dock {...s.props} />);
  const ctl = { rerender: (p: DockProps) => view.rerender(<Dock {...p} />), unmount: () => view.unmount(), props: s.props };
  const count = s.props.count ?? 4;
  out.push({ step: 'mount', poses: poses(count), journal: journal.splice(0) });
  for (const step of s.steps) {
    step.run(ctl);
    const perFrame: unknown[] = [];
    for (let i = 0; i < (step.frames ?? 0); i++) {
      runFrames(1);
      perFrame.push(poses(count));
    }
    out.push({ step: step.label, poses: poses(count), perFrame, pending: frames.length, journal: journal.splice(0) });
  }
  cleanup();
  out.push({ step: 'teardown', pending: frames.length, journal: journal.splice(0) });
  return out;
}

const GOLDEN = join(__dirname, 'useDockLens.useDockLens.golden.json');

describe('useDockLens, pinned (golden)', () => {
  beforeEach(() => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      const id = nextId++;
      frames.push({ id, cb });
      journal.push(['raf', id]);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id: number) => {
      journal.push(['cancel', id]);
      frames = frames.filter(f => f.id !== id);
    });
  });
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('every scripted gesture paints exactly what it painted before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
