// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVaultReveal — "here is the vault you just made", in whichever host asks.
 *
 * Creating a vault dropped a tile into one of seven families, in a list of
 * dozens, and said nothing. Both hosts (the Pad and Settings › Vaults) now run
 * THIS, so the answer to "where did it go?" is one behaviour and not two:
 *
 *   1. make the tile renderable — unfold its family, expand its ancestors;
 *   2. wait for it to actually exist (the reveal is asked for while the reload
 *      is still in flight, so this retries on every render until it does);
 *   3. scroll it to the middle — and if that scroll would move nothing, blink
 *      it instead, because a pad that stays still gives the eye no cue at all.
 *
 * The scrolling element is found by walking up from the tile, so a host does not
 * have to know which of its ancestors is the one that scrolls. Nothing scrollable
 * above it means nothing can move: blink.
 *
 * @module components/widgets/vault/useVaultReveal
 */
import { useCallback, useEffect, useState, type RefObject } from 'react';
import { scrollParentOf } from '../../../lib/scrollToElement';
import { vaultGroupKey } from '../vaultTypes';
import { planReveal } from './padReveal';

/** The minimum both hosts' tree nodes have in common. */
export interface RevealNode {
  manifest: { id: string; type: string; appSandbox?: unknown };
  children?: RevealNode[];
}

export interface VaultRevealOptions {
  /** The vault tree as the host currently renders it. */
  nodes: RevealNode[];
  /** Element holding this host's tiles — searched for `[data-tile]`. */
  containerRef: RefObject<HTMLElement | null>;
  /** Families currently folded shut (the hook only asks to open one). */
  foldedGroups: Set<string>;
  /** Opens a folded family; the host persists it its own way. */
  onUnfoldGroup: (key: string) => void;
  /** Vault ids whose children band is open. */
  expandedIds: Set<string>;
  /** Opens the ancestors of a sub-vault, so its tile is rendered at all. */
  onExpandAncestors: (ids: string[]) => void;
}

export interface VaultReveal {
  /** Point at this vault as soon as it shows up in `nodes`. */
  revealVault: (vaultId: string) => void;
  /** Tile blinking right now — pass it to the tile as `flash`. */
  flashId: string | null;
}

/** Three pulses of 620ms (globals.css .vault-tile-flash), then it is over. */
const FLASH_MS = 2000;

/**
 * Reveals a vault's tile in the host that mounts this hook.
 *
 * @param options - The host's tree, container and fold/expand state
 * @returns The reveal trigger and the tile to blink
 */
export function useVaultReveal(options: VaultRevealOptions): VaultReveal {
  const { nodes, containerRef, foldedGroups, onUnfoldGroup, expandedIds, onExpandAncestors } = options;

  /** Vault to point at as soon as it is rendered; cleared once pointed at. */
  const [revealId, setRevealId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);

  const revealVault = useCallback((vaultId: string) => setRevealId(vaultId), []);

  // Step 1 — make the tile renderable. A tile inside a folded family, or under a
  // collapsed parent, is not in the DOM: scrolling to it would find nothing.
  useEffect(() => {
    if (!revealId) return;
    const path: RevealNode[] = [];
    const found = (function walk(list: RevealNode[], trail: RevealNode[]): boolean {
      for (const n of list) {
        if (n.manifest.id === revealId) { path.push(...trail, n); return true; }
        if (walk(n.children ?? [], [...trail, n])) return true;
      }
      return false;
    })(nodes, []);
    if (!found) return;   // not loaded yet — a later `nodes` update retries

    const root = path[0];
    if (root) {
      const key = vaultGroupKey(root.manifest);
      if (foldedGroups.has(key)) onUnfoldGroup(key);
    }
    // Ancestors only — the new vault's own children stay as they were.
    const ancestors = path.slice(0, -1).map(n => n.manifest.id);
    if (ancestors.length > 0 && !ancestors.every(id => expandedIds.has(id))) {
      onExpandAncestors(ancestors);
    }
  }, [revealId, nodes, foldedGroups, expandedIds, onUnfoldGroup, onExpandAncestors]);

  // Step 2 — point at it. Deliberately NOT scrollIntoView: that one walks up to
  // every scrollable ancestor and would drag a whole spatial canvas along.
  useEffect(() => {
    if (!revealId) return;
    const container = containerRef.current;
    if (!container) return;
    const raf = requestAnimationFrame(() => {
      // Matched on the dataset rather than built into a selector string: a vault
      // id is data, and a selector is a place where data becomes syntax.
      const tile = [...container.querySelectorAll<HTMLElement>('[data-tile]')]
        .find(el => el.dataset.tile === revealId);
      if (!tile) return;   // still not rendered — a later render re-runs this

      const scroller = scrollParentOf(tile);
      const plan = scroller
        ? planReveal({
            tile:         tile.getBoundingClientRect(),
            body:         scroller.getBoundingClientRect(),
            scrollTop:    scroller.scrollTop,
            clientHeight: scroller.clientHeight,
            scrollHeight: scroller.scrollHeight,
          })
        : { kind: 'flash' as const };   // nothing above it can move

      if (plan.kind === 'scroll' && scroller) scroller.scrollTo({ top: plan.top, behavior: 'smooth' });
      else setFlashId(revealId);
      setRevealId(null);
    });
    return () => cancelAnimationFrame(raf);
  }, [revealId, nodes, expandedIds, foldedGroups, containerRef]);

  // The blink is a moment, not a state.
  useEffect(() => {
    if (!flashId) return;
    const timer = setTimeout(() => setFlashId(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashId]);

  return { revealVault, flashId };
}
