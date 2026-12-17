// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type { WatchTargetRef } from './noteVaultModel';
import { NOTES_LINK_MARKER as NOTES_LINK_MARKER_CURRENT, isNotesLinkDescription } from '../../../../../shared/vault/notesLinkMarker';

/**
 * NotesVaultBindingContext — shared folder→vault binding state for Sovereign Notes.
 *
 * A note folder bound to a vault is auto-indexed in real time by the core DocWatch
 * engine: binding IS the vectorization. This context derives the current bindings
 * from the vault manifests (docWatchTargets) and exposes bind/unbind actions plus
 * lookup helpers so both the explorer (badges/menu) and the chat (vault-scoped RAG)
 * can read one source of truth without prop-drilling through the row tree.
 */

export interface VaultRef {
  id: string;
  name: string;
  absolutePath: string;
  color?: string;
  /** Semantic family — what the picker groups roots by (DEV, PERSONAL, …). */
  type?: string;
  /** Present on an app sandbox: it belongs to the 'apps' family (doc 58). */
  appSandbox?: unknown;
  /**
   * The vault that CONTAINS this one, or null for a root.
   *
   * 🚨 Taken from the POSITION in the scan tree, never from the manifest's own
   * `parentId`: the tree is what the disk says, and a vault folder moved by
   * hand leaves the two disagreeing. The list used to be flattened outright,
   * so a sub-vault arrived looking exactly like a root and the pickers had no
   * hierarchy to draw.
   */
  parentId?: string | null;
}

/**
 * Marker written by the Notes bind flow into the target's description. Only
 * targets carrying it surface in the Notes explorer's "linked folders"
 * section — the app must NOT display every DocWatch target of every vault
 * (that turned the notes app into a repo browser). It names no spine since
 * 2026-10-21, and the old one is still recognised (shared/vault/notesLinkMarker).
 */
export const NOTES_LINK_MARKER = NOTES_LINK_MARKER_CURRENT;

export interface FolderBinding {
  vaultId: string;
  vaultName: string;
  vaultPath: string;
  /** The watch path exactly as persisted in the manifest (used for removeDocWatch). */
  watchPath: string;
  color?: string;
  /** True when the target was linked FROM the Notes app (see NOTES_LINK_MARKER). */
  notesLink: boolean;
}

export interface BindFolderResult {
  ok: boolean;
  /** Manifest saved, but the live watcher could not attach (active after restart). */
  warning?: string;
  error?: string;
}

interface NotesVaultBindingValue {
  /**
   * False outside the provider (a note detached onto the board). The fallback
   * shape answers "no binding" for everything, and a panel reading it must say
   * "unknown", never "this note is in no vault".
   */
  available: boolean;
  vaultList: VaultRef[];
  /** Every DocWatch target with the fields the ingest contract reads (noteVaultModel). */
  targets: WatchTargetRef[];
  /**
   * Why the last scan produced nothing, or null.
   *
   * 🎭 An empty roster and a FAILED scan were indistinguishable: both rendered
   * as "No vaults available", which is alarming, wrong, and sends the human to
   * create a vault they already have. The failure was logged and nowhere else.
   */
  error: string | null;
  /** Every DocWatch binding across all vault manifests (stable identity between refreshes). */
  bindings: FolderBinding[];
  loading: boolean;
  refresh: () => Promise<void>;
  /** Exact binding for a folder path (no ancestor walk). */
  getBinding: (folderPath: string) => FolderBinding | null;
  bindFolder: (folderPath: string, vault: VaultRef) => Promise<BindFolderResult>;
  unbindFolder: (folderPath: string) => Promise<boolean>;
  /** Purge a bound folder's ingested memory. dryRun → {count}; otherwise {purged}. Null on failure/unbound. */
  purgeFolderMemory: (folderPath: string, opts?: { dryRun?: boolean }) => Promise<{ count?: number; purged?: number } | null>;
}

/** Unify separators and strip a trailing slash so Windows/Posix paths compare equal. */
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

const NotesVaultBindingContext = createContext<NotesVaultBindingValue | null>(null);

interface ManifestNode {
  manifest: {
    id: string;
    displayName: string;
    absolutePath: string;
    color?: string;
    type?: string;
    appSandbox?: unknown;
    docWatchTargets?: Array<{
      path: string; description?: string; enabled?: boolean; depth?: number; extensions?: string[];
    }>;
  };
  children?: ManifestNode[];
}

/**
 * Provider that scans the vault tree once and keeps the folder→vault binding map fresh.
 */
export function NotesVaultBindingProvider({ children }: { children: React.ReactNode }) {
  const [vaultList, setVaultList] = useState<VaultRef[]>([]);
  // Keyed by normalized watch path → binding. Held in a ref so lookups stay stable
  // across renders; mirrored into state only to trigger re-render on change.
  const bindingsRef = useRef<Map<string, FolderBinding>>(new Map());
  // Array mirror with stable identity, so consumers can use it in effect deps
  // (the linked-folders explorer section) without re-subscribing every render.
  const [bindingList, setBindingList] = useState<FolderBinding[]>([]);
  const [targetList, setTargetList] = useState<WatchTargetRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await window.mnemo.vault.scanTree();
      if (!res.success || !res.nodes) {
        console.warn('[NotesVaultBinding] scanTree returned no nodes:', res.error);
        setError(res.error ?? 'vault:scanTree returned no nodes');
        return;
      }
      const flat: VaultRef[] = [];
      const bindings = new Map<string, FolderBinding>();
      const targets: WatchTargetRef[] = [];

      // The list stays flat — every consumer reads it that way — but each entry
      // now carries WHERE it sat in the tree, so the pickers can draw a
      // sub-vault inside its parent instead of next to it.
      const walk = (list: ManifestNode[], parentId: string | null) => {
        for (const node of list) {
          const m = node.manifest;
          flat.push({
            id: m.id, name: m.displayName, absolutePath: m.absolutePath, color: m.color,
            type: m.type, appSandbox: m.appSandbox, parentId,
          });
          for (const target of m.docWatchTargets ?? []) {
            if (!target?.path) continue;
            targets.push({
              vaultId: m.id,
              vaultName: m.displayName,
              color: m.color,
              path: target.path,
              enabled: target.enabled === true,
              depth: typeof target.depth === 'number' ? target.depth : undefined,
              extensions: Array.isArray(target.extensions) ? target.extensions : undefined,
              notesLink: isNotesLinkDescription(target.description),
            });
            bindings.set(normalizePath(target.path), {
              vaultId: m.id,
              vaultName: m.displayName,
              vaultPath: m.absolutePath,
              watchPath: target.path,
              color: m.color,
              notesLink: isNotesLinkDescription(target.description),
            });
          }
          if (node.children) walk(node.children, m.id);
        }
      };
      walk(res.nodes as ManifestNode[], null);

      setError(null);
      setVaultList(flat);
      bindingsRef.current = bindings;
      setBindingList(Array.from(bindings.values()));
      setTargetList(targets);
    } catch (err) {
      console.error('[NotesVaultBinding] refresh failed:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const getBinding = useCallback((folderPath: string): FolderBinding | null => {
    return bindingsRef.current.get(normalizePath(folderPath)) ?? null;
  }, []);

  const bindFolder = useCallback(async (folderPath: string, vault: VaultRef): Promise<BindFolderResult> => {
    try {
      const watchRes = await window.mnemo.vault.setDocWatch(vault.absolutePath, {
        path: folderPath,
        extensions: ['.md', '.txt'],
        // -1 = the whole tree (DOCWATCH_DEFAULT_DEPTH is 5). The explorer lists
        // every note under a linked folder at any depth, so a finite depth here
        // meant notes you can SEE in the app that memory would never read — the
        // coverage drift measured on 2026-08-13, this time built into the
        // binding. Safe to widen: the contract is .md/.txt only, the walker
        // prunes node_modules/.git/dist/build (PRUNED_DIR_NAMES), and a backlog
        // over the wave gate still asks before it embeds anything.
        depth: -1,
        enabled: true,
        lastSyncAt: null,
        // No customSpine: a linked folder's notes follow the classifier (a .md
        // is a NOTE), never DOCUMENT for the whole folder (Tony, 2026-10-21).
        description: NOTES_LINK_MARKER,
      });
      if (!watchRes.success) {
        console.error('[NotesVaultBinding] setDocWatch failed:', watchRes.error);
        return { ok: false, error: watchRes.error };
      }
      // No vault.rescan here anymore: the setDocWatch hot-wire rebuilds the
      // watcher and chokidar emits 'add' for every file ALREADY in the bound
      // folder, so pre-existing notes are ingested without it. The old rescan
      // call was built on the false premise that only future changes are seen,
      // and it purged the target vault's chronicles as collateral damage.
      await refresh();
      return watchRes.watched === false
        ? { ok: true, warning: watchRes.watchError ?? 'live watch not attached' }
        : { ok: true };
    } catch (err) {
      console.error('[NotesVaultBinding] bindFolder failed:', err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }, [refresh]);

  const unbindFolder = useCallback(async (folderPath: string): Promise<boolean> => {
    const binding = bindingsRef.current.get(normalizePath(folderPath));
    if (!binding) return false;
    try {
      const res = await window.mnemo.vault.removeDocWatch(binding.vaultPath, binding.watchPath);
      if (!res.success) {
        console.error('[NotesVaultBinding] removeDocWatch failed:', res.error);
        return false;
      }
      await refresh();
      return true;
    } catch (err) {
      console.error('[NotesVaultBinding] unbindFolder failed:', err);
      return false;
    }
  }, [refresh]);

  const purgeFolderMemory = useCallback(async (
    folderPath: string,
    opts?: { dryRun?: boolean },
  ): Promise<{ count?: number; purged?: number } | null> => {
    const binding = bindingsRef.current.get(normalizePath(folderPath));
    if (!binding) return null;
    try {
      const res = await window.mnemo.vault.purgeFolderMemory(binding.vaultId, binding.watchPath, opts);
      if (!res.success) {
        console.error('[NotesVaultBinding] purgeFolderMemory failed:', res.error);
        return null;
      }
      return res.data ?? {};
    } catch (err) {
      console.error('[NotesVaultBinding] purgeFolderMemory failed:', err);
      return null;
    }
  }, []);

  const value: NotesVaultBindingValue = {
    available: true,
    vaultList,
    targets: targetList,
    error,
    bindings: bindingList,
    loading,
    refresh,
    getBinding,
    bindFolder,
    unbindFolder,
    purgeFolderMemory,
  };

  return (
    <NotesVaultBindingContext.Provider value={value}>
      {children}
    </NotesVaultBindingContext.Provider>
  );
}

/**
 * Access the folder→vault binding context.
 * Returns a safe no-op shape when used outside the provider (e.g. standalone widget host).
 */
export function useNotesVaultBindings(): NotesVaultBindingValue {
  const ctx = useContext(NotesVaultBindingContext);
  if (!ctx) {
    return {
      available: false,
      vaultList: [],
      targets: [],
      error: null,
      bindings: [],
      loading: false,
      refresh: async () => {},
      getBinding: () => null,
      bindFolder: async () => ({ ok: false, error: 'binding context unavailable' }),
      unbindFolder: async () => false,
      purgeFolderMemory: async () => null,
    };
  }
  return ctx;
}
