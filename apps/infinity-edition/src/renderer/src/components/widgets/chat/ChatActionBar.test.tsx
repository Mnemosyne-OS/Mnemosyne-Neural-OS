// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatActionBar.test.tsx — the three conversation actions, one click above the
 * composer, named in words, explained on hover.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ChatActionBar } from './ChatActionBar';

const t = (k: string): string => k;

describe('ChatActionBar', () => {
  beforeEach(() => { localStorage.removeItem('mnemo:chat_actions_folded'); });

  it('shows the three actions by name and runs the one clicked', () => {
    const onPlanTasks = vi.fn();
    render(<ChatActionBar t={t} onExtractFacts={vi.fn()} onPlanTasks={onPlanTasks} onAskOps={vi.fn()} />);
    expect(screen.getByTestId('chat-action-facts')).toHaveTextContent('chat.actions.facts');
    expect(screen.getByTestId('chat-action-ops')).toHaveTextContent('chat.actions.ops');
    fireEvent.click(screen.getByTestId('chat-action-tasks'));
    expect(onPlanTasks).toHaveBeenCalledTimes(1);
  });

  it('memory off: no « remember the facts », the other two stay', () => {
    render(<ChatActionBar t={t} onPlanTasks={vi.fn()} onAskOps={vi.fn()} />);
    expect(screen.queryByTestId('chat-action-facts')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-action-tasks')).toBeInTheDocument();
  });

  it('a running action says so and cannot be pressed twice', () => {
    const onAskOps = vi.fn();
    render(<ChatActionBar t={t} onAskOps={onAskOps} isPlanningOps />);
    const btn = screen.getByTestId('chat-action-ops');
    expect(btn).toHaveTextContent('chat.ops.buttonBusy');
    expect(btn).toBeDisabled();
  });

  it('an answer still arriving disables the row', () => {
    render(<ChatActionBar t={t} onPlanTasks={vi.fn()} disabled />);
    expect(screen.getByTestId('chat-action-tasks')).toBeDisabled();
  });

  it('nothing to offer renders nothing', () => {
    const { container } = render(<ChatActionBar t={t} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('hovering explains what the action does', () => {
    vi.useFakeTimers();
    try {
      render(<ChatActionBar t={t} onPlanTasks={vi.fn()} />);
      fireEvent.mouseEnter(screen.getByTestId('chat-action-tasks'));
      act(() => { vi.advanceTimersByTime(400); });
      expect(screen.getByRole('tooltip')).toHaveTextContent('chat.planTasksHint');
      expect(screen.getByRole('tooltip')).toHaveTextContent('chat.actions.tasks');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the action panel folds', () => {
  it('folding hides the actions and is remembered', () => {
    localStorage.removeItem('mnemo:chat_actions_folded');
    const { unmount } = render(<ChatActionBar t={t} onPlanTasks={vi.fn()} />);
    fireEvent.click(screen.getByTestId('chat-action-fold'));
    expect(screen.queryByTestId('chat-action-tasks')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-action-fold')).toHaveAttribute('aria-expanded', 'false');
    unmount();
    render(<ChatActionBar t={t} onPlanTasks={vi.fn()} />);
    expect(screen.queryByTestId('chat-action-tasks')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('chat-action-fold'));
    expect(screen.getByTestId('chat-action-tasks')).toBeInTheDocument();
  });
});

describe('the actions hold on one line', () => {
  it('never wraps, each chip truncates instead', () => {
    localStorage.removeItem('mnemo:chat_actions_folded');
    render(<ChatActionBar t={t} onExtractFacts={vi.fn()} onPlanTasks={vi.fn()} onAskOps={vi.fn()} />);
    const chip = screen.getByTestId('chat-action-facts');
    expect(chip.parentElement).toHaveStyle({ flexWrap: 'nowrap' });
    expect(chip).toHaveStyle({ whiteSpace: 'nowrap', minWidth: '0px' });
  });
});
