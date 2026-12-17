// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoPinCard.test.tsx — the card is a VIEW of the task, and its alarm line
 * only ever says something true.
 *
 * The four states of that one line are the whole test: no alarm (silence), an
 * alarm that is off (say so), a countdown, and "ringing now". A countdown
 * printed under a switch that is off is the card contradicting itself, and it
 * is the failure this feature would most plausibly ship with.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TodoPinCard from './TodoPinCard';
import { makeAlarm } from './todoAlarm';
import { UNIT_MS, type Task } from './todoShared';

const NOW = 1_700_000_000_000;

function task(patch: Partial<Task> = {}): Task {
  return {
    id: 'a',
    text: 'Write the release notes',
    completed: false,
    pin: { x: 10, y: 20, scale: 1, rot: 0, locked: false },
    ...patch,
  };
}

const handlers = {
  onMove: () => {},
  onScale: () => {},
  onRotate: () => {},
  onToggleLock: () => {},
  onUnpin: () => {},
  onComplete: () => {},
  onSnooze: () => {},
  onDismissRing: () => {},
  onToggleAlarm: () => {},
};

function view(t: Task, ringing = false) {
  return render(
    <TodoPinCard listLabel="WIP" task={t} ringing={ringing} now={NOW} {...handlers} />,
  );
}

describe('TodoPinCard', () => {
  it('shows the task text and the list it came from', () => {
    view(task());
    expect(screen.getByText('Write the release notes')).toBeTruthy();
    expect(screen.getByText('WIP')).toBeTruthy();
  });

  it('renders nothing for an unpinned task', () => {
    const { container } = view(task({ pin: undefined }));
    expect(container.firstChild).toBeNull();
  });

  it('says nothing about alarms when there is no alarm', () => {
    view(task());
    expect(screen.queryByText(/reminder/i)).toBeNull();
    expect(screen.queryByText(/^in /)).toBeNull();
  });

  it('counts down to the next ring', () => {
    const alarm = makeAlarm(30, 'minute', NOW - 10 * UNIT_MS.minute);
    view(task({ alarm }));
    // 30 minutes from the anchor, ten of them already gone.
    expect(screen.getByText('in 20m 00s')).toBeTruthy();
  });

  it('says the reminder is OFF rather than counting down to nothing', () => {
    const alarm = { ...makeAlarm(30, 'minute', NOW), enabled: false };
    view(task({ alarm }));
    expect(screen.getByText('reminder off')).toBeTruthy();
    expect(screen.queryByText(/^in /)).toBeNull();
  });

  it('says it is ringing, and offers the answers on the card itself', () => {
    const alarm = makeAlarm(5, 'minute', NOW - UNIT_MS.hour);
    view(task({ alarm }), true);
    expect(screen.getByText('ringing now')).toBeTruthy();
    const labels = screen.getAllByRole('button').map(b => b.textContent);
    expect(labels).toContain('+5m');
    expect(labels).toContain('LATER');
  });

  it('hands the click point to the completion so the burst starts on the card', () => {
    const onComplete = vi.fn();
    render(
      <TodoPinCard listLabel="WIP" task={task()} ringing={false} now={NOW} {...handlers} onComplete={onComplete} />,
    );
    fireEvent.click(screen.getByText('DONE'), { clientX: 300, clientY: 220 });
    expect(onComplete).toHaveBeenCalledWith({ x: 300, y: 220 });
  });

  it('offers to reopen a finished task rather than pretending it is still open', () => {
    view(task({ completed: true }));
    expect(screen.getByText('REOPEN')).toBeTruthy();
  });
});
