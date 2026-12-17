// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesKanbanLoad.test — the board shows the LATEST load, whatever order the
 * reads come back in.
 *
 * The board reloads whenever the listing changes (the deep crawl adds folders
 * several times at boot) and after every card move. Two loads in flight read
 * the same notes in a different order; the older one landing last put the
 * board back as it was before the move.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import NoteKanbanView from './NoteKanbanView';
import type { NoteFile } from './NotesAppTypes';

afterEach(cleanup);

const note = (name: string): NoteFile => ({ name, path: `C:/notes/${name}`, isDirectory: false });
const body = (title: string) => `---\ntitle: ${title}\n---\nbody`;

describe('two loads in flight', () => {
  it('the older answer never replaces the newer board', async () => {
    const gates = new Map<string, (content: string) => void>();
    const readNoteContent = vi.fn((path: string) => new Promise<string>(r => { gates.set(path, r); }));
    const common = {
      openNote: vi.fn(),
      selectedPath: null,
      readNoteContent,
      saveNoteSpine: vi.fn().mockResolvedValue(undefined),
      semanticTopology: { nodes: [], links: [] },
    };

    const first = [note('alpha.md')];
    const { container, rerender } = render(<NoteKanbanView files={first} {...common} />);
    // The listing changes before the first read comes back.
    const second = [note('beta.md')];
    rerender(<NoteKanbanView files={second} {...common} />);

    await act(async () => { gates.get('C:/notes/beta.md')!(body('Beta')); await Promise.resolve(); });
    expect(container.textContent).toContain('Beta');

    // The OLDER load lands last.
    await act(async () => { gates.get('C:/notes/alpha.md')!(body('Alpha')); await Promise.resolve(); });
    expect(container.textContent).toContain('Beta');
    expect(container.textContent).not.toContain('Alpha');
  });
});
