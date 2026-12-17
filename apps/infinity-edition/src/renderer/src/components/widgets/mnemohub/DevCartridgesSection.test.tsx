// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevCartridgesSection.test.tsx — linked dev cartridges (creator sideload) UI.
 * Covers the 3 states, the license-gate message (revenue-critical copy), the
 * folder-dialog cancel path, unlink (incl. the sandbox-memory question), and
 * the repo dry-run verdicts, then the one-line-per-app view (open kanban tasks).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import { DevCartridgesSection } from './DevCartridgesSection';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  // The suite below reads the cards; the rows view has its own block at the end.
  localStorage.setItem('mnemohub.devlink.view', 'cards');
});
afterEach(() => { cleanup(); });

const linkedEntry = {
  path: 'C:\\dev\\my-app',
  id: '@dev/my-app',
  displayName: 'My App',
  version: '1.0.0',
  valid: true,
};

function mockLinked(entries: unknown[]) {
  mockMnemo.plugins.getLinkedDev.mockResolvedValue({ success: true, data: entries });
}

describe('DevCartridgesSection', () => {
  it('renders linked cartridges (data state) with name, version and path', async () => {
    mockLinked([linkedEntry]);
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());
    expect(screen.getByText('C:\\dev\\my-app')).toBeInTheDocument();
    // no repository declared → the manifest hint is shown
    expect(screen.getByText(/"repository"/)).toBeInTheDocument();
  });

  it('shows the empty state when nothing is linked', async () => {
    mockLinked([]);
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText(/no linked cartridge yet/i)).toBeInTheDocument());
  });

  it('shows the error state with a working retry', async () => {
    mockMnemo.plugins.getLinkedDev
      .mockResolvedValueOnce({ success: false, error: 'boom' })
      .mockResolvedValueOnce({ success: true, data: [linkedEntry] });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText(/could not load linked cartridges/i)).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /retry/i })); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());
  });

  it('links the picked folder, and does nothing when the dialog is cancelled', async () => {
    mockLinked([]);
    mockMnemo.dialog.selectFolder.mockResolvedValueOnce('C:\\dev\\new-app');
    mockMnemo.plugins.linkDev.mockResolvedValueOnce({ success: true, id: '@dev/new-app' });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /link a local cartridge/i })).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /link a local cartridge/i })); });
    expect(mockMnemo.plugins.linkDev).toHaveBeenCalledWith('C:\\dev\\new-app');

    // cancelled dialog → no link attempt
    mockMnemo.dialog.selectFolder.mockResolvedValueOnce(null);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /link a local cartridge/i })); });
    expect(mockMnemo.plugins.linkDev).toHaveBeenCalledTimes(1);
  });

  // The quota is now READ from the list instead of being discovered by clicking:
  // an unlicensed user with one cartridge linked learns why before trying, and
  // the button cannot be pressed at all. Main still refuses independently — this
  // asserts the UI stopped walking people into a wall, not that the wall moved.
  it('blocks the link button and says why once the free slot is used', async () => {
    mockLinked([linkedEntry]);
    await act(async () => { render(<DevCartridgesSection />); });

    const btn = await screen.findByRole('button', { name: /link a local cartridge/i });
    expect(btn).toBeDisabled();
    await waitFor(() => expect(screen.getByText(/free slot is taken/i)).toBeInTheDocument());

    // A disabled button must never reach main.
    await act(async () => { fireEvent.click(btn); });
    expect(mockMnemo.plugins.linkDev).not.toHaveBeenCalled();
  });

  // The creator door already worded the folder diagnostics; what it printed raw
  // were the codes the OTHER doors owned. Both halves come from one table now.
  it('words a link refusal, and does not print the code', async () => {
    mockLinked([]);
    mockMnemo.dialog.selectFolder.mockResolvedValueOnce('C:\dev\my-app\dist');
    mockMnemo.plugins.linkDev.mockResolvedValueOnce({ success: false, error: 'MANIFEST_IN_PARENT' });
    await act(async () => { render(<DevCartridgesSection />); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /link a local cartridge/i })); });

    await waitFor(() => expect(screen.getByText(/one folder up/i)).toBeInTheDocument());
    expect(screen.queryByText(/MANIFEST_IN_PARENT/)).not.toBeInTheDocument();
  });

  it('words a stale unlink instead of printing NOT_LINKED', async () => {
    mockLinked([linkedEntry]);
    mockMnemo.plugins.unlinkDev.mockResolvedValueOnce({ success: false, error: 'NOT_LINKED' });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^unlink$/i })); });
    await waitFor(() => expect(screen.getByText(/out of date/i)).toBeInTheDocument());
    expect(screen.queryByText(/NOT_LINKED/)).not.toBeInTheDocument();
  });

  it('unlinks a cartridge through the Unlink button (no sandbox → no question)', async () => {
    mockLinked([linkedEntry]);
    mockMnemo.plugins.unlinkDev.mockResolvedValueOnce({ success: true });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /unlink/i })); });
    expect(mockMnemo.plugins.unlinkDev).toHaveBeenCalledWith('C:\\dev\\my-app');
    expect(mockMnemo.vault.purgeAppSandbox).not.toHaveBeenCalled();
  });

  it('asks about the memory when the cartridge owns a sandbox — Keep unlinks without purging', async () => {
    mockLinked([linkedEntry]);
    mockMnemo.vault.appSandboxInfo.mockResolvedValueOnce({ success: true, exists: true, chronicles: 42 });
    mockMnemo.plugins.unlinkDev.mockResolvedValueOnce({ success: true });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^unlink$/i })); });
    expect(mockMnemo.vault.appSandboxInfo).toHaveBeenCalledWith('@dev/my-app');
    // nothing removed yet — the human decides first
    expect(mockMnemo.plugins.unlinkDev).not.toHaveBeenCalled();
    expect(screen.getByText(/42 chronicles this cartridge wrote/i)).toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /keep the memory/i })); });
    expect(mockMnemo.plugins.unlinkDev).toHaveBeenCalledWith('C:\\dev\\my-app');
    expect(mockMnemo.vault.purgeAppSandbox).not.toHaveBeenCalled();
  });

  it('Unlink and erase purges the sandbox AFTER a successful unlink', async () => {
    mockLinked([linkedEntry]);
    mockMnemo.vault.appSandboxInfo.mockResolvedValueOnce({ success: true, exists: true, chronicles: 3 });
    mockMnemo.plugins.unlinkDev.mockResolvedValueOnce({ success: true });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^unlink$/i })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /unlink and erase/i })); });
    expect(mockMnemo.plugins.unlinkDev).toHaveBeenCalledWith('C:\\dev\\my-app');
    expect(mockMnemo.vault.purgeAppSandbox).toHaveBeenCalledWith('@dev/my-app');
  });

  it('never purges when the unlink itself failed', async () => {
    mockLinked([linkedEntry]);
    mockMnemo.vault.appSandboxInfo.mockResolvedValueOnce({ success: true, exists: true, chronicles: 3 });
    mockMnemo.plugins.unlinkDev.mockResolvedValueOnce({ success: false, error: 'boom' });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^unlink$/i })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /unlink and erase/i })); });
    expect(mockMnemo.vault.purgeAppSandbox).not.toHaveBeenCalled();
  });

  it('Cancel keeps both the link and the memory', async () => {
    mockLinked([linkedEntry]);
    mockMnemo.vault.appSandboxInfo.mockResolvedValueOnce({ success: true, exists: true, chronicles: 3 });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^unlink$/i })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /cancel/i })); });
    expect(mockMnemo.plugins.unlinkDev).not.toHaveBeenCalled();
    expect(mockMnemo.vault.purgeAppSandbox).not.toHaveBeenCalled();
    expect(screen.queryByText(/chronicles this cartridge wrote/i)).not.toBeInTheDocument();
  });

  it('still unlinks (without asking) when the sandbox info call blows up', async () => {
    mockLinked([linkedEntry]);
    mockMnemo.vault.appSandboxInfo.mockRejectedValueOnce(new Error('ipc dead'));
    mockMnemo.plugins.unlinkDev.mockResolvedValueOnce({ success: true });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^unlink$/i })); });
    expect(mockMnemo.plugins.unlinkDev).toHaveBeenCalledWith('C:\\dev\\my-app');
    expect(mockMnemo.vault.purgeAppSandbox).not.toHaveBeenCalled();
  });

  it('runs the repo dry-run and reports "users would get this update" for a newer repo version', async () => {
    mockLinked([{ ...linkedEntry, repository: 'https://github.com/dev/my-app' }]);
    mockMnemo.plugins.checkRepo.mockResolvedValueOnce({ success: true, data: { id: '@dev/my-app', version: '1.1.0' } });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /test update/i })).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /test update/i })); });
    expect(mockMnemo.plugins.checkRepo).toHaveBeenCalledWith('https://github.com/dev/my-app');
    await waitFor(() => expect(screen.getByText(/v1\.1\.0.*users would get this update/i)).toBeInTheDocument());
  });

  it('🎭 a linked copy whose version is unread is not compared against an invented 0', async () => {
    mockLinked([{ ...linkedEntry, version: undefined, repository: 'https://github.com/dev/my-app' }]);
    mockMnemo.plugins.checkRepo.mockResolvedValueOnce({ success: true, data: { id: '@dev/my-app', version: '1.1.0' } });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /test update/i })).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /test update/i })); });
    await waitFor(() => expect(screen.getByText(/could not be read/i)).toBeInTheDocument());
    expect(screen.queryByText(/users would get this update/i)).not.toBeInTheDocument();
  });

  it('reports same-version, id mismatch, and repo failure verdicts', async () => {
    mockLinked([{ ...linkedEntry, repository: 'https://github.com/dev/my-app' }]);
    mockMnemo.plugins.checkRepo
      .mockResolvedValueOnce({ success: true, data: { id: '@dev/my-app', version: '1.0.0' } })
      .mockResolvedValueOnce({ success: true, data: { id: '@dev/other-id', version: '2.0.0' } })
      .mockResolvedValueOnce({ success: false, error: 'NO_MANIFEST' });
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /test update/i })).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /test update/i })); });
    await waitFor(() => expect(screen.getByText(/same as your linked copy/i)).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /test update/i })); });
    await waitFor(() => expect(screen.getByText(/manifest id differs/i)).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /test update/i })); });
    await waitFor(() => expect(screen.getByText(/repo check failed/i)).toBeInTheDocument());
  });
});

describe('DevCartridgesSection — one line per app', () => {
  const card = (id: string, app: string | undefined, col: string) => ({ id, text: id, app, col });

  beforeEach(() => { localStorage.removeItem('mnemohub.devlink.view'); });

  it('shows rows by default: name, version and the path in the tooltip only', async () => {
    mockLinked([linkedEntry]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-dev-view="rows"]')).not.toBeNull());
    expect(screen.getByText('My App')).toBeInTheDocument();
    expect(screen.getByText('v1.0.0')).toBeInTheDocument();
    expect(screen.queryByText(linkedEntry.path)).not.toBeInTheDocument();
    expect(screen.getByTitle(linkedEntry.path)).toBeInTheDocument();
    // the row keeps the card's actions
    expect(screen.getByRole('button', { name: /launch/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /unlink/i })).toBeInTheDocument();
  });

  it('counts the open kanban tasks of the app, not the done ones nor other apps', async () => {
    localStorage.setItem('mnemo_dev_board_v1', JSON.stringify([
      card('a', 'My App', 'backlog'), card('b', 'My App', 'testing'),
      card('c', 'My App', 'done'), card('d', 'Other', 'doing'), card('e', undefined, 'doing'),
    ]));
    mockLinked([linkedEntry]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-open-tasks]')).not.toBeNull());
    expect(container.querySelector('[data-open-tasks]')?.getAttribute('data-open-tasks')).toBe('2');
  });

  it('follows a card added in the kanban of the same window', async () => {
    const { updateBoardCards } = await import('./devBoardStore');
    mockLinked([linkedEntry]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-open-tasks]')?.getAttribute('data-open-tasks')).toBe('0'));
    await act(async () => { updateBoardCards([card('x', 'My App', 'doing') as never]); });
    expect(container.querySelector('[data-open-tasks]')?.getAttribute('data-open-tasks')).toBe('1');
  });

  it('🎭 an unreadable board reads as unknown, never as 0 open tasks', async () => {
    localStorage.setItem('mnemo_dev_board_v1', '{not json');
    mockLinked([linkedEntry]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-open-tasks]')).not.toBeNull());
    const cell = container.querySelector('[data-open-tasks]') as HTMLElement;
    expect(cell.getAttribute('data-open-tasks')).toBe('');
    expect(cell.textContent).toBe('—');
  });

  it('shows how old the last commit is, with its subject in the tooltip', async () => {
    const at = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
    mockMnemo.plugins.devGitActivity.mockResolvedValueOnce({ success: true, data: { [linkedEntry.path]: { state: 'ok', at, subject: 'fix: the export' } } });
    mockLinked([linkedEntry]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-last-commit="ok"]')).not.toBeNull());
    const cell = container.querySelector('[data-last-commit="ok"]') as HTMLElement;
    expect(cell.textContent).toBe('3 days ago');
    expect(cell.getAttribute('title')).toMatch(/^fix: the export · /);
  });

  it('🎭 a failed commit read shows « ? », never « no commit »', async () => {
    mockMnemo.plugins.devGitActivity.mockResolvedValueOnce({ success: true, data: { [linkedEntry.path]: { state: 'error', error: 'GIT_TIMEOUT' } } });
    mockLinked([linkedEntry]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-last-commit="error"]')).not.toBeNull());
    const cell = container.querySelector('[data-last-commit="error"]') as HTMLElement;
    expect(cell.textContent).toBe('?');
    expect(cell.getAttribute('title')).toMatch(/GIT_TIMEOUT/);
  });

  it('offers Publish on an app never submitted, never on one already live in the store', async () => {
    const live = { ...linkedEntry, path: 'C:/dev/live-app', id: '@dev/live-app', displayName: 'Live App' };
    mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [{ id: '@dev/live-app', version: '1.0.0' }], version: '1', verified: true, source: 'mock' } });
    mockLinked([linkedEntry, live]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection onPublish={vi.fn()} />)); });
    await waitFor(() => expect(container.querySelector('[data-publish-state="live"]')).not.toBeNull());
    const liveRow = container.querySelector('[data-publish-state="live"]') as HTMLElement;
    const newRow = container.querySelector('[data-publish-state="not_submitted"]') as HTMLElement;
    expect(within(liveRow).queryByRole('button', { name: /publish/i })).toBeNull();
    expect(within(newRow).getByRole('button', { name: /publish/i })).toBeInTheDocument();
    mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [], version: '0', verified: true, source: 'empty' } });
  });

  it('names the missing step when the code is ahead of its repo, without a click (Translator, 16/11)', async () => {
    const ahead = { ...linkedEntry, path: 'C:/dev/translator', id: '@dev/translator', displayName: 'Translator', version: '2.0.0', repository: 'https://github.com/dev/translator' };
    mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [{ id: '@dev/translator', version: '1.3.3' }], version: '1', verified: true, source: 'mock' } });
    mockMnemo.plugins.checkRepo.mockResolvedValue({ success: true, data: { id: '@dev/translator', version: '1.3.3' } });
    mockLinked([ahead]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-publish-gap="push_repo"]')).not.toBeNull());
    expect(mockMnemo.plugins.checkRepo).toHaveBeenCalledWith('https://github.com/dev/translator');
    const line = container.querySelector('[data-publish-gap="push_repo"]') as HTMLElement;
    expect(line.textContent).toMatch(/2\.0\.0/);
    expect(line.textContent).toMatch(/1\.3\.3/);
    expect(container.querySelector('[data-publish-gap-summary="1"]')).not.toBeNull();
    mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [], version: '0', verified: true, source: 'empty' } });
  });

  it('says « re-sign the catalog » once the repo is pushed but the store has not moved', async () => {
    const pushed = { ...linkedEntry, path: 'C:/dev/law', id: '@dev/law', displayName: 'Law', version: '0.13.0', repository: 'https://github.com/dev/law' };
    mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [{ id: '@dev/law', version: '0.12.0' }], version: '1', verified: true, source: 'mock' } });
    mockMnemo.plugins.checkRepo.mockResolvedValue({ success: true, data: { id: '@dev/law', version: '0.13.0' } });
    mockLinked([pushed]);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<DevCartridgesSection />)); });
    await waitFor(() => expect(container.querySelector('[data-publish-gap="sign_catalog"]')).not.toBeNull());
    expect(container.querySelector('[data-publish-gap="push_repo"]')).toBeNull();
    mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [], version: '0', verified: true, source: 'empty' } });
  });

  it('switches to cards and remembers it', async () => {
    mockLinked([linkedEntry]);
    await act(async () => { render(<DevCartridgesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /^cards$/i })).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^cards$/i })); });
    expect(screen.getByText('My App · v1.0.0')).toBeInTheDocument();
    expect(localStorage.getItem('mnemohub.devlink.view')).toBe('cards');
  });
});
