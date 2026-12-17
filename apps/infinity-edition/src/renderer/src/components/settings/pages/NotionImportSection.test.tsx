// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Notion import section: no token, a token Notion refuses, a token that
 * works, and a receipt that says what was NOT done as well as what was.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotionImportSection from './NotionImportSection';
import { __resetNotionVerifyCacheForTests } from './notionVerifyCache';

const notion = () => window.mnemo.notion as unknown as {
  status: ReturnType<typeof vi.fn>;
  setToken: ReturnType<typeof vi.fn>;
  removeToken: ReturnType<typeof vi.fn>;
  import: ReturnType<typeof vi.fn>;
  onProgress: ReturnType<typeof vi.fn>;
};
const dialog = () => window.mnemo.dialog as unknown as { selectFolder: ReturnType<typeof vi.fn> };

const noToken = { success: true, data: { token: { present: false, savedAt: null, seal: 'sealed' }, account: null } };
const withToken = (account: unknown) => ({ success: true, data: { token: { present: true, savedAt: Date.UTC(2026, 10, 3), seal: 'sealed' }, account } });
const receipt = {
  targetDir: 'C:/Notes/Notion', pagesSeen: 3, pagesWritten: 2, pagesUnchanged: 1, rowsWritten: 1, filesSaved: 4,
  filesSkipped: [{ page: 'a.md', url: 'host', reason: 'HTTP 403' }], blocksUnread: 2, searchIncomplete: true,
  notSeen: [{ id: 'x', file: 'Old-xxxxxxxx.md' }], removed: [], failed: [{ id: 'p', title: 'Broken', reason: 'boom' }], stoppedEarly: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetNotionVerifyCacheForTests();
  notion().status.mockResolvedValue(noToken);
  notion().onProgress.mockReturnValue(() => {});
  dialog().selectFolder = vi.fn().mockResolvedValue('C:/Notes/Notion');
});

describe('NotionImportSection', () => {
  it('asks for a token when none is saved, and empties the field after saving', async () => {
    const user = userEvent.setup();
    notion().setToken.mockResolvedValue({ success: true, data: { present: true, savedAt: 1, seal: 'sealed' } });
    render(<NotionImportSection />);
    const input = await screen.findByTestId('notion-token-input');
    await user.type(input, 'ntn_abc');
    notion().status.mockResolvedValue(withToken({ ok: true, name: 'Ada', workspace: null, type: 'person' }));
    await user.click(screen.getByRole('button', { name: /save the token|enregistrer le jeton/i }));
    expect(notion().setToken).toHaveBeenCalledWith('ntn_abc');
    expect(await screen.findByText(/connected as ada|connecté en tant que ada/i)).toBeTruthy();
    expect(screen.queryByTestId('notion-token-input')).toBeNull();
    // 🚨 Forgotten, the field comes back EMPTY: the token was not kept in the page.
    notion().status.mockResolvedValue(noToken);
    await user.click(screen.getByRole('button', { name: /forget the token|oublier le jeton/i }));
    expect(((await screen.findByTestId('notion-token-input')) as HTMLInputElement).value).toBe('');
  });

  it('says a refused token is refused, with a way out', async () => {
    notion().status.mockResolvedValue(withToken({ ok: false, error: 'UNAUTHORIZED', detail: '401' }));
    render(<NotionImportSection />);
    expect(await screen.findByText(/refuses this token|refuse ce jeton/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /forget the token|oublier le jeton/i })).toBeTruthy();
  });

  it('reports a failed status instead of claiming there is no token', async () => {
    notion().status.mockResolvedValue({ success: false, error: 'STATUS_FAILED' });
    render(<NotionImportSection />);
    expect(await screen.findByTestId('notion-error')).toBeTruthy();
    expect(screen.queryByTestId('notion-token-input')).toBeNull();
  });

  it('imports into the picked folder and says what was not done', async () => {
    const user = userEvent.setup();
    const onImported = vi.fn();
    notion().status.mockResolvedValue(withToken({ ok: true, name: 'Ada', workspace: null, type: 'person' }));
    notion().import.mockResolvedValue({ success: true, data: receipt });
    render(<NotionImportSection onImported={onImported} />);
    const importButton = await screen.findByTestId('notion-import-button');
    expect((importButton as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: /choose a folder|choisir un dossier/i }));
    await waitFor(() => expect((importButton as HTMLButtonElement).disabled).toBe(false));
    await user.click(importButton);
    expect(notion().import).toHaveBeenCalledWith({ targetDir: 'C:/Notes/Notion', includeTranscripts: false });
    const box = await screen.findByTestId('notion-result');
    expect(box.textContent).toMatch(/2 page\(s\)/);
    expect(box.textContent).toMatch(/not complete|pas complète/i);
    expect(box.textContent).toMatch(/1 file\(s\) not saved|1 fichier\(s\) non enregistré/i);
    expect(box.textContent).toMatch(/2 block\(s\)|2 bloc\(s\)/i);
    expect(box.textContent).toContain('Old-xxxxxxxx.md');
    expect(box.textContent).toContain('Broken');
    expect(onImported).toHaveBeenCalledWith('C:/Notes/Notion');
  });

  it('asks Notion once per window, not on every mount', async () => {
    notion().status.mockResolvedValue(withToken({ ok: true, name: 'Ada', workspace: null, type: 'person' }));
    const first = render(<NotionImportSection />);
    await screen.findByText(/connected as ada|connecté en tant que ada/i);
    first.unmount();
    render(<NotionImportSection />);
    await screen.findByText(/connected as ada|connecté en tant que ada/i);
    const verifies = notion().status.mock.calls.filter((c) => (c[0] as { verify?: boolean } | undefined)?.verify === true);
    expect(verifies).toHaveLength(1);
  });

  it('says the token was accepted when Notion gives no name, never « ? »', async () => {
    notion().status.mockResolvedValue(withToken({ ok: true, name: null, workspace: null, type: 'bot' }));
    render(<NotionImportSection />);
    expect(await screen.findByText(/token accepted by notion|jeton accepté par notion/i)).toBeTruthy();
    expect(screen.queryByText(/\?$/)).toBeNull();
  });

  it('translates a refused destination instead of showing the English cause', async () => {
    const user = userEvent.setup();
    notion().status.mockResolvedValue(withToken({ ok: true, name: 'Ada', workspace: null, type: 'person' }));
    notion().import.mockResolvedValue({ success: false, error: 'TARGET_MISSING' });
    render(<NotionImportSection />);
    await user.click(await screen.findByRole('button', { name: /choose a folder|choisir un dossier/i }));
    const button = screen.getByTestId('notion-import-button');
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await user.click(button);
    const banner = await screen.findByTestId('notion-error');
    expect(banner.textContent).toMatch(/no longer exists|n'existe plus/i);
    expect(banner.textContent).not.toContain('TARGET_MISSING');
  });

  it('checks the token again at once after an import Notion refused', async () => {
    const user = userEvent.setup();
    notion().status.mockResolvedValue(withToken({ ok: true, name: 'Ada', workspace: null, type: 'person' }));
    notion().import.mockResolvedValue({ success: false, error: 'UNAUTHORIZED' });
    render(<NotionImportSection />);
    await user.click(await screen.findByRole('button', { name: /choose a folder|choisir un dossier/i }));
    const button = screen.getByTestId('notion-import-button');
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await user.click(button);
    await waitFor(() => {
      const verifies = notion().status.mock.calls.filter((c) => (c[0] as { verify?: boolean } | undefined)?.verify === true);
      expect(verifies.length).toBe(2);
    });
  });

  it('says when this machine cannot seal the token', async () => {
    notion().status.mockResolvedValue({ success: true, data: { token: { present: true, savedAt: 1, seal: 'plaintext' }, account: null } });
    render(<NotionImportSection />);
    expect(await screen.findByText(/stored readable on disk|stocké lisible sur le disque/i)).toBeTruthy();
  });

  // connectors-notion-token-prose (2026-11-14): five steps written as one 11 px
  // paragraph, under a second paragraph explaining the section.
  it('walks the token in numbered steps, one per line, the token page first', async () => {
    render(<NotionImportSection />);
    const steps = await screen.findByTestId('notion-token-steps');
    expect(steps.tagName).toBe('OL');
    const items = within(steps).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(within(items[0]!).getByRole('button', { name: /^open notion.s token page$/i })).toBeTruthy();
    // The last step names the button by its label.
    expect(items[4]!.textContent).toContain('« Save the token »');
    expect(screen.getByRole('button', { name: /save the token/i })).toBeTruthy();
    expect(screen.queryByText(/pulls the pages a notion token can see/i)).toBeNull();
  });

  it('subscribes to progress and unsubscribes on unmount', async () => {
    const off = vi.fn();
    notion().onProgress.mockReturnValue(off);
    const { unmount } = render(<NotionImportSection />);
    await screen.findByTestId('notion-token-input');
    unmount();
    expect(off).toHaveBeenCalled();
  });
});

describe('NotionImportSection after a remount (Tony, 2026-11-03: the folder read « none » mid-import)', () => {
  const ok = { ok: true, name: 'Ada', workspace: null, type: 'person' };
  const withState = (extra: Record<string, unknown>) => {
    const base = withToken(ok);
    return { ...base, data: { ...base.data, lastImport: null, running: null, ...extra } };
  };

  it('shows the last import main kept: its folder, its receipt, when it ended', async () => {
    notion().status.mockResolvedValue(withState({ lastImport: { ...receipt, at: '2026-11-03T19:07:22.380Z' } }));
    render(<NotionImportSection />);
    expect((await screen.findByTestId('notion-result')).textContent).toContain('C:/Notes/Notion');
    expect(await screen.findByTestId('notion-result-at')).toBeTruthy();
    expect(screen.queryByText(/no folder chosen|aucun dossier choisi/i)).toBeNull();
    expect((screen.getByTestId('notion-import-button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows an import still running for a screen that is gone, then its result', async () => {
    notion().status.mockResolvedValueOnce(withState({ running: { targetDir: 'C:/Notes/Notion', startedAt: '2026-11-03T19:06:45.000Z' } }));
    notion().status.mockResolvedValue(withState({ lastImport: { ...receipt, at: '2026-11-03T19:07:22.380Z' } }));
    render(<NotionImportSection />);
    const button = await screen.findByTestId('notion-import-button');
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByText('C:/Notes/Notion')).toBeTruthy();
    // Main is asked again until the import ended (every 2 s).
    expect(await screen.findByTestId('notion-result', {}, { timeout: 4000 })).toBeTruthy();
    expect((screen.getByTestId('notion-import-button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('never puts the last import over a folder picked here', async () => {
    const user = userEvent.setup();
    notion().status.mockResolvedValue(withState({ lastImport: { ...receipt, at: '2026-11-03T19:07:22.380Z' } }));
    dialog().selectFolder = vi.fn().mockResolvedValue('D:/Elsewhere');
    render(<NotionImportSection />);
    await screen.findByTestId('notion-result');
    await user.click(screen.getByRole('button', { name: /choose a folder|choisir un dossier/i }));
    expect(await screen.findByText('D:/Elsewhere')).toBeTruthy();
    expect(screen.queryByTestId('notion-result')).toBeNull();
    // A refused import reads the status again: the receipt of ANOTHER folder must not come back.
    notion().import.mockResolvedValue({ success: false, error: 'UNAUTHORIZED' });
    await user.click(screen.getByTestId('notion-import-button'));
    await waitFor(() => expect(notion().status.mock.calls.length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect((screen.getByTestId('notion-import-button') as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByTestId('notion-result')).toBeNull();
    expect(screen.getByText('D:/Elsewhere')).toBeTruthy();
  });
});
