// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoBoard.test.tsx — the redesigned backlog, mounted whole (doc 170).
 *
 * The widget is mounted with its real store on a file read through the
 * mocked bridge, and each case drives a gesture the screen offers and reads
 * the FILE that was written: a triage that looked accepted on screen but kept
 * the flag on disk would be a list that never drains.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';

vi.mock('../WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));
vi.mock('../../../hooks/useFarView', () => ({ useFarView: () => false }));

import TodoWidget from '../TodoWidget';
import { resetTodoStore } from './todoStore';
import { emptyTodoData, type Task, type TodoData } from './todoShared';

const shell = {
  id: 'todo', x: 0, y: 0, width: 360, height: 480, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof TodoWidget>;

const DAY = 86_400_000;

function onDisk(data: TodoData) {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) } as never);
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

/** The last file the store wrote, parsed. */
function written(): TodoData {
  const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls;
  return JSON.parse(calls[calls.length - 1]![1] as string) as TodoData;
}

function allWritten(d: TodoData): Task[] {
  return [...d.wip, ...d.perso, ...d.other, ...Object.values(d.lists ?? {}).flat()];
}

function file(): TodoData {
  const now = Date.now();
  const data = emptyTodoData();
  data.wip = [
    { id: 'w1', text: 'Plain old task', completed: false, createdAt: now - 45 * DAY },
    { id: 'w2', text: 'Fresh task', completed: false, createdAt: now - DAY },
  ];
  data.cats = [
    { key: 'wip', color: 'var(--accent)' },
    { key: 'perso', color: '#00e5ff' },
    { key: 'other', color: '#a855f7' },
    { key: 'c-octave', label: 'Octave', color: '#ff9900' },
  ];
  data.lists = {
    'c-octave': [
      { id: 'o1', text: 'Measure first', completed: true, group: 'Step 1', createdAt: now - DAY },
      { id: 'o2', text: 'Census', completed: true, group: 'Step 1', createdAt: now - DAY },
      { id: 'o3', text: 'Run the bench', completed: false, group: 'Step 2', createdAt: now - DAY },
      { id: 'n1', text: 'Never trust the 3 %', completed: false, kind: 'note', group: 'Step 1', createdAt: now - DAY },
      {
        id: 'a1', text: 'Agent filed this', completed: false, group: 'Step 2', createdAt: now - DAY,
        triage: true, origin: { by: 'agent', name: 'Claude Code' },
      },
    ],
  };
  return data;
}

beforeEach(() => {
  resetTodoStore();
  vi.clearAllMocks();
  onDisk(file());
});

describe('the first view', () => {
  it('opens on the projects when nothing is for today, never on an empty default', async () => {
    render(<TodoWidget {...shell} />);
    expect(await screen.findByTestId('todo-projects')).toBeTruthy();
    // Notes are in no count: Octave has 2 open (o3, a1), not 3.
    const octave = await screen.findByText('Octave');
    expect(octave.closest('[data-testid="todo-project"]')?.textContent).toMatch(/2/);
  });

  it('opens on Today when something is in progress, and its empty state counts what exists', async () => {
    const data = file();
    data.wip[1] = { ...data.wip[1]!, status: 'doing' };
    onDisk(data);
    render(<TodoWidget {...shell} />);
    const today = await screen.findByTestId('todo-today');
    expect(within(today).getByText(/Fresh task/)).toBeTruthy();
  });
});

describe('a project, by its steps', () => {
  it('folds a finished step, keeps notes apart, and numbers every task', async () => {
    render(<TodoWidget {...shell} />);
    fireEvent.click(await screen.findByText('Octave'));
    await screen.findByTestId('todo-project-view');
    const headers = screen.getAllByTestId('todo-group-header');
    expect(headers.map(h => h.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    // Step 1 is done: folded, its tasks not drawn; the note is behind its own toggle.
    expect(screen.queryByText('Measure first')).toBeNull();
    expect(screen.queryByText('Never trust the 3 %')).toBeNull();
    fireEvent.click(screen.getByTestId('todo-notes-toggle'));
    expect(screen.getByText('Never trust the 3 %')).toBeTruthy();
    // Every row carries its number.
    expect(screen.getAllByTestId('todo-row-num').every(el => /^#\d+$/.test(el.textContent ?? ''))).toBe(true);
  });
});

describe('triage', () => {
  it('lists what an agent filed and « keep » clears the flag ON DISK', async () => {
    render(<TodoWidget {...shell} />);
    await screen.findByTestId('todo-projects');
    fireEvent.click(screen.getByTestId('todo-view-triage'));
    const view = await screen.findByTestId('todo-triage');
    expect(within(view).getByText(/Agent filed this/)).toBeTruthy();
    await act(async () => { fireEvent.click(within(view).getByTestId('todo-answer-keep')); });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const a1 = allWritten(written()).find(x => x.id === 'a1');
    expect(a1?.triage).toBeUndefined();
    expect(a1?.updatedAt).toBeGreaterThan(0);
  });

  it('« drop » archives it as not planned, never deletes it', async () => {
    render(<TodoWidget {...shell} />);
    await screen.findByTestId('todo-projects');
    fireEvent.click(screen.getByTestId('todo-view-triage'));
    const view = await screen.findByTestId('todo-triage');
    await act(async () => { fireEvent.click(within(view).getByTestId('todo-answer-drop')); });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const d = written();
    expect(allWritten(d).some(x => x.id === 'a1')).toBe(false);
    expect(d.archive?.[0]).toMatchObject({ reason: 'dropped', task: { id: 'a1' } });
  });
});

describe('the review of asleep tasks', () => {
  it('shows the 45-day-old task and « later » sets it aside', async () => {
    render(<TodoWidget {...shell} />);
    fireEvent.click(await screen.findByTestId('todo-show-stale'));
    const view = await screen.findByTestId('todo-stale');
    expect(within(view).getByText(/Plain old task/)).toBeTruthy();
    expect(within(view).queryByText(/Fresh task/)).toBeNull();
    await act(async () => { fireEvent.click(within(view).getByTestId('todo-answer-later')); });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    expect(allWritten(written()).find(x => x.id === 'w1')?.status).toBe('someday');
  });
});

describe('search', () => {
  it('a number finds that one task', async () => {
    render(<TodoWidget {...shell} />);
    await screen.findByTestId('todo-projects');
    fireEvent.click(screen.getByTestId('todo-search-toggle'));
    // w1 was created first (45 days ago): it is #1.
    fireEvent.change(screen.getByTestId('todo-search'), { target: { value: '#1' } });
    const results = await screen.findByTestId('todo-search-results');
    expect(within(results).getAllByTestId('todo-row')).toHaveLength(1);
    expect(within(results).getByText(/Plain old task/)).toBeTruthy();
  });
});

describe('the detail editor', () => {
  it('saves status and priority in one write, and that write is a human touch', async () => {
    render(<TodoWidget {...shell} />);
    fireEvent.click(await screen.findByText('Octave'));
    await screen.findByTestId('todo-project-view');
    const row = screen.getByText(/Agent filed this/).closest('[data-testid="todo-row"]') as HTMLElement;
    fireEvent.click(within(row).getByTestId('todo-row-detail'));
    const detail = await screen.findByTestId('todo-detail');
    fireEvent.click(within(within(detail).getByTestId('todo-detail-status')).getAllByRole('radio')[1]!);
    fireEvent.click(within(within(detail).getByTestId('todo-detail-priority')).getAllByRole('radio')[0]!);
    await act(async () => { fireEvent.click(within(detail).getByTestId('todo-detail-save')); });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const a1 = allWritten(written()).find(x => x.id === 'a1');
    expect(a1).toMatchObject({ status: 'doing', priority: 'high' });
    expect(a1?.triage).toBeUndefined();
  });
});

describe('attachments', () => {
  it('attaches a picked folder by its path, then lists it live and names a refusal', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('C:/Users/me/Factures' as never);
    render(<TodoWidget {...shell} />);
    fireEvent.click(await screen.findByText('Octave'));
    await screen.findByTestId('todo-project-view');
    const row = screen.getByText(/Run the bench/).closest('[data-testid="todo-row"]') as HTMLElement;
    fireEvent.click(within(row).getByTestId('todo-row-detail'));
    const detail = await screen.findByTestId('todo-detail');
    await act(async () => { fireEvent.click(within(detail).getByTestId('todo-attach-dir')); });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const o3 = allWritten(written()).find(x => x.id === 'o3');
    expect(o3?.attachments).toEqual([expect.objectContaining({ kind: 'dir', path: 'C:/Users/me/Factures', addedBy: 'human' })]);

    // The folder's content is read when it is opened, never written to the file.
    vi.mocked(window.mnemo.dialog.readDir).mockResolvedValue({
      success: true,
      files: [
        { name: 'old.pdf', isDirectory: false, path: 'C:/Users/me/Factures/old.pdf', sizeBytes: 10, mtime: 1 },
        { name: 'new.pdf', isDirectory: false, path: 'C:/Users/me/Factures/new.pdf', sizeBytes: 10, mtime: 2 },
        { name: '.hidden', isDirectory: false, path: 'C:/Users/me/Factures/.hidden', sizeBytes: 1, mtime: 3 },
      ],
    } as never);
    const att = await within(detail).findByTestId('todo-attachment');
    fireEvent.click(within(att).getAllByRole('button')[0]!);
    const listing = await within(detail).findByTestId('todo-dir-listing');
    await waitFor(() => expect(within(listing).getAllByTestId('todo-dir-entry').map(e => e.textContent?.slice(0, 7))).toEqual(['new.pdf', 'old.pdf']));
    expect(JSON.stringify(written())).not.toContain('new.pdf');
  });

  it('says why a folder cannot be read instead of showing it empty', async () => {
    const data = file();
    data.lists!['c-octave']![2] = { ...data.lists!['c-octave']![2]!, attachments: [{ id: 'x', kind: 'dir', path: 'D:/Elsewhere' }] };
    onDisk(data);
    vi.mocked(window.mnemo.dialog.readDir).mockResolvedValue({ success: false, error: 'Access denied: path outside user home directory' } as never);
    render(<TodoWidget {...shell} />);
    fireEvent.click(await screen.findByText('Octave'));
    await screen.findByTestId('todo-project-view');
    const row = screen.getByText(/Run the bench/).closest('[data-testid="todo-row"]') as HTMLElement;
    fireEvent.click(within(row).getByTestId('todo-row-detail'));
    const detail = await screen.findByTestId('todo-detail');
    fireEvent.click(within(within(detail).getByTestId('todo-attachment')).getAllByRole('button')[0]!);
    const listing = await within(detail).findByTestId('todo-dir-listing');
    expect(await within(listing).findByRole('alert')).toBeTruthy();
    expect(within(listing).queryAllByTestId('todo-dir-entry')).toHaveLength(0);
  });
});

describe('doc 170 — what the verification pass found', () => {
  it('a note has no box: clicking it writes nothing', async () => {
    render(<TodoWidget {...shell} />);
    fireEvent.click(await screen.findByText('Octave'));
    await screen.findByTestId('todo-project-view');
    fireEvent.click(screen.getByTestId('todo-notes-toggle'));
    vi.mocked(window.mnemo.dialog.writeFile).mockClear();
    await act(async () => { fireEvent.click(screen.getByText('Never trust the 3 %')); });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('a project just created is not « finished »: it is not folded away', async () => {
    const data = file();
    data.cats!.push({ key: 'c-new', label: 'Brand new', color: '#123456' });
    data.lists!['c-new'] = [];
    onDisk(data);
    render(<TodoWidget {...shell} />);
    const overview = await screen.findByTestId('todo-projects');
    expect(within(overview).getByText('Brand new')).toBeTruthy();
  });

  it('a number that names an archived task says so instead of « nothing »', async () => {
    const data = file();
    data.archive = [{ task: { id: 'z', text: 'Old finished one', completed: true, num: 99 }, cat: 'wip' }];
    onDisk(data);
    render(<TodoWidget {...shell} />);
    await screen.findByTestId('todo-projects');
    fireEvent.click(screen.getByTestId('todo-search-toggle'));
    fireEvent.change(screen.getByTestId('todo-search'), { target: { value: '#99' } });
    expect(await screen.findByText(/Old finished one/)).toBeTruthy();
  });

  it('browsing an attached folder never climbs above it', async () => {
    const data = file();
    data.lists!['c-octave']![2] = { ...data.lists!['c-octave']![2]!, attachments: [{ id: 'x', kind: 'dir', path: 'C:\\Users\\me\\Factures' }] };
    onDisk(data);
    vi.mocked(window.mnemo.dialog.readDir).mockImplementation(async (p: string) => {
      const key = p.replace(/\\/g, '/');
      if (key === 'C:/Users/me/Factures') {
        return { success: true, files: [{ name: 'Sub', isDirectory: true, path: 'C:/Users/me/Factures/Sub', sizeBytes: 0, mtime: 2 }] } as never;
      }
      if (key === 'C:/Users/me/Factures/Sub') {
        return { success: true, files: [{ name: 'a.pdf', isDirectory: false, path: 'C:/Users/me/Factures/Sub/a.pdf', sizeBytes: 10, mtime: 1 }] } as never;
      }
      return { success: true, files: [{ name: 'SECRET', isDirectory: true, path: `${key}/SECRET`, sizeBytes: 0, mtime: 3 }] } as never;
    });
    render(<TodoWidget {...shell} />);
    fireEvent.click(await screen.findByText('Octave'));
    await screen.findByTestId('todo-project-view');
    const row = screen.getByText(/Run the bench/).closest('[data-testid="todo-row"]') as HTMLElement;
    fireEvent.click(within(row).getByTestId('todo-row-detail'));
    const detail = await screen.findByTestId('todo-detail');
    fireEvent.click(within(within(detail).getByTestId('todo-attachment')).getAllByRole('button')[0]!);
    const listing = await within(detail).findByTestId('todo-dir-listing');
    expect(within(listing).queryByTestId('todo-dir-up')).toBeNull();
    fireEvent.click(await within(listing).findByText('Sub'));
    await within(listing).findByText('a.pdf');
    fireEvent.click(within(listing).getByTestId('todo-dir-up'));
    await within(listing).findByText('Sub');
    // Back at the attached folder (written with the other separator): no way up.
    expect(within(listing).queryByTestId('todo-dir-up')).toBeNull();
    expect(within(listing).queryByText('SECRET')).toBeNull();
  });
});

describe('the overview (doc 170 §10)', () => {
  async function openOverview() {
    render(<TodoWidget {...shell} />);
    await screen.findByTestId('todo-projects');
    fireEvent.click(screen.getByTestId('todo-view-overview'));
    return screen.findByTestId('todo-overview');
  }

  it('draws one tile per project in the person\'s order, and counts notes in nothing', async () => {
    const view = await openOverview();
    const tiles = within(view).getAllByTestId('todo-overview-tile');
    // The two empty lists are tiles too: empty is not finished.
    expect(tiles.map(el => el.getAttribute('data-todo-project'))).toEqual(['wip', 'perso', 'other', 'c-octave']);
    expect(within(view).getByTestId('todo-overview-kpi-open').textContent).toMatch(/4$/);
    expect(within(view).getByTestId('todo-overview-kpi-triage').textContent).toMatch(/1$/);
    // Octave's next work is the bench: not the note, not the task waiting in triage.
    const next = within(tiles[3]!).getAllByTestId('todo-overview-next');
    expect(next.map(el => el.textContent)).toEqual([expect.stringMatching(/Run the bench/)]);
  });

  it('the triage count opens the triage view', async () => {
    const view = await openOverview();
    fireEvent.click(within(view).getByTestId('todo-overview-kpi-triage'));
    expect(await screen.findByTestId('todo-triage')).toBeTruthy();
  });

  it('ticking a next task writes it done on disk', async () => {
    const view = await openOverview();
    const octave = within(view).getAllByTestId('todo-overview-tile')[3]!;
    const row = within(octave).getByTestId('todo-overview-next');
    await act(async () => { fireEvent.click(within(row).getAllByRole('button')[0]!); });
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    expect(allWritten(written()).find(x => x.id === 'o3')?.completed).toBe(true);
  });
});

describe('the projects view, as tiles (doc 170 §10)', () => {
  it('draws each project as a tile with a preview of what comes next', async () => {
    render(<TodoWidget {...shell} />);
    const view = await screen.findByTestId('todo-projects');
    const octave = within(view).getAllByTestId('todo-project').find(el => el.getAttribute('data-todo-project') === 'c-octave')!;
    expect(within(octave).getAllByTestId('todo-overview-next').map(el => el.textContent)).toEqual([expect.stringMatching(/Run the bench/)]);
    // Two done in the list, two open: 50 %.
    expect(octave.textContent).toMatch(/50%/);
  });
});
