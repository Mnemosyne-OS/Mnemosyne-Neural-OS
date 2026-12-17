// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioBoardBare.test.tsx — the board as scenery.
 *
 * When the canvas pulls away, the shell drops the window around the studio
 * (`bareFarView`). If the board kept painting its own surface, removing the
 * window would only reveal the same opaque rectangle one layer down: a box
 * inside a box, which is doc 59's named failure.
 *
 * ⛔ What must NOT go with it: the format's frame. That is the page being
 * composed — part of the picture, not chrome.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import StudioBoard from './StudioBoard';
import { makeBoard, type Artboard } from './studioBoardStore';

const plane: Artboard = {
  ...makeBoard({ id: 'p1', prompt: 'a moon', route: 'gemini', at: 1 }),
  path: 'C:/gen/a.png',
  status: 'ready',
};

const FRAME = { x: 0, y: 0, w: 512, h: 512 };

function show(bare: boolean, frame: typeof FRAME | null = FRAME) {
  render(
    <StudioBoard
      boards={[plane]} urls={{}} selectedId={null} selectedIds={[]}
      view={{ x: 0, y: 0, zoom: 1 }} zoning={null} zone={null}
      readErrors={{}} emptyLabel="nothing yet" pendingPct={null}
      frame={frame} bare={bare}
      onView={vi.fn()} onSelect={vi.fn()} onSelectMany={vi.fn()} onMove={vi.fn()}
      onMoveMany={vi.fn()} onResize={vi.fn()} onRotate={vi.fn()}
      onContextMenu={vi.fn()} onZone={vi.fn()} onRetryRead={vi.fn()} onText={vi.fn()}
    />,
  );
  return screen.getByTestId('studio-board');
}

afterEach(() => { cleanup(); });

describe('StudioBoard — scenery mode', () => {
  it('paints its own surface, border and corners when it is a panel', () => {
    const board = show(false);
    expect(board.style.background).toContain('--bg-surface');
    expect(board.style.border).toContain('--border-subtle');
    expect(board.style.borderRadius).toBe('10px');
  });

  it('🚨 paints NOTHING when it is scenery — else the bare window reveals a box', () => {
    const board = show(true);
    expect(board.style.background).toBe('transparent');
    // jsdom serialises the `border` shorthand back as 'medium'; what matters is
    // that no colour token survives and nothing is drawn.
    expect(board.style.border).not.toContain('--border-subtle');
    expect(board.style.borderStyle).toBe('none');
    expect(board.style.borderRadius).toBe('0px');
  });

  it('drops the grab cursor too — there is nothing to pan from that distance', () => {
    expect(show(true).style.cursor).toBe('default');
    cleanup();
    expect(show(false).style.cursor).toBe('grab');
  });

  it('⛔ keeps the format frame: that is the page, not the container', () => {
    show(true);
    expect(screen.getByTestId('studio-frame')).toBeTruthy();
  });

  it('still shows the planes it was given', () => {
    show(true);
    // The board renders its planes either way; scenery changes the container,
    // never the contents.
    expect(screen.getByTestId('studio-board').children.length).toBeGreaterThan(0);
  });
});
