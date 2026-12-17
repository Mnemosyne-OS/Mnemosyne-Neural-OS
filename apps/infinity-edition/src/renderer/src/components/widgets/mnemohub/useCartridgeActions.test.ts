// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useState } from 'react';
import { useCartridgeActions } from './useCartridgeActions';
import type { AppItem } from './appCatalog';

const app: AppItem = {
  id: '@x/app', name: 'app', displayName: 'App', developer: 'x', version: '1.0.0', icon: '◆',
  description: '', category: 'Productivity', type: 'widget', status: 'installed', gitUrl: '',
};

function setup() {
  return renderHook(() => {
    const [apps, setApps] = useState<AppItem[]>([app]);
    return useCartridgeActions(apps, setApps, true);
  });
}

let calls: string[];
beforeEach(() => {
  calls = [];
  const mnemo = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  mnemo.plugins = {
    ...mnemo.plugins,
    getInstalled: vi.fn().mockResolvedValue({ success: true, plugins: [] }),
    running: vi.fn().mockResolvedValue({ success: true, data: { windows: [] } }),
    checkUpdates: vi.fn().mockResolvedValue({ success: true, data: { results: [] } }),
    uninstall: vi.fn(async () => { calls.push('uninstall'); return { success: true }; }),
  };
  mnemo.vault = {
    ...mnemo.vault,
    appSandboxInfo: vi.fn().mockResolvedValue({ success: true, exists: true, chronicles: 4 }),
    purgeAppSandbox: vi.fn(async () => { calls.push('purge'); return { success: true }; }),
  };
});

describe('useCartridgeActions — uninstall', () => {
  it('asks about the memory first when the app owns some', async () => {
    const { result } = setup();
    await act(async () => { await result.current.handleUninstall(app); });
    expect(result.current.pendingUninstall).toEqual({ app, chronicles: 4 });
    expect(calls).toEqual([]);
  });

  it('🚨 purges only AFTER the uninstall succeeded', async () => {
    const { result } = setup();
    await act(async () => { await result.current.doUninstall(app, true); });
    expect(calls).toEqual(['uninstall', 'purge']);
  });

  it('🚨 never erases the memory of an app the uninstall failed to remove', async () => {
    const mnemo = window.mnemo as unknown as { plugins: Record<string, unknown> };
    mnemo.plugins.uninstall = vi.fn(async () => { calls.push('uninstall'); return { success: false, error: 'EBUSY' }; });
    const { result } = setup();
    await act(async () => { await result.current.doUninstall(app, true); });
    expect(calls).toEqual(['uninstall']);
    expect(result.current.errorMessage).toContain('EBUSY');
  });
});
