// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Opening a data widget (doc 130): one window per distinct spec, the spec
 * stored on the row as data, and an event that carries no usable spec
 * places nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { WIDGET_FOCUS_EVENT } from './canvasPan';
import { DATA_WIDGET_PREFIX, MAX_BATCH, batchGrid, dataWidgetDefaultSize, openDataWidget, openDataWidgets, OPEN_DATA_WIDGET_EVENT, setDataWidgetSpec } from '../../lib/dataWidgetDeepLink';

function mount(existing: WidgetState[] = []) {
  const box = { list: existing };
  const setWidgets = ((updater: unknown) => {
    box.list = typeof updater === 'function'
      ? (updater as (prev: WidgetState[]) => WidgetState[])(box.list)
      : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const hook = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  return { box, unmount: hook.unmount };
}

const SPEC = { version: 1, title: 'Ventes', source: { root: 'C:\\V' }, view: 'table' };

describe('mnemo:open-data-widget', () => {
  it('places one window carrying the spec', () => {
    const { box, unmount } = mount();
    openDataWidget(SPEC);
    expect(box.list).toHaveLength(1);
    expect(box.list[0]?.id.startsWith(DATA_WIDGET_PREFIX)).toBe(true);
    expect(box.list[0]?.dataSpec).toEqual(SPEC);
    expect(box.list[0]?.visible).toBe(true);
    unmount();
  });

  it('the same spec twice fronts the window already there instead of stacking a copy', () => {
    const { box, unmount } = mount();
    openDataWidget(SPEC);
    openDataWidget({ ...SPEC });
    expect(box.list).toHaveLength(1);
    openDataWidget({ ...SPEC, view: 'counter' });
    expect(box.list).toHaveLength(2);
    unmount();
  });

  it('a closed window with the same spec is reopened, not duplicated', () => {
    const closed: WidgetState = { id: `${DATA_WIDGET_PREFIX}1`, x: 0, y: 0, w: 500, h: 400, visible: false, zIndex: 1, dataSpec: SPEC };
    const { box, unmount } = mount([closed]);
    openDataWidget(SPEC);
    expect(box.list).toHaveLength(1);
    expect(box.list[0]?.visible).toBe(true);
    unmount();
  });

  it('an event with no usable spec places nothing', () => {
    const { box, unmount } = mount();
    window.dispatchEvent(new CustomEvent(OPEN_DATA_WIDGET_EVENT, { detail: {} }));
    window.dispatchEvent(new CustomEvent(OPEN_DATA_WIDGET_EVENT, { detail: { spec: 'text' } }));
    window.dispatchEvent(new CustomEvent(OPEN_DATA_WIDGET_EVENT, { detail: { spec: [1] } }));
    window.dispatchEvent(new CustomEvent(OPEN_DATA_WIDGET_EVENT));
    expect(box.list).toHaveLength(0);
    unmount();
  });

  it('the listener is removed on unmount (rule 10)', () => {
    const { box, unmount } = mount();
    unmount();
    openDataWidget(SPEC);
    expect(box.list).toHaveLength(0);
  });

  it('a « Place » pushed by main opens the window, and the subscription ends with the canvas', () => {
    let pushed: ((specs: unknown[]) => void) | null = null;
    const off = vi.fn();
    const onPlace = window.mnemo.dataWidget.onPlace as unknown as ReturnType<typeof vi.fn>;
    onPlace.mockImplementationOnce((cb: (specs: unknown[]) => void) => { pushed = cb; return off; });
    const { box, unmount } = mount();
    expect(pushed).not.toBeNull();
    pushed!([SPEC]);
    expect(box.list).toHaveLength(1);
    expect(box.list[0]?.dataSpec).toEqual(SPEC);
    unmount();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('a batch places its NEW windows in a grid that does not overlap, and leaves the others where they are', () => {
    const mine: WidgetState = { id: 'notes', x: 5, y: 7, w: 300, h: 200, visible: true, zIndex: 1 };
    const { box, unmount } = mount([mine]);
    openDataWidgets([1, 2, 3, 4, 5].map((i) => ({ ...SPEC, title: `t${i}` })));
    const added = box.list.filter((w) => w.id.startsWith(DATA_WIDGET_PREFIX));
    expect(added).toHaveLength(5);
    expect(new Set(added.map((w) => w.id)).size).toBe(5);
    for (let i = 0; i < added.length; i++) {
      for (let j = i + 1; j < added.length; j++) {
        const a = added[i]!; const b = added[j]!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${a.id} / ${b.id}`).toBe(false);
      }
    }
    expect(box.list.find((w) => w.id === 'notes')).toEqual(mine);
    unmount();
  });

  it('a batch skips duplicates, reopens what exists, and is capped', () => {
    const { box, unmount } = mount();
    openDataWidget(SPEC);
    openDataWidgets([SPEC, { ...SPEC, view: 'list' }, { ...SPEC, view: 'list' }]);
    expect(box.list).toHaveLength(2);
    openDataWidgets(Array.from({ length: MAX_BATCH + 3 }, (_, i) => ({ ...SPEC, title: `n${i}` })));
    expect(box.list).toHaveLength(2 + MAX_BATCH);
    unmount();
  });

  it('batchGrid: as square as the count allows, inside the area', () => {
    const g = batchGrid(5, { x: 0, y: 0, w: 1000, h: 700 }, 10);
    expect(g).toHaveLength(5);
    expect(new Set(g.map((r) => r.y)).size).toBe(2);
    for (const r of g) { expect(r.x + r.w).toBeLessThanOrEqual(1000); expect(r.y + r.h).toBeLessThanOrEqual(700); }
    expect(batchGrid(0, { x: 0, y: 0, w: 10, h: 10 }, 1)).toEqual([]);
  });

  it('a KPI in a batch takes its own tile size, never the whole cell (field, 27/09: tiles full of empty space)', () => {
    const { box, unmount } = mount();
    openDataWidgets([{ ...SPEC, view: 'kpi', title: 'k' }, { ...SPEC, view: 'timeseries', dateField: 'd', title: 's' }]);
    const kpi = box.list.find((w) => (w.dataSpec as { title: string }).title === 'k')!;
    const series = box.list.find((w) => (w.dataSpec as { title: string }).title === 's')!;
    expect(kpi.w).toBeLessThanOrEqual(dataWidgetDefaultSize({ view: 'kpi' }).w);
    expect(kpi.h).toBeLessThanOrEqual(dataWidgetDefaultSize({ view: 'kpi' }).h);
    expect(series.w).toBeGreaterThan(kpi.w);
    unmount();
  });

  it('default sizes follow what the view draws, and an unreadable spec still gets one', () => {
    expect(dataWidgetDefaultSize({ view: 'kpi' }).h).toBeLessThan(dataWidgetDefaultSize({ view: 'table' }).h);
    expect(dataWidgetDefaultSize({ view: 'timeseries' }).w).toBeGreaterThan(dataWidgetDefaultSize({ view: 'bars' }).w);
    expect(dataWidgetDefaultSize(null)).toEqual({ w: 520, h: 420 });
  });

  it('a batch lays its windows out WHOLE where the human looks, closed ones from elsewhere included, under fresh ids', () => {
    const far: WidgetState = { id: `${DATA_WIDGET_PREFIX}old`, x: 9000, y: 9000, w: 900, h: 900, visible: false, zIndex: 1, dataSpec: { ...SPEC, title: 'a' } };
    const { box, unmount } = mount([far]);
    openDataWidgets([{ ...SPEC, title: 'a' }, { ...SPEC, title: 'b' }]);
    expect(box.list.some((w) => w.id === far.id)).toBe(false);
    const a = box.list.find((w) => (w.dataSpec as { title: string }).title === 'a')!;
    const b = box.list.find((w) => (w.dataSpec as { title: string }).title === 'b')!;
    expect(box.list).toHaveLength(2);
    expect(a.visible).toBe(true);
    // Next to its batch-mate, not 9 000 px away where it was closed.
    expect(Math.abs(a.x - b.x)).toBeLessThan(2000);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2000);
    expect(a.w).toBeLessThan(900);
    unmount();
  });

  it('⛔ a batch does not fly the camera: the grid is already centred where the human looks', () => {
    const trips: unknown[] = [];
    const onTrip = (e: Event) => trips.push((e as CustomEvent).detail);
    window.addEventListener(WIDGET_FOCUS_EVENT, onTrip);
    const { unmount } = mount();
    try {
      openDataWidgets([{ ...SPEC, title: 'x' }, { ...SPEC, title: 'y' }]);
      expect(trips).toEqual([]);
      // A single window still gets its trip (it may open beside the view).
      openDataWidget({ ...SPEC, title: 'z' });
      expect(trips).toHaveLength(1);
    } finally {
      window.removeEventListener(WIDGET_FOCUS_EVENT, onTrip);
      unmount();
    }
  });
});

describe('the Atelier writes an applied spec on the window row (doc 131 lot 1)', () => {
  it('🚨 the row of THAT window carries the new spec, and the layout is told to save', () => {
    const box = { list: [
      { id: `${DATA_WIDGET_PREFIX}a`, x: 0, y: 0, w: 100, h: 100, visible: true, zIndex: 1, dataSpec: SPEC },
      { id: `${DATA_WIDGET_PREFIX}b`, x: 0, y: 0, w: 100, h: 100, visible: true, zIndex: 2, dataSpec: SPEC },
    ] as WidgetState[] };
    const setWidgets = ((u: unknown) => { box.list = (u as (p: WidgetState[]) => WidgetState[])(box.list); }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
    const markDirty = vi.fn();
    const hook = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {}, markDirty }));
    const next = { ...SPEC, view: 'list' };
    setDataWidgetSpec(`${DATA_WIDGET_PREFIX}a`, next);
    expect(box.list[0]?.dataSpec).toEqual(next);
    expect(box.list[1]?.dataSpec).toEqual(SPEC);
    expect(markDirty).toHaveBeenCalledTimes(1);
    setDataWidgetSpec('notes', next);
    expect(markDirty).toHaveBeenCalledTimes(1);
    hook.unmount();
  });
});
