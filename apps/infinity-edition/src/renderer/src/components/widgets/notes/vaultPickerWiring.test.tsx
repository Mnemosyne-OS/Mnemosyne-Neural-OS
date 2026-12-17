// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultPickerWiring.test — the seam between the vault scan and the list a
 * human actually presses.
 *
 * The model has its own unit tests; this file exercises the two joints those
 * cannot see, and that a green model would happily lie about:
 *
 * 1. **The scan tree → the list.** The context used to flatten `scanTree()`,
 *    so a sub-vault arrived indistinguishable from a root. The fix reads the
 *    POSITION in the tree, which no test touched before: `notesBindDepth`
 *    mocks the scan with `nodes: []`.
 * 2. **The model → the DOM.** Twenty-five vaults must arrive as a short list
 *    with an honest reveal. Every piece being right is not the same as the
 *    panel being right.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, renderHook, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import {
  NotesVaultBindingProvider, useNotesVaultBindings, NOTES_LINK_MARKER,
} from './NotesVaultBindingContext';
import NotesVaultPicker from './NotesVaultPicker';
import type { PickerVault } from './vaultPickerModel';

const wrapper = ({ children }: { children: ReactNode }) => (
  <NotesVaultBindingProvider>{children}</NotesVaultBindingProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.vault.setDocWatch = vi.fn().mockResolvedValue({ success: true, watched: true });
});

describe('the scan tree reaches the list with its shape intact', () => {
  it('records the parent from the POSITION in the tree, not the manifest field', async () => {
    window.mnemo.vault.scanTree = vi.fn().mockResolvedValue({
      success: true,
      nodes: [{
        manifest: {
          id: 'root', displayName: 'Work', absolutePath: 'C:/v/work',
          type: 'DEV', parentId: null, docWatchTargets: [],
        },
        children: [{
          manifest: {
            id: 'sub', displayName: 'Specs', absolutePath: 'C:/v/work/specs',
            type: 'PERSONAL',
            // 🚨 Deliberately WRONG: a manifest that still names a vault it no
            // longer sits inside, which is what a folder moved by hand leaves
            // behind. The tree is the authority.
            parentId: 'somewhere-else',
            docWatchTargets: [],
          },
          children: [],
        }],
      }],
    });

    const { result } = renderHook(() => useNotesVaultBindings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const byId = new Map(result.current.vaultList.map(v => [v.id, v]));
    expect(byId.get('root')?.parentId).toBeNull();
    expect(byId.get('sub')?.parentId).toBe('root');
    // The family a root is grouped by, and the app-sandbox flag, travel too.
    expect(byId.get('root')?.type).toBe('DEV');
  });

  it('reports which vaults receive notes, from the marker the bind flow writes', async () => {
    window.mnemo.vault.scanTree = vi.fn().mockResolvedValue({
      success: true,
      nodes: [
        {
          manifest: {
            id: 'notes', displayName: 'Notes', absolutePath: 'C:/v/notes', type: 'PERSONAL',
            docWatchTargets: [{ path: 'D:/docs', description: NOTES_LINK_MARKER }],
          },
          children: [],
        },
        {
          manifest: {
            id: 'code', displayName: 'Code', absolutePath: 'C:/v/code', type: 'DEV',
            // A DocWatch target that is NOT a notes link: this vault watches a
            // repo. It must not count as receiving notes.
            docWatchTargets: [{ path: 'D:/repo', description: 'Repository' }],
          },
          children: [],
        },
      ],
    });

    const { result } = renderHook(() => useNotesVaultBindings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const links = result.current.bindings.filter(b => b.notesLink).map(b => b.vaultId);
    expect(links).toEqual(['notes']);
  });
});

describe('twenty-five vaults, on screen', () => {
  const many: PickerVault[] = Array.from({ length: 25 }, (_, i) => ({
    id: `v${i}`,
    name: `Vault ${i}`,
    absolutePath: `/vaults/v${i}`,
    type: i % 3 === 0 ? 'DEV' : i % 3 === 1 ? 'PERSONAL' : 'RESEARCH',
  }));
  /** Vault rows only — family headings carry no path. */
  const rows = () => screen.queryAllByTitle(/^\/vaults\//);

  it('offers the three that receive notes, and says how many it is holding back', async () => {
    render(
      <NotesVaultPicker
        vaults={many}
        receivingNotes={new Set(['v0', 'v1', 'v2'])}
        heading="Link"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(rows()).toHaveLength(3);
    const reveal = screen.getByText(/22/);
    expect(reveal).toBeTruthy();
  });

  // 🚨 The row promised 22; pressing it must produce 22 more, not "some".
  it('delivers exactly the number the reveal promised', async () => {
    const user = userEvent.setup();
    render(
      <NotesVaultPicker
        vaults={many}
        receivingNotes={new Set(['v0', 'v1', 'v2'])}
        heading="Link"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByText(/22/));
    expect(rows()).toHaveLength(25);
  });

  // 🎭 Unmeasured hides nothing and claims nothing. Folding is not hiding —
  // every family is present with its own count — so the assertion is about the
  // CLAIM (no reveal row) and about nothing having been removed.
  it('claims nothing about notes while the roster is unread', () => {
    render(
      <NotesVaultPicker
        vaults={many}
        receivingNotes={null}
        loading
        heading="Link"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.queryByText(/more \(no notes yet\)/i)).toBeNull();
    // All three families are on screen, and their counts add up to the roster.
    const headings = screen.getAllByRole('button', { expanded: false })
      .concat(screen.getAllByRole('button', { expanded: true }));
    expect(headings).toHaveLength(3);
    const total = headings.reduce((n, h) => n + Number(h.textContent?.match(/(\d+)$/)?.[1] ?? 0), 0);
    expect(total).toBe(25);
  });

  it('hands back the vault that was pressed', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(
      <NotesVaultPicker
        vaults={many}
        receivingNotes={new Set(['v7'])}
        heading="Link"
        onPick={onPick}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByTitle('/vaults/v7'));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0]?.[0]?.id).toBe('v7');
  });

  it('keeps a parent reachable when the sub-vault is the one receiving notes', () => {
    render(
      <NotesVaultPicker
        vaults={[
          { id: 'root', name: 'Work', absolutePath: '/vaults/root', type: 'DEV' },
          { id: 'sub', name: 'Specs', absolutePath: '/vaults/sub', type: 'DEV', parentId: 'root' },
          { id: 'other', name: 'Bench', absolutePath: '/vaults/other', type: 'DEV' },
        ]}
        receivingNotes={new Set(['sub'])}
        heading="Link"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(rows().map(r => r.getAttribute('title'))).toEqual(['/vaults/root', '/vaults/sub']);
    // The parent says it is here for its child rather than passing for a match.
    expect(screen.getByText('↳')).toBeTruthy();
  });

  it('marks the vault this folder already feeds, and refuses to re-pick it', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(
      <NotesVaultPicker
        vaults={many}
        receivingNotes={new Set(['v0'])}
        currentVaultId="v0"
        heading="Link"
        onPick={onPick}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByTitle(/\/vaults\/v0/));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText('✓')).toBeTruthy();
  });

  // 🚨 On an install where nothing has been linked from Notes yet, the filter
  // has nothing to narrow to — so it is not applied, and the panel does its
  // job on the first press instead of opening on a refusal.
  it('offers the roster, with no reveal row, when nothing receives notes yet', () => {
    render(
      <NotesVaultPicker
        vaults={many}
        receivingNotes={new Set()}
        heading="Link"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.queryByText(/more \(no notes yet\)/i)).toBeNull();
    const headings = screen.getAllByRole('button', { expanded: false })
      .concat(screen.getAllByRole('button', { expanded: true }));
    expect(headings.reduce((n, h) => n + Number(h.textContent?.match(/(\d+)$/)?.[1] ?? 0), 0)).toBe(25);
  });

  // 🚨 A family the human folded must not swallow a search result.
  it('opens a folded family when a search begins', async () => {
    const user = userEvent.setup();
    render(
      <NotesVaultPicker
        vaults={[
          { id: 'd', name: 'Code', absolutePath: '/vaults/d', type: 'DEV' },
          { id: 'p', name: 'Journal', absolutePath: '/vaults/p', type: 'PERSONAL' },
          ...many,
        ]}
        receivingNotes={null}
        heading="Link"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    // Fold every family that is open, then search for something inside one.
    for (const h of screen.getAllByRole('button', { expanded: true })) await user.click(h);
    expect(rows()).toHaveLength(0);

    await user.type(screen.getByRole('textbox'), 'journal');
    expect(rows().map(r => r.getAttribute('title'))).toEqual(['/vaults/p']);
  });

  it('filters by name, accents folded, and offers a match the notes filter had hidden', async () => {
    const user = userEvent.setup();
    render(
      <NotesVaultPicker
        vaults={[
          ...many,
          { id: 'acc', name: 'Créations', absolutePath: '/vaults/acc', type: 'CREATIVE' },
        ]}
        receivingNotes={new Set(['v0'])}
        heading="Link"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const field = screen.getByRole('textbox');
    await user.type(field, 'creations');
    // It is not a vault receiving notes, so the notes filter had it hidden —
    // but a filter that narrows the query's answer to nothing is not applied,
    // so the match is offered straight away instead of behind a reveal.
    expect(rows().map(r => r.getAttribute('title'))).toEqual(['/vaults/acc']);
    expect(screen.queryByText(/more \(no notes yet\)/i)).toBeNull();
  });
});

/*
 * 🎭 The three ways a panel can be empty, which used to be one sentence.
 *
 * "No vaults available" over a scan that FAILED is alarming, wrong, and sends
 * someone to create a vault they already have. The failure was logged to a
 * console nobody reads.
 */
describe('an empty panel says WHY it is empty', () => {
  const props = { vaults: [], receivingNotes: null, heading: 'Link', onPick: vi.fn(), onCancel: vi.fn() };

  it('while it is still reading', () => {
    render(<NotesVaultPicker {...props} loading />);
    expect(screen.getByText('Reading vaults…')).toBeTruthy();
  });

  it('when the scan failed — with the reason, never as "no vaults"', () => {
    // One span holds the sentence AND the reason, so the text is read off the
    // panel rather than matched node by node.
    const { container } = render(<NotesVaultPicker {...props} error="EPERM: vault root unreadable" />);
    expect(container.textContent).toContain('Could not read the vaults');
    expect(container.textContent).toContain('EPERM: vault root unreadable');
    expect(screen.queryByText('No Vaults Available')).toBeNull();
  });

  // 🚨 The failure after the FIRST one is the one that used to go unsaid: the
  // previous roster is still in memory, so the old code took the "we have
  // vaults" branch and drew a possibly stale list with nothing about it.
  it('says the scan failed even when a roster survived the previous one', () => {
    const { container } = render(
      <NotesVaultPicker
        vaults={[{ id: 'a', name: 'Alpha', absolutePath: '/vaults/a', type: 'DEV' }]}
        receivingNotes={null}
        heading="Link"
        error="EBUSY: vault root locked"
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(container.textContent).toContain('Could not read the vaults');
    expect(container.textContent).toContain('EBUSY');
    // And the list it still has stays usable — the notice is added, not
    // substituted.
    expect(screen.getByTitle('/vaults/a')).toBeTruthy();
  });

  it('when there is genuinely nothing there', () => {
    render(<NotesVaultPicker {...props} />);
    expect(screen.getByText('No Vaults Available')).toBeTruthy();
  });

  it('carries the scan failure out of the context instead of logging it alone', async () => {
    window.mnemo.vault.scanTree = vi.fn().mockResolvedValue({ success: false, error: 'no vault root configured' });
    const { result } = renderHook(() => useNotesVaultBindings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('no vault root configured');
    expect(result.current.vaultList).toEqual([]);
  });

  it('clears a past failure once a scan succeeds', async () => {
    window.mnemo.vault.scanTree = vi.fn().mockResolvedValue({
      success: true,
      nodes: [{ manifest: { id: 'a', displayName: 'A', absolutePath: 'C:/v/a', type: 'DEV', docWatchTargets: [] }, children: [] }],
    });
    const { result } = renderHook(() => useNotesVaultBindings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
  });
});

/*
 * The no-match line reads "No vault by that name", which is only true when a
 * name was typed. It is drawn in the branch where the groups came back empty,
 * so that branch must be unreachable with a roster and no query — otherwise
 * the panel says a sentence about a search nobody ran.
 */
describe('the no-match line never speaks without a query', () => {
  const roster: PickerVault[] = [
    { id: 'a', name: 'Alpha', absolutePath: '/vaults/a', type: 'DEV' },
    { id: 'b', name: 'Bravo', absolutePath: '/vaults/b', type: 'PERSONAL' },
  ];
  const cases: Array<[string, ReadonlySet<string> | null]> = [
    ['unmeasured', null],
    ['measured, nothing receiving', new Set()],
    ['measured, all receiving', new Set(['a', 'b'])],
    ['measured, a stale id that matches no vault', new Set(['gone'])],
  ];

  for (const [label, receivingNotes] of cases) {
    it(`stays silent — ${label}`, () => {
      render(
        <NotesVaultPicker
          vaults={roster}
          receivingNotes={receivingNotes}
          heading="Link"
          onPick={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.queryByText('No vault by that name')).toBeNull();
      // Something is always offered instead.
      expect(screen.queryAllByTitle(/^\/vaults\//).length).toBeGreaterThan(0);
    });
  }
});
