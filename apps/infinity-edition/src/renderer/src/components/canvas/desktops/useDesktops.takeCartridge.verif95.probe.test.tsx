// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Verification probe for doc 95 §10 (logic verifier, 2026-10-26, session
 * 1f38ac08): `useDesktops.takeCartridge` as a HOOK. desktopModel.test covers
 * the pure walk and useCanvasOpenEvents.elsewhere.test covers the canvas side
 * with a fake `take`; nothing exercised the hook that joins them: the other
 * desktop's record must really close in state, the layout must be marked
 * dirty (or the closed-elsewhere window survives the next boot, and the app
 * is open twice), and what the file will say must agree.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { PersistedWidget } from '../../../hooks/useLayoutPersistence';
import { useDesktops } from './useDesktops';

const PLUGIN = '@mnemosyne-plugins/mnemo-budget';
const WIDGET_ID = `plugin-${PLUGIN}-mnemo-budget-main`;
const budget = (visible = true): PersistedWidget => ({ id: WIDGET_ID, x: 900, y: 500, w: 1480, h: 920, visible, zIndex: 7, isPlugin: true, pluginId: PLUGIN });
const notes: PersistedWidget = { id: 'notes', x: 0, y: 0, w: 300, h: 200, visible: true, zIndex: 1 };

/** The canvas reduced to what the hook reads and writes: a widget list behind a ref. */
function harness(start: PersistedWidget[]) {
  let live = start;
  const markDirty = vi.fn();
  const saveNow = vi.fn();
  const hook = renderHook(() => useDesktops({
    capture: () => ({ widgets: live, pan: { x: 0, y: 0 }, zoom: 1 }),
    apply: (d) => { live = d.widgets; },
    markDirty,
    saveNow,
    initialWidgets: [],
  }));
  return { hook, markDirty, saveNow, live: () => live };
}

describe('doc 95 §10: taking a cartridge from the other desktops, through the hook', () => {
  it('closes the window on the desktop left behind, returns its record with its size, and marks the layout dirty', async () => {
    const { hook, markDirty, live } = harness([budget(), notes]);
    await act(async () => { hook.result.current.createNew('Perso'); });
    const [main, perso] = hook.result.current.desktops;
    expect(hook.result.current.activeId).toBe(perso!.id);
    expect(live()).toEqual([]);
    markDirty.mockClear();

    let taken: PersistedWidget[] = [];
    await act(async () => { taken = hook.result.current.takeCartridge(PLUGIN); });
    expect(taken.map((t) => [t.id, t.w, t.h])).toEqual([[WIDGET_ID, 1480, 920]]);
    expect(markDirty).toHaveBeenCalledTimes(1);
    // The record on « main » is closed in state (what the next switch back will render).
    const mainAfter = hook.result.current.desktops.find((d) => d.id === main!.id)!;
    expect(mainAfter.widgets.map((w) => [w.id, w.visible])).toEqual([[WIDGET_ID, false], ['notes', true]]);
    // And what the layout file will say agrees with it.
    const extras = hook.result.current.getExtras();
    expect(extras.desktops.find((d) => d.id === main!.id)!.widgets.find((w) => w.id === WIDGET_ID)!.visible).toBe(false);
    // The active desktop (empty) was not touched: nothing landed here, the canvas does that.
    expect(live()).toEqual([]);
  });

  it('nothing open elsewhere: an empty answer and NOTHING written (no dirty flag)', async () => {
    const { hook, markDirty } = harness([budget(false), notes]);
    await act(async () => { hook.result.current.createNew('Perso'); });
    markDirty.mockClear();
    let taken: PersistedWidget[] = [budget()];
    await act(async () => { taken = hook.result.current.takeCartridge(PLUGIN); });
    expect(taken).toEqual([]);
    expect(markDirty).not.toHaveBeenCalled();
    // Another cartridge's windows are not the budget's business.
    await act(async () => { taken = hook.result.current.takeCartridge('@mnemosyne-plugins/other'); });
    expect(taken).toEqual([]);
  });

  it('a second take right after the first finds nothing left to take', async () => {
    const { hook } = harness([budget(), notes]);
    await act(async () => { hook.result.current.createNew('Perso'); });
    let first: PersistedWidget[] = [];
    let second: PersistedWidget[] = [budget()];
    await act(async () => { first = hook.result.current.takeCartridge(PLUGIN); });
    await act(async () => { second = hook.result.current.takeCartridge(PLUGIN); });
    expect(first).toHaveLength(1);
    expect(second).toEqual([]);
  });
});
