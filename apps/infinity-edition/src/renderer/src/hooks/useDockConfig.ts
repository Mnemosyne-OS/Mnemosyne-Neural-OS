// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDockConfig — React hook for managing the dock launcher state
 *
 * Loads from localStorage on mount, provides CRUD operations for
 * pinning/unpinning items and managing folders.
 * Listens for external changes (e.g. usePinToDock in MnemoHub) via
 * the DOCK_CHANGED_EVENT custom event.
 *
 * @module hooks/useDockConfig
 */
import { useState, useCallback, useEffect, type Dispatch, type SetStateAction } from 'react';
import {
  type DockConfig,
  type DockItem,
  type DockFolder,
  type DockEntry,
  loadDockConfig,
  saveDockConfig,
  DOCK_CHANGED_EVENT,
  DEFAULT_DOCK_CONFIG,
  withInstalledCartridgeIcons,
} from '../lib/dockConfig';

/** Safety deadline on the installed-cartridges read that refreshes dock icons. */
const ICON_REFRESH_TIMEOUT_MS = 15_000;

export function useDockConfig() {
  const [config, setConfig] = useState<DockConfig>(loadDockConfig);

  // Persist on every internal change
  useEffect(() => {
    saveDockConfig(config);
  }, [config]);

  // Listen for external changes (usePinToDock in MnemoHub, etc.)
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<DockConfig>).detail;
      if (detail && Array.isArray(detail.entries)) {
        setConfig(detail);
      }
    };
    window.addEventListener(DOCK_CHANGED_EVENT, handler);
    return () => window.removeEventListener(DOCK_CHANGED_EVENT, handler);
  }, []);

  // Cartridge icons are a snapshot taken at pin time: refresh them once from
  // what is installed, so a cartridge pinned before its icon resolved stops
  // showing the 🧩 fallback (see withInstalledCartridgeIcons).
  useEffect(() => refreshCartridgeIcons(setConfig), []);

  /** Pin an item directly in the dock */
  const pinItem = useCallback((item: DockItem, index?: number) => {
    setConfig(prev => pinInto(prev, item, index));
  }, []);

  /** Unpin an item — just removes it from the dock entirely */
  const unpinItem = useCallback((itemId: string) => {
    setConfig(prev => removeItemEverywhere(prev, itemId));
  }, []);

  /** Create a new folder with given items */
  const createFolder = useCallback((name: string, items: DockItem[], icon?: string) => {
    setConfig(prev => withNewFolder(prev, name, items, icon));
  }, []);

  /** Delete a folder — items inside become pinned */
  const deleteFolder = useCallback((folderId: string) => {
    setConfig(prev => withoutFolder(prev, folderId));
  }, []);

  /** Move an item into a folder (optionally at a specific position for drag-reorder) */
  const moveToFolder = useCallback((itemId: string, folderId: string, index?: number) => {
    setConfig(prev => withItemInFolder(prev, itemId, folderId, index));
  }, []);

  /**
   * Move a dock entry (pinned item or folder) — or an item nested inside a folder —
   * to a specific top-level position. Backs the drag-reorder drop zones in the rail.
   * `targetIndex` is the insertion slot in the CURRENT entries array (before removal).
   */
  const moveEntryToIndex = useCallback((kind: 'item' | 'folder', id: string, targetIndex: number) => {
    setConfig(prev => withEntryAt(prev, kind, id, targetIndex));
  }, []);

  /** Move an item OUT of any folder back to the top-level dock (pin at root). */
  const moveToRoot = useCallback((itemId: string, index?: number) => {
    setConfig(prev => withItemAtRoot(prev, itemId, index));
  }, []);

  /** Change a folder's icon (stores a FOLDER_ICON key, resolved per active pack). */
  const setFolderIcon = useCallback((folderId: string, icon: string) => {
    setConfig(prev => ({
      ...prev,
      entries: prev.entries.map(e =>
        e.kind === 'folder' && e.folder.id === folderId
          ? { ...e, folder: { ...e.folder, icon } }
          : e
      ),
    }));
  }, []);

  /** Set or clear a dock item's icon override (a FOLDER_ICON key; undefined = default). */
  const setItemIcon = useCallback((itemId: string, iconKey?: string) => {
    const apply = (it: DockItem): DockItem => (it.id === itemId ? { ...it, iconKey } : it);
    setConfig(prev => ({
      ...prev,
      entries: prev.entries.map(e =>
        e.kind === 'item'
          ? { ...e, item: apply(e.item) }
          : { ...e, folder: { ...e.folder, items: e.folder.items.map(apply) } }
      ),
    }));
  }, []);

  /** Change how a plugin item launches on click: canvas widget or external window. */
  const setItemLaunchMode = useCallback((itemId: string, launchMode: 'widget' | 'standalone') => {
    const apply = (it: DockItem): DockItem => (it.id === itemId ? { ...it, launchMode } : it);
    setConfig(prev => ({
      ...prev,
      entries: prev.entries.map(e =>
        e.kind === 'item'
          ? { ...e, item: apply(e.item) }
          : { ...e, folder: { ...e.folder, items: e.folder.items.map(apply) } }
      ),
    }));
  }, []);

  /** Set or clear a dock item's icon colour override (hex; undefined = default). */
  const setItemColor = useCallback((itemId: string, iconColor?: string) => {
    const apply = (it: DockItem): DockItem => (it.id === itemId ? { ...it, iconColor } : it);
    setConfig(prev => ({
      ...prev,
      entries: prev.entries.map(e =>
        e.kind === 'item'
          ? { ...e, item: apply(e.item) }
          : { ...e, folder: { ...e.folder, items: e.folder.items.map(apply) } }
      ),
    }));
  }, []);

  /** Set or clear a folder's icon colour override (hex; undefined = default). */
  const setFolderColor = useCallback((folderId: string, iconColor?: string) => {
    setConfig(prev => ({
      ...prev,
      entries: prev.entries.map(e =>
        e.kind === 'folder' && e.folder.id === folderId
          ? { ...e, folder: { ...e.folder, iconColor } }
          : e
      ),
    }));
  }, []);

  /** Rename a folder */
  const renameFolder = useCallback((folderId: string, newName: string) => {
    setConfig(prev => ({
      ...prev,
      entries: prev.entries.map(e =>
        e.kind === 'folder' && e.folder.id === folderId
          ? { ...e, folder: { ...e.folder, name: newName } }
          : e
      ),
    }));
  }, []);

  /**
   * Reset the dock to the first-install arrangement.
   *
   * Deep-cloned, for the reason loadDockConfig spells out: every mutating caller
   * (pinItem, folder edits) works on the returned object, so handing out the
   * module constant would let the next pin rewrite DEFAULT_DOCK_CONFIG itself —
   * and every later "reset" in the session would restore that mutated version.
   * loadDockConfig was fixed for this; this path was missed.
   *
   * The removeItem is redundant (the persist effect writes the new config right
   * back) but harmless, and it keeps the intent legible.
   */
  const resetConfig = useCallback(() => {
    localStorage.removeItem('mnemo:dock-config');
    setConfig(structuredClone(DEFAULT_DOCK_CONFIG));
  }, []);

  return {
    config,
    pinItem,
    unpinItem,
    createFolder,
    deleteFolder,
    moveToFolder,
    moveToRoot,
    moveEntryToIndex,
    renameFolder,
    setFolderIcon,
    setFolderColor,
    setItemIcon,
    setItemColor,
    setItemLaunchMode,
    resetConfig,
  };
}

// ── Internal helpers ────────────────────────────────────────────────────────

function removeItemEverywhere(config: DockConfig, itemId: string): DockConfig {
  return {
    ...config,
    entries: config.entries
      .filter(e => !(e.kind === 'item' && e.item.id === itemId))
      .map(e => {
        if (e.kind === 'folder') {
          return {
            ...e,
            folder: {
              ...e.folder,
              items: e.folder.items.filter(i => i.id !== itemId),
            },
          };
        }
        return e;
      }),
  };
}

function findItemInConfig(config: DockConfig, itemId: string): DockItem | null {
  for (const entry of config.entries) {
    if (entry.kind === 'item' && entry.item.id === itemId) return entry.item;
    if (entry.kind === 'folder') {
      const found = entry.folder.items.find(i => i.id === itemId);
      if (found) return found;
    }
  }
  return null;
}

// ── Steps of the hook (each a setConfig updater or an effect body) ──────────

/**
 * Refreshes cartridge icons once from what is installed (the effect's body).
 * Returns the effect's cleanup, or nothing when there is no bridge to read.
 */
function refreshCartridgeIcons(setConfig: Dispatch<SetStateAction<DockConfig>>): (() => void) | undefined {
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ICON_REFRESH_TIMEOUT_MS} ms`)), ICON_REFRESH_TIMEOUT_MS);
  });
  const read = window.mnemo?.plugins?.getInstalled?.();
  if (!read) { clearTimeout(timer); return; }
  Promise.race([read, deadline])
    .then(res => {
      if (!alive) return;
      if (!res?.success) {
        console.warn('[useDockConfig] installed cartridges unreadable, dock icons left as pinned:', res?.error ?? 'no reason given');
        return;
      }
      const icons = new Map<string, string>();
      for (const p of (res.plugins ?? []) as Array<{ id?: unknown; iconUrl?: unknown }>) {
        if (typeof p.id === 'string' && typeof p.iconUrl === 'string' && p.iconUrl.startsWith('data:image/')) {
          icons.set(p.id, p.iconUrl);
        }
      }
      setConfig(prev => withInstalledCartridgeIcons(prev, icons) ?? prev);
    })
    .catch((err: unknown) => {
      console.warn('[useDockConfig] cartridge icon refresh failed, dock icons left as pinned:', err instanceof Error ? err.message : String(err));
    })
    .finally(() => clearTimeout(timer));
  return () => { alive = false; clearTimeout(timer); };
}

function pinInto(prev: DockConfig, item: DockItem, index?: number): DockConfig {
  const cleaned = removeItemEverywhere(prev, item.id);
  const entry: DockEntry = { kind: 'item', item };
  const entries = [...cleaned.entries];
  if (index !== undefined && index >= 0 && index <= entries.length) {
    entries.splice(index, 0, entry);
  } else {
    entries.push(entry);
  }
  return { ...cleaned, entries };
}

function withNewFolder(prev: DockConfig, name: string, items: DockItem[], icon?: string): DockConfig {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'folder';
  let cleaned = prev;
  for (const item of items) {
    cleaned = removeItemEverywhere(cleaned, item.id);
  }
  const folder: DockFolder = { id, name, icon, items };
  return {
    ...cleaned,
    entries: [...cleaned.entries, { kind: 'folder', folder }],
  };
}

function withoutFolder(prev: DockConfig, folderId: string): DockConfig {
  const entries: DockEntry[] = [];
  for (const entry of prev.entries) {
    if (entry.kind === 'folder' && entry.folder.id === folderId) {
      for (const item of entry.folder.items) {
        entries.push({ kind: 'item', item });
      }
    } else {
      entries.push(entry);
    }
  }
  return { ...prev, entries };
}

function withItemInFolder(prev: DockConfig, itemId: string, folderId: string, index?: number): DockConfig {
  const item = findItemInConfig(prev, itemId);
  if (!item) return prev;
  // If the item already sits in this folder above the target slot, removing it
  // first shifts the slot up by one.
  let target = index;
  if (target !== undefined) {
    const host = prev.entries.find(e => e.kind === 'folder' && e.folder.id === folderId);
    if (host && host.kind === 'folder') {
      const srcIdx = host.folder.items.findIndex(i => i.id === itemId);
      if (srcIdx !== -1 && srcIdx < target) target -= 1;
    }
  }
  const cleaned = removeItemEverywhere(prev, itemId);
  const entries = cleaned.entries.map(e => {
    if (e.kind === 'folder' && e.folder.id === folderId) {
      const items = [...e.folder.items];
      if (target !== undefined && target >= 0 && target <= items.length) {
        items.splice(target, 0, item);
      } else {
        items.push(item);
      }
      return { ...e, folder: { ...e.folder, items } };
    }
    return e;
  });
  return { ...cleaned, entries };
}

function withEntryAt(prev: DockConfig, kind: 'item' | 'folder', id: string, targetIndex: number): DockConfig {
  const entries = [...prev.entries];
  const srcIdx = entries.findIndex(e =>
    kind === 'folder'
      ? (e.kind === 'folder' && e.folder.id === id)
      : (e.kind === 'item' && e.item.id === id)
  );
  if (srcIdx !== -1) {
    // Already top-level → splice-move, compensating for the removal shift.
    const [moved] = entries.splice(srcIdx, 1);
    if (!moved) return prev;
    const idx = Math.max(0, Math.min(srcIdx < targetIndex ? targetIndex - 1 : targetIndex, entries.length));
    if (idx === srcIdx) return prev;
    entries.splice(idx, 0, moved);
    return { ...prev, entries };
  }
  if (kind === 'folder') return prev;
  // Item currently nested in a folder → pull it out and pin at the requested slot.
  const item = findItemInConfig(prev, id);
  if (!item) return prev;
  const cleaned = removeItemEverywhere(prev, id);
  const out = [...cleaned.entries];
  out.splice(Math.max(0, Math.min(targetIndex, out.length)), 0, { kind: 'item', item });
  return { ...cleaned, entries: out };
}

function withItemAtRoot(prev: DockConfig, itemId: string, index?: number): DockConfig {
  const item = findItemInConfig(prev, itemId);
  if (!item) return prev;
  // Already a top-level entry and no explicit position → nothing to do (a same-rail
  // drop shouldn't jump it around).
  const isTopLevel = prev.entries.some(e => e.kind === 'item' && e.item.id === itemId);
  if (isTopLevel && index === undefined) return prev;
  const cleaned = removeItemEverywhere(prev, itemId);
  const entry: DockEntry = { kind: 'item', item };
  const entries = [...cleaned.entries];
  if (index !== undefined && index >= 0 && index <= entries.length) entries.splice(index, 0, entry);
  else entries.push(entry);
  return { ...cleaned, entries };
}
