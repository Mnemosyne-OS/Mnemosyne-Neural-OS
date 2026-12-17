// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A launched cartridge opens WHOLE in the view (field 2026-12-08).
 *
 * MascotStudio asks for 1180×820. On a laptop screen, with the dock on top, the
 * canvas under it is about 1389×812: the window opened at y=100 ran 100px off
 * the bottom, "too big for my screen". The launch now cuts the size to what
 * the view shows and nudges the window inside it, the remembered size
 * included, since that is the one the shell opens at.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState, CustomPluginDetail } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { attachCanvasElement, fitRectInView, setCanvasPan, setCanvasZoom } from './canvasPan';
import { loadWidgetGeometry, saveWidgetGeometry } from '../widgets/widgetGeometryStore';

const VIEW = { w: 1389, h: 812 };
const WID = 'plugin-@x/mascot-studio-main';

const detail: CustomPluginDetail = {
  id: '@x/mascot-studio',
  manifest: {
    name: '@x/mascot-studio',
    displayName: 'MascotStudio',
    entrypoints: { renderer: 'index.html' },
    widgets: [{ id: 'main', name: 'MascotStudio', defaultWidth: 1180, defaultHeight: 820 }],
  },
};

function mountCanvas(pan = { x: 0, y: 0 }, zoom = 1): void {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: VIEW.w });
  Object.defineProperty(el, 'clientHeight', { value: VIEW.h });
  attachCanvasElement(el);
  setCanvasPan(pan.x, pan.y);
  setCanvasZoom(zoom);
}

function launchOnto(existing: WidgetState[]): WidgetState[] {
  let list = existing;
  const setWidgets = ((u: unknown) => {
    list = typeof u === 'function' ? (u as (p: WidgetState[]) => WidgetState[])(list) : (u as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const hook = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
  hook.unmount();
  return list;
}

/** The window's box on SCREEN, for a given pan and zoom. */
function onScreen(w: WidgetState, pan = { x: 0, y: 0 }, zoom = 1) {
  return { top: w.y * zoom + pan.y, left: w.x * zoom + pan.x, bottom: (w.y + w.h) * zoom + pan.y, right: (w.x + w.w) * zoom + pan.x };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  attachCanvasElement(null);
  setCanvasPan(0, 0);
  setCanvasZoom(1);
});

describe('launching a cartridge bigger than the view', () => {
  it('opens it whole under a top dock: 1180×820 on a 1389×812 canvas', () => {
    mountCanvas();
    const win = launchOnto([]).find(w => w.id === WID) as WidgetState;
    const box = onScreen(win);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(VIEW.h);
    expect(box.right).toBeLessThanOrEqual(VIEW.w);
  });

  it('cuts the REMEMBERED size too, since the shell opens at that one', () => {
    mountCanvas();
    saveWidgetGeometry(WID, { w: 1180, h: 820, mini: false });
    launchOnto([]);
    expect((loadWidgetGeometry(WID) as { h: number }).h).toBeLessThanOrEqual(VIEW.h);
  });

  it('fits a hidden window brought back, on a zoomed and panned plane', () => {
    const pan = { x: -300, y: 150 };
    const zoom = 1.5;
    mountCanvas(pan, zoom);
    const hidden: WidgetState = {
      id: WID, x: 400, y: 0, w: 1180, h: 820, visible: false, zIndex: 1,
      isPlugin: true, pluginId: detail.id, pluginName: 'MascotStudio', widgetName: 'MascotStudio',
      entrypointUrl: 'x',
    };
    const win = launchOnto([hidden]).find(w => w.id === WID) as WidgetState;
    const box = onScreen(win, pan, zoom);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(VIEW.h + 1);
    expect(box.right).toBeLessThanOrEqual(VIEW.w + 1);
  });

  it('leaves an open window where the person put it', () => {
    mountCanvas();
    const open: WidgetState = {
      id: WID, x: 50, y: -40, w: 1180, h: 820, visible: true, zIndex: 1,
      isPlugin: true, pluginId: detail.id, pluginName: 'MascotStudio', widgetName: 'MascotStudio',
      entrypointUrl: 'x',
    };
    const win = launchOnto([open]).find(w => w.id === WID) as WidgetState;
    expect({ x: win.x, y: win.y, w: win.w, h: win.h }).toEqual({ x: 50, y: -40, w: 1180, h: 820 });
  });
});

describe('fitRectInView', () => {
  it('returns a rect that already fits as the same object', () => {
    const r = { x: 100, y: 100, w: 600, h: 400 };
    expect(fitRectInView(r, VIEW, { x: 0, y: 0 }, 1)).toBe(r);
  });

  it('changes nothing on an unmeasured view', () => {
    const r = { x: 0, y: 0, w: 5000, h: 5000 };
    expect(fitRectInView(r, { w: 0, h: 0 }, { x: 0, y: 0 }, 1)).toBe(r);
  });
});
