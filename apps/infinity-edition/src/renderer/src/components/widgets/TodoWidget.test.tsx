// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoWidget.test.tsx — the wiring between the far view and the near one.
 *
 * Written because the report said « quand on sélectionne une cat sur la far
 * view, ça ne la sélectionne pas quand on zoom » while every piece had a green
 * test: the far selector set its own scope and nothing carried it to the tab
 * the near view opens on. The parts were right; nobody had exercised the seam.
 *
 * The shell is mocked away (its chrome is another test's subject) and the far
 * decision is a switch this test flips, so one mount can be looked at from
 * across the board and then up close.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));

const farState = vi.hoisted(() => ({ value: true }));
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => farState.value }));

import TodoWidget from './TodoWidget';
import { openTodoWidget, consumeTodoDeepLink } from '../../lib/plannerDeepLink';
import { resetTodoStore } from './todo/todoStore';
import { emptyTodoData } from './todo/todoShared';

const shell = {
  id: 'todo', x: 0, y: 0, width: 350, height: 460, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof TodoWidget>;

function fileOnDisk() {
  const data = emptyTodoData();
  data.wip = [{ id: 'w1', text: 'Existing', completed: false }];
  data.cats = [
    { key: 'wip', color: 'var(--accent)' },
    { key: 'perso', color: '#00e5ff' },
    { key: 'other', color: '#a855f7' },
    { key: 'c-site', label: 'Site web', color: '#ff9900' },
  ];
  data.lists = { 'c-site': [
    { id: 's1', text: 'Wireframe', completed: false, group: 'Maquette' },
    { id: 's2', text: 'Palette', completed: false, group: 'Maquette' },
    // A note is in no count and no far list (doc 170).
    { id: 'n1', text: 'A rule about the site', completed: false, kind: 'note' },
  ] };
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) } as never);
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

beforeEach(() => {
  resetTodoStore();
  vi.clearAllMocks();
  farState.value = true;
  fileOnDisk();
});

describe('TodoWidget — far ↔ near', () => {
  it('a list chosen from across the board is the tab open up close', async () => {
    const { rerender } = render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-far-count').textContent).toBe('4'));
    // Every list: four projects (one still empty counts, as on the board), three actions.
    expect(screen.getByTestId('todo-far-count-unit').textContent).toContain('3');

    fireEvent.click(screen.getByTestId('todo-far-scope'));
    fireEvent.click(screen.getByTestId('todo-far-option-c-site'));
    expect(screen.getByTestId('todo-far-count').textContent).toBe('2');

    // Back up close: the project that was chosen is open, by its steps, and
    // the composer speaks of it.
    farState.value = false;
    rerender(<TodoWidget {...shell} />);
    const composer = screen.getByPlaceholderText(/Site web/) as HTMLInputElement;
    expect(composer).toBeTruthy();
    const headers = await screen.findAllByTestId('todo-group-header');
    expect(headers.map(el => el.textContent)).toEqual(['Maquette0/2']);
  });

  it('"all lists" leaves the near tab where it was', async () => {
    const { rerender } = render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-far-count').textContent).toBe('4'));
    fireEvent.click(screen.getByTestId('todo-far-scope'));
    fireEvent.click(screen.getByTestId('todo-far-option-all'));
    farState.value = false;
    rerender(<TodoWidget {...shell} />);
    expect(screen.queryByPlaceholderText(/Site web/)).toBeNull();
  });

  it('flips to the tasks of the scope and completes one through the store', async () => {
    render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-far-count').textContent).toBe('4'));
    fireEvent.click(screen.getByTestId('todo-far-scope'));
    fireEvent.click(screen.getByTestId('todo-far-option-c-site'));
    fireEvent.click(screen.getByTestId('todo-far-toggle-tasks'));
    expect(screen.getAllByTestId('todo-far-task').map(el => el.textContent)).toEqual(['Wireframe', 'Palette']);

    await act(async () => {
      fireEvent.click(screen.getAllByTestId('todo-far-task-check')[0]!);
    });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const written = JSON.parse(vi.mocked(window.mnemo.dialog.writeFile).mock.calls[0]![1] as string);
    expect(written.lists['c-site'].find((x: { id: string }) => x.id === 's1').completed).toBe(true);
    // The completed one leaves the far list; the count follows.
    await waitFor(() => expect(screen.getAllByTestId('todo-far-task').map(el => el.textContent)).toEqual(['Palette']));
  });

  it('coming back up close closes the task list', async () => {
    const { rerender } = render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-far-count').textContent).toBe('4'));
    fireEvent.click(screen.getByTestId('todo-far-toggle-tasks'));
    expect(screen.getByTestId('todo-far-tasks')).toBeTruthy();
    farState.value = false;
    rerender(<TodoWidget {...shell} />);
    farState.value = true;
    rerender(<TodoWidget {...shell} />);
    expect(screen.queryByTestId('todo-far-tasks')).toBeNull();
    expect(screen.getByTestId('todo-far-count')).toBeTruthy();
  });
});

/**
 * "Open the backlog" from an arrival card. Field report, Tony, 2026-09-11:
 * « open backlog fonctionne mais n'affiche pas où se trouve la task ». The
 * card had named the list all along; the destination never travelled.
 *
 * The composer's placeholder names the open list, which is how these read the
 * active tab without reaching into state.
 */
describe('TodoWidget — landing on the list an agent wrote into', () => {
  beforeEach(() => { farState.value = false; });

  it('opens on that list when the window was CLOSED — read on mount', async () => {
    openTodoWidget('c-site');
    render(<TodoWidget {...shell} />);
    expect(await screen.findByPlaceholderText(/Site web/)).toBeTruthy();
  });

  it('moves an ALREADY OPEN window to it — heard on the event', async () => {
    render(<TodoWidget {...shell} />);
    // Nothing is for today in this file, so the first view is the projects.
    await screen.findByTestId('todo-projects');

    act(() => { openTodoWidget('c-site'); });

    expect(await screen.findByPlaceholderText(/Site web/)).toBeTruthy();
  });

  it('takes the destination from the EVENT when the stash is empty', async () => {
    // 🚨 The split this shape exists for: after an HMR swap the card can hold
    // one instance of the deep-link module and the widget another, so the card
    // writes into a stash nobody reads. The camera kept working because it is a
    // pure event; the tab did not, because it went through module state.
    render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-board-header')).toBeTruthy());
    consumeTodoDeepLink(); // whatever a previous case left: the stash is empty now

    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:open-todo', { detail: { listKey: 'c-site' } }));
    });

    expect(await screen.findByPlaceholderText(/Site web/)).toBeTruthy();
  });

  it('does not keep the stash loaded after an event-carried jump', async () => {
    // 🚨 Otherwise the destination fires twice: once now, once on the next
    // mount, moving a tab under someone who came back for another reason.
    render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-board-header')).toBeTruthy());
    openTodoWidget('c-site');
    await screen.findByPlaceholderText(/Site web/);
    expect(consumeTodoDeepLink()).toBeNull();
  });

  it('leaves the view alone when the sender names no list', async () => {
    // 🎭 A `changed` notice can span several lists or none. Sending someone to
    // a list nobody named would be the card inventing a destination.
    render(<TodoWidget {...shell} />);
    await screen.findByTestId('todo-projects');
    act(() => { openTodoWidget(); });
    expect(screen.getByTestId('todo-projects')).toBeTruthy();
    expect(screen.queryByTestId('todo-project-view')).toBeNull();
  });

  it('does NOT carry a destination forward when nobody consumed it', async () => {
    // 🚨 The stale-destination bug this shape exists to avoid, and it only
    // shows with NO widget mounted in between: the link is stashed, nothing
    // reads it, and the next plain "open the backlog" must not inherit it.
    openTodoWidget('c-site');
    openTodoWidget();
    render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-board-header')).toBeTruthy());
    // The claim is precise: it did NOT land on the stale list.
    expect(screen.queryByPlaceholderText(/Site web/)).toBeNull();
  });

  it('spends the destination once — a second visit does not move the tab again', async () => {
    // 🎭 Consumed, not peeked. A destination read twice is a tab that moves
    // under someone who came back for another reason.
    openTodoWidget('c-site');
    const { unmount } = render(<TodoWidget {...shell} />);
    await screen.findByPlaceholderText(/Site web/);
    unmount();

    render(<TodoWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('todo-board-header')).toBeTruthy());
    expect(screen.queryByPlaceholderText(/Site web/)).toBeNull();
  });
});

describe('TodoWidget — opening on a view (doc 170)', () => {
  beforeEach(() => { farState.value = false; });

  it('the voice\'s « what is to triage » lands on the triage view', async () => {
    render(<TodoWidget {...shell} />);
    await screen.findByTestId('todo-projects');
    act(() => { openTodoWidget(undefined, 'triage'); });
    await waitFor(() => expect(screen.getByTestId('todo-view-triage').getAttribute('aria-pressed')).toBe('true'));
  });
});

describe('TodoWidget — the far gauge counts the archive (doc 170 §10)', () => {
  it('reads done work tidied into the archive, like the overview tiles do', async () => {
    const data = emptyTodoData();
    data.wip = [{ id: 'w1', text: 'Existing', completed: false }];
    data.archive = [
      { task: { id: 'a1', text: 'Shipped', completed: true }, cat: 'wip' },
      { task: { id: 'a2', text: 'Not planned', completed: false }, cat: 'wip', reason: 'dropped' },
    ];
    vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) } as never);
    render(<TodoWidget {...shell} />);
    // One open, one done in the archive, the dropped one in nothing: 50 %.
    await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50'));
  });
});

describe('TodoWidget — the far view\'s doors (2026-10-23)', () => {
  it('a reading sets the near view and brings the camera to the window', async () => {
    const trips: unknown[] = [];
    const onFocus = (e: Event) => trips.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:focus-widget', onFocus);
    try {
      const { rerender } = render(<TodoWidget {...shell} />);
      fireEvent.click(await screen.findByTestId('todo-far-reading-triage'));
      expect(trips).toEqual([{ id: 'todo' }]);
      farState.value = false;
      rerender(<TodoWidget {...shell} />);
      // Nothing waits in triage here, so the view is its empty state: read the tab.
      await waitFor(() => expect(screen.getByTestId('todo-view-triage').getAttribute('aria-pressed')).toBe('true'));
    } finally {
      window.removeEventListener('mnemo:focus-widget', onFocus);
    }
  });

  it('ticks the next task from across the board', async () => {
    render(<TodoWidget {...shell} />);
    // Nothing for Today here: the first plain task is next.
    expect((await screen.findByTestId('todo-far-next')).textContent).toContain('Existing');
    await act(async () => { fireEvent.click(screen.getByTestId('todo-far-next-check')); });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls;
    const written = JSON.parse(calls[calls.length - 1]![1] as string);
    expect(written.wip.find((x: { id: string }) => x.id === 'w1')?.completed).toBe(true);
  });
});
