// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFarView.test.ts — the distance layout, per window.
 *
 * The field call (2026-08-29, Tony): zooming in on ONE window woke every other
 * window on the plane at the same threshold. What this hook owes is that only
 * the window being looked at comes back, that the others keep the state they
 * were in however far you zoom, and that a window with no place on the board
 * still follows the zoom.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFarView } from './useFarView';
import {
  attachCanvasElement, setCanvasPan, setCanvasZoom, setCanvasNeutralized, setWidgetWorldRects,
  notifyWidgetChromePress,
} from '../components/canvas/canvasPan';

/** The event is coalesced to one dispatch per painted frame. */
function frame() {
  return act(async () => {
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
  });
}

function mountCanvas(w = 1000, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: h, configurable: true });
  document.body.appendChild(el);
  attachCanvasElement(el);
}

beforeEach(() => {
  setCanvasNeutralized(false);
  setCanvasPan(0, 0);
  setCanvasZoom(1);
  setWidgetWorldRects([]);
  mountCanvas();
});

afterEach(() => {
  attachCanvasElement(null);
  document.body.innerHTML = '';
  setCanvasNeutralized(false);
  setCanvasPan(0, 0);
  setCanvasZoom(1);
});

/** Middle of the screen at 1:1. */
const CENTRAL = { x: 400, y: 300, w: 200, h: 200 };
/** Off to the right, clear of the centre band. */
const ASIDE = { x: 820, y: 40, w: 150, h: 120 };

describe('useFarView — coming back from the distance', () => {
  it('wakes the window the zoom is aimed at', async () => {
    setWidgetWorldRects([{ id: 'studio', ...CENTRAL }]);
    setCanvasZoom(0.3);
    const { result } = renderHook(() => useFarView('studio'));
    await frame();
    expect(result.current).toBe(true);

    setCanvasZoom(1);
    await frame();
    expect(result.current).toBe(false);
  });

  it('leaves the windows around it alone — the whole point', async () => {
    setWidgetWorldRects([{ id: 'wallet', ...ASIDE }]);
    setCanvasZoom(0.3);
    const { result } = renderHook(() => useFarView('wallet'));
    await frame();
    expect(result.current).toBe(true);

    // The user dives in on something else. This window is not it.
    setCanvasZoom(1);
    await frame();
    expect(result.current).toBe(true);

    // « on garde l'état Z même à fort zoom »
    setCanvasZoom(2.5);
    await frame();
    expect(result.current).toBe(true);
  });

  it('wakes a window PANNED into the middle, with no zoom change at all', async () => {
    // The camera trip that only pans fires no zoom event: this is why the hook
    // listens to the view, not to the scale.
    setWidgetWorldRects([{ id: 'wallet', x: 2000, y: 300, w: 200, h: 200 }]);
    setCanvasZoom(0.3);
    const { result } = renderHook(() => useFarView('wallet'));
    await frame();
    setCanvasZoom(1);
    await frame();
    expect(result.current).toBe(true);

    setCanvasPan(-1600, 0);
    await frame();
    expect(result.current).toBe(false);
  });

  it('does not send a woken window back when it drifts aside', async () => {
    setWidgetWorldRects([{ id: 'notes', ...CENTRAL }]);
    const { result } = renderHook(() => useFarView('notes'));
    await frame();
    expect(result.current).toBe(false);

    // Panned far off to the side, still at a working zoom: it stays as it is.
    setCanvasPan(-3000, 0);
    await frame();
    expect(result.current).toBe(false);
  });
});

describe('useFarView — going away', () => {
  it('takes the whole board, wherever each window sits', async () => {
    setWidgetWorldRects([{ id: 'wallet', ...ASIDE }, { id: 'studio', ...CENTRAL }]);
    const aside = renderHook(() => useFarView('wallet'));
    const central = renderHook(() => useFarView('studio'));
    await frame();
    expect(aside.result.current).toBe(false);
    expect(central.result.current).toBe(false);

    setCanvasZoom(0.3);
    await frame();
    expect(aside.result.current).toBe(true);
    expect(central.result.current).toBe(true);
  });
});

describe('useFarView — windows with no place on the board', () => {
  it('follows the zoom alone when it has no id (a panel outside the canvas)', async () => {
    const { result } = renderHook(() => useFarView());
    await frame();
    expect(result.current).toBe(false);
    setCanvasZoom(0.3);
    await frame();
    expect(result.current).toBe(true);
  });

  it('never traps a window whose place nobody registered', async () => {
    setCanvasZoom(0.3);
    const { result } = renderHook(() => useFarView('ghost'));
    await frame();
    expect(result.current).toBe(true);
    // Unknown is not a refusal.
    setCanvasZoom(1);
    await frame();
    expect(result.current).toBe(false);
  });
});

describe('useFarView — while a window is fullscreen', () => {
  it('shows the fullscreen window its detailed layout and leaves the rest untouched', async () => {
    setWidgetWorldRects([{ id: 'gallery', ...ASIDE }, { id: 'wallet', ...ASIDE }]);
    setCanvasZoom(0.3);
    const gallery = renderHook(() => useFarView('gallery'));
    const wallet = renderHook(() => useFarView('wallet'));
    await frame();
    expect(gallery.result.current).toBe(true);
    expect(wallet.result.current).toBe(true);

    // Fullscreen neutralizes the plane: the zoom reads 1 whatever it was.
    setCanvasNeutralized(true, 'gallery');
    setCanvasZoom(1);
    await frame();
    expect(gallery.result.current).toBe(false);
    // Behind it, and left exactly as it was.
    expect(wallet.result.current).toBe(true);
  });
});

describe('useFarView — the window the human grabs (field 2026-10-10)', () => {
  // Launching an app from the Hub's launcher flies the camera to the app: the
  // Hub ends up aside and kept its launcher however far Tony zoomed back in.

  /** Far, then back to a working zoom with the window still off to the side. */
  async function strandedAside(id: string) {
    setWidgetWorldRects([{ id, ...ASIDE }]);
    setCanvasZoom(0.3);
    const hook = renderHook(() => useFarView(id));
    await frame();
    setCanvasZoom(1);
    await frame();
    expect(hook.result.current).toBe(true);
    return hook;
  }

  it('wakes a window aside when its title bar is pressed', async () => {
    const { result } = await strandedAside('mnemohub');
    act(() => { notifyWidgetChromePress('mnemohub'); });
    expect(result.current).toBe(false);
  });

  it('a press on ANOTHER window leaves this one as it is', async () => {
    const { result } = await strandedAside('mnemohub');
    act(() => { notifyWidgetChromePress('wallet'); });
    expect(result.current).toBe(true);
  });

  it('far away, grabbing a window to move it keeps its distance layout', async () => {
    setWidgetWorldRects([{ id: 'mnemohub', ...CENTRAL }]);
    setCanvasZoom(0.3);
    const { result } = renderHook(() => useFarView('mnemohub'));
    await frame();
    act(() => { notifyWidgetChromePress('mnemohub'); });
    expect(result.current).toBe(true);
  });

  it('wakes a window DRAGGED into the middle, with no camera move at all', async () => {
    const { result } = await strandedAside('mnemohub');
    setWidgetWorldRects([{ id: 'mnemohub', ...CENTRAL }]);
    await frame();
    expect(result.current).toBe(false);
  });

  it('hears a fullscreen window going away, without waiting for a wheel', async () => {
    setWidgetWorldRects([{ id: 'mnemohub', ...CENTRAL }, { id: 'gallery', ...ASIDE }]);
    setCanvasNeutralized(true, 'gallery');
    setCanvasZoom(0.3);
    const { result } = renderHook(() => useFarView('mnemohub'));
    await frame();
    // Behind a fullscreen window the plane reads 1:1, so nothing is far.
    expect(result.current).toBe(false);
    // Back on the plane, at the real 30 %: far, at once.
    setCanvasNeutralized(false);
    await frame();
    expect(result.current).toBe(true);
  });
});
