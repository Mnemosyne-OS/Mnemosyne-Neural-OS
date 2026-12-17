// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The explorer's « Make a video » opens VideoNote on the board (doc 245 §11.1):
 * the event creates the window when it is not there and fronts the one that
 * is, and the note waits in the lib's stash for the window to take it. Fires
 * the lib's own sender, so the event name the hook writes cannot drift.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { openVideoNote, takeVideoNoteSource } from '../../lib/videoNoteDeepLink';

function openOnto(existing: WidgetState[], source?: VideoNoteSourceArg): WidgetState[] {
  let list = existing;
  const setWidgets = ((updater: unknown) => {
    list = typeof updater === 'function'
      ? (updater as (prev: WidgetState[]) => WidgetState[])(list)
      : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const { unmount } = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  openVideoNote(source);
  unmount();
  return list;
}
type VideoNoteSourceArg = Parameters<typeof openVideoNote>[0];

describe('opening VideoNote from outside the board', () => {
  it('creates the window when the board has none, and keeps the note for it', () => {
    const after = openOnto([], { kind: 'note', path: 'C:/vault/idea.md' });
    expect(after.map((w) => [w.id, w.visible])).toEqual([['videonote', true]]);
    expect(takeVideoNoteSource()).toEqual({ kind: 'note', path: 'C:/vault/idea.md' });
    // Taken once: a later mount starts empty.
    expect(takeVideoNoteSource()).toBeNull();
  });

  it('fronts the closed window instead of opening a second one', () => {
    const closed: WidgetState = { id: 'videonote', x: 10, y: 10, w: 900, h: 600, visible: false, zIndex: 2 };
    const after = openOnto([closed]);
    expect(after).toHaveLength(1);
    expect(after[0]?.visible).toBe(true);
    expect(after[0]?.zIndex).toBeGreaterThan(2);
  });
});
