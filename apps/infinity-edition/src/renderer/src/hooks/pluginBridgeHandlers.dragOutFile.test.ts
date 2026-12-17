// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `ui.dragOutFile` (doc 177 §27.6): a `.json` or `.pdf` of the app's OWN folder dragged out of its
 * window. The folder comes from the profile and the manifest, never from the cartridge, and is
 * remembered so a drag costs one IPC while the button is still down.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { actionRegistry } from './pluginBridgeHandlers';

const APP = 'C:\\Users\\ada\\Documents\\Mnemosyne Apps\\MnemoBudget';
const dragOut = actionRegistry['ui.dragOutFile']!;
let plugin = 0;
/** A fresh app id per test: the folder cache is per app. */
const ctx = (payload?: unknown) => ({ pluginId: `@mnemosyne-plugins/mnemo-budget-${plugin}`, payload });

beforeEach(() => {
  plugin += 1;
  vi.mocked(window.mnemo.profile.get).mockReset().mockResolvedValue({ vaultRootPath: 'C:\\Users\\ada\\Documents\\INFINITY' });
  vi.mocked(window.mnemo.plugins.getInstalled).mockReset().mockResolvedValue({
    success: true, plugins: [{ id: `@mnemosyne-plugins/mnemo-budget-${plugin}`, manifest: { displayName: 'MnemoBudget' } }],
  } as never);
  vi.mocked(window.mnemo.explorer.dragOutAppFile).mockReset().mockResolvedValue({ success: true });
});

describe('ui.dragOutFile', () => {
  it('needs the folder permission', () => {
    expect(dragOut.permission).toBe('dialog:open');
  });

  it("hands main the app folder from the profile, never one of the cartridge's", async () => {
    await expect(dragOut.handler(ctx({ rel: 'Partages/Studio v1.json', folder: 'C:\\Windows' }))).resolves.toEqual({ dragged: true });
    expect(window.mnemo.explorer.dragOutAppFile).toHaveBeenCalledWith({ folder: APP, rel: 'Partages/Studio v1.json' });
  });

  it('remembers the folder: the second drag reads neither the profile nor the install list', async () => {
    await dragOut.handler(ctx({ rel: 'Partages/Studio v1.json' }));
    await dragOut.handler(ctx({ rel: 'Partages/Studio v2.json' }));
    expect(window.mnemo.profile.get).toHaveBeenCalledTimes(1);
    expect(window.mnemo.explorer.dragOutAppFile).toHaveBeenCalledTimes(2);
  });

  it('the folder named at export warms it: the first drag after reads neither the profile nor the list', async () => {
    await actionRegistry['dialog.appFolder']!.handler(ctx({ create: false }));
    vi.mocked(window.mnemo.profile.get).mockClear();
    await dragOut.handler(ctx({ rel: 'Partages/Studio v1.json' }));
    expect(window.mnemo.profile.get).not.toHaveBeenCalled();
    expect(window.mnemo.explorer.dragOutAppFile).toHaveBeenCalledWith({ folder: APP, rel: 'Partages/Studio v1.json' });
  });

  it('refuses a path out of the folder, or a kind it does not share, before main is reached', async () => {
    for (const rel of ['../x.json', 'C:/x.json', '/x.json', 'settings.html', 'photo.png', undefined]) {
      await expect(dragOut.handler(ctx({ rel }))).rejects.toThrow('BAD_PATH');
    }
    expect(window.mnemo.explorer.dragOutAppFile).not.toHaveBeenCalled();
  });

  it("main's refusal reaches the cartridge by name", async () => {
    vi.mocked(window.mnemo.explorer.dragOutAppFile).mockResolvedValue({ success: false, error: 'NOT_FOUND' });
    await expect(dragOut.handler(ctx({ rel: 'Partages/x.json' }))).rejects.toThrow('NOT_FOUND');
  });
});
