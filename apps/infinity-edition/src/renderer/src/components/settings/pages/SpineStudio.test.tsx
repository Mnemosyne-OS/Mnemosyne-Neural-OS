// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineStudio.test.tsx — the taxonomy card, whose every control could fail in
 * silence.
 *
 * `spineStudio:*` are `ipcMain.handle`s: they answer `{ success: false, error }`
 * and never throw. Every mutation here was written as `if (res.success) …` with
 * no else, so Add, × and the colour swatch could all be refused and leave the
 * screen exactly as it was — no change, no reason, nothing to retry against.
 *
 * The swatch had a second defect: it committed on `onChange`, and a native
 * colour picker fires that continuously while the cursor crosses the gradient.
 * One drag wrote the whole taxonomy to disk dozens of times.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SpineStudio from './SpineStudio';

const tree = vi.mocked(window.mnemo.spineStudio.tree);
const addSubspine = vi.mocked(window.mnemo.spineStudio.addSubspine);
const removeSubspine = vi.mocked(window.mnemo.spineStudio.removeSubspine);
const setColor = vi.mocked(window.mnemo.spineStudio.setColor);
const setLabel = vi.mocked(window.mnemo.spineStudio.setLabel);
const acronyms = vi.mocked(window.mnemo.spineStudio.acronyms);
const nocturnalStatus = vi.mocked(window.mnemo.nocturnal.status);

const TREE = [{
  id: 'CODE', label: 'Code', color: '#546e7a', origin: 'system',
  subspines: [{ id: 'CODE_UI', label: 'UI', color: '#4f8ef7', origin: 'user' }],
}];

afterEach(() => { cleanup(); vi.clearAllMocks(); window.localStorage.removeItem('mnemo:spineStudio:openFolds'); });

/** Mounts the page, opens the Advanced tab and the taxonomy fold (closed by default). */
async function mounted(): Promise<void> {
  tree.mockResolvedValue({ success: true, data: TREE } as never);
  render(<SpineStudio />);
  await userEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
  await userEvent.click(screen.getByTestId('spine-fold-taxonomy'));
  await waitFor(() => expect(screen.getByText('UI')).toBeInTheDocument());
}

describe('SpineStudio — the topics first, everything else folded', () => {
  it('opens on the topics dashboard, the folds behind Advanced and closed, then remembers an opened fold', async () => {
    tree.mockResolvedValue({ success: true, data: TREE } as never);
    const first = render(<SpineStudio />);
    expect(await screen.findByTestId('topic-dashboard')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Dashboard' })).toHaveAttribute('aria-selected', 'true');
    // The taxonomy, the sorters and the lenses are not on the first screen (doc 161 §15).
    expect(screen.queryByTestId('spine-fold-taxonomy')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    for (const id of ['taxonomy', 'sense', 'nocturnal', 'acronyms']) {
      expect(screen.getByTestId(`spine-fold-${id}`)).toHaveAttribute('aria-expanded', 'false');
    }
    // A closed fold mounts nothing: the taxonomy rows are not in the page.
    expect(screen.queryByText('UI')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('spine-fold-taxonomy'));
    expect(await screen.findByText('UI')).toBeInTheDocument();
    first.unmount();
    render(<SpineStudio />);
    await userEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    expect(screen.getByTestId('spine-fold-taxonomy')).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('SpineStudio — the tabs', () => {
  it('a correction made card by card survives a look at the dashboard: the studio stays mounted', async () => {
    const preview = vi.mocked(window.mnemo.spineTopics.preview);
    const listVaults = vi.mocked(window.mnemo.conversation.listVaults);
    const JARDIN = { id: 'JARDIN', label: 'Jardin', color: '#3fa34d', origin: 'user' };
    const b = {
      fileKey: '/v/b.md', filePath: '/v/b.md', title: 'b', excerpt: '', chronicleIds: [1], current: 'NOTE', tags: [], folders: [],
      declared: null, draft: null, proposal: { topic: 'JARDIN', strength: 'weak' as const, score: 0.6, examples: 2 },
    };
    tree.mockResolvedValue({ success: true, data: TREE } as never);
    window.localStorage.setItem('mnemo:topicStudio:vault', 'ws-notes');
    listVaults.mockResolvedValue({ success: true, vaults: [{ id: 'ws-notes', name: 'Notes', state: 'ACTIVE', chronicleCount: 1 }] } as never);
    preview.mockResolvedValue({ success: true, data: { cards: [b], totalFiles: 1, matchingFiles: 1, examplesByTopic: { JARDIN: 2 }, dim: 4, topics: [JARDIN] } } as never);
    try {
      render(<SpineStudio />);
      await userEvent.click(screen.getByRole('tab', { name: 'Sort one by one' }));
      const card = await screen.findByTestId('topic-card-b');
      await userEvent.click(within(card).getByRole('textbox', { name: 'Pick a topic' }));
      await userEvent.click(within(card).getByRole('option', { name: /Jardin/ }));
      expect(await screen.findByRole('button', { name: /Apply \(1\)/ })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('tab', { name: 'Dashboard' }));
      await userEvent.click(screen.getByRole('tab', { name: 'Sort one by one' }));
      expect(await screen.findByRole('button', { name: /Apply \(1\)/ })).toBeInTheDocument();
    } finally {
      // The shared mocks of test/setup.ts outlive this test.
      listVaults.mockResolvedValue({ success: true, vaults: [] } as never);
      preview.mockResolvedValue({ success: true, data: { cards: [], totalFiles: 0, matchingFiles: 0, examplesByTopic: {}, dim: null, topics: [] } } as never);
      window.localStorage.removeItem('mnemo:topicStudio:vault');
    }
  });
});

describe('SpineStudio — a refused change is not a silent one', () => {
  it('says why a sub-spine was not added', async () => {
    await mounted();
    addSubspine.mockResolvedValue({ success: false, error: 'DUPLICATE_ID' } as never);
    const user = userEvent.setup();

    const [idField, labelField] = screen.getAllByRole('textbox');
    await user.type(idField!, 'CODE_API');
    await user.type(labelField!, 'API');
    await user.click(screen.getByRole('button', { name: /add/i }));

    await waitFor(() => expect(screen.getByTestId('nature-error-CODE')).toHaveTextContent('DUPLICATE_ID'));
  });

  it('says why a sub-spine was not removed', async () => {
    await mounted();
    removeSubspine.mockResolvedValue({ success: false, error: 'SYSTEM_SPINE' } as never);

    // Two clicks since SPINE-2: the first arms, the second removes.
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm the removal' }));

    await waitFor(() => expect(screen.getByTestId('nature-error-CODE')).toHaveTextContent('SYSTEM_SPINE'));
    // The row is still there: nothing was removed, and the page says so rather
    // than leaving the reader to notice.
    expect(screen.getByText('UI')).toBeInTheDocument();
  });

  it('says why a colour did not stick — the swatch is uncontrolled and shows it anyway', async () => {
    await mounted();
    setColor.mockResolvedValue({ success: false, error: 'READ_ONLY' } as never);

    const swatch = screen.getByLabelText('UI') as HTMLInputElement;
    fireEvent.change(swatch, { target: { value: '#ff0000' } });
    fireEvent.blur(swatch);

    await waitFor(() => expect(screen.getByTestId('nature-error-CODE')).toHaveTextContent('READ_ONLY'));
  });

  it('writes the colour ONCE, when the picker closes — not on every pixel of the drag', async () => {
    await mounted();
    setColor.mockResolvedValue({ success: true } as never);

    const swatch = screen.getByLabelText('UI') as HTMLInputElement;
    // What a native colour picker does while the cursor crosses the gradient.
    fireEvent.change(swatch, { target: { value: '#ff0000' } });
    fireEvent.change(swatch, { target: { value: '#ee0000' } });
    fireEvent.change(swatch, { target: { value: '#dd0000' } });
    expect(setColor).not.toHaveBeenCalled();

    fireEvent.blur(swatch);
    await waitFor(() => expect(setColor).toHaveBeenCalledTimes(1));
    expect(setColor).toHaveBeenCalledWith('CODE_UI', '#dd0000');
  });

  it('a refused rename is said, and the row keeps its old name', async () => {
    await mounted();
    setLabel.mockResolvedValue({ success: false, error: 'READ_ONLY' } as never);
    const row = screen.getByTestId('subspine-CODE_UI');
    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    await userEvent.type(within(row).getByRole('textbox', { name: 'New name' }), 'X{Enter}');
    await waitFor(() => expect(screen.getByTestId('nature-error-CODE')).toHaveTextContent('READ_ONLY'));
    expect(within(row).getByText('UI')).toBeInTheDocument();
  });

  it('a name main says is taken (another window renamed meanwhile) is said in words, with the taxon that holds it', async () => {
    await mounted();
    setLabel.mockResolvedValue({ success: false, error: 'NAME_TAKEN', detail: 'Interface' } as never);
    const row = screen.getByTestId('subspine-CODE_UI');
    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    await userEvent.type(within(row).getByRole('textbox', { name: 'New name' }), 'Ecrans{Enter}');
    await waitFor(() => expect(screen.getByTestId('nature-error-CODE')).toHaveTextContent('“UIEcrans” already belongs to “Interface”.'));
    expect(screen.getByTestId('nature-error-CODE')).not.toHaveTextContent('NAME_TAKEN');
  });

  it('reads the glossary when its fold opens, with no button, and tells a refusal from an empty glossary', async () => {
    await mounted();
    acronyms.mockResolvedValue({ success: false, error: 'NO_VAULT' } as never);

    await userEvent.click(screen.getByTestId('spine-fold-acronyms'));

    await waitFor(() => expect(screen.getByTestId('acronyms-error')).toHaveTextContent('NO_VAULT'));
    expect(screen.queryByRole('button', { name: /scan/i })).not.toBeInTheDocument();
    // "Nothing found" must not be shown for a glossary that was never read.
    expect(screen.queryByText(/no acronym/i)).not.toBeInTheDocument();
  });
});

/**
 * 2026-11-14 audit, SPINE-1 and SPINE-2: a sub-spine could not be renamed at
 * all (`setLabel` was wired and never called), and a bare × of 11 px removed
 * one at the first click.
 */
describe('SpineStudio — renaming and removing a sub-spine (SPINE-1, SPINE-2)', () => {
  const SYSTEM_TREE = [{
    id: 'CODE', label: 'Code', color: '#546e7a', origin: 'system',
    subspines: [
      { id: 'CODE_UI', label: 'UI', color: '#4f8ef7', origin: 'user' },
      { id: 'BUGFIX', label: 'Bugfix', color: '#ff6e40', origin: 'system' },
    ],
  }];

  it('Rename opens a field on the name: Enter keeps the new one, then the taxonomy is read again', async () => {
    await mounted();
    setLabel.mockResolvedValue({ success: true } as never);
    const renamed = [{ ...TREE[0], subspines: [{ ...TREE[0]!.subspines[0]!, label: 'Interface' }] }];
    tree.mockResolvedValue({ success: true, data: renamed } as never);

    const row = screen.getByTestId('subspine-CODE_UI');
    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    const field = within(row).getByRole('textbox', { name: 'New name' });
    expect(field).toHaveValue('UI');
    await userEvent.clear(field);
    await userEvent.type(field, 'Interface{Enter}');

    await waitFor(() => expect(setLabel).toHaveBeenCalledWith('CODE_UI', 'Interface'));
    expect(await within(screen.getByTestId('subspine-CODE_UI')).findByText('Interface')).toBeInTheDocument();
  });

  it('Escape keeps the old name and writes nothing; an empty name is never written', async () => {
    await mounted();
    const row = screen.getByTestId('subspine-CODE_UI');
    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    await userEvent.type(within(row).getByRole('textbox', { name: 'New name' }), 'X{Escape}');
    expect(within(row).getByText('UI')).toBeInTheDocument();

    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    await userEvent.clear(within(row).getByRole('textbox', { name: 'New name' }));
    await userEvent.keyboard('{Enter}');
    expect(setLabel).not.toHaveBeenCalled();
    expect(within(row).getByText('UI')).toBeInTheDocument();
  });

  it('Remove is two clicks: the first arms it and says what it does, the second removes', async () => {
    await mounted();
    removeSubspine.mockResolvedValue({ success: true, data: TREE } as never);
    const row = screen.getByTestId('subspine-CODE_UI');

    await userEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(removeSubspine).not.toHaveBeenCalled();
    // Review F2: the census stops counting its notes as sorted (they go back « to sort »);
    // only its rules and pins keep its id.
    expect(within(row).getByRole('status')).toHaveTextContent('“UI” leaves the list and its notes count as to sort again. Its rules and pins keep its id.');

    await userEvent.click(within(row).getByRole('button', { name: 'Confirm the removal' }));
    await waitFor(() => expect(removeSubspine).toHaveBeenCalledWith('CODE_UI'));
    expect(removeSubspine).toHaveBeenCalledTimes(1);
  });

  it('Remove disarms after 4 s: a late second click arms again and removes nothing', async () => {
    await mounted();
    removeSubspine.mockClear();
    const row = screen.getByTestId('subspine-CODE_UI');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
      expect(within(row).getByRole('button', { name: 'Confirm the removal' })).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(4100); });
      fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
      expect(removeSubspine).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a name another sub-spine already holds is refused and said, the row keeps its name; its own name in another case is written (review F3)', async () => {
    const TWO = [{ ...TREE[0]!, subspines: [...TREE[0]!.subspines, { id: 'CODE_API', label: 'API', color: '#ff6e40', origin: 'user' }] }];
    tree.mockResolvedValue({ success: true, data: TWO } as never);
    render(<SpineStudio />);
    await userEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    await userEvent.click(screen.getByTestId('spine-fold-taxonomy'));
    const row = await screen.findByTestId('subspine-CODE_UI');

    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    await userEvent.clear(within(row).getByRole('textbox', { name: 'New name' }));
    await userEvent.type(within(row).getByRole('textbox', { name: 'New name' }), 'api{Enter}');
    expect(await screen.findByTestId('nature-error-CODE')).toHaveTextContent('“api” already belongs to “API”.');
    expect(setLabel).not.toHaveBeenCalled();
    expect(within(row).getByText('UI')).toBeInTheDocument();

    setLabel.mockResolvedValue({ success: true } as never);
    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    await userEvent.clear(within(row).getByRole('textbox', { name: 'New name' }));
    await userEvent.type(within(row).getByRole('textbox', { name: 'New name' }), 'ui{Enter}');
    await waitFor(() => expect(setLabel).toHaveBeenCalledWith('CODE_UI', 'ui'));
  });

  it('a rename main never answers is said after the deadline, and the card works again (review F5)', async () => {
    await mounted();
    setLabel.mockImplementationOnce(() => new Promise<never>(() => undefined));
    const row = screen.getByTestId('subspine-CODE_UI');
    await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
    const field = within(row).getByRole('textbox', { name: 'New name' });
    fireEvent.change(field, { target: { value: 'Interface' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(setLabel).toHaveBeenCalledWith('CODE_UI', 'Interface');
      expect(within(row).getByRole('button', { name: 'Rename' })).toBeDisabled();
      await act(async () => { vi.advanceTimersByTime(15_100); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(screen.getByTestId('nature-error-CODE')).toHaveTextContent('No answer in time. Retry.'));
    expect(within(row).getByRole('button', { name: 'Rename' })).toBeEnabled();
  });

  it('a removal main never answers is said after the deadline too, and Remove comes back (review F5)', async () => {
    await mounted();
    removeSubspine.mockImplementationOnce(() => new Promise<never>(() => undefined));
    const row = screen.getByTestId('subspine-CODE_UI');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
      fireEvent.click(within(row).getByRole('button', { name: 'Confirm the removal' }));
      expect(removeSubspine).toHaveBeenCalledWith('CODE_UI');
      await act(async () => { vi.advanceTimersByTime(15_100); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(screen.getByTestId('nature-error-CODE')).toHaveTextContent('No answer in time. Retry.'));
    expect(within(row).getByRole('button', { name: 'Remove' })).toBeEnabled();
  });

  it('a rename in the taxonomy makes the studio read its page again (taxonomyTick)', async () => {
    const preview = vi.mocked(window.mnemo.spineTopics.preview);
    const listVaults = vi.mocked(window.mnemo.conversation.listVaults);
    window.localStorage.setItem('mnemo:topicStudio:vault', 'ws-notes');
    listVaults.mockResolvedValue({ success: true, vaults: [{ id: 'ws-notes', name: 'Notes', state: 'ACTIVE', chronicleCount: 1 }] } as never);
    try {
      await mounted();
      await waitFor(() => expect(preview).toHaveBeenCalledWith(expect.objectContaining({ vaultId: 'ws-notes' })));
      const before = preview.mock.calls.length;
      setLabel.mockResolvedValue({ success: true } as never);
      const row = screen.getByTestId('subspine-CODE_UI');
      await userEvent.click(within(row).getByRole('button', { name: 'Rename' }));
      await userEvent.type(within(row).getByRole('textbox', { name: 'New name' }), 's{Enter}');
      await waitFor(() => expect(setLabel).toHaveBeenCalledWith('CODE_UI', 'UIs'));
      await waitFor(() => expect(preview.mock.calls.length).toBeGreaterThan(before));
    } finally {
      // The shared mocks of test/setup.ts outlive this test.
      listVaults.mockResolvedValue({ success: true, vaults: [] } as never);
      window.localStorage.removeItem('mnemo:topicStudio:vault');
    }
  });

  it('a system sub-spine is neither renamed nor removed: the locales name it', async () => {
    tree.mockResolvedValue({ success: true, data: SYSTEM_TREE } as never);
    render(<SpineStudio />);
    await userEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    await userEvent.click(screen.getByTestId('spine-fold-taxonomy'));
    const row = await screen.findByTestId('subspine-BUGFIX');
    expect(within(row).getByText('system')).toBeInTheDocument();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });
});

/**
 * SPINE-8: the night sort's proposals waited behind the Advanced tab, in a
 * closed fold, with nothing saying they were there.
 */
describe('SpineStudio — night-sort proposals waiting (SPINE-8)', () => {
  it('the Advanced tab and the closed fold say how many wait', async () => {
    nocturnalStatus.mockResolvedValueOnce({
      success: true, data: { enabled: true, lastRunAt: null, busy: false, pending: 3, progress: null, stopping: false, chatRoute: null },
    } as never);
    tree.mockResolvedValue({ success: true, data: TREE } as never);
    render(<SpineStudio />);

    expect(await screen.findByTestId('spineStudio-tab-advanced-badge')).toHaveAttribute('aria-label', 'Proposals to approve: 3');
    await userEvent.click(screen.getByRole('tab', { name: /Advanced/ }));
    expect(screen.getByTestId('spine-fold-nocturnal')).toHaveTextContent('Proposals to approve: 3');
    expect(screen.getByTestId('spine-fold-nocturnal')).toHaveAttribute('aria-expanded', 'false');
  });

  it('nothing is drawn when none waits', async () => {
    tree.mockResolvedValue({ success: true, data: TREE } as never);
    render(<SpineStudio />);
    await screen.findByTestId('topic-dashboard');
    await waitFor(() => expect(nocturnalStatus).toHaveBeenCalled());
    expect(screen.queryByTestId('spineStudio-tab-advanced-badge')).not.toBeInTheDocument();
  });
});
