// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A cartridge's own board through the launch event: a plain launch leaves the
 * secondary windows closed, a board request opens exactly the windows it
 * names at their rects, and a window the person already placed keeps its place.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState, CustomPluginDetail } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';

const PID = '@mnemosyne-plugins/mnemo-clio';
const manifest: CustomPluginDetail['manifest'] = {
  name: PID,
  displayName: 'MnemoClio',
  entrypoints: { renderer: 'http://localhost:5231/index.html' },
  widgets: [
    { id: 'main', name: 'MnemoClio' },
    { id: 'map', name: 'Map', openOnLaunch: false },
    { id: 'timeline', name: 'Timeline', openOnLaunch: false },
  ],
};

function launchOnto(existing: WidgetState[], detail: CustomPluginDetail): WidgetState[] {
  let list = existing;
  const setWidgets = ((updater: unknown) => {
    list = typeof updater === 'function' ? (updater as (prev: WidgetState[]) => WidgetState[])(list) : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const { unmount } = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
  unmount();
  return list;
}

describe('cartridge board windows', () => {
  it('a plain launch opens only the primary window', () => {
    const after = launchOnto([], { id: PID, manifest });
    expect(after.map(w => w.id)).toEqual([`plugin-${PID}-main`]);
  });

  it('a board request opens exactly the windows it names, at their rects', () => {
    const after = launchOnto([], {
      id: PID, manifest, quiet: true,
      board: [{ id: 'map', x: 10, y: 20, w: 900, h: 700 }, { id: 'timeline', x: 10, y: 740, w: 1400, h: 300 }],
    });
    expect(after.map(w => [w.id, w.x, w.y, w.w, w.h])).toEqual([
      [`plugin-${PID}-map`, 10, 20, 900, 700],
      [`plugin-${PID}-timeline`, 10, 740, 1400, 300],
    ]);
    expect(after.every(w => w.visible && w.entrypointUrl?.includes('?widget='))).toBe(true);
  });

  it('a window already open keeps the place the person gave it; a hidden one goes to its rect', () => {
    const placed: WidgetState = { id: `plugin-${PID}-map`, x: 555, y: 66, w: 700, h: 500, visible: true, zIndex: 2, isPlugin: true, pluginId: PID };
    const hidden: WidgetState = { id: `plugin-${PID}-timeline`, x: 9999, y: 9999, w: 300, h: 300, visible: false, zIndex: 1, isPlugin: true, pluginId: PID };
    const after = launchOnto([placed, hidden], {
      id: PID, manifest, quiet: true,
      board: [{ id: 'map', x: 0, y: 0, w: 900, h: 700 }, { id: 'timeline', x: 0, y: 720, w: 1400, h: 300 }],
    });
    const byId = new Map(after.map(w => [w.id, w]));
    expect(byId.get(placed.id)).toMatchObject({ x: 555, y: 66, w: 700, h: 500, visible: true });
    expect(byId.get(hidden.id)).toMatchObject({ x: 0, y: 720, w: 1400, h: 300, visible: true });
  });

  it('a layout asked as shares moves an open window to its rect too', () => {
    const placed: WidgetState = { id: `plugin-${PID}-map`, x: 555, y: 66, w: 700, h: 500, visible: true, zIndex: 2, isPlugin: true, pluginId: PID };
    const after = launchOnto([placed], { id: PID, manifest, quiet: true, boardArrange: true, board: [{ id: 'map', x: 0, y: 0, w: 900, h: 700 }] });
    expect(after.find(w => w.id === placed.id)).toMatchObject({ x: 0, y: 0, w: 900, h: 700, visible: true });
  });

  it('a board marks its windows, and a plain launch brings back a window a board had closed, unmarked', () => {
    const opened = launchOnto([], { id: PID, manifest, quiet: true, board: [{ id: 'map', x: 0, y: 0, w: 900, h: 700 }] });
    expect(opened[0]?.boardOf).toBe(PID);
    const hidden: WidgetState = { id: `plugin-${PID}-main`, x: 1, y: 2, w: 300, h: 300, visible: false, zIndex: 1, isPlugin: true, pluginId: PID, boardHid: PID };
    const back = launchOnto([hidden], { id: PID, manifest });
    expect(back[0]).toMatchObject({ visible: true });
    expect(back[0]?.boardHid).toBeUndefined();
    expect(back[0]?.boardOf).toBeUndefined();
  });
});
