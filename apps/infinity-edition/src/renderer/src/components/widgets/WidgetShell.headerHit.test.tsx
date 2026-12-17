// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.headerHit.test.tsx — the title bar answers a little past its edge.
 *
 * A header is 36 world px. At 40% zoom that is 14 on screen, at 22% it is 8, and
 * a double-click aimed at it becomes a coin toss. The miss is not neutral
 * either: it lands on the empty plane, where a double-click is the canvas
 * travel gesture, so a near miss flies the board somewhere instead of opening
 * the window.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup, fireEvent, screen } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { setCanvasZoom, WIDGET_CHROME_PRESS_EVENT } from '../canvas/canvasPan';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(over: { canMaximize?: boolean } = {}) {
  await act(async () => {
    render(
      <WidgetShell
        id="dev-diagnostics"
        title="System Diagnostics"
        icon="◇"
        initialX={0}
        initialY={0}
        zIndex={1}
        canvasRef={stubCanvas()}
        others={[]}
        onFocus={() => {}}
        onClose={() => {}}
        onDragEnd={() => {}}
        onResizeEnd={() => {}}
        onGuide={() => {}}
        {...over}
      >
        <div>body</div>
      </WidgetShell>,
    );
  });
}

/** The zoom notification is coalesced to one dispatch per frame. */
async function zoomTo(z: number) {
  await act(async () => {
    setCanvasZoom(z);
    await new Promise((resolve) => { requestAnimationFrame(() => resolve(null)); });
  });
}

const halo = () => document.querySelector('[data-widget-header-hit]') as HTMLElement | null;
/** The halo's reach, in world px, read off the side it hangs over. */
const reach = () => Math.abs(parseFloat(halo()?.style.top ?? '0'));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; setCanvasZoom(1); });

describe('the title bar hit area', () => {
  it('exists around an ordinary window', async () => {
    await mount();
    expect(halo()).toBeTruthy();
    expect(reach()).toBeGreaterThan(0);
  });

  it('rolls the window up and back on a double-click', async () => {
    // The gesture the title bar already had, now reachable from beside it.
    await mount();
    await act(async () => { fireEvent.doubleClick(halo() as HTMLElement); });
    expect(screen.queryByText('body')).toBeNull();
    await act(async () => { fireEvent.doubleClick(halo() as HTMLElement); });
    expect(screen.getByText('body')).toBeTruthy();
  });

  it('grows as the board pulls away, so its SCREEN size holds', async () => {
    // The whole point: the target is measured in what the eye sees, not in world
    // units that shrink with the zoom.
    await mount();
    const near = reach();
    await zoomTo(0.25);
    expect(reach()).toBeGreaterThan(near);
    // Four times further away, four times wider in world units — the same band
    // on screen.
    expect(reach()).toBeCloseTo(near * 4, 0);
  });

  it('stops growing before it becomes a moat around every window', async () => {
    // Unbounded, 5% zoom would ask for 200 world px of plane per window, and
    // dragging the board between two of them would stop working.
    await mount();
    await zoomTo(0.02);
    expect(reach()).toBeLessThanOrEqual(64);
  });

  it('is gone when the window is fullscreen', async () => {
    // There is no plane to miss into: the window IS the canvas.
    await mount();
    await act(async () => { fireEvent.click(screen.getByTitle('Fullscreen')); });
    expect(halo()).toBeNull();
  });

  it('never takes a press away from the window itself', async () => {
    // It is painted UNDER the panel, so it only ever catches what would have
    // missed. A halo on top would swallow the first click of every widget.
    await mount();
    const panel = document.querySelector('.mnemo-widget-panel') as HTMLElement;
    const order = panel.compareDocumentPosition(halo() as HTMLElement);
    expect(order & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
});

describe('a press on the chrome names the window (field 2026-10-10)', () => {
  /** Ids announced while `fn` runs. */
  function pressedIds(fn: () => void): string[] {
    const ids: string[] = [];
    const on = (e: Event) => ids.push((e as CustomEvent<{ id: string }>).detail.id);
    window.addEventListener(WIDGET_CHROME_PRESS_EVENT, on);
    try { fn(); } finally { window.removeEventListener(WIDGET_CHROME_PRESS_EVENT, on); }
    return ids;
  }

  it('the title bar and its reach announce this window', async () => {
    await mount();
    const bar = screen.getByText('System Diagnostics');
    expect(pressedIds(() => fireEvent.pointerDown(bar))).toEqual(['dev-diagnostics']);
    expect(pressedIds(() => fireEvent.pointerDown(halo()!))).toEqual(['dev-diagnostics']);
  });

  it('a press in the body is not a press on the chrome', async () => {
    await mount();
    expect(pressedIds(() => fireEvent.pointerDown(screen.getByText('body')))).toEqual([]);
  });
});
