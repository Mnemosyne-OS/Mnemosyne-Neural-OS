// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoFar.test.tsx — the distance view says a few things, and none of them is
 * allowed to be invented.
 *
 * The case that earns its keep is `open: null`: a zero painted over a backlog
 * that has not been read yet is the most convincing kind of wrong, because it
 * reads as "nothing left to do". Its twin is `pct: null`: "0 % done" over an
 * empty list reads as a backlog nobody has started.
 *
 * The add button follows the vault pad's rule: it is RENDERED only when there
 * is a file to write to. From a distance a disabled control and a live one look
 * the same, and a press that does nothing reads as a broken widget.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TodoFar from './TodoFar';
import { FAR_ALL } from './todoFarModel';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

const options = [
  { key: 'wip', label: 'WIP', color: 'var(--accent)', open: 4 },
  { key: 'perso', label: 'Perso', color: '#00e5ff', open: 3 },
];

const base = {
  scope: FAR_ALL,
  options,
  onScope: vi.fn(),
  open: 7,
  pct: 42,
  pinned: 0,
  ringingText: null as string | null,
  ringingCount: 0,
  nextIn: null as string | null,
  t,
};

describe('TodoFar', () => {
  it('shows how much is left over every list, and says so', () => {
    render(<TodoFar {...base} />);
    expect(screen.getByTestId('todo-far-count').textContent).toBe('7');
    expect(screen.getByTestId('todo-far-scope').textContent).toContain('todo.far.all');
  });

  it('names the one list it was narrowed to', () => {
    render(<TodoFar {...base} scope="perso" open={3} pct={0} />);
    expect(screen.getByTestId('todo-far-scope').textContent).toContain('Perso');
    expect(screen.getByTestId('todo-far-count').textContent).toBe('3');
  });

  it('counts projects over every list, with the actions under them', () => {
    render(<TodoFar {...base} open={118} projects={16} />);
    expect(screen.getByTestId('todo-far-count').textContent).toBe('16');
    expect(screen.getByTestId('todo-far-count-unit').textContent).toBe('todo.far.tasksActions:{"open":118}');
  });

  it('counts actions in one list, even when it knows the projects', () => {
    render(<TodoFar {...base} scope="perso" open={3} projects={16} />);
    expect(screen.getByTestId('todo-far-count').textContent).toBe('3');
    expect(screen.getByTestId('todo-far-count-unit').textContent).toBe('todo.far.actions');
  });

  it('waits with a dash, not a project count, while the file is unread', () => {
    render(<TodoFar {...base} open={null} projects={null} pct={null} />);
    expect(screen.getByTestId('todo-far-count').textContent).toBe('—');
    expect(screen.queryByTestId('todo-far-count-unit')).toBeNull();
  });

  it('shows the SHORT "every list" label in the pill, and the full one on hover', () => {
    render(<TodoFar {...base} />);
    const pill = screen.getByTestId('todo-far-scope');
    // The pill's own font is wide and small — "todo.far.all" ("Toutes les
    // listes" in French) is what ran off the edge in the field. The compact
    // key stands in the pill; the sentence one hover away.
    expect(pill.textContent).toContain('todo.far.allShort');
    expect(pill.getAttribute('title')).toBe('todo.far.all');
  });

  it('waits with a dash rather than claiming an empty backlog', () => {
    render(<TodoFar {...base} open={null} pct={null} />);
    expect(screen.getByTestId('todo-far-count').textContent).toBe('—');
    expect(screen.queryByTestId('todo-far-pct')).toBeNull();
  });

  it('says zero once it actually knows', () => {
    render(<TodoFar {...base} open={0} pct={100} />);
    expect(screen.getByTestId('todo-far-count').textContent).toBe('0');
  });

  describe('the completion rate', () => {
    it('shows the rate it was given: the exact value and a segmented gauge', () => {
      render(<TodoFar {...base} pct={42} />);
      const gauge = screen.getByRole('progressbar');
      expect(gauge.getAttribute('aria-valuenow')).toBe('42');
      expect(gauge.getAttribute('aria-label')).toBe('todo.far.pctDone:{"pct":42}');
      expect(screen.getByTestId('todo-far-pct-value').textContent).toBe('42%');
      // 42 % of sixteen blocks is seven lit, nine dark — the theatre follows the number.
      expect(gauge.querySelectorAll('[data-lit="true"]').length).toBe(7);
      expect(gauge.querySelectorAll('[data-lit="false"]').length).toBe(9);
      // « plus pro » (2026-10-23): no rank word, no blinking cursor.
      expect(screen.queryByTestId('todo-far-rank')).toBeNull();
      expect(document.querySelector('.todo-arcade-cursor')).toBeNull();
    });

    it('shows nothing when there is nothing to rate', () => {
      const { container } = render(<TodoFar {...base} open={0} pct={null} pinned={0} />);
      expect(screen.queryByTestId('todo-far-pct')).toBeNull();
      expect(container.textContent).not.toContain('%');
    });

    it('does say 0 % when that is the measured truth', () => {
      render(<TodoFar {...base} pct={0} />);
      expect(screen.getByTestId('todo-far-pct-value').textContent).toBe('0%');
      expect(screen.getByRole('progressbar').querySelectorAll('[data-lit="true"]').length).toBe(0);
    });

    it('lights every block at 100 %', () => {
      render(<TodoFar {...base} open={0} pct={100} />);
      expect(screen.getByRole('progressbar').querySelectorAll('[data-lit="false"]').length).toBe(0);
    });
  });

  describe('choosing what to count', () => {
    it('opens a menu on the body with every list and "all", and picks one', () => {
      const onScope = vi.fn();
      render(<TodoFar {...base} onScope={onScope} />);
      expect(screen.queryByTestId('todo-far-menu')).toBeNull();
      fireEvent.click(screen.getByTestId('todo-far-scope'));
      const menu = screen.getByTestId('todo-far-menu');
      // Out of the plane: a menu painted at 40% zoom is three pixels a row.
      expect(menu.parentElement).toBe(document.body);
      expect(screen.getByTestId('todo-far-option-all').getAttribute('aria-selected')).toBe('true');
      expect(screen.getByTestId('todo-far-option-wip').textContent).toContain('WIP');
      // The "all" row totals the open counts of the lists it stands for.
      expect(screen.getByTestId('todo-far-option-all').textContent).toContain('7');

      fireEvent.click(screen.getByTestId('todo-far-option-perso'));
      expect(onScope).toHaveBeenCalledWith('perso');
      expect(screen.queryByTestId('todo-far-menu')).toBeNull();
    });

    it('draws a dash per list, and no total, while the file is unread', () => {
      // 🎭 The big number already refused to invent a figure before the first
      // read, and the menu behind it did not: it counted an empty task list and
      // drew a confident `0` against every list, right beside that `—`. One
      // screen, two answers about the same data, and the wrong one is the
      // reassuring one.
      const unread = options.map(o => ({ ...o, open: null }));
      render(<TodoFar {...base} options={unread} open={null} pct={null} />);
      fireEvent.click(screen.getByTestId('todo-far-scope'));

      expect(screen.getByTestId('todo-far-option-wip').textContent).toContain('—');
      expect(screen.getByTestId('todo-far-option-wip').textContent).not.toContain('0');
      // And the total is unknown too: summing what is known and calling it
      // "all" is the same fabrication one level up.
      expect(screen.getByTestId('todo-far-option-all').textContent).toContain('—');
    });

    it('will not total the lists when only SOME of them have been read', () => {
      const half = [{ ...options[0]!, open: 4 }, { ...options[1]!, open: null }];
      render(<TodoFar {...base} options={half} />);
      fireEvent.click(screen.getByTestId('todo-far-scope'));

      const all = screen.getByTestId('todo-far-option-all').textContent ?? '';
      expect(all, 'a partial sum presented as the whole').toContain('—');
      expect(all).not.toContain('4');
    });

    it('goes back to every list from one of them', () => {
      const onScope = vi.fn();
      render(<TodoFar {...base} scope="wip" onScope={onScope} />);
      fireEvent.click(screen.getByTestId('todo-far-scope'));
      expect(screen.getByTestId('todo-far-option-wip').getAttribute('aria-selected')).toBe('true');
      fireEvent.click(screen.getByTestId('todo-far-option-all'));
      expect(onScope).toHaveBeenCalledWith(FAR_ALL);
    });

    it('closes on a press outside — pointerdown, the one event the plane lets through', () => {
      render(<TodoFar {...base} />);
      fireEvent.click(screen.getByTestId('todo-far-scope'));
      expect(screen.getByTestId('todo-far-menu')).toBeTruthy();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByTestId('todo-far-menu')).toBeNull();
    });
  });

  it('says nothing about pins or alarms when there are none', () => {
    render(<TodoFar {...base} pct={null} />);
    // Absent, not zero: a "0" beside a pin icon reads as a broken feature.
    expect(screen.getByTestId('todo-far').textContent).not.toMatch(/0/);
  });

  it('shows the pin count and the next ring when there are some', () => {
    render(<TodoFar {...base} pinned={2} nextIn="12m 04s" />);
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('12m 04s')).toBeTruthy();
  });

  it('gives the whole card over to a ringing task', () => {
    render(<TodoFar {...base} ringingCount={1} ringingText="Call the notary" />);
    expect(screen.getByText('Call the notary')).toBeTruthy();
    // The count is no longer the headline: something is ringing.
    expect(screen.queryByTestId('todo-far-count')).toBeNull();
    expect(screen.queryByTestId('todo-far-scope')).toBeNull();
  });

  it('counts the ringing tasks it did not name', () => {
    render(<TodoFar {...base} ringingCount={3} ringingText="Call the notary" />);
    expect(screen.getByText('todo.ringMore:{"count":2}')).toBeTruthy();
  });

  describe('the add button', () => {
    it('is there, and opens the composer, once the file has been read', () => {
      const onAdd = vi.fn();
      render(<TodoFar {...base} canAdd onAdd={onAdd} />);
      fireEvent.click(screen.getByTestId('todo-far-add'));
      expect(onAdd).toHaveBeenCalledTimes(1);
      // The short verb in the button, the whole act in its title.
      expect(screen.getByText('todo.far.submit')).toBeTruthy();
      expect(screen.getByTestId('todo-far-add').getAttribute('title')).toBe('todo.far.add');
    });

    it('is not rendered at all while there is nothing to write to', () => {
      const onAdd = vi.fn();
      render(<TodoFar {...base} open={null} pct={null} canAdd={false} onAdd={onAdd} />);
      expect(screen.queryByTestId('todo-far-add')).toBeNull();
    });

    it('is not rendered without a handler either — a target that leads nowhere', () => {
      render(<TodoFar {...base} canAdd />);
      expect(screen.queryByTestId('todo-far-add')).toBeNull();
    });

    it('steps aside while a task is ringing: the alarm owns the card', () => {
      render(<TodoFar {...base} canAdd onAdd={vi.fn()} ringingCount={1} ringingText="Call the notary" />);
      expect(screen.queryByTestId('todo-far-add')).toBeNull();
    });
  });

  it('draws the count larger than the label, before and after the box is measured', () => {
    render(<TodoFar {...base} />);
    const count = screen.getByTestId('todo-far-count');
    const label = screen.getByTestId('todo-far-scope');
    // jsdom never measures, so this is the fallback unit — and the fallback must
    // still produce a legible size, never the zero an unmeasured box would give.
    const countPx = parseFloat(count.style.fontSize);
    const labelPx = parseFloat(label.style.fontSize);
    expect(countPx).toBeGreaterThan(60);
    expect(countPx).toBeGreaterThan(labelPx * 3);
  });

  describe('the tasks, from over here', () => {
    const tasks = [
      { id: 'a', text: 'Wireframe', group: 'Maquette', color: 'var(--accent)' },
      { id: 'b', text: 'Palette', group: 'Maquette', color: 'var(--accent)' },
      { id: 'c', text: 'Intégration', group: 'Build', color: '#00e5ff' },
      { id: 'd', text: 'Facture', color: '#00e5ff' },
    ];

    it('offers the flip only once the file has been read', () => {
      const { rerender } = render(<TodoFar {...base} open={null} pct={null} onToggleTasks={vi.fn()} />);
      expect(screen.queryByTestId('todo-far-toggle-tasks')).toBeNull();
      rerender(<TodoFar {...base} onToggleTasks={vi.fn()} />);
      expect(screen.getByTestId('todo-far-toggle-tasks').getAttribute('aria-pressed')).toBe('false');
    });

    it('flips on the button, and shows the count by default', () => {
      const onToggleTasks = vi.fn();
      render(<TodoFar {...base} tasks={tasks} onToggleTasks={onToggleTasks} />);
      expect(screen.getByTestId('todo-far-count')).toBeTruthy();
      expect(screen.queryByTestId('todo-far-tasks')).toBeNull();
      fireEvent.click(screen.getByTestId('todo-far-toggle-tasks'));
      expect(onToggleTasks).toHaveBeenCalledTimes(1);
    });

    it('draws the open tasks in order under their steps, with the selector still on top', () => {
      render(<TodoFar {...base} tasks={tasks} tasksOpen onToggleTasks={vi.fn()} onToggleTask={vi.fn()} />);
      expect(screen.queryByTestId('todo-far-count')).toBeNull();
      expect(screen.getByTestId('todo-far-toggle-tasks').getAttribute('aria-pressed')).toBe('true');
      expect(screen.getAllByTestId('todo-far-task').map(el => el.textContent)).toEqual(['Wireframe', 'Palette', 'Intégration', 'Facture']);
      // One header per step, where the step changes — the ungrouped task has none.
      expect(screen.getAllByTestId('todo-far-group').map(el => el.textContent)).toEqual(['Maquette', 'Build']);
      expect(screen.getByTestId('todo-far-scope')).toBeTruthy();
    });

    it('completes a task from its checkbox', () => {
      const onToggleTask = vi.fn();
      render(<TodoFar {...base} tasks={tasks} tasksOpen onToggleTasks={vi.fn()} onToggleTask={onToggleTask} />);
      fireEvent.click(screen.getAllByTestId('todo-far-task-check')[2]!);
      expect(onToggleTask.mock.calls[0]?.[0]).toBe('c');
    });

    it('says there is nothing left rather than showing a blank box', () => {
      render(<TodoFar {...base} open={0} pct={100} tasks={[]} tasksOpen onToggleTasks={vi.fn()} />);
      expect(screen.getByTestId('todo-far-tasks-empty').textContent).toBe('todo.far.noOpen');
    });

    it('draws a task row at least as large as the count label', () => {
      render(<TodoFar {...base} tasks={tasks} tasksOpen onToggleTasks={vi.fn()} />);
      const row = screen.getAllByTestId('todo-far-task')[0]!;
      const text = row.lastElementChild as HTMLElement;
      expect(parseFloat(text.style.fontSize)).toBeGreaterThanOrEqual(12);
    });

    it('steps aside while a task is ringing', () => {
      render(<TodoFar {...base} tasks={tasks} tasksOpen onToggleTasks={vi.fn()} ringingCount={1} ringingText="Call" />);
      expect(screen.queryByTestId('todo-far-tasks')).toBeNull();
      expect(screen.queryByTestId('todo-far-toggle-tasks')).toBeNull();
    });
  });
});

describe('TodoFar — the day and what comes next (2026-10-23)', () => {
  it('draws nothing of the day while the counts are unread', () => {
    render(<TodoFar {...base} counts={null} next={null} />);
    expect(screen.queryByTestId('todo-far-readings')).toBeNull();
    expect(screen.queryByTestId('todo-far-next')).toBeNull();
  });

  it('each reading is a door to its view', () => {
    const onDoor = vi.fn();
    render(<TodoFar {...base} counts={{ today: 4, overdue: 1, triage: 2 }} onDoor={onDoor} />);
    expect(screen.getByTestId('todo-far-reading-today').textContent).toContain('4');
    fireEvent.click(screen.getByTestId('todo-far-reading-overdue'));
    fireEvent.click(screen.getByTestId('todo-far-reading-triage'));
    expect(onDoor.mock.calls.map(c => c[0])).toEqual(['today', 'triage']);
  });

  it('ticks the next task, and its text opens it', () => {
    const onToggleTask = vi.fn();
    const onOpenNext = vi.fn();
    render(<TodoFar {...base} next={{ id: 'n1', num: 12, text: 'Call the bank', color: '#f00' }} onToggleTask={onToggleTask} onOpenNext={onOpenNext} />);
    expect(screen.getByTestId('todo-far-next').textContent).toContain('#12');
    fireEvent.click(screen.getByTestId('todo-far-next-check'));
    expect(onToggleTask.mock.calls[0]?.[0]).toBe('n1');
    fireEvent.click(screen.getByTestId('todo-far-next-open'));
    expect(onOpenNext).toHaveBeenCalledTimes(1);
  });

  it('offers the full-screen overview only once the file is read', () => {
    const onOverview = vi.fn();
    const { rerender } = render(<TodoFar {...base} open={null} onOverview={onOverview} />);
    expect(screen.queryByTestId('todo-far-overview')).toBeNull();
    rerender(<TodoFar {...base} onOverview={onOverview} />);
    fireEvent.click(screen.getByTestId('todo-far-overview'));
    expect(onOverview).toHaveBeenCalledTimes(1);
  });
});
