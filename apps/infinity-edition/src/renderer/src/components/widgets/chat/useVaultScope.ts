// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Vault RAG-scope hook for the Chat widget.
 *
 * Tracks the list of configured vaults (with ACTIVE/SUSPENDED state derived
 * from vault weights), kept in sync with the VaultWidget via the
 * `mnemo:vaultWeightsChanged` window event, and with the SET of vaults via
 * `mnemo:vaultTreeChanged` (a vault created or deleted anywhere used to reach
 * this list only on remount — you had to close and reopen the chat to see a
 * vault you had just made). Weight EDITS live in the Vault widget only — the
 * chat reads the list for its scope pill/picker.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { onVaultTreeChanged } from '../../../lib/vaultEvents';
import { vaultLabel, isKnowledgePack } from '../vaultTypes';
import type { ChatVaultEntry } from './chatTypes';

interface VaultScope {
  /** The workstation's vaults. Never a server space: write targets and the « all » receipt read it. */
  vaultList: ChatVaultEntry[];
  /**
   * [ORG-SERVER] The organisation server's spaces this account may read (doc 271 §5),
   * for the READ scope only: the pill, the labels under an answer. Never a write target.
   */
  orgSpaces: ChatVaultEntry[];
  /** [ORG-SERVER] A server is connected (a token is sealed). False after Disconnect. */
  orgConnected: boolean;
  /**
   * vaultId → attention (0-100), as the human left it.
   *
   * Exposed because the scope pill WRITES this number back (it is the second
   * editor of the attention, doc: lib/vaultAttention) and `attentionFromScope`
   * has to keep a hand-tuned 70/30 rather than flatten everything it touches to
   * 100. A vault with no entry has never been touched: read it as 100.
   */
  weights: Record<string, number>;
}

/**
 * Loads and synchronizes the vault list used for chat RAG scoping.
 *
 * @param onKnownVaults - The ids that exist, after every refresh. Each caller
 *   drops its own dangling selection with it — the chat holds a SET of vaults
 *   and the image studio a single charter vault, so the hook cannot own that
 *   rule for both, and used to force one shape on the other.
 * @returns Vault list state and actions
 */
export function useVaultScope(onKnownVaults?: (ids: string[]) => void, opts: { withOrgServer?: boolean } = {}): VaultScope {
  const withOrgServer = opts.withOrgServer ?? true;
  const [vaultList, setVaultList] = useState<ChatVaultEntry[]>([]);
  const [orgSpaces, setOrgSpaces] = useState<ChatVaultEntry[]>([]);
  const [orgConnected, setOrgConnected] = useState(false);
  const [weights, setWeights] = useState<Record<string, number>>({});
  // Read at call time, never a dependency: callers pass an inline closure, and
  // listing it would re-subscribe the vault-tree listener on every render.
  const onKnownRef = useRef(onKnownVaults);
  onKnownRef.current = onKnownVaults;

  // Track vault weights locally (synced from VaultWidget event)
  const vaultWeightsRef = useRef<Record<string, number>>({});

  // Load available vaults for vectorization (reactive to weight changes)
  // Uses vault:scanTree (same source as VaultWidget) to show ALL configured vaults
  const refreshVaultList = useCallback(() => {
    // 🚨 The REMEMBERED attention, read before anything claims a default. This
    // used to seed from the mount state alone (`state === 'ACTIVE' ? 100 : 0`),
    // which stopped meaning anything the day a muted vault stayed mounted so it
    // could keep ingesting (doc 77 §7): a chat opened after a solo showed every
    // vault answering, and only a weight EVENT — i.e. touching the pad again —
    // ever corrected it. Same read the pad does, same reason.
    // 🪤 This used to read `vault:memoryStats` as well and seed "a vault that is
    // not mounted lands on 0" from it. The stats are keyed by WORKSPACE id (the
    // vault's path), the tree below by MANIFEST id: not one entry ever matched,
    // so that rule never ran (verification pass of 2026-09-30, doc 77). It is
    // gone rather than repaired: the tree carries no path to join on, and a
    // scoped vault that is not mounted is already said under the answer (§9).
    window.mnemo.vault.getWeights().catch((err) => {
      console.warn('[ChatScope] could not read the stored attention:', err);
      return null;
    }).then((weightsRes) => {
      // 🎭 `null` = the file could not be READ, which is not "never written":
      // turning `success:false` into `{}` seeded every mounted vault at 100 —
      // a muted MAXIMUM vault answered again — without a word. Unreadable, the
      // entry is left ABSENT: shown as answering, never held as a measured 100.
      const stored = weightsRes?.success && weightsRes.weights ? weightsRes.weights : null;
      if (weightsRes && weightsRes.success === false) {
        console.warn('[ChatScope] stored attention unreadable — nothing seeded:', weightsRes.error);
      }
      // A remembered weight counts for every vault the human set; a vault absent
      // from the file answers (absent is 100, never 0).
      for (const [id, w] of Object.entries(stored ?? {})) {
        if (!(id in vaultWeightsRef.current)) vaultWeightsRef.current[id] = w;
      }

      // Memory Packs too: ticking one here is the ONLY way it answers (§6.4).
      window.mnemo.vault.scanTree({ withKnowledge: true }).then(async (tree: { success: boolean; nodes: unknown[] }) => {
        if (!tree?.success || !tree.nodes) return;

        // Flatten the vault tree recursively
        type VNode = {
          manifest: {
            id: string; displayName: string; type: string;
            appSandbox?: { appId?: string };
            knowledgePack?: { appId?: string; pack?: string };
            // scanVaultTree already reads the whole manifest from disk; this was
            // simply never declared here, so the picker could not tell a private
            // journal from an open project vault.
            permissions?: { protection?: string };
            /** Human-picked accent — the colour this vault's tile and panel wear. */
            color?: string;
          };
          children: VNode[];
        };
        const nodes = tree.nodes as VNode[];

        // App-sandbox vaults keep the folder slug as displayName on purpose (the
        // SDK custom-vault map is keyed on it) — showing it raw in the scope
        // picker reads as "app-mnemosyne-plugins-bmad-2". Resolve the product
        // names the same way the Vaults pad does: what each installed app
        // declares in its mnemo-plugin.json, best-effort (title-cased slug
        // fallback inside appSandboxLabel when the app is gone).
        let appNames: Record<string, string> = {};
        const hasSandbox = (function scan(list: VNode[]): boolean {
          return list.some(n => Boolean(n.manifest.appSandbox) || isKnowledgePack(n.manifest) || scan(n.children));
        })(nodes);
        if (hasSandbox) {
          try {
            const res = await window.mnemo.plugins.getInstalled();
            if (res?.success && res.plugins) {
              const names: Record<string, string> = {};
              for (const p of res.plugins) {
                const declared = p.manifest?.displayName;
                if (typeof declared === 'string' && declared.trim()) names[p.id] = declared.trim();
              }
              appNames = names;
            }
          } catch (err) {
            // Non-fatal: appSandboxLabel falls back to the title-cased appId slug.
            console.warn('[ChatScope] could not read plugin display names:', err);
          }
        }

        const flat: ChatVaultEntry[] = [];
        function walk(list: VNode[], parentId: string | null) {
          for (const n of list) {
            const w = vaultWeightsRef.current[n.manifest.id] ?? 100;
            flat.push({
              id: n.manifest.id,
              name: vaultLabel(n.manifest as Parameters<typeof vaultLabel>[0], appNames),
              // Join key for the "not read" lines, which the main process
              // reports by displayName rather than by id.
              slug: n.manifest.displayName,
              type: n.manifest.type,
              // Derived from the ATTENTION, not read from the core: it means
              // "this vault will not answer". The core no longer suspends a
              // muted vault — it stays mounted and keeps ingesting — so this
              // word describes the scope of an answer, never a vault's state.
              state: w === 0 ? 'SUSPENDED' : 'ACTIVE',
              // The scope list never counts chronicles: null, not a zero (D10).
              chronicleCount: null,
              protected: n.manifest.permissions?.protection === 'MAXIMUM',
              appSandbox: Boolean(n.manifest.appSandbox),
              knowledgePack: isKnowledgePack(n.manifest),
              color: n.manifest.color,
              parentId,
            });
            walk(n.children, n.manifest.id);
          }
        }
        walk(nodes, null);

        if (flat.length > 0) {
          setVaultList(flat);
          // A copy, not the ref: the pill reads it during render, and a mutable
          // object shared with the listener below would change under it.
          setWeights({ ...vaultWeightsRef.current });
          // A vault deleted elsewhere must leave whatever selection names it, or
          // every following answer queries a workspace that is not there and
          // comes back empty with nothing to say why.
          onKnownRef.current?.(flat.map(v => v.id));
        }
      }).catch((err) => {
        // Silence here used to be indistinguishable from "you have no vaults":
        // the pill kept saying « Tous » while nothing had been read at all.
        console.error('[ChatScope] could not scan the vault tree:', err);
      });
    }).catch((err) => {
      console.error('[ChatScope] could not refresh the vault list:', err);
    });
    // No dependencies left to declare: the only thing this closes over from
    // outside is the known-vaults callback, read through a ref at call time.
  }, []);

  useEffect(() => {
    refreshVaultList();
    // Re-fetch when vault weights change in VaultWidget
    const onWeightsChanged = (e: Event) => {
      const detail = (e as CustomEvent).detail as { byId?: Record<string, number> } | undefined;
      if (detail?.byId) {
        vaultWeightsRef.current = { ...vaultWeightsRef.current, ...detail.byId };
        // Published NOW, not when the rescan below comes back: the attention is
        // what decides which vaults answer, and everything reading it through
        // this hook would otherwise spend a round-trip on the previous answer.
        setWeights({ ...vaultWeightsRef.current });
      }
      refreshVaultList();
    };
    window.addEventListener('mnemo:vaultWeightsChanged', onWeightsChanged);
    // A vault created/deleted/re-protected elsewhere: re-read the tree. New
    // vaults carry no entry in the weights ref, so they default to ACTIVE.
    const offTree = onVaultTreeChanged(() => refreshVaultList());
    return () => {
      window.removeEventListener('mnemo:vaultWeightsChanged', onWeightsChanged);
      offTree();
    };
  }, [refreshVaultList]);

  // [ORG-SERVER] Read apart from the local tree, so a server that does not answer
  // never holds back the local vaults (main bounds each call at 15 s and stops
  // asking for a while after a failure). Re-read when the Settings tab connects,
  // refreshes or disconnects.
  useEffect(() => {
    // A window that never offers a server space (the image studio) never asks.
    if (!withOrgServer) return undefined;
    let alive = true;
    const readOrg = (): void => {
      window.mnemo.orgServer.status().then((org) => {
        if (!alive) return;
        if (!org.success) {
          console.warn('[ChatScope] organisation server status unreadable:', org.error);
          return;
        }
        setOrgConnected(org.data.tokenSet);
        setOrgSpaces(!org.data.tokenSet ? [] : org.data.spaces.map((sp) => ({
          id: sp.name,
          name: sp.label,
          slug: sp.name,
          type: 'ORG_SERVER',
          state: 'ACTIVE',
          chronicleCount: sp.chronicles,
          protected: sp.protection === 'MAXIMUM',
          orgServer: true,
          parentId: null,
        })));
      }).catch((err: unknown) => {
        console.warn('[ChatScope] organisation server status failed:', err);
      });
    };
    readOrg();
    const off = onVaultTreeChanged((change) => { if (change.reason === 'orgServer') readOrg(); });
    return () => { alive = false; off(); };
  }, [withOrgServer]);

  return { vaultList, orgSpaces, orgConnected, weights };
}
