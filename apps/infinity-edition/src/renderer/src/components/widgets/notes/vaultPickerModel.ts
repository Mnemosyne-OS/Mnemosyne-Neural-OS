// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultPickerModel — which vaults a notes folder may be sent to, and in what
 * shape the list is offered.
 *
 * The two pickers in the Notes app (the 🔗 in the explorer header, the vault
 * menu on a folder row) rendered `vaultList.map(...)`: one flat run of rows,
 * no grouping, no search, and in the header's case no height cap at all. That
 * is serviceable at four vaults and unusable at twenty-five — the pile stops
 * being a list and becomes a wall you scan linearly every time.
 *
 * Three facts shape this module:
 *
 * 1. **The hierarchy already exists and we were throwing it away.**
 *    `vault.scanTree()` returns a TREE — a vault folder containing another
 *    vault folder is a sub-vault, and the scan reports it as `children`. The
 *    Notes binding context flattened that into one array, so a sub-vault
 *    arrived looking exactly like a root.
 *
 * 2. **The family grouping is a house brick, not a new idea.** The Vaults pad,
 *    the chat scope picker and the Settings list all group by `vaultGroupKey`
 *    in `VAULT_TYPE_ORDER`, apps first. A fourth copy of that rule would drift
 *    the day a family is added and this picker would then file a vault under a
 *    heading the rest of the app does not use.
 *
 * 3. **Only roots are grouped; a sub-vault lives under its parent.** Same as
 *    the pad: a sub-vault is not a second category, it is an inhabitant of one.
 *    Giving it its own heading by its own `type` would split a family in two
 *    and hide the containment that is the whole point of a sub-vault.
 *
 * @module widgets/notes/vaultPickerModel
 */
import { TYPE_TINT, APP_SANDBOX_TINT } from '../vaultTileUtils';
import { VAULT_TYPE_ORDER, vaultGroupKey } from '../vaultTypes';

/**
 * Above this many vaults the panel offers a filter field; below, it is clutter.
 *
 * Lives here rather than beside the component: a module exporting a component
 * AND a value is the pairing React Fast Refresh refuses, so every save above
 * it would reload the whole notes app (the `TYPE_TINT`/`WeightSlider` lesson).
 */
export const SEARCH_FROM = 8;

/** A vault as the picker needs it: enough to place it, paint it and nest it. */
export interface PickerVault {
  id: string;
  name: string;
  absolutePath: string;
  color?: string;
  /** Semantic family — decides which heading the ROOT lands under. */
  type?: string;
  /** Present on an app sandbox: it belongs to the 'apps' family whatever its type. */
  appSandbox?: unknown;
  /**
   * The vault that CONTAINS this one on disk, or null for a root.
   *
   * Taken from the position in the scan tree, never from the manifest's own
   * `parentId` field: the tree is what the disk actually says, and the two can
   * disagree once a vault folder has been moved by hand.
   */
  parentId?: string | null;
}

/** One vault with the sub-vaults it contains. */
export interface PickerNode {
  vault: PickerVault;
  children: PickerNode[];
  /**
   * True when this row survived only because something under it did — it is a
   * real vault and stays selectable, but it is not itself an answer to the
   * query or to the notes filter.
   */
  viaDescendant: boolean;
}

/** One family of vaults, in the order every other host lists them. */
export interface PickerGroup {
  /** 'apps' or a VAULT_TYPE_ORDER family — the key a fold state is stored under. */
  key: string;
  /** Family colour, the same palette the tiles and panels use. */
  tint: string;
  /** Root vaults of this family, sub-vaults nested inside them. */
  nodes: PickerNode[];
  /** Vaults drawn under this heading, sub-vaults included. */
  count: number;
}

export interface PickerBuildOptions {
  /**
   * Vault ids known to already receive notes from here.
   *
   * 🎭 `null` means the bindings have not been read yet — NOT that no vault
   * receives notes. The two look identical on screen and mean opposite things,
   * so an unmeasured roster restricts nothing and `measured` reports false:
   * a picker that hides twenty-four vaults on the strength of a measurement
   * nobody took is worse than the flat list it replaces.
   */
  receivingNotes: ReadonlySet<string> | null;
  /** The human asked to see every vault, not only the ones receiving notes. */
  showAll?: boolean;
  /** Name filter, folded on both sides. Empty = everything. */
  query?: string;
  /**
   * The vault this folder currently feeds.
   *
   * Always kept, whatever the filter says. A picker that hides the current
   * binding reads as "this folder is bound to nothing", which is the one thing
   * it must never say.
   */
  currentVaultId?: string | null;
}

export interface PickerModel {
  groups: PickerGroup[];
  /**
   * Vaults the notes filter removed **that the query still matches** — exactly
   * what appears when the reveal is pressed, so the row can never promise a
   * number it will not deliver. 0 when nothing is restricted.
   */
  hidden: number;
  /** False while the roster is unmeasured: the copy must not claim a filter. */
  measured: boolean;
  /** Vaults offered, sub-vaults included — what the reveal row counts against. */
  shown: number;
}

/**
 * Case- and accent-insensitive fold.
 *
 * Both sides: a vault called "Créations" that cannot be found by typing
 * "creations" is a search box that makes the pile feel bigger than it is.
 */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Vault ids that already receive notes linked from this app.
 *
 * The measure is the NOTES_LINK_MARKER the bind flow writes, so it means
 * precisely "notes were sent here from the Notes app" — not "this vault holds
 * markdown", which we cannot see from a manifest. The copy above the list says
 * the same thing, in those words.
 *
 * @param bindings - Every DocWatch binding across all vault manifests
 * @returns The ids, or null when there is nothing to read yet
 */
export function vaultsReceivingNotes(
  bindings: ReadonlyArray<{ vaultId: string; notesLink: boolean }> | null | undefined,
): ReadonlySet<string> | null {
  if (!bindings) return null;
  const ids = new Set<string>();
  for (const b of bindings) if (b.notesLink) ids.add(b.vaultId);
  return ids;
}

/** Builds the parent→children forest, by containment as reported by the scan. */
function forestOf(vaults: ReadonlyArray<PickerVault>): PickerNode[] {
  const byId = new Map<string, PickerNode>();
  for (const v of vaults) byId.set(v.id, { vault: v, children: [], viaDescendant: false });

  const roots: PickerNode[] = [];
  for (const v of vaults) {
    const node = byId.get(v.id);
    if (!node) continue;
    const parent = v.parentId ? byId.get(v.parentId) : undefined;
    // A vault whose parent is not in the list is drawn as a ROOT rather than
    // dropped. Losing a row because its parent is missing is the same defect
    // as the flatten this replaces, wearing a tidier shape.
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/**
 * Keeps the nodes a predicate accepts, plus every ancestor of a kept node.
 *
 * An ancestor is kept because a sub-vault cannot be reached with its parent
 * gone, and marked `viaDescendant` so the row can say so instead of pretending
 * to be a match.
 */
function pruneForest(
  nodes: ReadonlyArray<PickerNode>,
  keep: (v: PickerVault) => boolean,
  dropped: { count: number },
): PickerNode[] {
  const out: PickerNode[] = [];
  for (const node of nodes) {
    const children = pruneForest(node.children, keep, dropped);
    const self = keep(node.vault);
    if (self || children.length > 0) {
      out.push({ vault: node.vault, children, viaDescendant: !self });
    } else {
      dropped.count += 1;
    }
  }
  return out;
}

/** Vaults in a forest, sub-vaults included. */
function countForest(nodes: ReadonlyArray<PickerNode>): number {
  return nodes.reduce((n, node) => n + 1 + countForest(node.children), 0);
}

/**
 * Groups the vaults into the foldable families the picker draws.
 *
 * @param vaults - Every vault the app can see
 * @param opts - The notes filter, the query, and the current binding
 * @returns Groups in host order, plus what is hidden and whether it was measured
 */
export function buildVaultPickerGroups(
  vaults: ReadonlyArray<PickerVault>,
  opts: PickerBuildOptions,
): PickerModel {
  const { receivingNotes, showAll = false, query = '', currentVaultId = null } = opts;
  const measured = receivingNotes !== null;

  // The query runs FIRST, so the reveal row counts only what pressing it will
  // actually show. Restricting first would let the row offer "6 others" and
  // then produce two, because four of them did not match what was typed.
  const q = fold(query);
  const matching = q
    ? pruneForest(forestOf(vaults), v => fold(v.name).includes(q), { count: 0 })
    : forestOf(vaults);

  /*
   * 🚨 A filter that narrows to NOTHING is not applied.
   *
   * Three ways that happens, one rule:
   *   - no folder has been linked from Notes yet, so the measure is empty;
   *   - the query matches none of the vaults that do receive notes;
   *   - a binding names a vault that is no longer in the roster.
   *
   * In all three the restricted list is zero rows, and the panel would open on
   * a refusal plus a reveal — two presses away from the only thing it is for.
   * A filter exists to shorten a list; shortening it to nothing is not a
   * shorter list. Same reason an empty family gets no heading.
   */
  const dropped = { count: 0 };
  let kept = matching;
  if (measured && !showAll && receivingNotes.size > 0) {
    const narrowed = pruneForest(
      matching,
      v => receivingNotes.has(v.id) || v.id === currentVaultId,
      dropped,
    );
    if (narrowed.length > 0) kept = narrowed;
    else dropped.count = 0;
  }

  const apps = kept.filter(n => n.vault.appSandbox);
  const byFamily = new Map<string, PickerNode[]>();
  for (const node of kept) {
    if (node.vault.appSandbox) continue;
    const key = vaultGroupKey({ type: node.vault.type ?? '', appSandbox: node.vault.appSandbox });
    const bucket = byFamily.get(key);
    if (bucket) bucket.push(node); else byFamily.set(key, [node]);
  }

  const groups: PickerGroup[] = [];
  if (apps.length > 0) {
    groups.push({ key: 'apps', tint: APP_SANDBOX_TINT, nodes: apps, count: countForest(apps) });
  }
  for (const type of VAULT_TYPE_ORDER) {
    const nodes = byFamily.get(type);
    // Families are built from what SURVIVED the filter and the query, never
    // from the roster: a heading whose vaults were all filtered out is a
    // category the human can open onto nothing. (A bucket only exists once
    // something was pushed into it, so there is no empty one to guard against
    // here — the emptiness happens upstream, in the pruning.)
    if (!nodes) continue;
    groups.push({
      key: type,
      tint: TYPE_TINT[type] ?? TYPE_TINT['CUSTOM'] ?? 'rgba(142, 142, 147, 1)',
      nodes,
      count: countForest(nodes),
    });
  }

  return {
    groups,
    hidden: dropped.count,
    measured,
    shown: groups.reduce((n, g) => n + g.count, 0),
  };
}

/**
 * Which families open when the picker opens.
 *
 * The one holding the current binding, so the human can see what this folder
 * already feeds without hunting behind a fold. With no binding the first
 * family opens — a panel of nothing but closed headings looks like it failed
 * to load. Everything opens once the list is short enough to read whole, and
 * whenever a query is typed: hiding a search result behind a fold is a search
 * box that answers "no".
 */
export function initialOpenFamilies(
  model: PickerModel,
  currentVaultId?: string | null,
  opts?: { queried?: boolean; openAllUpTo?: number },
): string[] {
  const { queried = false, openAllUpTo = 8 } = opts ?? {};
  if (queried || model.shown <= openAllUpTo) return model.groups.map(g => g.key);
  const holding = model.groups
    .filter(g => hasVault(g.nodes, currentVaultId))
    .map(g => g.key);
  if (holding.length > 0) return holding;
  const first = model.groups[0];
  return first ? [first.key] : [];
}

function hasVault(nodes: ReadonlyArray<PickerNode>, id: string | null | undefined): boolean {
  if (!id) return false;
  return nodes.some(n => n.vault.id === id || hasVault(n.children, id));
}
