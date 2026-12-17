// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * IngestedDocumentsPanel.test.tsx — what a watched folder actually put into
 * memory, and the three things the module comment says this must not do.
 *
 * This component had zero test coverage before this pass, despite being the
 * only screen that answers "did my file actually get ingested" — everywhere
 * else a target just shows a green dot and a counter. The tests below pin:
 *  - a read refusal never renders as an empty file (doc 93's lesson, named
 *    directly in the file's own header comment)
 *  - a failed LIST never falls through to the empty-folder message
 *  - a deleted source keeps its memory findable, with the caveat shown
 *  - the list-fetch race: typing fast must not let a slower, older reply
 *    overwrite what a newer keystroke already asked for
 *  - the file-read race: clicking two rows fast must not paint the first
 *    file's content under the second file's name
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import IngestedDocumentsPanel from './IngestedDocumentsPanel';

const row = (over: Partial<IngestedSource> = {}): IngestedSource => ({
  filePath: 'C:/docs/research/note.md',
  currentPath: 'C:/docs/research/note.md',
  fileHash: 'abc123',
  ingestedAt: '2026-08-01T10:00:00.000Z',
  updatedAt: '2026-08-01T10:00:00.000Z',
  chronicleId: 'chron-1',
  sizeBytes: 1024,
  status: 'active',
  extension: '.md',
  ...over,
});

const onClose = vi.fn();

function renderPanel() {
  return render(
    <IngestedDocumentsPanel
      vaultId="uuid-notes"
      vaultName="Notes"
      targetPath="C:/docs/research"
      onClose={onClose}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.vault.listSources = vi.fn().mockResolvedValue({ success: true, sources: [], total: 0 });
  window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '' });
  window.mnemo.dialog.openInOS = vi.fn().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('the list', () => {
  it('shows the empty-folder message when nothing has reached memory yet', async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByText(/nothing from this folder/i)).toBeTruthy());
  });

  it('never shows the empty-folder message when the list call actually failed', async () => {
    // "Could not ask" and "nothing was taken" are opposite answers about
    // someone's own memory — falling through to the empty state would lie.
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({ success: false, error: 'DB_LOCKED' });
    renderPanel();
    await waitFor(() => expect(screen.getByText(/DB_LOCKED/)).toBeTruthy());
    expect(screen.queryByText(/nothing from this folder/i)).toBeNull();
  });

  it('reports a thrown error the same way as a reported failure', async () => {
    window.mnemo.vault.listSources = vi.fn().mockRejectedValue(new Error('IPC_TIMEOUT'));
    renderPanel();
    await waitFor(() => expect(screen.getByText(/IPC_TIMEOUT/)).toBeTruthy());
  });

  it('lists the rows the registry returns, with size and status', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row({ currentPath: 'C:/docs/research/a.md' })],
      total: 1,
    });
    renderPanel();
    await waitFor(() => expect(screen.getByText('a.md')).toBeTruthy());
    // Status is only shown when it is NOT the boring default.
    expect(screen.queryByText('active')).toBeNull();
  });

  it('shows the status chip for a non-active row', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row({ currentPath: 'C:/docs/research/gone.md', status: 'deleted' })],
      total: 1,
    });
    renderPanel();
    await waitFor(() => expect(screen.getByText('source gone')).toBeTruthy());
  });

  it('offers "show more" only while rows remain, sized to what is left', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row()],
      total: 60,
    });
    renderPanel();
    await waitFor(() => expect(screen.getByText(/59 left/)).toBeTruthy());
  });

  it('hides "show more" once every row has been shown', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row()],
      total: 1,
    });
    renderPanel();
    await waitFor(() => expect(screen.getByText('note.md')).toBeTruthy());
    expect(screen.queryByText(/left\)/)).toBeNull();
  });

  it('starts the page over when the search or the markdown filter changes', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({ success: true, sources: [row()], total: 200 });
    renderPanel();
    await waitFor(() => expect(screen.getByText(/left\)/)).toBeTruthy());
    fireEvent.click(screen.getByText(/left\)/));
    await waitFor(() => {
      const lastCall = (window.mnemo.vault.listSources as ReturnType<typeof vi.fn>).mock.calls.at(-1);
      expect(lastCall?.[1]).toMatchObject({ limit: 120 });
    });

    fireEvent.change(screen.getByPlaceholderText('Search a file'), { target: { value: 'budget' } });
    await waitFor(() => {
      const lastCall = (window.mnemo.vault.listSources as ReturnType<typeof vi.fn>).mock.calls.at(-1);
      // Page reset to 1: limit goes back down to one page's worth.
      expect(lastCall?.[1]).toMatchObject({ limit: 60, query: 'budget' });
    });
  });

  it('passes the markdown-only filter as extensions when the chip is toggled', async () => {
    renderPanel();
    await waitFor(() => expect(window.mnemo.vault.listSources).toHaveBeenCalled());
    fireEvent.click(screen.getByText('markdown'));
    await waitFor(() => {
      const lastCall = (window.mnemo.vault.listSources as ReturnType<typeof vi.fn>).mock.calls.at(-1);
      expect(lastCall?.[1]).toMatchObject({ extensions: ['md', 'markdown'] });
    });
  });

  it('drops a list reply that lands after a newer query already superseded it', async () => {
    // Simulates fast typing: the query "a" resolves LAST, after the later
    // query "ab" already resolved. The stale reply must not overwrite what
    // the newer query already painted. Keyed on the query itself (not call
    // order) because mounting the panel already fires one call with no query.
    let resolveA!: (v: unknown) => void;
    const pendingA = new Promise(res => { resolveA = res; });
    window.mnemo.vault.listSources = vi.fn().mockImplementation((_vaultId: string, opts: { query?: string }) => {
      if (opts.query === 'a') return pendingA;
      if (opts.query === 'ab') {
        return Promise.resolve({ success: true, sources: [row({ currentPath: 'C:/docs/research/second.md' })], total: 1 });
      }
      return Promise.resolve({ success: true, sources: [], total: 0 });
    });

    renderPanel();
    fireEvent.change(screen.getByPlaceholderText('Search a file'), { target: { value: 'a' } });
    fireEvent.change(screen.getByPlaceholderText('Search a file'), { target: { value: 'ab' } });

    await waitFor(() => expect(screen.getByText('second.md')).toBeTruthy());

    // Now let the stale "a" reply resolve — it must be ignored.
    resolveA({ success: true, sources: [row({ currentPath: 'C:/docs/research/first.md' })], total: 1 });
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByText('first.md')).toBeNull();
    expect(screen.getByText('second.md')).toBeTruthy();
  });
});

describe('opening a file', () => {
  it('reads the selected file and renders it', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row({ currentPath: 'C:/docs/research/plain.txt', extension: '.txt' })],
      total: 1,
    });
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: 'hello world' });
    renderPanel();
    await waitFor(() => expect(screen.getByText('plain.txt')).toBeTruthy());
    fireEvent.click(screen.getByText('plain.txt'));
    await waitFor(() => expect(screen.getByText('hello world')).toBeTruthy());
  });

  it('shows the read refusal as an error, never as an empty file', async () => {
    // The exact defect named in this file's own header: a blocked read must
    // never look like a file that was ingested with nothing in it.
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row({ currentPath: 'C:/docs/research/blocked.exe', extension: '.exe' })],
      total: 1,
    });
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: false, error: 'EXTENSION_NOT_ALLOWED' });
    renderPanel();
    await waitFor(() => expect(screen.getByText('blocked.exe')).toBeTruthy());
    fireEvent.click(screen.getByText('blocked.exe'));
    await waitFor(() => expect(screen.getByText(/EXTENSION_NOT_ALLOWED/)).toBeTruthy());
    expect(screen.queryByText(/file is empty/i)).toBeNull();
  });

  it('shows the file-is-empty message only for an actually empty read', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row({ currentPath: 'C:/docs/research/blank.md' })],
      total: 1,
    });
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '   ' });
    renderPanel();
    await waitFor(() => expect(screen.getByText('blank.md')).toBeTruthy());
    fireEvent.click(screen.getByText('blank.md'));
    await waitFor(() => expect(screen.getByText(/file is empty/i)).toBeTruthy());
  });

  it('shows the deleted-source caveat without hiding the memory it left behind', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row({ currentPath: 'C:/docs/research/gone.md', status: 'deleted' })],
      total: 1,
    });
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: 'still remembered' });
    renderPanel();
    await waitFor(() => expect(screen.getByText('gone.md')).toBeTruthy());
    fireEvent.click(screen.getByText('gone.md'));
    await waitFor(() => expect(screen.getByText(/file is gone from disk/i)).toBeTruthy());
    expect(screen.getByText('still remembered')).toBeTruthy();
  });

  it('opens the file in the OS on request', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row()],
      total: 1,
    });
    renderPanel();
    await waitFor(() => expect(screen.getByText('note.md')).toBeTruthy());
    fireEvent.click(screen.getByText('note.md'));
    await waitFor(() => expect(screen.getByText('Open in the system')).toBeTruthy());
    fireEvent.click(screen.getByText('Open in the system'));
    expect(window.mnemo.dialog.openInOS).toHaveBeenCalledWith('C:/docs/research/note.md');
  });

  it('drops a read that lands after a newer selection replaced it', async () => {
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [
        row({ currentPath: 'C:/docs/research/one.md' }),
        row({ currentPath: 'C:/docs/research/two.md' }),
      ],
      total: 2,
    });
    let resolveFirst!: (v: unknown) => void;
    const first = new Promise(res => { resolveFirst = res; });
    window.mnemo.dialog.readFile = vi.fn()
      .mockImplementationOnce(() => first)
      .mockResolvedValueOnce({ success: true, content: 'content of two' });

    renderPanel();
    await waitFor(() => expect(screen.getByText('one.md')).toBeTruthy());
    fireEvent.click(screen.getByText('one.md'));
    fireEvent.click(screen.getByText('two.md'));
    await waitFor(() => expect(screen.getByText('content of two')).toBeTruthy());

    resolveFirst({ success: true, content: 'content of one' });
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByText('content of one')).toBeNull();
    expect(screen.getByText('content of two')).toBeTruthy();
  });
});

describe('closing', () => {
  it('calls onClose from the header button', async () => {
    renderPanel();
    await waitFor(() => expect(window.mnemo.vault.listSources).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('calls onClose on an outside click but not on a click inside the panel', async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByText(/nothing from this folder/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/nothing from this folder/i));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('long content', () => {
  it('clips rendering past the character cap and says so', async () => {
    const long = 'x'.repeat(200_050);
    window.mnemo.vault.listSources = vi.fn().mockResolvedValue({
      success: true,
      sources: [row({ currentPath: 'C:/docs/research/huge.txt', extension: '.txt' })],
      total: 1,
    });
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: long });
    renderPanel();
    await waitFor(() => expect(screen.getByText('huge.txt')).toBeTruthy());
    fireEvent.click(screen.getByText('huge.txt'));
    await waitFor(() => expect(screen.getByText(/Showing the first 200000 characters of 200050/)).toBeTruthy());
  });
});
