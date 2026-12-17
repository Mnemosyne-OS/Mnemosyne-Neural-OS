// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioPlaneMemo.test.tsx — the memo is only worth having if the props allow it.
 *
 * A board holds up to eighty planes and re-renders whenever anything moves.
 * Dragging one used to re-render all of them at sixty frames a second: eighty
 * filter strings rebuilt, eighty PNG headers re-read, for the one plane that
 * moved. `StudioPlane` is memoised now — but a memo is defeated by a single
 * prop whose identity changes, and the easy mistakes are all the same mistake:
 * handing every plane the board's error MAP, the board's current zone, or a
 * fresh arrow function.
 *
 * So this replaces the plane with a memoised counter and watches who
 * re-renders. It is the board's prop discipline under test, not React's memo.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { memo } from 'react';
import { makeBoard, type Artboard } from './studioBoardStore';

const renders: Record<string, number> = {};

vi.mock('./StudioPlane', () => ({
  default: memo(function CountingPlane({ board }: { board: Artboard }) {
    renders[board.id] = (renders[board.id] ?? 0) + 1;
    return <div data-testid={`counted-${board.id}`} />;
  }),
}));

// Imported AFTER the mock, so the board picks the counter up.
const { default: StudioBoard } = await import('./StudioBoard');

const plane = (id: string, x: number): Artboard => ({
  ...makeBoard({ id, prompt: id, route: 'gemini', at: 1 }),
  path: `C:/gen/${id}.png`, status: 'ready', x,
});

/**
 * Stable across renders, exactly as the widget now hands them over.
 *
 * 🪤 Written inline, this harness rebuilds four arrows and a view object on
 * every render and every plane re-renders — which is precisely the bug the
 * widget had before its handlers were wrapped in useCallback. A test that
 * recreated them would report failure for its own reason and teach nothing.
 */
const NOOP = () => {};
/** Stable too: a new array every render breaks the memo this file measures. */
const EMPTY: string[] = [];
const VIEW = { x: 0, y: 0, zoom: 1 };
const EMPTY_URLS: Record<string, string> = {};
const NO_ERRORS: Record<string, string> = {};

function board(
  boards: Artboard[],
  readErrors: Record<string, string> = NO_ERRORS,
  zoning: string | null = null,
  zone: { x: number; y: number; w: number; h: number } | null = null,
) {
  return (
    <StudioBoard
      boards={boards}
      urls={EMPTY_URLS}
      selectedId={null}
      view={VIEW}
      onView={NOOP}
      onSelect={NOOP}
      onMove={NOOP}
      onResize={NOOP}
      onRotate={NOOP}
      onContextMenu={NOOP}
      zoning={zoning}
      zone={zone}
      onZone={NOOP}
      readErrors={readErrors}
      onRetryRead={NOOP}
      emptyLabel=""
      pendingPct={null}
      frame={null} onText={NOOP}
      selectedIds={EMPTY} onSelectMany={NOOP} onMoveMany={NOOP}
    />
  );
}

beforeEach(() => { for (const k of Object.keys(renders)) delete renders[k]; });
afterEach(cleanup);

describe('moving one plane', () => {
  it('re-renders that plane and leaves the others alone', () => {
    // 🚨 The whole point: one pointermove during a drag must cost one plane,
    // not the whole board.
    const a = plane('a', 0);
    const b = plane('b', 500);
    const view = render(board([a, b]));
    expect(renders.a).toBe(1);
    expect(renders.b).toBe(1);

    act(() => { view.rerender(board([{ ...a, x: 40 }, b])); });
    expect(renders.a).toBe(2);
    expect(renders.b).toBe(1);
  });

  it('does not disturb a plane because ANOTHER one failed to load', () => {
    // 🪤 Handing every plane the board's error map is the easy version of this
    // mistake, and it is invisible until a board is full.
    const a = plane('a', 0);
    const b = plane('b', 500);
    const view = render(board([a, b]));
    expect(renders.b).toBe(1);

    act(() => { view.rerender(board([a, b], { 'C:/gen/a.png': 'READ_FAILED' })); });
    expect(renders.b).toBe(1);
  });

  it('does not disturb the board because a zone is being dragged on one plane', () => {
    const a = plane('a', 0);
    const b = plane('b', 500);
    const view = render(board([a, b]));
    expect(renders.b).toBe(1);

    act(() => {
      view.rerender(board([a, b], NO_ERRORS, 'a', { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }));
    });
    expect(renders.b).toBe(1);
  });
});
