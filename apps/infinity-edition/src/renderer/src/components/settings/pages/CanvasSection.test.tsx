// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasSection.test.tsx — the endless board's switch (2026-11-14,
 * infinite-board-off-moves-windows).
 *
 * Turning the board OFF pulls every window, the decor and the pinned tasks
 * back on screen and saves those places (SpatialCanvas); turning it back on
 * gives nothing back. The switch flipped at once, so a click « to see » cost
 * the whole arrangement. OFF now asks; ON moves nothing and asks nothing.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CanvasSection from './CanvasSection';

const KEY = 'mnemo_canvas_unlocked';
const boardSwitch = () => screen.getByRole('switch', { name: /Endless board/ });

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('CanvasSection — the endless board', () => {
  it('asks before turning it off, and keeps it on when cancelled', () => {
    localStorage.setItem(KEY, 'on');
    render(<CanvasSection />);

    fireEvent.click(boardSwitch());
    const dialog = screen.getByRole('dialog', { name: 'Endless board' });
    expect(dialog).toHaveTextContent('Their current places are lost.');
    expect(localStorage.getItem(KEY)).toBe('on');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBe('on');
    expect(boardSwitch()).toHaveAttribute('aria-checked', 'true');
  });

  it('turns it off on the confirmation', () => {
    localStorage.setItem(KEY, 'on');
    render(<CanvasSection />);

    fireEvent.click(boardSwitch());
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));

    expect(localStorage.getItem(KEY)).toBe('off');
    expect(boardSwitch()).toHaveAttribute('aria-checked', 'false');
  });

  it('turns it on at once: nothing moves, so nothing is asked', () => {
    localStorage.setItem(KEY, 'off');
    render(<CanvasSection />);

    fireEvent.click(boardSwitch());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBe('on');
  });
});

/**
 * The question itself (SettingsConfirmDialog, shared with « Default
 * shortcuts » and « Reset appearance »): it opens on the answer that loses
 * nothing, and its keys stay its own.
 */
describe('the question before turning the board off', () => {
  it('opens on « Cancel »: Enter right after keeps the board', async () => {
    localStorage.setItem(KEY, 'on');
    const user = userEvent.setup();
    render(<CanvasSection />);

    await user.click(boardSwitch());
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBe('on');
  });

  it('keeps Escape to itself: a window listener (the solo view\'s way out) never hears it', () => {
    // Second pass, 2026-11-14: SpatialCanvas leaves the solo view on an
    // Escape heard on window. Its listener came first, so one Escape closed
    // the question AND brought the whole board back.
    localStorage.setItem(KEY, 'on');
    const board = vi.fn();
    window.addEventListener('keydown', board);
    try {
      render(<CanvasSection />);
      fireEvent.click(boardSwitch());
      // A real key goes to the focused element, here « Cancel ».
      fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' });

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(localStorage.getItem(KEY)).toBe('on');
      expect(board).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', board);
    }
  });
});
