// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `dialog.writeAppBytes` and `dialog.printAppPdf` (doc 179 §12): the folder
 * comes from the profile and the manifest, never from the cartridge; a path
 * that leaves it, or a file that exists, is refused before main is reached.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { actionRegistry } from './pluginBridgeHandlers';
import { appRelativePath } from '../lib/appFolder';

const PLUGIN = '@mnemosyne-plugins/mnemo-sign';
const APP = 'C:\\Users\\ada\\Documents\\Mnemosyne Apps\\MnemoSign';
const ctx = (payload?: unknown) => ({ pluginId: PLUGIN, payload });
const bytes = actionRegistry['dialog.writeAppBytes']!;
const print = actionRegistry['dialog.printAppPdf']!;

beforeEach(() => {
  vi.mocked(window.mnemo.profile.get).mockReset().mockResolvedValue({ vaultRootPath: 'C:\\Users\\ada\\Documents\\INFINITY' });
  vi.mocked(window.mnemo.plugins.getInstalled).mockReset().mockResolvedValue({
    success: true, plugins: [{ id: PLUGIN, manifest: { displayName: 'MnemoSign' } }],
  } as never);
  vi.mocked(window.mnemo.dialog.mkdir).mockReset().mockResolvedValue({ success: true });
  vi.mocked(window.mnemo.dialog.readDir).mockReset().mockResolvedValue({ success: true, files: [] });
  vi.mocked(window.mnemo.dialog.writeAppBytes).mockReset().mockResolvedValue({ success: true, data: { path: `${APP}\\a.pdf`, bytes: 3 } });
  vi.mocked(window.mnemo.dialog.exportBoardPdf).mockReset().mockResolvedValue({ success: true, data: { path: `${APP}\\c.pdf`, bytes: 9, pictures: 1 } });
});

describe('dialog.writeAppBytes', () => {
  it('needs the folder permission', () => {
    expect(bytes.permission).toBe('dialog:open');
  });

  it('sends the app folder the host computed, with the relative path and the bytes', async () => {
    await expect(bytes.handler(ctx({ rel: 'Dupont/a.pdf', base64: 'QUJD', folder: 'C:\\Windows' }))).resolves.toEqual({ path: `${APP}\\a.pdf`, bytes: 3 });
    // A folder in the payload is ignored: the cartridge never names it.
    expect(window.mnemo.dialog.writeAppBytes).toHaveBeenCalledWith({ folder: APP, rel: 'Dupont/a.pdf', base64: 'QUJD' });
  });

  it("main's refusal reaches the cartridge by name", async () => {
    vi.mocked(window.mnemo.dialog.writeAppBytes).mockResolvedValue({ success: false, error: 'EXISTS' });
    await expect(bytes.handler(ctx({ rel: 'a.pdf', base64: 'QUJD' }))).rejects.toThrow('EXISTS');
  });

  it('no vault root: refused by name, main never reached', async () => {
    vi.mocked(window.mnemo.profile.get).mockResolvedValue(null);
    await expect(bytes.handler(ctx({ rel: 'a.pdf', base64: 'QUJD' }))).rejects.toThrow('NO_VAULT_ROOT');
    expect(window.mnemo.dialog.writeAppBytes).not.toHaveBeenCalled();
  });
});

describe('dialog.printAppPdf', () => {
  it('prints into the app folder, by a relative .pdf path', async () => {
    await expect(print.handler(ctx({ rel: 'Dupont/2026-10-26 NDA/certificat.pdf', html: '<p>x</p>' }))).resolves.toEqual({ path: `${APP}\\c.pdf`, bytes: 9 });
    expect(window.mnemo.dialog.mkdir).toHaveBeenCalledWith(`${APP}\\Dupont\\2026-10-26 NDA`);
    expect(window.mnemo.dialog.exportBoardPdf).toHaveBeenCalledWith({ html: '<p>x</p>', filePath: `${APP}\\Dupont\\2026-10-26 NDA\\certificat.pdf` });
  });

  it('refuses a path that leaves the folder, or is not a pdf, before printing', async () => {
    for (const rel of ['../x.pdf', 'C:/x.pdf', '/x.pdf', 'x.html', 'a/../../x.pdf']) {
      await expect(print.handler(ctx({ rel, html: '<p>x</p>' }))).rejects.toThrow('BAD_PATH');
    }
    expect(window.mnemo.dialog.exportBoardPdf).not.toHaveBeenCalled();
  });

  it('never prints over a file that exists', async () => {
    vi.mocked(window.mnemo.dialog.readDir).mockResolvedValue({ success: true, files: [{ name: 'Certificat.PDF', isDirectory: false, path: `${APP}\\Certificat.PDF` }] });
    await expect(print.handler(ctx({ rel: 'certificat.pdf', html: '<p>x</p>' }))).rejects.toThrow('EXISTS');
    expect(window.mnemo.dialog.exportBoardPdf).not.toHaveBeenCalled();
  });

  it('nothing to print is refused', async () => {
    await expect(print.handler(ctx({ rel: 'c.pdf', html: '' }))).rejects.toThrow('NOTHING_TO_PRINT');
  });
});

describe('appRelativePath', () => {
  it('mirrors the rules main applies', () => {
    expect(appRelativePath(APP, 'a/b.pdf', ['pdf'])).toBe(`${APP}\\a\\b.pdf`);
    expect(appRelativePath('/home/me/Mnemosyne Apps/X', 'a\\b.pdf', ['pdf'])).toBe('/home/me/Mnemosyne Apps/X/a/b.pdf');
    for (const rel of ['..', '../a.pdf', 'a/./b.pdf', '', 'a/b.pdf ', 'a:b.pdf', 'b.png']) expect(appRelativePath(APP, rel, ['pdf'])).toBeNull();
  });
});
