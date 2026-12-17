// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `ui.openPdf` (doc 248 §3 rule 4): a PDF of the app's OWN folder opens in the OS's PDF reader.
 * The folder comes from the profile and the manifest, never from the cartridge; main grants the
 * exact file; then the board is asked for the file's window.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { actionRegistry } from './pluginBridgeHandlers';
import { OPEN_FILE_NOTE_EVENT } from '../lib/noteDeepLink';

const PLUGIN = '@mnemosyne-plugins/mnemo-budget';
const APP = 'C:\\Users\\ada\\Documents\\Mnemosyne Apps\\MnemoBudget';
const ctx = (payload?: unknown) => ({ pluginId: PLUGIN, payload });
const openPdf = actionRegistry['ui.openPdf']!;
const opened: Array<{ path: string; name: string }> = [];
const onOpen = (e: Event) => opened.push((e as CustomEvent<{ path: string; name: string }>).detail);

beforeEach(() => {
  opened.length = 0;
  window.addEventListener(OPEN_FILE_NOTE_EVENT, onOpen);
  vi.mocked(window.mnemo.profile.get).mockReset().mockResolvedValue({ vaultRootPath: 'C:\\Users\\ada\\Documents\\INFINITY' });
  vi.mocked(window.mnemo.plugins.getInstalled).mockReset().mockResolvedValue({
    success: true, plugins: [{ id: PLUGIN, manifest: { displayName: 'MnemoBudget' } }],
  } as never);
  vi.mocked(window.mnemo.explorer.grantAppPdf).mockReset().mockResolvedValue({ success: true, data: { path: `${APP}\\Rapports\\Perso.pdf` } });
});
afterEach(() => window.removeEventListener(OPEN_FILE_NOTE_EVENT, onOpen));

describe('ui.openPdf', () => {
  it('needs the folder permission', () => {
    expect(openPdf.permission).toBe('dialog:open');
  });

  it("grants the app folder's file, then asks the board for its window", async () => {
    await expect(openPdf.handler(ctx({ rel: 'Rapports/Perso.pdf', title: 'Perso' }))).resolves.toEqual({ path: `${APP}\\Rapports\\Perso.pdf` });
    expect(window.mnemo.explorer.grantAppPdf).toHaveBeenCalledWith({ folder: APP, rel: 'Rapports/Perso.pdf' });
    expect(opened).toEqual([{ path: `${APP}\\Rapports\\Perso.pdf`, name: 'Perso' }]);
  });

  it('refuses a path that leaves the folder, or is not a pdf, before main is reached', async () => {
    for (const rel of ['../x.pdf', 'C:/x.pdf', '/x.pdf', 'x.html', undefined]) {
      await expect(openPdf.handler(ctx({ rel }))).rejects.toThrow('BAD_PATH');
    }
    expect(window.mnemo.explorer.grantAppPdf).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
  });

  it("main's refusal reaches the cartridge by name, and no window opens", async () => {
    vi.mocked(window.mnemo.explorer.grantAppPdf).mockResolvedValue({ success: false, error: 'NOT_FOUND: no file at that path' });
    await expect(openPdf.handler(ctx({ rel: 'Rapports/x.pdf' }))).rejects.toThrow('NOT_FOUND');
    expect(opened).toEqual([]);
  });
});
