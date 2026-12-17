// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.activity.test.tsx — the state a window wears on its frame.
 *
 * The point of the ring is to be readable where the body is not: collapsed, or
 * far away on the canvas. So the two things worth pinning down are that an idle
 * window wears NOTHING (a frame that is always lit says nothing), and that the
 * ring is drawn in world pixels scaled by the zoom — a fixed 2px ring would
 * vanish at exactly the distance it exists for.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { setCanvasZoom } from '../canvas/canvasPan';
import type { WidgetActivity } from '../../lib/widgetActivity';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(activity?: WidgetActivity) {
  await act(async () => {
    render(
      <WidgetShell
        id="dev-diagnostics"
        title="System Diagnostics"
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
        activity={activity}
      >
        <div>body</div>
      </WidgetShell>,
    );
  });
}

const ring = () => document.querySelector('.mnemo-widget-activity') as HTMLElement | null;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; setCanvasZoom(1); });

describe('widget activity ring', () => {
  it('wears nothing when the widget reports no state at all', async () => {
    await mount();
    expect(ring()).toBeNull();
  });

  it('wears nothing at idle', async () => {
    await mount('idle');
    expect(ring()).toBeNull();
  });

  it('breathes only while working', async () => {
    await mount('working');
    expect(ring()?.className).toContain('is-working');
    cleanup();
    await mount('load');
    // Load and error hold steady: a permanent flasher stops being read.
    expect(ring()?.className).not.toContain('is-working');
    expect(ring()?.dataset.activity).toBe('load');
  });

  it('names the state on the element, so error is never just "a colour"', async () => {
    await mount('error');
    expect(ring()?.dataset.activity).toBe('error');
    expect(ring()?.style.boxShadow).toContain('var(--accent-error-text)');
  });

  it('thickens the ring as the canvas zooms out', async () => {
    await mount('load');
    const close = ring()?.style.boxShadow ?? '';
    expect(close).toContain('2.5px');
    // The zoom notification is coalesced to one dispatch per frame, so the
    // listener only hears about it after a frame has passed.
    await act(async () => {
      setCanvasZoom(0.25);
      await new Promise((resolve) => { requestAnimationFrame(() => resolve(null)); });
    });
    expect(ring()?.style.boxShadow).toContain('10px');
  });
});
