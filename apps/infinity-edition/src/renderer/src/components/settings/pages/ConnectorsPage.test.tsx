// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Connectors: the three states of the page, the truth each tile
 * tells about writing, and that every tile opens the setup that exists.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ConnectorsPage from './ConnectorsPage';
import { __resetNotionVerifyCacheForTests, rememberVerify } from './notionVerifyCache';
import { consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../../lib/settingsDeepLink';

const connectors = () => window.mnemo.connectors as unknown as { notesSources: ReturnType<typeof vi.fn>; graphifyProjects: ReturnType<typeof vi.fn> };
const notion = () => window.mnemo.notion as unknown as { status: ReturnType<typeof vi.fn> };
const affine = () => window.mnemo.affine as unknown as { status: ReturnType<typeof vi.fn> };
const obsidian = () => window.mnemo.obsidian as unknown as { vaults: ReturnType<typeof vi.fn> };

const folder = (kind: string, over: Record<string, unknown> = {}) => ({
  kind, path: `C:/${kind}`, vaultId: 'v1', vaultName: 'Notes', enabled: true, exists: true, watchedNow: true,
  lastEventAt: '2026-11-03T08:00:00.000Z', lastSync: null, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  __resetNotionVerifyCacheForTests();
  consumeSettingsDeepLink();
  connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [] } });
  notion().status.mockResolvedValue({ success: true, data: { token: { present: false, savedAt: null, seal: 'sealed' }, account: null } });
  affine().status.mockResolvedValue({ success: true, data: { dataDir: null, workspaces: [] } });
  obsidian().vaults = vi.fn().mockResolvedValue({ success: true, data: { vaults: [] } });
  connectors().graphifyProjects.mockResolvedValue({ success: true, data: { engineLive: true, refused: [], projects: [], truncated: false } });
  localStorage.removeItem('mnemo:graphify_roots');
});

describe('ConnectorsPage, what the verification found', () => {
  it('asks Notion itself and flags a revoked token without the Notion panel opened', async () => {
    notion().status.mockImplementation(async (req?: { verify?: boolean }) => ({
      success: true,
      data: { token: { present: true, savedAt: 1, seal: 'sealed' }, account: req?.verify ? { ok: false, error: 'UNAUTHORIZED', detail: '401' } : null },
    }));
    render(<ConnectorsPage />);
    expect((await screen.findByTestId('connector-notion')).getAttribute('data-state')).toBe('issue');
  });

  it('still shows the five tiles when the extra statuses all fail', async () => {
    notion().status.mockRejectedValue(new Error('down'));
    affine().status.mockRejectedValue(new Error('down'));
    obsidian().vaults = vi.fn().mockRejectedValue(new Error('down'));
    render(<ConnectorsPage />);
    expect(await screen.findByTestId('connector-folder')).toBeTruthy();
    expect(screen.queryByTestId('connectors-error')).toBeNull();
    expect(screen.getByTestId('connector-affine').textContent).not.toMatch(/found on this machine|trouvé/i);
  });

  it('reads again on « Read again », and drops stale tiles when that read fails', async () => {
    const user = userEvent.setup();
    render(<ConnectorsPage />);
    await screen.findByTestId('connector-obsidian');
    connectors().notesSources.mockResolvedValue({ success: false, error: 'SOURCES_FAILED' });
    await user.click(screen.getByRole('button', { name: /read again|relire/i }));
    expect(await screen.findByTestId('connectors-error')).toBeTruthy();
    expect(connectors().notesSources).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('connector-obsidian')).toBeNull();
  });

  it('says « unknown », not « never », for the last time of an unknown tile', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: false, folders: [] } });
    render(<ConnectorsPage />);
    const tile = await screen.findByTestId('connector-obsidian');
    expect(tile.textContent).toMatch(/(last seen|vu le)\s*(unknown|inconnu)/i);
    expect(tile.textContent).not.toMatch(/(last seen|vu le)\s*(never|jamais)/i);
  });
});

describe('ConnectorsPage', () => {
  it('shows six tiles, ONE for Notion, none connected, when nothing is set up', async () => {
    render(<ConnectorsPage />);
    for (const id of ['notion', 'obsidian', 'affine', 'logseq', 'graphify', 'folder'])
      expect((await screen.findByTestId(`connector-${id}`)).getAttribute('data-state')).toBe('off');
    expect(screen.queryByTestId('connector-notion-export')).toBeNull();
  });

  it('marks a watched Obsidian vault connected and names its vault', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('obsidian')] } });
    render(<ConnectorsPage />);
    const tile = await screen.findByTestId('connector-obsidian');
    expect(tile.getAttribute('data-state')).toBe('connected');
    expect(within(tile).getByText('Notes')).toBeTruthy();
  });

  it('tells the truth about Obsidian: it writes notes when asked', async () => {
    render(<ConnectorsPage />);
    const tile = await screen.findByTestId('connector-obsidian');
    expect(tile.textContent).toContain('_mnemosyne-notes');
    expect((await screen.findByTestId('connector-notion')).textContent).toMatch(/nothing is ever written to notion|rien n'est jamais écrit dans notion/i);
  });

  it('says the folders are unknown when DocWatch did not start, never « not set up »', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: false, folders: [] } });
    render(<ConnectorsPage />);
    expect(await screen.findByTestId('connectors-engine-down')).toBeTruthy();
    expect((await screen.findByTestId('connector-obsidian')).getAttribute('data-state')).toBe('unknown');
  });

  it('shows the error instead of empty tiles when the status cannot be read', async () => {
    connectors().notesSources.mockResolvedValue({ success: false, error: 'SOURCES_FAILED' });
    render(<ConnectorsPage />);
    expect(await screen.findByTestId('connectors-error')).toBeTruthy();
    expect(screen.queryByTestId('connector-obsidian')).toBeNull();
  });

  it('shows a loading line first', () => {
    connectors().notesSources.mockReturnValue(new Promise(() => {}));
    render(<ConnectorsPage />);
    expect(screen.getByTestId('connectors-loading')).toBeTruthy();
  });

  it('opens a setup right under the row of the tile pressed, never at the top or below every tile', async () => {
    const user = userEvent.setup();
    render(<ConnectorsPage />);
    // jsdom has no grid: one tile per row, so the panel follows the tile pressed.
    await user.click(await screen.findByTestId('connector-affine-open'));
    const affinePanel = await screen.findByTestId('connectors-panel-affine');
    expect(screen.getByTestId('connector-affine').nextElementSibling).toBe(affinePanel);
    await user.click(screen.getByTestId('connector-notion-open'));
    const panel = await screen.findByTestId('connectors-panel-notion');
    expect(await screen.findByTestId('notion-import')).toBeTruthy();
    expect(screen.getByTestId('connector-notion').nextElementSibling).toBe(panel);
    // The same button closes it, and says so.
    expect(screen.getByTestId('connector-notion-open').textContent).toMatch(/close|fermer/i);
  });

  it('sets up every connector HERE, never through Settings › Vaults', async () => {
    const user = userEvent.setup();
    const heard = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, heard);
    try {
      render(<ConnectorsPage />);
      await user.click(await screen.findByTestId('connector-affine-open'));
      expect(await screen.findByTestId('affine-import')).toBeTruthy();
      for (const id of ['obsidian', 'logseq', 'folder']) {
        await user.click(screen.getByTestId(`connector-${id}-open`));
        expect(await screen.findByTestId(`connectors-panel-${id}`)).toBeTruthy();
        expect(await screen.findByTestId('link-folder')).toBeTruthy();
      }
      expect(heard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, heard);
    }
  });

  it('opens one setup at a time, and its cross closes it', async () => {
    const user = userEvent.setup();
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-notion-open'));
    await user.click(screen.getByTestId('connector-obsidian-open'));
    expect(screen.queryByTestId('connectors-panel-notion')).toBeNull();
    expect(await screen.findByTestId('connectors-panel-obsidian')).toBeTruthy();
    await user.click(screen.getByTestId('connectors-panel-close'));
    expect(screen.queryByTestId('connectors-panel-obsidian')).toBeNull();
  });

  it('offers to link the folder a Notion import wrote into when no vault watches it', async () => {
    const user = userEvent.setup();
    notion().status.mockResolvedValue({ success: true, data: { token: { present: true, savedAt: 1, seal: 'sealed' }, account: { ok: true, name: 'Ada', workspace: null, type: 'person' } } });
    (window.mnemo.notion.import as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true,
      data: { targetDir: 'C:/Notion out', pagesSeen: 1, pagesWritten: 1, pagesUnchanged: 0, rowsWritten: 0, filesSaved: 0, filesKept: 0, filesSkipped: [], blocksUnread: 0, searchIncomplete: false, notSeen: [], removed: [], failed: [], stoppedEarly: false },
    });
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/Notion out') as never;
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-notion-open'));
    await user.click(await screen.findByRole('button', { name: /choose a folder|choisir un dossier/i }));
    const importButton = await screen.findByTestId('notion-import-button');
    await waitFor(() => expect((importButton as HTMLButtonElement).disabled).toBe(false));
    await user.click(importButton);
    expect(await screen.findByTestId('connectors-notion-link')).toBeTruthy();
  });

  it('lists the folders of a connected tile in its setup', async () => {
    const user = userEvent.setup();
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('obsidian', { path: 'C:/My vault' })] } });
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-obsidian-open'));
    expect((await screen.findByTestId('connectors-panel-folders')).textContent).toContain('C:/My vault');
  });

  it('flags a refused Notion token on the Notion tile', async () => {
    rememberVerify({ ok: false, error: 'UNAUTHORIZED', detail: '401' });
    render(<ConnectorsPage />);
    expect((await screen.findByTestId('connector-notion')).getAttribute('data-state')).toBe('issue');
  });

  it('says AFFiNE is on this machine when it is', async () => {
    affine().status.mockResolvedValue({ success: true, data: { dataDir: 'C:/AFFiNE', workspaces: [] } });
    render(<ConnectorsPage />);
    expect((await screen.findByTestId('connector-affine')).textContent).toMatch(/found on this machine|trouvé sur cette machine/i);
  });
});

describe('ConnectorsPage remembers the last Notion import', () => {
  const lastImportAt = (dir: string) => ({
    success: true,
    data: {
      token: { present: true, savedAt: 1, seal: 'sealed' },
      account: null,
      lastImport: { targetDir: dir, pagesSeen: 55, pagesWritten: 55, pagesUnchanged: 0, rowsWritten: 38, filesSaved: 3, filesKept: 0, filesSkipped: [], blocksUnread: 1, searchIncomplete: false, notSeen: [], removed: [], failed: [], stoppedEarly: false, at: '2026-11-03T19:07:22.380Z' },
      running: null,
    },
  });

  it('says on the Notion tile where the pages went, and offers to link that folder', async () => {
    const user = userEvent.setup();
    notion().status.mockResolvedValue(lastImportAt('C:/Users/ada/Documents/notion'));
    render(<ConnectorsPage />);
    expect((await screen.findByTestId('connector-notion')).textContent).toContain('C:/Users/ada/Documents/notion');
    await user.click(screen.getByTestId('connector-notion-open'));
    expect(await screen.findByTestId('connectors-notion-link')).toBeTruthy();
  });

  it('puts the import folder in memory in ONE press, from the Notion panel', async () => {
    const user = userEvent.setup();
    const v = window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
    v.scanTree!.mockResolvedValue({ success: true, nodes: [] });
    v.getConfig!.mockResolvedValue({ rootPath: 'C:/vaults' });
    v.create!.mockResolvedValue({ success: true, manifest: { id: 'notion', displayName: 'Notion', absolutePath: 'C:/vaults/notion', type: 'CUSTOM' } });
    v.setDocWatch!.mockResolvedValue({ success: true });
    notion().status.mockResolvedValue(lastImportAt('C:/Users/ada/Documents/notion'));
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-notion-open'));
    await user.click(await screen.findByTestId('connectors-notion-store'));
    const stored = await screen.findByTestId('connectors-notion-stored');
    expect(stored.textContent).toContain('Notion');
    // connectors-notion-stored-promise (2026-11-14): no delay is promised; a
    // wave above 150 files waits for an approval asked elsewhere.
    expect(stored.textContent).not.toMatch(/minute/i);
    expect(v.setDocWatch).toHaveBeenCalledWith('C:/vaults/notion', expect.objectContaining({ path: 'C:/Users/ada/Documents/notion' }));
    expect(connectors().notesSources.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('says why the one press failed, and offers the way to Vaults when no vault folder is set', async () => {
    const user = userEvent.setup();
    const v = window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
    // What main answers with no vault root at all: a sentence, not a code.
    v.scanTree!.mockResolvedValue({ success: false, nodes: [], error: 'No vault root configured' });
    notion().status.mockResolvedValue(lastImportAt('C:/Users/ada/Documents/notion'));
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-notion-open'));
    await user.click(await screen.findByTestId('connectors-notion-store'));
    const error = await screen.findByTestId('connectors-notion-store-error');
    // connectors-no-vault-pointer (2026-11-14): impersonal, in the person's
    // language, and a button instead of a path to follow or main's English line.
    expect(error.textContent).toMatch(/no vault folder is set on this machine yet/i);
    expect(error.textContent).not.toMatch(/No vault root configured/);
    expect(error.textContent).not.toMatch(/Settings › Vaults/);
    expect(screen.queryByTestId('connectors-notion-stored')).toBeNull();
    await user.click(screen.getByTestId('connectors-notion-open-vaults'));
    // On the vault list, whose header creates one: without a tab, Vaults opened
    // on the tab remembered last, Maintenance as well (review, 2026-11-14).
    expect(consumeSettingsDeepLink()).toEqual({ page: 'vaults', tab: 'vaults' });
  });

  it('says a vault folder that is set but unreadable, never that none is set', async () => {
    const user = userEvent.setup();
    const v = window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
    // The tree was read (a root IS set) but its config was not: an unplugged
    // drive, a missing .mnemosyne/config.json.
    v.scanTree!.mockResolvedValue({ success: true, nodes: [] });
    v.getConfig!.mockResolvedValue(null);
    notion().status.mockResolvedValue(lastImportAt('C:/Users/ada/Documents/notion'));
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-notion-open'));
    await user.click(await screen.findByTestId('connectors-notion-store'));
    const error = await screen.findByTestId('connectors-notion-store-error');
    expect(error.textContent).toMatch(/cannot be found or read/i);
    expect(error.textContent).not.toMatch(/no vault folder is set/i);
    await user.click(screen.getByTestId('connectors-notion-open-vaults'));
    expect(consumeSettingsDeepLink()).toEqual({ page: 'vaults', tab: 'vaults' });
  });

  /**
   * connectors-notion-stored-promise (2026-11-14): main answers `success` with
   * `watched: false` and a `watchError` when it saved the folder but could not
   * watch it (DocWatch not started, the vault not mounted). The receipt said
   * « the vault watches the Notion pages » all the same.
   */
  it('never says « watches » when main kept the folder without watching it', async () => {
    const user = userEvent.setup();
    const v = window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
    v.scanTree!.mockResolvedValue({ success: true, nodes: [] });
    v.getConfig!.mockResolvedValue({ rootPath: 'C:/vaults' });
    v.create!.mockResolvedValue({ success: true, manifest: { id: 'notion', displayName: 'Notion', absolutePath: 'C:/vaults/notion', type: 'CUSTOM' } });
    v.setDocWatch!.mockResolvedValueOnce({
      success: true, watched: false, watchError: 'DocWatch engine not started yet — the folder will be watched after the next launch',
    });
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    notion().status.mockResolvedValue(lastImportAt('C:/Users/ada/Documents/notion'));
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-notion-open'));
    await user.click(await screen.findByTestId('connectors-notion-store'));
    const alert = await screen.findByTestId('connectors-notion-stored-unwatched');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('« Notion »');
    expect(alert.textContent).toMatch(/has not started/);
    expect(alert.textContent).toContain('DocWatch engine not started yet');
    expect(alert.textContent).not.toMatch(/watches the Notion pages/i);
    expect(screen.queryByTestId('connectors-notion-stored')).toBeNull();
    quiet.mockRestore();
  });

  it('offers nothing when a watched parent folder already holds it', async () => {
    const user = userEvent.setup();
    notion().status.mockResolvedValue(lastImportAt('C:\\Users\\ada\\Documents\\notion'));
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('folder', { path: 'C:/Users/ada/Documents' })] } });
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-notion-open'));
    await screen.findByTestId('notion-import');
    expect(screen.queryByTestId('connectors-notion-link')).toBeNull();
    expect(screen.getByTestId('connector-notion').textContent).not.toMatch(/no vault watches|aucun coffre ne surveille/i);
  });
});

describe('ConnectorsPage, the graphify tile (doc 208 §5.11)', () => {
  const project = (path: string, stale: boolean | null) => ({ path, graphAt: '2026-11-08T09:30:00.000Z', lastCommitAt: null, stale });
  const scan = (projects: ReturnType<typeof project>[], over: Record<string, unknown> = {}) =>
    connectors().graphifyProjects.mockResolvedValue({ success: true, data: { engineLive: true, refused: [], projects, truncated: false, ...over } });

  it('lists each project with the age of its graph, and says unknown, never up to date, when it is unknown', async () => {
    const user = userEvent.setup();
    scan([project('C:/code/app', true), project('C:/code/lib', false), project('C:/code/tool', null)]);
    render(<ConnectorsPage />);
    expect((await screen.findByTestId('connector-graphify')).textContent).toMatch(/3 project\(s\) found, 1 behind|3 projet\(s\) trouvé\(s\), 1 en retard/);
    await user.click(screen.getByTestId('connector-graphify-open'));
    const ages = (await screen.findAllByTestId('graphify-age')).map((el) => el.getAttribute('data-age'));
    expect(ages).toEqual(['behind', 'current', 'unknown']);
    expect(screen.getAllByTestId('graphify-age')[2]?.textContent).not.toMatch(/up to date|à jour/i);
    expect(screen.getByTestId('graphify-credit')).toBeTruthy();
  });

  it('offers to watch the SOURCE folder of a project no vault watches, and nothing for a watched one', async () => {
    const user = userEvent.setup();
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('graphify', { path: 'C:/code/app', vaultName: 'Code' })] } });
    scan([project('C:/code/app', false), project('C:/other/lib', false)]);
    render(<ConnectorsPage />);
    expect((await screen.findByTestId('connector-graphify')).getAttribute('data-state')).toBe('connected');
    await user.click(screen.getByTestId('connector-graphify-open'));
    const rows = await screen.findAllByTestId('graphify-project');
    expect(within(rows[0]!).getByTestId('graphify-watched').textContent).toContain('Code');
    expect(within(rows[0]!).queryByTestId('graphify-watch')).toBeNull();
    await user.click(within(rows[1]!).getByTestId('graphify-watch'));
    const link = await within(rows[1]!).findByTestId('link-folder');
    expect(link.textContent).toContain('C:/other/lib');
    expect(link.textContent).not.toContain('graphify-out');
  });

  it('flags a watched graphify-out and offers the project folder instead', async () => {
    const user = userEvent.setup();
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('graphify', { path: 'C:/code/app/graphify-out' })] } });
    scan([project('C:/code/app', null)]);
    render(<ConnectorsPage />);
    expect((await screen.findByTestId('connector-graphify')).getAttribute('data-state')).toBe('issue');
    await user.click(screen.getByTestId('connector-graphify-open'));
    expect(await screen.findByTestId('graphify-output-watched')).toBeTruthy();
    // A watched graphify-out holds the map, not the project: the project is offered.
    expect(screen.getByTestId('graphify-watch')).toBeTruthy();
  });

  it('with nothing found, gives the two commands and graphify\'s repository, and never an install into the agent', async () => {
    const user = userEvent.setup();
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-graphify-open'));
    const commands = (await screen.findAllByTestId('graphify-command')).map((el) => el.textContent);
    expect(commands).toEqual(['pip install graphifyy', 'graphify extract . --code-only']);
    expect(screen.getByTestId('graphify-panel').textContent).not.toMatch(/graphify (claude |hook )?install/);
    await user.click(screen.getByTestId('graphify-repo-link'));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith('https://github.com/Graphify-Labs/graphify');
  });

  it('searches a folder the person picks, and keeps it for the next visit', async () => {
    const user = userEvent.setup();
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/Users/me/code') as never;
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-graphify-open'));
    await user.click(await screen.findByTestId('graphify-pick'));
    await waitFor(() => expect(connectors().graphifyProjects).toHaveBeenLastCalledWith(['C:/Users/me/code']));
    expect(JSON.parse(localStorage.getItem('mnemo:graphify_roots') ?? '[]')).toEqual(['C:/Users/me/code']);
  });

  it('says the error and the refused folders, never an empty list in their place', async () => {
    const user = userEvent.setup();
    connectors().graphifyProjects.mockResolvedValue({ success: false, error: 'TIMEOUT' });
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-graphify-open'));
    expect((await screen.findByTestId('graphify-error')).textContent).toContain('TIMEOUT');
    expect(screen.queryByTestId('graphify-howto')).toBeNull();
  });
});

/**
 * connectors-notion-connected-label (2026-11-14): main never syncs Notion; its
 * pages arrive on « Import now ». « Connected » with a green ✓ read as a sync.
 */
describe('ConnectorsPage, the Notion tile says what happened, not a sync', () => {
  it('reads « Imported » and « Last import » on a watched Notion folder', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('notion-direct')] } });
    render(<ConnectorsPage />);
    const tile = await screen.findByTestId('connector-notion');
    expect(tile.getAttribute('data-state')).toBe('connected');
    expect(tile.querySelector('.cx-state')?.textContent).toBe('Imported');
    expect(within(tile).getByText('Last import')).toBeTruthy();
    expect(within(tile).queryByText('Last seen')).toBeNull();
  });

  it('keeps « Connected » on a watched Obsidian vault', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('obsidian')] } });
    render(<ConnectorsPage />);
    const tile = await screen.findByTestId('connector-obsidian');
    expect(tile.querySelector('.cx-state')?.textContent).toBe('Connected');
    expect(within(tile).getByText('Last seen')).toBeTruthy();
  });
});

/**
 * connectors-notion-connected-label, second pass (2026-11-14): the date under
 * « Last import » fell back on the last FILE EVENT (the start-up scan touches
 * every known file), and took main's last import whatever folder it wrote to.
 */
describe('ConnectorsPage, the date under « Last import »', () => {
  /** The date as the page writes it (same call, so the same time zone). */
  const shown = (iso: string) => new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
  const status = (lastImport: { targetDir: string; at: string } | null) => ({
    success: true,
    data: {
      token: { present: true, savedAt: 1, seal: 'sealed' },
      account: null,
      lastImport: lastImport && { pagesSeen: 3, pagesWritten: 3, pagesUnchanged: 0, rowsWritten: 0, filesSaved: 0, filesKept: 0, filesSkipped: [], blocksUnread: 0, searchIncomplete: false, notSeen: [], removed: [], failed: [], stoppedEarly: false, ...lastImport },
      running: null,
    },
  });
  const EVENT = '2026-11-14T06:30:00.000Z';
  const RUN = '2026-10-01T10:00:00.000Z';
  const IMPORT = '2026-11-03T19:07:22.380Z';

  it('says « Unknown », never a file event\'s date, when no import date was measured', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('notion-direct', { path: 'C:/Notion', lastEventAt: EVENT, lastSync: null })] } });
    notion().status.mockResolvedValue(status(null));
    render(<ConnectorsPage />);
    const tile = await screen.findByTestId('connector-notion');
    expect(within(tile).getByText('Last import')).toBeTruthy();
    const value = within(tile).getByTestId('connector-notion-when');
    expect(value.textContent).toBe('Unknown');
    expect(value.textContent).not.toContain(shown(EVENT));
  });

  it('shows main\'s last import when it wrote into this tile\'s folder', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('notion-direct', { path: 'C:/Notion', lastEventAt: EVENT, lastSync: RUN })] } });
    notion().status.mockResolvedValue(status({ targetDir: 'C:\\Notion', at: IMPORT }));
    render(<ConnectorsPage />);
    const value = await within(await screen.findByTestId('connector-notion')).findByTestId('connector-notion-when');
    expect(value.textContent).toBe(shown(IMPORT));
  });

  it('ignores an import into another folder, and keeps the date this folder\'s manifest records', async () => {
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('notion-direct', { path: 'C:/Notion A', lastEventAt: EVENT, lastSync: RUN })] } });
    // A trial import today into B, a folder no vault watches.
    notion().status.mockResolvedValue(status({ targetDir: 'C:/Notion B', at: IMPORT }));
    render(<ConnectorsPage />);
    const value = await within(await screen.findByTestId('connector-notion')).findByTestId('connector-notion-when');
    expect(value.textContent).toBe(shown(RUN));
  });
});

/**
 * connectors-affine-not-put-in-memory (2026-11-14): the folder an AFFiNE import
 * wrote into was dropped; nothing offered to watch it, and the tile stayed
 * « Not set up » while the receipt read as done.
 */
describe('ConnectorsPage, an AFFiNE import into a folder no vault watches', () => {
  const workspace = {
    id: 'ws-1', peer: 'local', kind: 'workspace', dbPath: 'C:/x/storage.db', layout: 'v2', channel: 'AFFiNE', key: 'AFFiNE/local/ws-1', name: 'Notes',
  };

  it('offers to link that folder to a vault, right under the receipt', async () => {
    const user = userEvent.setup();
    const v = window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
    v.scanTree!.mockResolvedValue({ success: true, nodes: [] });
    affine().status.mockResolvedValue({ success: true, data: { dataDir: 'C:/AFFiNE', workspaces: [workspace] } });
    (window.mnemo.affine.import as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true, data: { targetDir: 'C:/AFFiNE out', workspaces: [], missing: [], failed: [] },
    });
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/AFFiNE out') as never;
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-affine-open'));
    await user.click(await screen.findByRole('button', { name: /choose a folder/i }));
    const importButton = await screen.findByRole('button', { name: /^import$/i });
    await waitFor(() => expect((importButton as HTMLButtonElement).disabled).toBe(false));
    await user.click(importButton);
    const block = await screen.findByTestId('connectors-affine-link');
    expect(block.textContent).toMatch(/not watched yet/i);
    // The linking brick, preset on that folder (it loads lazily).
    expect(await within(block).findByText('C:/AFFiNE out')).toBeTruthy();
  });

  it('offers nothing when a watched folder already holds it', async () => {
    const user = userEvent.setup();
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('folder', { path: 'C:/AFFiNE out' })] } });
    affine().status.mockResolvedValue({ success: true, data: { dataDir: 'C:/AFFiNE', workspaces: [workspace] } });
    (window.mnemo.affine.import as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true, data: { targetDir: 'C:/AFFiNE out/sub', workspaces: [], missing: [], failed: [] },
    });
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/AFFiNE out/sub') as never;
    render(<ConnectorsPage />);
    await user.click(await screen.findByTestId('connector-affine-open'));
    await user.click(await screen.findByRole('button', { name: /choose a folder/i }));
    const importButton = await screen.findByRole('button', { name: /^import$/i });
    await waitFor(() => expect((importButton as HTMLButtonElement).disabled).toBe(false));
    await user.click(importButton);
    await waitFor(() => expect(window.mnemo.affine.import).toHaveBeenCalled());
    await waitFor(() => expect(connectors().notesSources.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByTestId('connectors-affine-link')).toBeNull();
  });
});

/**
 * connectors-no-unlink (2026-11-14): « Manage » listed a folder with no way to
 * let it go; that lived in Vaults › the vault › Sources.
 */
describe('ConnectorsPage, letting a watched folder go from its panel', () => {
  const tree = [{ manifest: { id: 'v1', displayName: 'Notes', absolutePath: 'C:/vaults/notes', docWatchTargets: [] }, children: [], depth: 0 }];
  const v = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    v().scanTree!.mockResolvedValue({ success: true, nodes: tree });
    connectors().notesSources.mockResolvedValue({ success: true, data: { engineLive: true, folders: [folder('obsidian', { path: 'C:/My vault', exists: false })] } });
  });

  /** Opens the Obsidian panel and waits for its lazy linking brick, so nothing suspends mid-test. */
  const openObsidian = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
    await user.click(await screen.findByTestId('connector-obsidian-open'));
    await screen.findByTestId('link-folder');
  };

  it('stops watching on the second click only, then reads the folders again', async () => {
    const user = userEvent.setup();
    v().removeDocWatch!.mockResolvedValue({ success: true });
    render(<ConnectorsPage />);
    await openObsidian(user);
    const unwatch = await screen.findByTestId('connectors-folder-unwatch');
    expect(unwatch.textContent).toBe('Stop watching');

    await user.click(unwatch);
    expect(v().removeDocWatch).not.toHaveBeenCalled();
    expect(unwatch.textContent).toBe('Confirm: stop watching');

    await user.click(unwatch);
    await waitFor(() => expect(v().removeDocWatch).toHaveBeenCalledWith('C:/vaults/notes', 'C:/My vault'));
    const note = await screen.findByTestId('connectors-unwatch-note');
    expect(note.textContent).toMatch(/no longer watched/i);
    expect(note.textContent).toContain('« Notes »');
    // The row is gone once the list is read again: the receipt names the folder.
    expect(note.textContent).toContain('« C:/My vault »');
    await waitFor(() => expect(connectors().notesSources.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('finds the vault of a folder watched by a SUB-vault, to let it go and to open it', async () => {
    const user = userEvent.setup();
    v().scanTree!.mockResolvedValue({
      success: true,
      nodes: [{
        manifest: { id: 'root', displayName: 'Work', absolutePath: 'C:/vaults/work', docWatchTargets: [] }, depth: 0,
        children: [{ manifest: { id: 'v1', displayName: 'Notes', absolutePath: 'C:/vaults/work/notes', docWatchTargets: [] }, children: [], depth: 1 }],
      }],
    });
    v().removeDocWatch!.mockResolvedValue({ success: true });
    render(<ConnectorsPage />);
    await openObsidian(user);
    await user.click(await screen.findByTestId('connectors-folder-open-vault'));
    await waitFor(() => expect(consumeSettingsDeepLink()).toEqual({ page: 'vaults', vaultPath: 'C:/vaults/work/notes' }));
    const unwatch = screen.getByTestId('connectors-folder-unwatch');
    await user.click(unwatch);
    await user.click(unwatch);
    await waitFor(() => expect(v().removeDocWatch).toHaveBeenCalledWith('C:/vaults/work/notes', 'C:/My vault'));
    expect((await screen.findByTestId('connectors-unwatch-note')).textContent).not.toMatch(/no longer in the vault list/i);
  });

  it('turns every row\'s « Stop watching » off while one folder is let go, so no press is swallowed', async () => {
    const user = userEvent.setup();
    connectors().notesSources.mockResolvedValue({
      success: true,
      data: { engineLive: true, folders: [folder('obsidian', { path: 'C:/Vault one' }), folder('obsidian', { path: 'C:/Vault two' })] },
    });
    // The first removal answers only when the test says so.
    let answer: (r: { success: boolean }) => void = () => {};
    v().removeDocWatch!.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    render(<ConnectorsPage />);
    await openObsidian(user);
    const [first, second] = await screen.findAllByTestId('connectors-folder-unwatch');
    expect((second as HTMLButtonElement).disabled).toBe(false);
    await user.click(first!);
    await user.click(first!);
    await waitFor(() => expect(v().removeDocWatch).toHaveBeenCalledTimes(1));
    expect((second as HTMLButtonElement).disabled).toBe(true);
    // Once main has answered, the other rows can be let go again.
    await act(async () => { answer({ success: true }); });
    await waitFor(() => expect((screen.getAllByTestId('connectors-folder-unwatch')[1] as HTMLButtonElement).disabled).toBe(false));
  });

  it('keeps a late receipt in the panel it was asked in, never under another tile', async () => {
    const user = userEvent.setup();
    let answer: (r: { success: boolean }) => void = () => {};
    v().removeDocWatch!.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    render(<ConnectorsPage />);
    await openObsidian(user);
    const unwatch = await screen.findByTestId('connectors-folder-unwatch');
    await user.click(unwatch);
    await user.click(unwatch);
    await waitFor(() => expect(v().removeDocWatch).toHaveBeenCalledTimes(1));
    // Logseq is opened while the removal runs; then main answers.
    await user.click(screen.getByTestId('connector-logseq-open'));
    await screen.findByTestId('connectors-panel-logseq');
    const readsBefore = connectors().notesSources.mock.calls.length;
    await act(async () => { answer({ success: true }); });
    // The answer landed: the page reads the folders again after it.
    await waitFor(() => expect(connectors().notesSources.mock.calls.length).toBeGreaterThan(readsBefore));
    expect(screen.queryByTestId('connectors-unwatch-note')).toBeNull();
    expect(screen.getByTestId('connectors-panel-logseq').textContent).not.toMatch(/no longer watched/i);
  });

  it('disarms after 4 s: a late second click arms again, it does not stop the watch', async () => {
    const user = userEvent.setup();
    v().removeDocWatch!.mockClear();
    render(<ConnectorsPage />);
    await openObsidian(user);
    const unwatch = await screen.findByTestId('connectors-folder-unwatch');
    // Only the arming timer is faked, once the page is loaded and the button found.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(unwatch);
      expect(unwatch.textContent).toBe('Confirm: stop watching');
      act(() => { vi.advanceTimersByTime(4100); });
      expect(unwatch.textContent).toBe('Stop watching');
      fireEvent.click(unwatch);
      expect(v().removeDocWatch).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says a refusal on screen', async () => {
    const user = userEvent.setup();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    v().removeDocWatch!.mockResolvedValue({ success: false, error: 'LOCKED' });
    render(<ConnectorsPage />);
    await openObsidian(user);
    const unwatch = await screen.findByTestId('connectors-folder-unwatch');
    await user.click(unwatch);
    await user.click(unwatch);
    const note = await screen.findByRole('alert');
    expect(note.textContent).toContain('LOCKED');
    quiet.mockRestore();
  });

  it('never says « no longer watched » when main matched no target (removed: 0)', async () => {
    const user = userEvent.setup();
    v().removeDocWatch!.mockResolvedValue({ success: true, removed: 0 });
    render(<ConnectorsPage />);
    await openObsidian(user);
    const unwatch = await screen.findByTestId('connectors-folder-unwatch');
    await user.click(unwatch);
    await user.click(unwatch);
    const note = await screen.findByRole('alert');
    expect(note.textContent).toContain('C:/My vault');
    expect(note.textContent).not.toMatch(/no longer watched/i);
  });

  it('says so and calls nothing when the vault is no longer in the tree', async () => {
    const user = userEvent.setup();
    v().scanTree!.mockResolvedValue({ success: true, nodes: [] });
    v().removeDocWatch!.mockClear();
    render(<ConnectorsPage />);
    await openObsidian(user);
    const unwatch = await screen.findByTestId('connectors-folder-unwatch');
    await user.click(unwatch);
    await user.click(unwatch);
    expect((await screen.findByTestId('connectors-unwatch-note')).textContent).toMatch(/no longer in the vault list/i);
    expect(v().removeDocWatch).not.toHaveBeenCalled();
  });

  it('opens the vault the folder feeds', async () => {
    const user = userEvent.setup();
    render(<ConnectorsPage />);
    await openObsidian(user);
    await user.click(await screen.findByTestId('connectors-folder-open-vault'));
    await waitFor(() => expect(consumeSettingsDeepLink()).toEqual({ page: 'vaults', vaultPath: 'C:/vaults/notes' }));
  });
});

/**
 * connectors-hardcoded-hud (2026-11-14): the page wrote its own HUD palette
 * (amber alerts at 1.6:1 on the light theme) and 10-11 px mono capitals.
 * style-cartouche §9: converted whole to the app's theme variables.
 */
describe('connectors.css follows the app theme', () => {
  const css = readFileSync(join(__dirname, 'connectors.css'), 'utf8');

  it('declares no colour of its own, no HUD palette, no fallback, no forced capitals', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/rgba?\(/);
    expect(css).not.toMatch(/--h-/);
    expect(css).not.toMatch(/var\(--[\w-]+\s*,/);
    expect(css).not.toMatch(/uppercase|letter-spacing/);
  });

  it('sets no text under 12 px but the ✓ pastille', () => {
    const sizes = [...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(sizes.filter((s) => s < 12)).toEqual([11]);
  });

  // Review 2026-11-14: `.cx-root button:hover:not(:disabled)` (0,3,1) outweighs
  // `.cx-root button.cx-danger` (0,2,1), so the armed « Confirm: stop
  // watching » went neutral under the pointer that had just armed it. jsdom
  // applies no :hover, so the rule itself is read.
  it('keeps an armed button red under the pointer', () => {
    const armedHover = css.match(/\.cx-root button\.cx-danger:hover:not\(:disabled\)\s*\{([^}]*)\}/);
    expect(armedHover).not.toBeNull();
    expect(armedHover?.[1]).toMatch(/border-color:\s*var\(--accent-danger-text\)/);
    expect(armedHover?.[1]).toMatch(/(^|[\s;])color:\s*var\(--accent-danger-text\)/);
  });
});
