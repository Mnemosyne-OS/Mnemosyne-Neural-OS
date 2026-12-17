// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.farGlyph.test.tsx — which window is that, from across the board.
 *
 * The header cannot answer it: 36 world pixels is 8 on screen at 22%. So the
 * glyph is washed over the body past the threshold, and must be gone the
 * moment you are close enough to read the title bar again.
 *
 * All of which happens only for someone who ASKED for it. The wash became an
 * Appearance setting that ships OFF (2026-08-28), so these cases turn it on
 * first, and the default gets a case of its own below — a default that drifts
 * back to ON would repaint every board at once, on the one run nobody diffs.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { setCanvasZoom } from '../canvas/canvasPan';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(over: { icon?: string; hasFarView?: boolean } = {}) {
  await act(async () => {
    render(
      <WidgetShell
        id="dev-diagnostics"
        title="System Diagnostics"
        icon={over.icon ?? '◇'}
        hasFarView={over.hasFarView ?? false}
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

const glyph = () => document.querySelector('.mnemo-widget-glyph');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  localStorage.setItem('mnemo_widget_far_glyph', 'on');
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; setCanvasZoom(1); });

describe('the far glyph', () => {
  it('stays out of the way while the title bar is readable', async () => {
    await mount();
    expect(glyph()).toBeNull();
  });

  it('appears past the distance threshold, carrying the widget\'s own icon', async () => {
    await mount();
    await zoomTo(0.25);
    expect(glyph()?.textContent).toBe('◇');
  });

  it('never intercepts a click on what it is washed over', async () => {
    await mount();
    await zoomTo(0.25);
    // The class carries pointer-events: none; the element must also be hidden
    // from assistive tech, since it repeats an identity the title already gives.
    expect(glyph()?.getAttribute('aria-hidden')).toBe('true');
  });

  it('goes away again as soon as you come back', async () => {
    await mount();
    await zoomTo(0.25);
    expect(glyph()).not.toBeNull();
    await zoomTo(1);
    expect(glyph()).toBeNull();
  });

  it('is not there at all for someone who never asked for it', async () => {
    // The shipped default. Nothing stored = nothing painted, at any distance.
    localStorage.removeItem('mnemo_widget_far_glyph');
    await mount();
    await zoomTo(0.25);
    expect(glyph()).toBeNull();
  });

  it('goes away when the setting is turned off, with no reload', async () => {
    // The Appearance toggle writes the key and fires the event; an open board
    // has to follow, or the switch reads as broken until the next restart.
    await mount();
    await zoomTo(0.25);
    expect(glyph()).not.toBeNull();
    await act(async () => {
      localStorage.setItem('mnemo_widget_far_glyph', 'off');
      window.dispatchEvent(new Event('mnemo:widget-far-glyph-changed'));
    });
    expect(glyph()).toBeNull();
  });

  it('keeps to itself when the widget draws its own distance view', async () => {
    // The diagnostics panel and the Hub launcher ARE the far view; a glyph over
    // them covers the readout they built for exactly this distance.
    await mount({ hasFarView: true });
    await zoomTo(0.25);
    expect(glyph()).toBeNull();
  });

  it('says nothing when its glyph is the one every window wears', async () => {
    // Every cartridge window falls back to the shell's default diamond. Painted
    // big on nine windows at once it identifies none of them.
    await mount({ icon: '◈' });
    await zoomTo(0.25);
    expect(glyph()).toBeNull();
  });
});
