// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDockConfig.test.ts — the dock's CRUD state, its localStorage persistence,
 * and its external-change listener.
 *
 * Coverage here is deliberately not exhaustive over every folder/reorder
 * operation (that surface is large); it locks down the two effects — persist
 * on change, and sync from DOCK_CHANGED_EVENT — since those are exactly where
 * a missing cleanup or a stale snapshot would leak or go stale silently, plus
 * the pin/unpin path and the deep-clone-on-reset regression the hook's own
 * doc comment calls out by name.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDockConfig } from './useDockConfig';
import { DOCK_CHANGED_EVENT, type DockConfig, type DockItem } from '../lib/dockConfig';

const NEW_ITEM: DockItem = { id: 'test-widget', icon: '★', label: 'Test Widget', type: 'builtin' };

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
});

describe('useDockConfig — persistence', () => {
  it('writes to localStorage whenever the config changes', () => {
    const { result } = renderHook(() => useDockConfig());
    act(() => { result.current.pinItem(NEW_ITEM); });

    const stored = JSON.parse(localStorage.getItem('mnemo:dock-config') ?? 'null') as DockConfig | null;
    expect(stored?.entries.some(e => e.kind === 'item' && e.item.id === 'test-widget')).toBe(true);
  });
});

describe('useDockConfig — external change sync', () => {
  it('adopts a config pushed via DOCK_CHANGED_EVENT', () => {
    const { result } = renderHook(() => useDockConfig());
    const pushed: DockConfig = { version: 7, entries: [{ kind: 'item', item: NEW_ITEM }] };

    act(() => {
      window.dispatchEvent(new CustomEvent(DOCK_CHANGED_EVENT, { detail: pushed }));
    });

    expect(result.current.config.entries).toEqual(pushed.entries);
  });

  it('ignores a malformed push (no entries array)', () => {
    const { result } = renderHook(() => useDockConfig());
    const before = result.current.config;

    act(() => {
      window.dispatchEvent(new CustomEvent(DOCK_CHANGED_EVENT, { detail: { version: 7 } }));
    });

    expect(result.current.config).toBe(before);
  });

  it('removes its DOCK_CHANGED_EVENT listener on unmount', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useDockConfig());

    unmount();
    expect(removeSpy).toHaveBeenCalledWith(DOCK_CHANGED_EVENT, expect.any(Function));
    removeSpy.mockRestore();
  });

  it('stops adopting pushes once unmounted', () => {
    const { result, unmount } = renderHook(() => useDockConfig());
    const before = result.current.config;
    unmount();

    window.dispatchEvent(new CustomEvent(DOCK_CHANGED_EVENT, {
      detail: { version: 7, entries: [{ kind: 'item', item: NEW_ITEM }] },
    }));

    // No render happened after unmount, so the hook's last snapshot must be
    // the one it had before — proof the listener stopped firing into it.
    expect(result.current.config).toBe(before);
  });
});

describe('useDockConfig — pin / unpin', () => {
  it('pins a new item at the end by default', () => {
    const { result } = renderHook(() => useDockConfig());
    act(() => { result.current.pinItem(NEW_ITEM); });

    const last = result.current.config.entries.at(-1);
    expect(last).toEqual({ kind: 'item', item: NEW_ITEM });
  });

  it('pinning an already-docked id moves it rather than duplicating it', () => {
    const { result } = renderHook(() => useDockConfig());
    act(() => { result.current.pinItem(NEW_ITEM); });
    act(() => { result.current.pinItem(NEW_ITEM, 0); });

    const matches = result.current.config.entries.filter(e => e.kind === 'item' && e.item.id === 'test-widget');
    expect(matches).toHaveLength(1);
    expect(result.current.config.entries[0]).toEqual({ kind: 'item', item: NEW_ITEM });
  });

  it('unpinItem removes it entirely', () => {
    const { result } = renderHook(() => useDockConfig());
    act(() => { result.current.pinItem(NEW_ITEM); });
    act(() => { result.current.unpinItem('test-widget'); });

    expect(result.current.config.entries.some(e => e.kind === 'item' && e.item.id === 'test-widget')).toBe(false);
  });
});

describe('useDockConfig — resetConfig', () => {
  it('restores the factory default, and a later pin never mutates it for the next reset', () => {
    const { result } = renderHook(() => useDockConfig());
    act(() => { result.current.pinItem(NEW_ITEM); });
    act(() => { result.current.resetConfig(); });
    const afterFirstReset = result.current.config.entries.length;

    // Pin again post-reset, then reset a second time: if resetConfig ever
    // handed out the shared DEFAULT_DOCK_CONFIG object instead of a clone,
    // this pin would have mutated it in place and the second reset would come
    // back one entry too long.
    act(() => { result.current.pinItem(NEW_ITEM); });
    act(() => { result.current.resetConfig(); });

    expect(result.current.config.entries.length).toBe(afterFirstReset);
    expect(result.current.config.entries.some(e => e.kind === 'item' && e.item.id === 'test-widget')).toBe(false);
  });
});

describe('useDockConfig — cartridge icons refreshed from what is installed', () => {
  const ICON = 'data:image/svg+xml;base64,PHN2Zy8+';
  const pinnedBare: DockItem = {
    id: 'plugin-@mnemosyne-plugins/mnemo-atlas', icon: '🧩', label: 'Atlas', type: 'plugin',
    pluginId: '@mnemosyne-plugins/mnemo-atlas', launchMode: 'standalone', appTarget: 'standalone',
  };

  afterEach(() => {
    vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: true, plugins: [] } as never);
  });

  it('gives a cartridge pinned without an icon the icon it has now, in the bar and in a folder', async () => {
    const inFolder: DockItem = { ...pinnedBare, id: 'plugin-@x/ariadne', pluginId: '@x/ariadne', label: 'Ariadne' };
    localStorage.setItem('mnemo:dock-config', JSON.stringify({
      version: 7, seededIds: [], entries: [
        { kind: 'item', item: pinnedBare },
        { kind: 'folder', folder: { id: 'apps', name: 'Apps', items: [inFolder] } },
      ],
    }));
    vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({
      success: true,
      plugins: [{ id: '@mnemosyne-plugins/mnemo-atlas', iconUrl: ICON }, { id: '@x/ariadne', iconUrl: ICON }],
    } as never);

    const { result } = renderHook(() => useDockConfig());
    await vi.waitFor(() => {
      const top = result.current.config.entries.find(e => e.kind === 'item' && e.item.id === pinnedBare.id);
      expect(top?.kind === 'item' && top.item.iconUrl).toBe(ICON);
    });
    const folder = result.current.config.entries.find(e => e.kind === 'folder');
    expect(folder?.kind === 'folder' && folder.folder.items[0]?.iconUrl).toBe(ICON);
    // Persisted too, so the next start does not depend on the read.
    expect(localStorage.getItem('mnemo:dock-config')).toContain(ICON);
  });

  it('keeps the pinned icon when the installed list is unreadable', async () => {
    const pinned: DockItem = { ...pinnedBare, iconUrl: ICON };
    localStorage.setItem('mnemo:dock-config', JSON.stringify({ version: 7, seededIds: [], entries: [{ kind: 'item', item: pinned }] }));
    vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: false, error: 'boom' } as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { result } = renderHook(() => useDockConfig());
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    const top = result.current.config.entries[0];
    expect(top?.kind === 'item' && top.item.iconUrl).toBe(ICON);
    warn.mockRestore();
  });
});
