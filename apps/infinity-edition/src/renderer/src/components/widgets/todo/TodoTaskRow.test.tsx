// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A note's row has no box: pressing it never asks to tick it (doc 170). The
 * store refuses too (todoActionsRules), and each of the two guards is held
 * here on its own, so neither can go without a test noticing.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TodoTaskRow from './TodoTaskRow';
import type { Task } from './todoShared';

const props = (task: Task) => ({
  task, isExpanded: false, ringing: false, now: 0,
  onToggleComplete: vi.fn(), onStartEdit: vi.fn(), onToggleExpand: vi.fn(),
  onTogglePin: vi.fn(), onOpenAlarm: vi.fn(), onContextMenu: vi.fn(),
});

describe('TodoTaskRow', () => {
  it('a note does not ask to be ticked when pressed', () => {
    const p = props({ id: 'n', text: 'A rule', completed: false, kind: 'note' });
    render(<TodoTaskRow {...p} />);
    fireEvent.click(screen.getByText('A rule'));
    expect(p.onToggleComplete).not.toHaveBeenCalled();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('a task does', () => {
    const p = props({ id: 'a', text: 'A task', completed: false, num: 3 });
    render(<TodoTaskRow {...p} />);
    fireEvent.click(screen.getByText('A task'));
    expect(p.onToggleComplete).toHaveBeenCalledWith('a', expect.anything());
  });
});
