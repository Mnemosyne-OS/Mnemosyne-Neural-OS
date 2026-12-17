// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDesktops × useLayoutPersistence — the seam between switching worlds and
 * writing the file, exercised together.
 *
 * Every piece here was green on its own: useDesktops recorded the right world,
 * useLayoutPersistence wrote the widgets it was holding. What nothing exercised
 * was the ORDER — a switch saves from inside the event handler that changed the
 * board, one render before the saver's view of that board catches up — and the
 * result was a file saying "you were on desktop 2" over desktop 1's twelve
 * windows. The next boot opened the heavy world (field report 2026-09-06).
 *
 * @module components/canvas/desktops/useDesktops.persistence.test
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useCallback, useRef, useState } from 'react';
import { useLayoutPersistence, applyLayoutSizes, type PersistedWidget } from '../../../hooks/useLayoutPersistence';
import { loadWidgetGeometry } from '../../widgets/widgetGeometryStore';
import { useDesktops } from './useDesktops';
import type { Desktop } from './desktopModel';

function widget(id: string, visible = true, w = 300): PersistedWidget {
  return { id, x: 10, y: 20, w, h: 200, visible, zIndex: 1 };
}

const INITIAL: PersistedWidget[] = [widget('todo', true), widget('chat', false)];

/** The loaded desktop — the one that must NOT come back when you left another. */
const HEAVY = [widget('notes'), widget('neural'), widget('mnemohub')];

interface SavedLayout {
  widgets: PersistedWidget[];
  activeDesktopId: string;
  desktops: Desktop[];
}

/**
 * SpatialCanvas reduced to the wiring under test: the widgets state, the ref
 * that `applyDesktop` fills SYNCHRONOUSLY, and the two hooks pointing at each
 * other exactly as they do in the real component.
 */
function useCanvasLike(start: PersistedWidget[] = HEAVY) {
  const [widgets, setWidgets] = useState<PersistedWidget[]>(start);
  const widgetsRef = useRef(widgets);
  widgetsRef.current = widgets;

  const desktopsApiRef = useRef<ReturnType<typeof useDesktops> | null>(null);
  const bootBoardRef = useRef<PersistedWidget[] | null>(null);

  const capture = useCallback(() => ({
    widgets: widgetsRef.current, pan: { x: 0, y: 0 }, zoom: 1,
  }), []);

  /** SpatialCanvas' installBoard, minus the camera and the mount cascade. */
  const install = useCallback((board: readonly PersistedWidget[]) => {
    applyLayoutSizes([...board]);
    widgetsRef.current = [...board];
    setWidgets(widgetsRef.current);
  }, []);

  const layout = useLayoutPersistence({
    widgets,
    getExtras: () => ({ ...(desktopsApiRef.current?.getExtras() ?? {}) }),
    onExtras: (saved) => {
      bootBoardRef.current = desktopsApiRef.current?.restoreFromSaved(saved) ?? null;
    },
    onLoaded: (loaded) => {
      const pending = bootBoardRef.current;
      bootBoardRef.current = null;
      if (!loaded && pending) install(pending);
    },
    setWidgets: (fromTopLevel) => {
      const board = bootBoardRef.current ?? fromTopLevel;
      bootBoardRef.current = null;
      install(board);
    },
  });

  const apply = useCallback((d: Desktop) => {
    widgetsRef.current = d.widgets;
    setWidgets(d.widgets);
  }, []);

  const desktops = useDesktops({
    capture, apply, markDirty: layout.markDirty, saveNow: layout.saveNow, initialWidgets: INITIAL,
  });
  desktopsApiRef.current = desktops;

  return { widgets, desktops, layout };
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(window.mnemo.layout.get).mockResolvedValue(null);
});

describe('what a desktop switch writes', () => {
  it('writes the board of the desktop you ENTERED, not the one you left', async () => {
    const save = vi.mocked(window.mnemo.layout.save);
    save.mockClear();
    const { result } = renderHook(() => useCanvasLike());

    // Desktop 1 is the loaded one; the new one is empty, and you land in it.
    await act(async () => { result.current.desktops.createNew('Perso'); });

    const [d1, d2] = result.current.desktops.desktops;
    await act(async () => { result.current.desktops.switchTo(d1!.id); });
    await act(async () => { result.current.desktops.switchTo(d2!.id); });

    const last = save.mock.calls.at(-1)?.[1] as SavedLayout;
    expect(last.activeDesktopId).toBe(d2!.id);
    const record = last.desktops.find(d => d.id === last.activeDesktopId)!;
    // The two halves of the file agree — the record AND the duplicate a build
    // without desktops would read.
    expect(record.widgets.map(w => w.id)).toEqual(['todo', 'chat']);
    expect(last.widgets.map(w => w.id)).toEqual(record.widgets.map(w => w.id));
    // And the world left behind still holds its own windows.
    expect(last.desktops.find(d => d.id === d1!.id)!.widgets.map(w => w.id))
      .toEqual(HEAVY.map(w => w.id));
  });
});

describe('what a boot reads back', () => {
  /** A file whose two boards disagree — every one written before the fix. */
  function conflictedFile(): SavedLayout {
    return {
      widgets: [...HEAVY, widget('chat', true, 999)],  // the duplicate: the world LEFT
      activeDesktopId: 'desk-2',
      desktops: [
        { id: 'main', name: '', widgets: [...HEAVY, widget('chat', true, 999)], pan: { x: 0, y: 0 }, zoom: 1, ornaments: null },
        { id: 'desk-2', name: 'Perso', widgets: [widget('todo', false), widget('chat', true, 444)], pan: { x: 0, y: 0 }, zoom: 1, ornaments: null },
      ],
    };
  }

  it('opens the active desktop, not the board duplicated at the top level', async () => {
    vi.mocked(window.mnemo.layout.get).mockResolvedValue(conflictedFile() as never);
    const { result } = renderHook(() => useCanvasLike([]));
    await act(async () => { await Promise.resolve(); });

    expect(result.current.desktops.activeId).toBe('desk-2');
    expect(result.current.widgets.map(w => w.id)).toEqual(['todo', 'chat']);
    expect(result.current.widgets.filter(w => w.visible).map(w => w.id)).toEqual(['chat']);
  });

  it('sizes the windows from the board it opened, not from the duplicate', async () => {
    // Both worlds own a `chat`, at different widths. The sizes are pushed into
    // the geometry store BEFORE the board reaches the canvas, and a shell that
    // is already mounted can only learn its size that way — so a board restored
    // from one record and sized from the other opens visibly wrong.
    vi.mocked(window.mnemo.layout.get).mockResolvedValue(conflictedFile() as never);
    renderHook(() => useCanvasLike([]));
    await act(async () => { await Promise.resolve(); });

    expect(loadWidgetGeometry('chat')?.w).toBe(444);
  });

  it('falls back to the top level when the file carries no desktops', async () => {
    vi.mocked(window.mnemo.layout.get).mockResolvedValue({ widgets: HEAVY } as never);
    const { result } = renderHook(() => useCanvasLike([]));
    await act(async () => { await Promise.resolve(); });

    expect(result.current.widgets.map(w => w.id)).toEqual(HEAVY.map(w => w.id));
  });

  it('still opens the active desktop when the file has no top-level board', async () => {
    const file = conflictedFile();
    // The duplicate is what an old build reads; its absence must not cost the
    // record — the next autosave would write the catalogue default over it.
    file.widgets = [];
    vi.mocked(window.mnemo.layout.get).mockResolvedValue(file as never);
    const { result } = renderHook(() => useCanvasLike([]));
    await act(async () => { await Promise.resolve(); });

    expect(result.current.widgets.map(w => w.id)).toEqual(['todo', 'chat']);
  });

  it('falls back to the top level when the active record has no windows', async () => {
    const file = conflictedFile();
    file.desktops[1]!.widgets = [];
    vi.mocked(window.mnemo.layout.get).mockResolvedValue(file as never);
    const { result } = renderHook(() => useCanvasLike([]));
    await act(async () => { await Promise.resolve(); });

    expect(result.current.widgets.map(w => w.id)).toEqual(file.widgets.map(w => w.id));
    // And sized from it too — the fallback is a whole board, not half of one.
    expect(loadWidgetGeometry('chat')?.w).toBe(999);
  });
});

/**
 * The harness above is a REPLICA of SpatialCanvas' boot wiring — the component
 * is 1700 lines and has no mounting test, so nothing would notice the two
 * drifting apart. These read the real file, the way noteEditFlow.test.ts pins
 * the notes editor's own three-line invariant.
 */
describe('the real SpatialCanvas is wired the way the harness is', () => {
  const src = readFileSync(resolve(__dirname, '../SpatialCanvas.tsx'), 'utf8');

  it('keeps what the active desktop reported at boot', () => {
    expect(src).toContain('bootBoardRef.current = desktopsApiRef.current?.restoreFromSaved(saved) ?? null;');
  });

  it('prefers that board over the file’s top level', () => {
    expect(src).toContain('const restored = bootBoardRef.current ?? fromTopLevel;');
  });

  it('installs it even when the top level is missing', () => {
    expect(src).toContain('if (pending) installBoard(pending);');
  });

  it('makes the new board readable before the render lands', () => {
    // Defence in depth, and the only half of the harness the harness cannot
    // prove: it keeps its own ref in step, so nothing here would notice the
    // real component dropping this line.
    // Counted, not merely present: applyDesktop carries the same line, so a
    // `toContain` here is satisfied by the OTHER one and proves nothing.
    expect(src.match(/widgetsRef\.current = merged;/g)).toHaveLength(2);
  });

  it('sizes from the board it installs, not from the file’s top level', () => {
    expect(src).toContain('applyLayoutSizes([...board]);');
  });

  it('installs a board through ONE function, so neither door skips the cascade', () => {
    // One definition, and both boot doors go through it — a second copy of the
    // merge is how one door ends up without the stagger or without the frame.
    expect(src.match(/const installBoard = useCallback/g)).toHaveLength(1);
    expect(src).toContain('installBoard(restored)');
    expect(src).toContain('installBoard(pending)');
  });
});

describe('a preset applied is a preset kept', () => {
  const PRESET = [widget('notes', true, 777), widget('agenda')];

  it('is written at quit, without having to move a window first', async () => {
    const saveSync = vi.mocked(window.mnemo.layout.saveSync);
    saveSync.mockClear();
    vi.mocked(window.mnemo.layout.loadPreset).mockResolvedValue({ widgets: PRESET } as never);
    const { result } = renderHook(() => useCanvasLike());
    await act(async () => { await Promise.resolve(); });

    await act(async () => { await result.current.layout.loadPreset('work'); });
    // Nothing else happens — the user applies a preset and closes the app.
    act(() => { window.dispatchEvent(new Event('beforeunload')); });

    const written = saveSync.mock.calls.at(-1)?.[1] as SavedLayout | undefined;
    expect(written?.widgets.map(w => w.id)).toEqual(PRESET.map(w => w.id));
    // The active desktop's record carries it too — one board, both halves.
    const record = written!.desktops.find(d => d.id === written!.activeDesktopId)!;
    expect(record.widgets.map(w => w.id)).toEqual(PRESET.map(w => w.id));
  });
});
