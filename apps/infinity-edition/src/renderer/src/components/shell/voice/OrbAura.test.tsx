// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbAura — the canvas around the painters. What is pinned:
 *  - 'none' mounts nothing and starts no loop;
 *  - the light is centred on the orb found by `data-orb-anchor`, with the
 *    board's zoom undone (the canvas is measured at layout size, the anchor on
 *    screen);
 *  - it reads her voice only while she speaks;
 *  - it holds still while the board is dragged, and the loop dies with it;
 *  - a still thumbnail paints without ever starting a loop;
 *  - `maxFps` really skips frames (the orb at rest runs at 30).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import type { AuraScene } from './aura/auraKit';

const painted: AuraScene[] = [];
const factory = vi.fn((_opts?: unknown) => ({ paint: (_ctx: unknown, s: AuraScene) => { painted.push({ ...s }); } }));
vi.mock('./aura/auraSkins', () => ({ createAuraPainter: (id: string, opts?: unknown) => (id === 'none' ? null : factory(opts)) }));

const tts = { level: 0 };
vi.mock('../../widgets/chat/ttsAudio', () => ({
  getTtsLevel: () => tts.level,
  getTtsSpectrum: () => false,
}));

import OrbAura from './OrbAura';

let frames: Array<FrameRequestCallback> = [];
/** Only the spies this file made: `vi.restoreAllMocks()` would also strip the shared setup's mocks. */
let spies: Array<{ mockRestore: () => void }> = [];
let now = 0;
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

/** Runs `n` animation frames, 1/60 s apart. */
function step(n: number) {
  for (let i = 0; i < n; i++) {
    const due = frames; frames = [];
    now += 1000 / 60;
    for (const cb of due) cb(now);
  }
}

beforeEach(() => {
  painted.length = 0;
  factory.mockClear();
  frames = [];
  now = performance.now();
  tts.level = 0;
  spies = [
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.push(cb); return frames.length; }),
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frames = []; }),
  // The canvas is 400×300 at layout size, but the board is zoomed to 50%:
  // on screen it is 200×150. The orb sits at (50,25) on screen, 50 px wide.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400),
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300),
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-orb-anchor') ? rect(50, 25, 50, 50) : rect(0, 0, 200, 150);
    }),
  ];
});

afterEach(() => {
  for (const s of spies) s.mockRestore();
  document.body.classList.remove('mnemo-widget-interacting');
});

function Host(props: { skin?: 'neural' | 'none'; phase?: 'idle' | 'speaking'; still?: boolean; maxFps?: number }) {
  return (
    <div style={{ position: 'relative' }}>
      <OrbAura skin={props.skin ?? 'neural'} phase={props.phase ?? 'idle'} color="#a78bff" still={props.still} maxFps={props.maxFps} />
      <button data-orb-anchor>orb</button>
    </div>
  );
}

describe('OrbAura', () => {
  it('mounts nothing and starts no loop when the aura is off', () => {
    const { container } = render(<Host skin="none" />);
    expect(container.querySelector('canvas')).toBeNull();
    expect(factory).not.toHaveBeenCalled();
    expect(window.requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('centres the light on the orb, with the board zoom undone', () => {
    render(<Host />);
    step(3);
    const s = painted.at(-1);
    expect(s).toBeDefined();
    // Anchor centre on screen (75, 50) × 2 (layout / screen) = (150, 100).
    expect(s?.cx).toBeCloseTo(150, 5);
    expect(s?.cy).toBeCloseTo(100, 5);
    // 50 px on screen = 100 px of layout; the sphere is 43 % of it.
    expect(s?.r).toBeCloseTo(43, 5);
    expect(s?.w).toBe(400);
    expect(s?.h).toBe(300);
  });

  // [DOC-31 §14.14] Field 2026-10-16: the light drawn beside the called orb.
  // `around`: a square centred on the parent's middle, drawn at its own middle
  // whatever the rects say, and the neural look turns a sphere.
  it('with `around`, sits centred on the parent and draws a sphere at its middle', () => {
    const { container } = render(
      <div style={{ position: 'relative' }}>
        <OrbAura skin="neural" phase="idle" color="#a78bff" around={50} />
        <button data-orb-anchor>orb</button>
      </div>,
    );
    step(3);
    const s = painted.at(-1);
    // The anchor is measured at (50,25) on a 200×150 screen canvas: ignored.
    expect(s?.cx).toBeCloseTo(200, 5);
    expect(s?.cy).toBeCloseTo(150, 5);
    expect(s?.r).toBeCloseTo(50 * 0.43, 5);
    expect(factory).toHaveBeenLastCalledWith({ figure: expect.objectContaining({ topology: 'spherical' }) });
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect([canvas.style.left, canvas.style.top]).toEqual(['50%', '50%']);
    expect([canvas.style.width, canvas.style.marginLeft, canvas.style.marginTop]).toEqual(['250px', '-125px', '-125px']);
  });

  // [DOC-31 §14.14] Field 2026-10-16: the Neural Map's Rössler drew one line beside the orb.
  it('turns the sphere on every orb, never the Neural Map figure', () => {
    localStorage.setItem('mnemo:graph_topology', 'rossler');
    render(<Host />);
    expect(factory).toHaveBeenLastCalledWith({ figure: expect.objectContaining({ topology: 'spherical' }) });
    localStorage.removeItem('mnemo:graph_topology');
  });

  it('reads her voice while she speaks, and only then', () => {
    tts.level = 0.5;
    const { rerender } = render(<Host phase="idle" />);
    step(20);
    expect(painted.at(-1)?.level).toBe(0);
    rerender(<Host phase="speaking" />);
    step(20);
    expect(painted.at(-1)?.level ?? 0).toBeGreaterThan(0.5);
    expect(painted.at(-1)?.phase).toBe('speaking');
  });

  it('holds still while the board is being dragged', () => {
    render(<Host />);
    step(2);
    const before = painted.length;
    document.body.classList.add('mnemo-widget-interacting');
    step(10);
    expect(painted.length).toBe(before);
    document.body.classList.remove('mnemo-widget-interacting');
    step(1);
    expect(painted.length).toBe(before + 1);
  });

  it('stops its loop when it unmounts', () => {
    const { unmount } = render(<Host />);
    step(2);
    expect(frames.length).toBe(1);
    unmount();
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
    expect(frames.length).toBe(0);
  });

  it('paints a still thumbnail without ever starting a loop', () => {
    render(<Host still />);
    expect(painted.length).toBeGreaterThan(10);
    expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    // A thumbnail shows the effect in motion: the simulated voice is speaking.
    expect(painted.some(s => s.level > 0.2)).toBe(true);
  });

  it('paints half the frames when capped at 30 on a 60 Hz screen', () => {
    render(<Host maxFps={30} />);
    step(60);
    expect(painted.length).toBeGreaterThanOrEqual(28);
    expect(painted.length).toBeLessThanOrEqual(31);
    // Each painted frame advances by the time that really passed, not by one tick.
    expect(painted.at(-1)?.dt ?? 0).toBeCloseTo(2 / 60, 5);
  });

  it('paints every frame when nothing caps it', () => {
    render(<Host />);
    step(60);
    expect(painted.length).toBe(60);
  });
});
