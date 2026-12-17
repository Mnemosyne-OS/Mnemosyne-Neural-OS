// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * doc 159 §7: a cartridge the orb launches lands BESIDE her, and the camera is
 * asked to frame it there. A launch from anywhere else keeps its landing.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState, CustomPluginDetail } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import {
  WIDGET_FOCUS_EVENT, attachCanvasElement, besideOrbLanding, setCanvasPan, setCanvasZoom, setOrbZone,
} from './canvasPan';

const WIDGET_ID = 'plugin-mnemo-atlas-main';
const CANVAS = { x: 0, y: 0, w: 1920, h: 1080 };
const ORB = { x: 740, y: 424, w: 440, h: 560 };

const launch = (besideOrb: boolean): CustomPluginDetail => ({
  id: 'mnemo-atlas',
  ...(besideOrb ? { besideOrb: true } : {}),
  manifest: {
    name: 'mnemo-atlas',
    displayName: 'Atlas',
    entrypoints: { renderer: 'index.html' },
    widgets: [{ id: 'main', name: 'Atlas', defaultWidth: 600, defaultHeight: 400 }],
  },
});

function launchOnto(existing: WidgetState[], detail: CustomPluginDetail): { list: WidgetState[]; focus: Record<string, unknown> | null } {
  let list = existing;
  let focus: Record<string, unknown> | null = null;
  const onFocus = (e: Event) => { focus = (e as CustomEvent).detail as Record<string, unknown>; };
  window.addEventListener(WIDGET_FOCUS_EVENT, onFocus);
  const setWidgets = ((updater: unknown) => {
    list = typeof updater === 'function'
      ? (updater as (prev: WidgetState[]) => WidgetState[])(list)
      : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const hook = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
  window.removeEventListener(WIDGET_FOCUS_EVENT, onFocus);
  hook.unmount();
  return { list, focus };
}

/** A canvas element of a measured size, as SpatialCanvas attaches it. */
function mountCanvas(): void {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: CANVAS.w });
  Object.defineProperty(el, 'clientHeight', { value: CANVAS.h });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: CANVAS.w, bottom: CANVAS.h, width: CANVAS.w, height: CANVAS.h, x: 0, y: 0, toJSON: () => ({}) });
  attachCanvasElement(el);
  setCanvasPan(0, 0);
  setCanvasZoom(1);
}

afterEach(() => {
  setOrbZone(null);
  attachCanvasElement(null);
});

describe('a cartridge the orb launches (doc 159 §7)', () => {
  it('lands in the emptier half beside her, and the trip is asked beside her', () => {
    mountCanvas();
    setOrbZone(ORB);
    const { list, focus } = launchOnto([], launch(true));
    const want = besideOrbLanding(CANVAS, ORB, { x: 0, y: 0 }, 1, { w: 600, h: 400 }, [])!;
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(WIDGET_ID);
    expect({ x: list[0]?.x, y: list[0]?.y }).toEqual(want);
    expect(focus).toEqual({ id: WIDGET_ID, besideOrb: true });
  });

  it('a hidden window comes back beside her too', () => {
    mountCanvas();
    setOrbZone(ORB);
    const hidden: WidgetState = { id: WIDGET_ID, x: 200, y: 100, w: 600, h: 400, visible: false, zIndex: 3, isPlugin: true, pluginId: 'mnemo-atlas' };
    const { list } = launchOnto([hidden], launch(true));
    const want = besideOrbLanding(CANVAS, ORB, { x: 0, y: 0 }, 1, { w: 600, h: 400 }, [])!;
    expect({ x: list[0]?.x, y: list[0]?.y }).toEqual(want);
  });

  it('a launch that is not hers keeps the usual landing and the usual trip', () => {
    mountCanvas();
    setOrbZone(ORB);
    const { list, focus } = launchOnto([], launch(false));
    expect({ x: list[0]?.x, y: list[0]?.y }).toEqual({ x: 200, y: 100 });
    expect(focus).toEqual({ id: WIDGET_ID });
  });

  it('her hint with no orb on the board: the usual landing', () => {
    mountCanvas();
    const { list } = launchOnto([], launch(true));
    expect({ x: list[0]?.x, y: list[0]?.y }).toEqual({ x: 200, y: 100 });
  });
});
