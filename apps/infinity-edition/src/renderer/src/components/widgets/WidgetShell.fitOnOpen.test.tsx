// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.fitOnOpen.test.tsx — who wins, the fit or the memory.
 *
 * `fitOnOpen` exists so a panel like Settings opens with nothing cut off the
 * first time it is ever seen. It used to OUTRANK the remembered geometry, so
 * every single open re-imposed a full-height panel — the user resized it, said
 * how big they wanted it, and the app answered "no" on the next open. A
 * remembered size now wins; the fit is what happens with nothing to remember.
 *
 * The size is read through what the shell REPORTS to the canvas on mount
 * (onResizeEnd), not off the DOM: the panel's width/height are motion values,
 * which framer applies imperatively after the first paint — absent from the
 * inline style in jsdom, and a test that read '' would prove nothing.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { setCanvasZoom } from '../canvas/canvasPan';

const GEOMETRY_KEY = 'mnemo:widget-geometry';

/** A canvas element with real measurements — jsdom reports 0 otherwise. */
function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(canvasRef: { current: HTMLDivElement | null }) {
  const onResizeEnd = vi.fn();
  const onDragEnd = vi.fn();
  await act(async () => {
    render(
      <WidgetShell
        id="settings"
        title="Settings"
        initialX={0}
        initialY={0}
        initW={1120}
        initH={860}
        minW={460}
        minH={360}
        zIndex={1}
        canvasRef={canvasRef}
        others={[]}
        onFocus={() => {}}
        onClose={() => {}}
        onDragEnd={onDragEnd}
        onResizeEnd={onResizeEnd}
        onGuide={() => {}}
        fitOnOpen
      >
        <div>body</div>
      </WidgetShell>,
    );
  });
  return { onResizeEnd, onDragEnd };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; setCanvasZoom(1); });

describe('fitOnOpen', () => {
  it('fits the canvas on a first open, when there is nothing to remember', async () => {
    const { onResizeEnd, onDragEnd } = await mount(stubCanvas(1280, 800));
    // Height clamped to the canvas (800 − 2×20 margin), width to its own target.
    expect(onResizeEnd).toHaveBeenCalledWith(1120, 760);
    // A fitted panel also tells the canvas where it put itself, or the layout
    // would persist the position it was opened from.
    expect(onDragEnd).toHaveBeenCalled();
  });

  it('yields to the size the user left it at — and does not move it', async () => {
    localStorage.setItem(GEOMETRY_KEY, JSON.stringify({ settings: { w: 520, h: 430 } }));
    const { onResizeEnd, onDragEnd } = await mount(stubCanvas(1280, 800));
    expect(onResizeEnd).toHaveBeenCalledWith(520, 430);
    expect(onDragEnd).not.toHaveBeenCalled();
  });

  it('still floors a remembered size at the widget minimum', async () => {
    // An old record from a time when this panel could be smaller must not
    // reopen it unusably small.
    localStorage.setItem(GEOMETRY_KEY, JSON.stringify({ settings: { w: 120, h: 90 } }));
    const { onResizeEnd } = await mount(stubCanvas(1280, 800));
    expect(onResizeEnd).toHaveBeenCalledWith(460, 360);
  });

  it('falls back to its own size when the canvas is not measured yet', async () => {
    const { onResizeEnd } = await mount(stubCanvas(0, 0));
    expect(onResizeEnd).toHaveBeenCalledWith(1120, 860);
  });
});

/**
 * The visible-height cap — now OPT-IN (Settings > Appearance). A widget taller
 * than what the viewport shows runs off the bottom of the screen: its own
 * content fits it, so nothing scrolls, and the last rows are unreachable. With
 * the switch on the panel renders capped — its scroll area takes over — and the
 * STORED size is untouched, so zooming out gives it back whole.
 *
 * It is OFF by default because the ceiling follows the zoom: measured that way,
 * a window visibly shrinks as you zoom in, which reads as the board resizing
 * your windows behind your back.
 */
describe('viewport cap', () => {
  const panel = () => document.querySelector('.mnemo-widget-panel') as HTMLElement;

  it('leaves the panel uncapped by default — the zoom never resizes a window', async () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'on');
    setCanvasZoom(2);
    await mount(stubCanvas(1280, 800));
    expect(panel().style.maxHeight).toBe('');
    expect(panel().style.maxWidth).toBe('');
  });

  it('caps the panel to the canvas it lives on once the switch is on', async () => {
    localStorage.setItem('mnemo_widget_viewport_cap', 'on');
    await mount(stubCanvas(1280, 800));
    expect(panel().style.maxHeight).toBe('800px');
    expect(panel().style.maxWidth).toBe('1280px');
  });

  it('measures the ceiling in WORLD units on the unlocked plane', async () => {
    // Endless canvas at 50%: the viewport shows twice as many world pixels, so
    // the widget may be twice as tall before anything falls off the screen.
    localStorage.setItem('mnemo_widget_viewport_cap', 'on');
    localStorage.setItem('mnemo_canvas_unlocked', 'on');
    setCanvasZoom(0.5);
    await mount(stubCanvas(1280, 800));
    expect(panel().style.maxHeight).toBe('1600px');
    expect(panel().style.maxWidth).toBe('2560px');
  });
});
