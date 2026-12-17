// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `dialog.appFolder` (doc 177 §12): the folder the OS gives an app, next to
 * the vault root, named after the app; created only when asked; no vault root
 * = refused by name, never a guessed path.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { actionRegistry } from './pluginBridgeHandlers';

const ctx = (payload?: unknown) => ({ pluginId: '@mnemosyne-plugins/mnemo-budget', payload });
const handler = actionRegistry['dialog.appFolder']!;

beforeEach(() => {
  vi.mocked(window.mnemo.profile.get).mockReset().mockResolvedValue({ vaultRootPath: 'C:\\Users\\ada\\Documents\\INFINITY' });
  vi.mocked(window.mnemo.plugins.getInstalled).mockReset().mockResolvedValue({
    success: true, plugins: [{ id: '@mnemosyne-plugins/mnemo-budget', manifest: { displayName: 'MnemoBudget' } }],
  } as never);
  vi.mocked(window.mnemo.dialog.mkdir).mockReset().mockResolvedValue({ success: true });
});

describe('dialog.appFolder', () => {
  it('needs the folder permission', () => {
    expect(handler.permission).toBe('dialog:open');
  });

  it('answers the path without creating it', async () => {
    await expect(handler.handler(ctx())).resolves.toEqual({ folder: 'C:\\Users\\ada\\Documents\\Mnemosyne Apps\\MnemoBudget' });
    expect(window.mnemo.dialog.mkdir).not.toHaveBeenCalled();
  });

  it('creates it when asked, and a refused creation is an error', async () => {
    await handler.handler(ctx({ create: true }));
    expect(window.mnemo.dialog.mkdir).toHaveBeenCalledWith('C:\\Users\\ada\\Documents\\Mnemosyne Apps\\MnemoBudget');
    vi.mocked(window.mnemo.dialog.mkdir).mockResolvedValue({ success: false, error: 'EACCES' });
    await expect(handler.handler(ctx({ create: true }))).rejects.toThrow('EACCES');
  });

  it('no vault root: refused by name', async () => {
    vi.mocked(window.mnemo.profile.get).mockResolvedValue(null);
    await expect(handler.handler(ctx())).rejects.toThrow('NO_VAULT_ROOT');
  });

  it('an app with no display name gets its id\'s last part', async () => {
    vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: true, plugins: [] } as never);
    await expect(handler.handler(ctx())).resolves.toEqual({ folder: 'C:\\Users\\ada\\Documents\\Mnemosyne Apps\\mnemo-budget' });
  });
});
