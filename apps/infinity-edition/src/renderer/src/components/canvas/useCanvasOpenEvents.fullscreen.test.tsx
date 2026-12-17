// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A cartridge launched while ANOTHER window is fullscreen (field 2026-10-10:
 * the Hub in fullscreen, « Run on Canvas », « tout est bloqué »).
 *
 * While a window is maximized the plane is neutralized and the camera refuses
 * every trip, so the app used to land behind the Hub and nothing changed on
 * screen. The launch now gives the screen back first (the fullscreen window is
 * asked for `normal`), waits for the plane to be the real view, then places
 * the app and asks the camera to come to it.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState, CustomPluginDetail } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { setCanvasNeutralized, WIDGET_FOCUS_EVENT } from './canvasPan';
import { WIDGET_MODE_EVENT } from '../../lib/keybindings';

const PLUGIN = '@mnemosyne-plugins/mnemo-lingua';
const detail: CustomPluginDetail = {
  id: PLUGIN,
  manifest: {
    name: PLUGIN,
    displayName: 'MnemoLingua',
    entrypoints: { renderer: 'index.html' },
    widgets: [{ id: 'main', name: 'MnemoLingua' }],
  },
};

function mount() {
  let list: WidgetState[] = [];
  const setWidgets = ((u: unknown) => {
    list = typeof u === 'function' ? (u as (p: WidgetState[]) => WidgetState[])(list) : (u as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const hook = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  return { list: () => list, hook };
}

/** Records the mode requests and focus trips the launch emits. */
function listen() {
  const modes: unknown[] = [];
  const focus: unknown[] = [];
  const onMode = (e: Event) => modes.push((e as CustomEvent).detail);
  const onFocus = (e: Event) => focus.push((e as CustomEvent).detail);
  window.addEventListener(WIDGET_MODE_EVENT, onMode);
  window.addEventListener(WIDGET_FOCUS_EVENT, onFocus);
  return { modes, focus, off: () => { window.removeEventListener(WIDGET_MODE_EVENT, onMode); window.removeEventListener(WIDGET_FOCUS_EVENT, onFocus); } };
}

/** Runs queued animation frames one by one, like the browser would. */
function frames() {
  const queue: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { queue.push(cb); return queue.length; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { queue.length = 0; });
  return { step: () => { const cb = queue.shift(); cb?.(0); }, pending: () => queue.length };
}

afterEach(() => {
  setCanvasNeutralized(false);
  vi.restoreAllMocks();
});

describe('launching a cartridge over a fullscreen window', () => {
  it('asks the fullscreen window back to normal and waits before placing the app', () => {
    const f = frames();
    setCanvasNeutralized(true, 'mnemohub');
    const ev = listen();
    const { list } = mount();

    window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
    expect(ev.modes).toEqual([{ id: 'mnemohub', mode: 'normal' }]);
    // Nothing placed while the plane is still neutralized.
    expect(list()).toEqual([]);
    f.step();
    expect(list()).toEqual([]);

    // The canvas has left fullscreen: the next frame places and flies.
    setCanvasNeutralized(false);
    f.step();
    expect(list().map(w => w.id)).toEqual([`plugin-${PLUGIN}-main`]);
    expect(ev.focus).toEqual([{ id: `plugin-${PLUGIN}-main` }]);
    ev.off();
  });

  it('places the app anyway if the fullscreen window never leaves', () => {
    const f = frames();
    setCanvasNeutralized(true, 'mnemohub');
    const { list } = mount();
    window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
    for (let i = 0; i < 40 && f.pending(); i++) f.step();
    expect(list().map(w => w.id)).toEqual([`plugin-${PLUGIN}-main`]);
  });

  it('leaves a fullscreen window of the SAME cartridge alone', () => {
    setCanvasNeutralized(true, `plugin-${PLUGIN}-main`);
    const ev = listen();
    const { list } = mount();
    window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
    expect(ev.modes).toEqual([]);
    expect(list().map(w => w.id)).toEqual([`plugin-${PLUGIN}-main`]);
    ev.off();
  });

  it('launches at once when nothing is fullscreen', () => {
    const ev = listen();
    const { list } = mount();
    window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
    expect(ev.modes).toEqual([]);
    expect(list()).toHaveLength(1);
    ev.off();
  });

  it('cancels a waiting launch when the canvas unmounts', () => {
    const f = frames();
    setCanvasNeutralized(true, 'mnemohub');
    const { list, hook } = mount();
    window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
    hook.unmount();
    setCanvasNeutralized(false);
    f.step();
    expect(list()).toEqual([]);
  });
});
