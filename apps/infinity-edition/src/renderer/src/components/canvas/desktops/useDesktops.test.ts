// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCloseUninstalledCartridges, useDesktops, type CanvasSnapshot } from './useDesktops';
import { readOrnaments } from '../ornaments/useOrnaments';
import type { PersistedWidget } from '../../../hooks/useLayoutPersistence';
import type { Desktop } from './desktopModel';

function widget(id: string, visible = true): PersistedWidget {
  return { id, x: 10, y: 20, w: 300, h: 200, visible, zIndex: 1 };
}

const INITIAL: PersistedWidget[] = [widget('todo', true), widget('chat', false)];

/**
 * A stand-in canvas: `capture` reads it, `apply` writes it — the same contract
 * SpatialCanvas honours with its widgets state and motion values.
 */
function harness(start: CanvasSnapshot = { widgets: [widget('notes')], pan: { x: -50, y: 10 }, zoom: 1.5 }) {
  const canvas = { ...start };
  const applied: Desktop[] = [];
  const opts = {
    capture: vi.fn((): CanvasSnapshot => ({ ...canvas })),
    apply: vi.fn((d: Desktop) => {
      applied.push(d);
      canvas.widgets = d.widgets;
      canvas.pan = d.pan;
      canvas.zoom = d.zoom;
    }),
    markDirty: vi.fn(),
    saveNow: vi.fn(),
    initialWidgets: INITIAL,
  };
  return { canvas, applied, opts };
}

beforeEach(() => {
  localStorage.clear();
});

describe('useDesktops — creating a world', () => {
  it('lands you in a desktop with nothing open', () => {
    const { opts, canvas } = harness();
    const { result } = renderHook(() => useDesktops(opts));

    act(() => { result.current.createNew('Perso'); });

    expect(result.current.desktops).toHaveLength(2);
    expect(result.current.desktops[1]!.name).toBe('Perso');
    expect(result.current.activeId).toBe(result.current.desktops[1]!.id);
    expect(canvas.widgets.some(w => w.visible)).toBe(false);
    expect(canvas.pan).toEqual({ x: 0, y: 0 });
    expect(canvas.zoom).toBe(1);
  });

  it('records what the world being left looked like', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));

    act(() => { result.current.createNew(); });

    const left = result.current.desktops[0]!;
    expect(left.widgets.map(w => w.id)).toEqual(['notes']);
    expect(left.pan).toEqual({ x: -50, y: 10 });
    expect(left.zoom).toBe(1.5);
  });

  it('wipes the decor for the new world, and gives it back on the way home', () => {
    localStorage.setItem('mnemo_canvas_ornaments', JSON.stringify({
      clock: { on: true, x: 5, y: 5 },
      stickers: [{ id: 's1', path: 'C:/pic.png', x: 1, y: 2, w: 120 }],
    }));
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const home = result.current.activeId;

    act(() => { result.current.createNew('Perso'); });
    expect(readOrnaments().stickers).toHaveLength(0);
    expect(readOrnaments().clock.on).toBe(false);

    act(() => { result.current.switchTo(home); });
    expect(readOrnaments().stickers).toHaveLength(1);
    expect(readOrnaments().clock.on).toBe(true);
  });

  it('refuses past the cap rather than silently doing nothing', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    act(() => { for (let i = 0; i < 8; i++) result.current.createNew(); });
    expect(result.current.canAdd).toBe(false);
    let extra: string | null = 'not-run';
    act(() => { extra = result.current.createNew(); });
    expect(extra).toBeNull();
    expect(result.current.desktops).toHaveLength(9);
  });

  it('raises the license wall at the 4th desktop without a license', () => {
    const { opts } = harness();
    const onLicenseWall = vi.fn();
    const { result } = renderHook(() => useDesktops({ ...opts, licensed: false, onLicenseWall }));
    act(() => { result.current.createNew(); result.current.createNew(); });
    expect(result.current.desktops).toHaveLength(3);
    expect(onLicenseWall).not.toHaveBeenCalled();
    expect(result.current.addVerdict).toBe('license');
    let extra: string | null = 'not-run';
    act(() => { extra = result.current.createNew(); });
    expect(extra).toBeNull();
    expect(onLicenseWall).toHaveBeenCalledTimes(1);
    expect(result.current.desktops).toHaveLength(3);
  });

  it('creates past 3 with a license, and while the license is unknown', () => {
    for (const licensed of [true, null]) {
      const { opts } = harness();
      const onLicenseWall = vi.fn();
      const { result } = renderHook(() => useDesktops({ ...opts, licensed, onLicenseWall }));
      act(() => { for (let i = 0; i < 4; i++) result.current.createNew(); });
      expect(result.current.desktops).toHaveLength(5);
      expect(onLicenseWall).not.toHaveBeenCalled();
    }
  });
});

describe('useDesktops — switching', () => {
  it('brings a world back exactly as it was left', () => {
    const { opts, canvas } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const home = result.current.activeId;

    act(() => { result.current.createNew('Perso'); });
    // Work in the new world.
    canvas.widgets = [widget('chat'), widget('gallery')];
    canvas.pan = { x: 300, y: -80 };
    canvas.zoom = 0.7;

    act(() => { result.current.switchTo(home); });
    expect(canvas.widgets.map(w => w.id)).toEqual(['notes']);
    expect(canvas.pan).toEqual({ x: -50, y: 10 });

    act(() => { result.current.step(1); });
    expect(canvas.widgets.map(w => w.id)).toEqual(['chat', 'gallery']);
    expect(canvas.pan).toEqual({ x: 300, y: -80 });
    expect(canvas.zoom).toBe(0.7);
  });

  it('step says whether it entered another desktop: never with a single one', () => {
    // The swipe gesture acknowledges only what moved (doc 106 §28.7).
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    let stepped: boolean | undefined;
    act(() => { stepped = result.current.step(1); });
    expect(stepped).toBe(false);
    expect(opts.apply).not.toHaveBeenCalled();
    act(() => { result.current.createNew('Perso'); });
    act(() => { stepped = result.current.step(1); });
    expect(stepped).toBe(true);
  });

  it('does nothing for the desktop already on screen, or for a ghost id', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    act(() => { result.current.switchTo(result.current.activeId); });
    act(() => { result.current.switchTo('desk-ghost'); });
    expect(opts.apply).not.toHaveBeenCalled();
  });

  it('survives two switches in one beat — the second must not capture the world the first left', () => {
    const { opts, canvas } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const home = result.current.activeId;
    act(() => { result.current.createNew('B'); });
    const b = result.current.activeId;

    // The pager keys repeat: both switches run before React re-renders.
    act(() => {
      result.current.switchTo(home);
      result.current.switchTo(b);
    });

    // B still owns an empty world; home still owns its notes window.
    expect(canvas.widgets.some(w => w.visible)).toBe(false);
    const homeRecord = result.current.desktops.find(d => d.id === home)!;
    expect(homeRecord.widgets.map(w => w.id)).toEqual(['notes']);
  });

  it('saves immediately — a switch is too big a move to wait 60s', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    act(() => { result.current.createNew(); });
    expect(opts.saveNow).toHaveBeenCalled();
    expect(opts.markDirty).toHaveBeenCalled();
  });
});

describe('useDesktops — deleting', () => {
  it('reports how many open windows it closed', () => {
    const { opts } = harness({ widgets: [widget('notes'), widget('chat'), widget('todo', false)], pan: { x: 0, y: 0 }, zoom: 1 });
    const { result } = renderHook(() => useDesktops(opts));
    const home = result.current.activeId;
    act(() => { result.current.createNew('Perso'); });

    let outcome = { removed: false, closedWindows: -1 };
    act(() => { outcome = result.current.remove(home); });
    expect(outcome).toEqual({ removed: true, closedWindows: 2 });
    expect(result.current.desktops).toHaveLength(1);
  });

  it('deleting the world you are IN moves you to the neighbour', () => {
    const { opts, canvas } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const home = result.current.activeId;
    act(() => { result.current.createNew('Perso'); });
    const perso = result.current.activeId;

    act(() => { result.current.remove(perso); });
    expect(result.current.activeId).toBe(home);
    expect(canvas.widgets.map(w => w.id)).toEqual(['notes']);
  });

  it('deleting a world you are NOT in leaves the canvas alone', () => {
    const { opts, canvas } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const home = result.current.activeId;
    act(() => { result.current.createNew('Perso'); });
    canvas.widgets = [widget('chat')];
    opts.apply.mockClear();

    act(() => { result.current.remove(home); });
    expect(opts.apply).not.toHaveBeenCalled();
    expect(canvas.widgets.map(w => w.id)).toEqual(['chat']);
  });

  it('never removes the last one', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    let outcome = { removed: true, closedWindows: 0 };
    act(() => { outcome = result.current.remove(result.current.activeId); });
    expect(outcome.removed).toBe(false);
    expect(result.current.desktops).toHaveLength(1);
  });
});

/**
 * The cable, not the pieces. `setUnroutedVisibility` has its own tests; what
 * these exercise is the hook actually storing the answer, marking the file
 * dirty, and handing it to the layout — the 2026-08-31 lesson, where every
 * piece of the todo canvas was right and nobody had driven the wiring.
 */
describe('useDesktops — cards with no home', () => {
  it('records the answer, and asks for the file to be written', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const id = result.current.activeId;

    let changed = false;
    act(() => { changed = result.current.showUnrouted(id, false); });

    expect(changed).toBe(true);
    expect(result.current.desktops[0]!.showsUnrouted).toBe(false);
    // 🚨 A decision that is not written down is a decision nobody made: it
    // would come back on at the next launch, and every homeless agent card
    // with it.
    expect(opts.markDirty).toHaveBeenCalled();
    expect(result.current.getExtras().desktops[0]!.showsUnrouted).toBe(false);
  });

  it('writes an answer that agrees with what was being derived', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const id = result.current.activeId;

    // This desktop has no project, so it ALREADY showed them. Saying so out
    // loud must still be stored, or binding it to a project later would undo a
    // choice the human watched being made.
    let changed = false;
    act(() => { changed = result.current.showUnrouted(id, true); });

    expect(changed).toBe(true);
    expect(result.current.desktops[0]!.showsUnrouted).toBe(true);
  });

  it('touches nothing for a ghost id, and does not dirty the file', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));

    let changed = true;
    act(() => { changed = result.current.showUnrouted('nope', false); });

    expect(changed).toBe(false);
    expect(result.current.desktops[0]!.showsUnrouted).toBeUndefined();
    expect(opts.markDirty).not.toHaveBeenCalled();
  });

  it('leaves the OTHER worlds alone', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    act(() => { result.current.createNew('Perso'); });
    const [first, second] = [result.current.desktops[0]!.id, result.current.desktops[1]!.id];

    act(() => { result.current.showUnrouted(second, false); });

    expect(result.current.desktops.find(d => d.id === second)!.showsUnrouted).toBe(false);
    expect(result.current.desktops.find(d => d.id === first)!.showsUnrouted).toBeUndefined();
  });

  /**
   * 🪤 The layout file can be written in the SAME tick as the gesture: the
   * autosave timer and `beforeunload` both call `getExtras`, which reads
   * `desktopsRef` and not state. `desktops` is assigned to that ref during
   * RENDER, so by the time a normal test has left `act` it is current either
   * way — this is the only shape that can tell the synchronous write apart.
   */
  it('is already in the layout file if it is written in the same beat', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const id = result.current.activeId;

    let extras = result.current.getExtras();
    act(() => {
      result.current.showUnrouted(id, false);
      extras = result.current.getExtras();
    });

    expect(extras.desktops[0]!.showsUnrouted).toBe(false);
  });

  it('survives a switch — the answer belongs to the world, not to the screen', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    const home = result.current.activeId;
    act(() => { result.current.showUnrouted(home, false); });
    act(() => { result.current.createNew('Perso'); });
    act(() => { result.current.switchTo(home); });

    expect(result.current.desktops.find(d => d.id === home)!.showsUnrouted).toBe(false);
  });
});

describe('useDesktops — the layout file', () => {
  it('hands over every world, with the active one refreshed from the canvas', () => {
    const { opts, canvas } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    act(() => { result.current.createNew('Perso'); });
    canvas.widgets = [widget('gallery')];

    const extras = result.current.getExtras();
    expect(extras.desktops).toHaveLength(2);
    expect(extras.activeDesktopId).toBe(result.current.activeId);
    const active = extras.desktops.find(d => d.id === extras.activeDesktopId)!;
    expect(active.widgets.map(w => w.id)).toEqual(['gallery']);
  });

  it('reads a saved file back, and puts the active desktop decor on the plane', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));

    act(() => {
      result.current.restoreFromSaved({
        desktops: [
          { id: 'a', name: 'Pro', widgets: [widget('notes')] },
          { id: 'b', name: 'Perso', widgets: [], ornaments: { clock: { on: true, x: 1, y: 2 } } },
        ],
        activeDesktopId: 'b',
      });
    });

    expect(result.current.desktops.map(d => d.name)).toEqual(['Pro', 'Perso']);
    expect(result.current.activeId).toBe('b');
    expect(readOrnaments().clock.on).toBe(true);
    // The active desktop's WINDOWS are not applied here: useLayoutPersistence
    // restores them from the top level of the same file, one beat later.
    expect(opts.apply).not.toHaveBeenCalled();
  });

  it('leaves the canvas alone when there is nothing saved', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    act(() => { result.current.restoreFromSaved(null); });
    expect(result.current.desktops).toHaveLength(1);
    expect(opts.apply).not.toHaveBeenCalled();
  });

  // Field incident: the shared layout file (doc 95 — one file, every window
  // and every Electron profile this app runs as) picked up a completely bare
  // decor at some save, and the next boot faithfully installed it — silently
  // erasing a real, populated set of stickers that was live on screen a
  // moment before. The file being shared is by design (a decor set in one
  // window should reach another); a BARE file overwriting a POPULATED live
  // decor never should be.
  it('refuses a BARE saved decor when the live one is already populated', () => {
    localStorage.setItem('mnemo_canvas_ornaments', JSON.stringify({
      clock: { on: true, x: 5, y: 5 },
      stickers: [{ id: 's1', path: 'C:/pic.png', x: 1, y: 2, w: 120 }],
    }));
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));

    act(() => {
      result.current.restoreFromSaved({
        desktops: [{ id: 'main', name: '', widgets: [], ornaments: { clock: { on: false }, stickers: [] } }],
        activeDesktopId: 'main',
      });
    });

    expect(readOrnaments().stickers).toHaveLength(1);
    expect(readOrnaments().clock.on).toBe(true);
  });

  it('still installs a bare saved decor when the live one is ALSO bare — an honest fresh start', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));

    act(() => {
      result.current.restoreFromSaved({
        desktops: [{ id: 'main', name: '', widgets: [], ornaments: { clock: { on: false }, stickers: [] } }],
        activeDesktopId: 'main',
      });
    });

    expect(readOrnaments().stickers).toHaveLength(0);
  });

  it('still installs a POPULATED saved decor over whatever is live — a real restore keeps working', () => {
    localStorage.setItem('mnemo_canvas_ornaments', JSON.stringify({
      clock: { on: true, x: 5, y: 5 },
      stickers: [{ id: 'old', path: 'C:/old.png', x: 1, y: 2, w: 120 }],
    }));
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));

    act(() => {
      result.current.restoreFromSaved({
        desktops: [{
          id: 'main', name: '', widgets: [],
          ornaments: { clock: { on: false }, stickers: [{ id: 'new', path: 'C:/new.png', x: 3, y: 4, w: 90 }] },
        }],
        activeDesktopId: 'main',
      });
    });

    expect(readOrnaments().stickers.map(s => s.id)).toEqual(['new']);
  });
});

describe('useDesktops — an uninstalled cartridge closes on the other desktops', () => {
  const cartridge = (id: string, pluginId: string): PersistedWidget => ({ ...widget(id), isPlugin: true, pluginId });

  it('its window on a desktop you are not on is closed, and stays closed when you go back', () => {
    const { opts, canvas } = harness({
      widgets: [widget('notes'), cartridge('plugin-@x/hermes-main', '@x/hermes')],
      pan: { x: 0, y: 0 }, zoom: 1,
    });
    const { result } = renderHook(() => useDesktops(opts));
    const first = result.current.activeId;
    act(() => { result.current.createNew(); });
    opts.markDirty.mockClear();

    let closed = -1;
    act(() => { closed = result.current.closeCartridge('@x/hermes'); });
    expect(closed).toBe(1);
    expect(opts.markDirty).toHaveBeenCalled();

    act(() => { result.current.switchTo(first); });
    expect(canvas.widgets.find(w => w.id === 'plugin-@x/hermes-main')?.visible).toBe(false);
    expect(canvas.widgets.find(w => w.id === 'notes')?.visible).toBe(true);
  });

  it('nothing to close writes nothing', () => {
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    act(() => { result.current.createNew(); });
    opts.markDirty.mockClear();
    let closed = -1;
    act(() => { closed = result.current.closeCartridge('@x/hermes'); });
    expect(closed).toBe(0);
    expect(opts.markDirty).not.toHaveBeenCalled();
  });
});

describe('useCloseUninstalledCartridges — the canvas side of an uninstall', () => {
  it('closes the cartridge windows of THIS desktop, mounted or not, and asks for the others', async () => {
    const { mockMnemo } = await import('../../../../../test/setup');
    let emit: (e: { pluginId: string; kind: 'updated' | 'uninstalled' }) => void = () => {};
    mockMnemo.plugins.onChanged.mockImplementation((cb: typeof emit) => { emit = cb; return () => {}; });
    try {
      const widgetsRef = { current: [
        { id: 'plugin-h-main', visible: true, isPlugin: true, pluginId: 'h' },
        { id: 'plugin-h-side', visible: true, isPlugin: true, pluginId: 'h' },
        { id: 'plugin-h-old', visible: false, isPlugin: true, pluginId: 'h' },
        { id: 'plugin-o-main', visible: true, isPlugin: true, pluginId: 'o' },
      ] };
      const closeWidget = vi.fn();
      const desktopsRef = { current: { closeCartridge: vi.fn(() => 0) } };
      renderHook(() => useCloseUninstalledCartridges(widgetsRef, closeWidget, desktopsRef));

      act(() => emit({ pluginId: 'h', kind: 'updated' }));
      expect(closeWidget).not.toHaveBeenCalled();
      expect(desktopsRef.current.closeCartridge).not.toHaveBeenCalled();

      act(() => emit({ pluginId: 'h', kind: 'uninstalled' }));
      expect(closeWidget.mock.calls.map(c => c[0])).toEqual(['plugin-h-main', 'plugin-h-side']);
      expect(desktopsRef.current.closeCartridge).toHaveBeenCalledWith('h');
    } finally {
      mockMnemo.plugins.onChanged.mockImplementation(() => () => {});
    }
  });
});

describe('useDesktops — telling the rest of the app (doc 181 §2)', () => {
  it('publishes the shown desktop and the list, again when a world is made, switched to or renamed', async () => {
    const { __resetActiveDesktopForTests, getActiveDesktop } = await import('../../../lib/activeDesktop');
    __resetActiveDesktopForTests();
    const { opts } = harness();
    const { result } = renderHook(() => useDesktops(opts));
    expect(getActiveDesktop()).toEqual({ id: 'main', desktops: [{ id: 'main', name: expect.any(String) }] });

    act(() => { result.current.createNew('Perso'); });
    const perso = result.current.desktops[1]!.id;
    expect(getActiveDesktop()?.id).toBe(perso);
    expect(getActiveDesktop()?.desktops.map(d => d.name)).toContain('Perso');

    act(() => { result.current.switchTo('main'); });
    expect(getActiveDesktop()?.id).toBe('main');

    act(() => { result.current.rename(perso, 'Studio'); });
    expect(getActiveDesktop()?.desktops.find(d => d.id === perso)?.name).toBe('Studio');
  });
});
