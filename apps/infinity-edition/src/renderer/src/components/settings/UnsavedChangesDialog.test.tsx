// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * UnsavedChangesDialog.test.tsx — Escape answers the leave question, and only
 * it (second pass, 2026-11-14).
 *
 * SpatialCanvas leaves the solo view on an Escape heard on window, and its
 * listener was there first: with Settings in solo, one Escape to stay on the
 * page also brought the whole board back.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import UnsavedChangesDialog from './UnsavedChangesDialog';

afterEach(() => cleanup());

/** A window listener in the bubble phase, registered before the dialog, as the board's. */
function withBoardListener(run: (board: ReturnType<typeof vi.fn>) => void): void {
  const board = vi.fn();
  window.addEventListener('keydown', board);
  try {
    run(board);
  } finally {
    window.removeEventListener('keydown', board);
  }
}

describe('UnsavedChangesDialog', () => {
  it('stays on the page on Escape, and nothing below the dialog hears the key', () => {
    withBoardListener(board => {
      const onCancel = vi.fn();
      render(<UnsavedChangesDialog saving={false} onSave={vi.fn()} onDiscard={vi.fn()} onCancel={onCancel} />);

      // A real key goes to the focused element, here « Save ».
      fireEvent.keyDown(screen.getByTestId('settings-leave-save'), { key: 'Escape' });

      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(board).not.toHaveBeenCalled();
    });
  });

  it('keeps Escape while the save runs: nobody leaves, and the board does not hear it either', () => {
    withBoardListener(board => {
      const onCancel = vi.fn();
      render(<UnsavedChangesDialog saving onSave={vi.fn()} onDiscard={vi.fn()} onCancel={onCancel} />);

      fireEvent.keyDown(screen.getByTestId('settings-leave-dialog'), { key: 'Escape' });

      expect(onCancel).not.toHaveBeenCalled();
      expect(board).not.toHaveBeenCalled();
    });
  });
});
