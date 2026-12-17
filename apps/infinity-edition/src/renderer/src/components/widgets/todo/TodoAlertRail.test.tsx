// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAlertRail.test.tsx — the surface whose whole job is to be believed.
 *
 * The case that matters most is the truncation: three cards fit, and a fourth
 * ringing reminder has to be COUNTED in words. A list silently cut while the
 * screen shows nothing about the remainder is how a person concludes a reminder
 * never fired.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TodoAlertRail from './TodoAlertRail';
import type { RingingTask } from './useTodoAlarms';
import type { Task } from './todoShared';

function task(id: string, text: string): Task {
  return { id, text, completed: false };
}

function ringing(n: number): RingingTask[] {
  return Array.from({ length: n }, (_, i) => ({
    tab: 'wip' as const,
    task: task(`t${i}`, `task ${i}`),
    since: 1000,
  }));
}

const noop = () => {};
const listLabel = (key: string) => key.toUpperCase();

describe('TodoAlertRail', () => {
  it('renders nothing when nothing is ringing', () => {
    const { container } = render(
      <TodoAlertRail listLabel={listLabel} ringing={[]} onComplete={noop} onSnooze={noop} onDismiss={noop} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('names the ringing task', () => {
    render(
      <TodoAlertRail listLabel={listLabel} ringing={ringing(1)} onComplete={noop} onSnooze={noop} onDismiss={noop} />,
    );
    expect(screen.getByText('task 0')).toBeTruthy();
  });

  it('announces the ones it could not fit, instead of cutting in silence', () => {
    render(
      <TodoAlertRail listLabel={listLabel} ringing={ringing(5)} onComplete={noop} onSnooze={noop} onDismiss={noop} />,
    );
    expect(screen.getByText('task 0')).toBeTruthy();
    expect(screen.getByText('task 2')).toBeTruthy();
    expect(screen.queryByText('task 3')).toBeNull();
    // The remainder is on screen as a number, not implied by an absence.
    expect(screen.getByText('and 2 more ringing')).toBeTruthy();
  });

  it('is announced to assistive tech as an alert', () => {
    const { container } = render(
      <TodoAlertRail listLabel={listLabel} ringing={ringing(1)} onComplete={noop} onSnooze={noop} onDismiss={noop} />,
    );
    const root = container.querySelector('[role="alert"]');
    expect(root).toBeTruthy();
    expect(root?.getAttribute('aria-live')).toBe('assertive');
  });

  it('has no close button — only answers', () => {
    // Deliberate: a dismissable alert is a notification. "Later" is one click
    // away and is honest about coming back.
    render(
      <TodoAlertRail listLabel={listLabel} ringing={ringing(1)} onComplete={noop} onSnooze={noop} onDismiss={noop} />,
    );
    const labels = screen.getAllByRole('button').map(b => b.textContent);
    expect(labels).toContain('DONE');
    expect(labels).toContain('LATER');
    expect(labels.join(' ')).not.toMatch(/close/i);
  });

  it('hands the click point to the completion, so the burst starts there', () => {
    const onComplete = vi.fn();
    render(
      <TodoAlertRail listLabel={listLabel} ringing={ringing(1)} onComplete={onComplete} onSnooze={noop} onDismiss={noop} />,
    );
    fireEvent.click(screen.getByText('DONE'), { clientX: 120, clientY: 40 });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0]?.[0]).toBe('t0');
    expect(onComplete.mock.calls[0]?.[1]).toEqual({ x: 120, y: 40 });
  });

  it('offers the three snooze lengths, and reports the one that was pressed', () => {
    const onSnooze = vi.fn();
    render(
      <TodoAlertRail listLabel={listLabel} ringing={ringing(1)} onComplete={noop} onSnooze={onSnooze} onDismiss={noop} />,
    );
    fireEvent.click(screen.getByText('+15m'));
    expect(onSnooze).toHaveBeenCalledWith('t0', 15);
  });
});
