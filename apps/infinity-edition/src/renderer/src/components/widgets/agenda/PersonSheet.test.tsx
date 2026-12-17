// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The person's sheet (doc 154 lot 1): what the memory holds, each line with
 * its source; 🎭 « nothing in your memory about this person » drawn as a
 * state, never a blank; a refusal said; the past meetings with them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import PersonSheet from './PersonSheet';
import { resetAgendaStore } from './agendaStore';
import { resetTodoStore } from '../todo/todoStore';

const recall = () => vi.mocked(window.mnemo.memory.recallLocal);

beforeEach(() => {
  vi.clearAllMocks();
  resetAgendaStore();
  resetTodoStore();
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events: [] }) } as never);
  vi.mocked(window.mnemo.recorder.list).mockResolvedValue({ success: true, data: { sessions: [], active: null } } as never);
});

describe('PersonSheet', () => {
  it('asks the local recall with the name and the email, and shows each line WITH its source', async () => {
    recall().mockResolvedValue({ success: true, data: { withheld: 0, lines: [
      { vault: 'NOTES', filePath: 'C:/v/devis-acme.md', date: '2026-10-03T10:00:00Z', excerpt: 'Marie Dupont valide le devis' },
    ] } });
    render(<PersonSheet person={{ name: 'Marie Dupont', email: 'marie@acme.fr' }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getAllByTestId('person-memory-line')).toHaveLength(1));
    expect(recall()).toHaveBeenCalledWith(expect.objectContaining({ kind: 'person', name: 'Marie Dupont', email: 'marie@acme.fr' }));
    expect(screen.getByTestId('person-memory-source').textContent).toMatch(/^NOTES · devis-acme\.md · /);
  });

  it('🎭 an empty answer is the « nothing » state, drawn', async () => {
    recall().mockResolvedValue({ success: true, data: { lines: [], withheld: 0 } });
    render(<PersonSheet person={{ name: 'Inconnu' }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('person-memory-nothing')).toBeTruthy());
    expect(screen.queryByTestId('person-memory-line')).toBeNull();
  });

  it('a refusal is said, never shown as « nothing »', async () => {
    recall().mockResolvedValue({ success: false, error: 'EMBED_UNAVAILABLE' });
    render(<PersonSheet person={{ name: 'Ana' }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('person-memory-error')).toBeTruthy());
    expect(screen.queryByTestId('person-memory-nothing')).toBeNull();
  });

  it('lists the past meetings with the person, from the Agenda', async () => {
    recall().mockResolvedValue({ success: true, data: { lines: [], withheld: 0 } });
    const past = Date.now() - 86_400_000;
    vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events: [
      { id: 'e1', title: 'Comité devis', startAt: past, attendees: [{ email: 'marie@acme.fr' }] },
      { id: 'e2', title: 'Autre', startAt: past, attendees: [{ email: 'paul@x.io' }] },
    ] }) } as never);
    render(<PersonSheet person={{ email: 'marie@acme.fr' }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getAllByTestId('person-meeting')).toHaveLength(1));
    expect(screen.getByTestId('person-meeting').textContent).toContain('Comité devis');
  });

  it("lists the person's OPEN promises both ways, each with its source first; ticking one ticks the task", async () => {
    recall().mockResolvedValue({ success: true, data: { lines: [], withheld: 0 } });
    const todo = {
      wip: [
        { id: 'p1', text: 'Envoyer le devis (pour Marie)', completed: false, dueAt: Date.UTC(2026, 9, 16, 12),
          promise: { direction: 'mine', person: { name: 'Marie Dupont', email: 'marie@acme.fr' }, source: { recordingId: 'r1', at: Date.UTC(2026, 9, 12, 12), title: 'Point devis' } } },
        { id: 'p2', text: 'Attendre de Marie : le contrat', completed: false,
          promise: { direction: 'theirs', person: { email: 'marie@acme.fr' } } },
        { id: 'p3', text: 'déjà tenue', completed: true, promise: { direction: 'mine', person: { email: 'marie@acme.fr' } } },
        { id: 'p4', text: 'à Paul', completed: false, promise: { direction: 'mine', person: { email: 'paul@x.io' } } },
      ],
      perso: [], other: [],
    };
    vi.mocked(window.mnemo.dialog.readFile).mockImplementation((async (path: string) => ({
      success: true, content: JSON.stringify(String(path).includes('todo_widget') ? todo : { events: [] }),
    })) as never);
    vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
    render(<PersonSheet person={{ name: 'Marie Dupont', email: 'marie@acme.fr' }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getAllByTestId('person-promise')).toHaveLength(2));
    const sources = screen.getAllByTestId('person-promise-source').map(n => n.textContent);
    // The source comes FIRST: the recording and its day, then its title.
    expect(sources[0]).toMatch(/^(Recording|Enregistrement) .+ — Point devis$/);
    // A promise with no source says where it lives, never a blank.
    expect(sources[1]).toBe('To-do');
    fireEvent.click(screen.getAllByTestId('person-promise-done')[0]!);
    await waitFor(() => expect(screen.getAllByTestId('person-promise')).toHaveLength(1));
  });

  it('no open promise draws no section; an unreadable To-do is said', async () => {
    recall().mockResolvedValue({ success: true, data: { lines: [], withheld: 0 } });
    vi.mocked(window.mnemo.dialog.readFile).mockImplementation((async (path: string) => (String(path).includes('todo_widget')
      ? { success: true, content: '{not json' }
      : { success: true, content: JSON.stringify({ events: [] }) })) as never);
    render(<PersonSheet person={{ name: 'Ana' }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('person-promises-error')).toBeTruthy());
  });

  it('Escape closes', async () => {
    const onClose = vi.fn();
    render(<PersonSheet person={{ name: 'Ana' }} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
