// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Voice › Orb opens the orb notebook on the board (doc 207 §11.6):
 * the event creates the window when it is not there, and fronts the one that
 * is (closed or open) instead of stacking a second notebook.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { openOrbNotebook } from '../../lib/orbNotebookDeepLink';

/** Mounts the hook, asks for the notebook, and returns the list the canvas would render. */
function openOnto(existing: WidgetState[]): WidgetState[] {
  let list = existing;
  const setWidgets = ((updater: unknown) => {
    list = typeof updater === 'function'
      ? (updater as (prev: WidgetState[]) => WidgetState[])(list)
      : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const { unmount } = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  openOrbNotebook();
  unmount();
  return list;
}

describe('opening the orb notebook from outside the board', () => {
  it('creates the window when the board has none', () => {
    const after = openOnto([]);
    expect(after).toHaveLength(1);
    expect(after[0]?.id).toBe('orb-notebook');
    expect(after[0]?.visible).toBe(true);
  });

  it('fronts the closed notebook instead of opening a second one', () => {
    const closed: WidgetState = { id: 'orb-notebook', x: 10, y: 10, w: 900, h: 600, visible: false, zIndex: 2 };
    const after = openOnto([closed]);
    expect(after).toHaveLength(1);
    expect(after[0]?.visible).toBe(true);
    expect(after[0]?.zIndex).toBeGreaterThan(2);
  });
});
