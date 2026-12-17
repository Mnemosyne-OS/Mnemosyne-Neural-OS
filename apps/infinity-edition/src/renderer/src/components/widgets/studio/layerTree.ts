// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * layerTree — folders and eyes for the studio's layers (doc 92 §17).
 *
 * The board keeps its planes in ONE flat array, and that array is the stacking
 * order: later is drawn later, so later is on top. Folders do not replace it.
 * They are a second list (`LayerGroup`), each plane names the folder it sits in
 * (`Artboard.groupId`), and every operation that changes the tree rewrites the
 * array from the tree, so a folder's planes always stack as one block.
 *
 * Front first everywhere a human reads it: the top row of a layers panel is
 * what covers everything else, like every layers panel since Photoshop.
 *
 * @module studio/layerTree
 */
import type { Artboard } from './studioBoardStore';

export interface LayerGroup {
  id: string;
  name: string;
  /** The folder this one sits in, or null at the top level. */
  parentId: string | null;
  /** Hidden: every plane inside it is off the board and out of an export. */
  hidden?: boolean;
  /** Folded in the panel. A display choice, nothing more. */
  collapsed?: boolean;
}

/** Something the panel can move: a plane or a folder. */
export type LayerItem = { kind: 'plane'; id: string } | { kind: 'group'; id: string };

/** One row of the panel, front first, with where it sits in the tree. */
export type TreeRow =
  | { kind: 'plane'; board: Artboard; depth: number; parentId: string | null; index: number; shown: boolean }
  | { kind: 'group'; group: LayerGroup; depth: number; parentId: string | null; index: number; shown: boolean; count: number };

/** How many folders a plan may hold: a wall against a bug, not a limit. */
export const MAX_GROUPS = 200;

/** A folder id: the clock for order, four random characters so two folders
 *  made in the same millisecond (two splits landing together) never collide. */
export function newGroupId(stamp: number): string {
  return `grp-${stamp.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Stored folders, read back defensively.
 *
 * A folder whose parent is missing moves to the top level; a folder that would
 * sit inside itself (a cycle, from a hand-edited or rotted store) is cut loose
 * at the point where the loop closes. A malformed row costs that row only.
 */
export function parseGroups(raw: unknown): LayerGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: LayerGroup[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    const g = row as Partial<LayerGroup>;
    if (typeof g?.id !== 'string' || !g.id || seen.has(g.id)) continue;
    seen.add(g.id);
    out.push({
      id: g.id,
      name: typeof g.name === 'string' ? g.name.slice(0, 80) : '',
      parentId: typeof g.parentId === 'string' && g.parentId ? g.parentId : null,
      ...(g.hidden === true ? { hidden: true } : {}),
      ...(g.collapsed === true ? { collapsed: true } : {}),
    });
    if (out.length >= MAX_GROUPS) break;
  }
  const ids = new Set(out.map(g => g.id));
  const byId = new Map(out.map(g => [g.id, g]));
  for (const g of out) {
    if (g.parentId && !ids.has(g.parentId)) g.parentId = null;
  }
  for (const g of out) {
    const path = new Set<string>([g.id]);
    let cur = g.parentId ? byId.get(g.parentId) : undefined;
    while (cur) {
      if (path.has(cur.id)) { g.parentId = null; break; }
      path.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return out;
}

/** The folders around a plane or a folder, nearest first. */
function chainOf(groupId: string | null, byId: Map<string, LayerGroup>): LayerGroup[] {
  const out: LayerGroup[] = [];
  const guard = new Set<string>();
  let cur = groupId ? byId.get(groupId) : undefined;
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    out.push(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

/**
 * Whether a plane is on the board: its own eye, and every folder around it.
 * A plane in a folder that no longer exists counts as loose, never as hidden.
 */
export function isShown(board: Artboard, groups: readonly LayerGroup[]): boolean {
  if (board.hidden) return false;
  const byId = new Map(groups.map(g => [g.id, g]));
  return chainOf(board.groupId ?? null, byId).every(g => !g.hidden);
}

/** The planes on the board right now, in stacking order. */
export function shownBoards(boards: readonly Artboard[], groups: readonly LayerGroup[]): Artboard[] {
  if (groups.length === 0) return boards.filter(b => !b.hidden);
  return boards.filter(b => isShown(b, groups));
}

interface Node {
  item: LayerItem;
  children: Node[];
}

/**
 * The tree, front first. A folder takes the place of its frontmost plane; an
 * empty folder goes last among its siblings, so it is still there to drop into.
 */
function buildNodes(boards: readonly Artboard[], groups: readonly LayerGroup[]): Node[] {
  const byId = new Map(groups.map(g => [g.id, g]));
  const root: Node[] = [];
  const nodes = new Map<string, Node>();
  const ensure = (g: LayerGroup): Node => {
    const hit = nodes.get(g.id);
    if (hit) return hit;
    const node: Node = { item: { kind: 'group', id: g.id }, children: [] };
    nodes.set(g.id, node);
    const parent = g.parentId ? byId.get(g.parentId) : undefined;
    (parent ? ensure(parent).children : root).push(node);
    return node;
  };
  for (let i = boards.length - 1; i >= 0; i -= 1) {
    const b = boards[i] as Artboard;
    const g = b.groupId ? byId.get(b.groupId) : undefined;
    (g ? ensure(g).children : root).push({ item: { kind: 'plane', id: b.id }, children: [] });
  }
  for (const g of groups) if (!nodes.has(g.id)) ensure(g);
  return root;
}

/** Every plane id under these nodes, front first. */
function planesIn(nodes: readonly Node[]): string[] {
  const out: string[] = [];
  const walk = (list: readonly Node[]): void => {
    for (const n of list) {
      if (n.item.kind === 'plane') out.push(n.item.id);
      else walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/**
 * The rows the panel shows, front first. A folded folder hides its rows; a
 * hidden folder still shows them, dimmed (`shown: false`), so the eye that
 * hid them can be found again.
 */
export function buildRows(boards: readonly Artboard[], groups: readonly LayerGroup[]): TreeRow[] {
  const byGroup = new Map(groups.map(g => [g.id, g]));
  const byBoard = new Map(boards.map(b => [b.id, b]));
  const rows: TreeRow[] = [];
  const walk = (list: readonly Node[], depth: number, parentId: string | null, parentShown: boolean): void => {
    list.forEach((n, index) => {
      if (n.item.kind === 'plane') {
        const board = byBoard.get(n.item.id);
        if (board) rows.push({ kind: 'plane', board, depth, parentId, index, shown: parentShown && !board.hidden });
        return;
      }
      const group = byGroup.get(n.item.id);
      if (!group) return;
      const shown = parentShown && !group.hidden;
      rows.push({ kind: 'group', group, depth, parentId, index, shown, count: planesIn(n.children).length });
      if (!group.collapsed) walk(n.children, depth + 1, group.id, shown);
    });
  };
  walk(buildNodes(boards, groups), 0, null, true);
  return rows;
}

/** The board array rewritten from the tree: a folder's planes stack as one block. */
function orderFromNodes(boards: readonly Artboard[], nodes: readonly Node[]): Artboard[] {
  const byId = new Map(boards.map(b => [b.id, b]));
  const front = planesIn(nodes).map(id => byId.get(id)).filter((b): b is Artboard => !!b);
  return front.reverse();
}

/** Every plane id inside a folder, sub-folders included. */
export function membersOf(groupId: string, boards: readonly Artboard[], groups: readonly LayerGroup[]): string[] {
  const byId = new Map(groups.map(g => [g.id, g]));
  return boards
    .filter(b => chainOf(b.groupId ?? null, byId).some(g => g.id === groupId))
    .map(b => b.id);
}

/** Where an item goes: into a parent (null = top level), at a front-first index. */
export interface DropTarget { parentId: string | null; index: number }

/**
 * Moves a plane or a folder, then rewrites the stacking order from the tree.
 *
 * Returns the same arrays when the move means nothing (unknown item, a folder
 * dropped into itself or into one of its own sub-folders): refused, never
 * half-applied.
 */
export function moveItem(
  boards: Artboard[], groups: LayerGroup[], item: LayerItem, target: DropTarget,
): { boards: Artboard[]; groups: LayerGroup[] } {
  const same = { boards, groups };
  const byId = new Map(groups.map(g => [g.id, g]));
  if (target.parentId && !byId.has(target.parentId)) return same;
  if (item.kind === 'group') {
    if (!byId.has(item.id)) return same;
    if (target.parentId && chainOf(target.parentId, byId).some(g => g.id === item.id)) return same;
  } else if (!boards.some(b => b.id === item.id)) {
    return same;
  }

  const root = buildNodes(boards, groups);
  const find = (list: Node[]): { list: Node[]; at: number } | null => {
    for (let i = 0; i < list.length; i += 1) {
      const n = list[i] as Node;
      if (n.item.kind === item.kind && n.item.id === item.id) return { list, at: i };
      const deeper = find(n.children);
      if (deeper) return deeper;
    }
    return null;
  };
  const where = find(root);
  if (!where) return same;
  const [node] = where.list.splice(where.at, 1) as [Node];

  const nodeOf = (id: string): Node | undefined => {
    const walk = (list: Node[]): Node | undefined => {
      for (const n of list) {
        if (n.item.kind === 'group' && n.item.id === id) return n;
        const hit = walk(n.children);
        if (hit) return hit;
      }
      return undefined;
    };
    return walk(root);
  };
  const dest = target.parentId ? nodeOf(target.parentId)?.children : root;
  if (!dest) return same;
  // Removing the item first shifts every later sibling up by one.
  let index = target.index;
  if (where.list === dest && where.at < index) index -= 1;
  dest.splice(Math.max(0, Math.min(index, dest.length)), 0, node);

  const nextGroups = item.kind === 'group'
    ? groups.map(g => (g.id === item.id ? { ...g, parentId: target.parentId } : g))
    : groups;
  const nextBoards = item.kind === 'plane'
    ? boards.map(b => (b.id === item.id ? { ...b, groupId: target.parentId } : b))
    : boards;
  return { boards: orderFromNodes(nextBoards, root), groups: nextGroups };
}

/**
 * A plane or folder one step toward the front (-1) or the back (+1) among its
 * siblings. At either end it stays where it is.
 */
export function stepItem(
  boards: Artboard[], groups: LayerGroup[], item: LayerItem, dir: -1 | 1,
): { boards: Artboard[]; groups: LayerGroup[] } {
  const rows = buildRows(boards, groups.map(g => ({ ...g, collapsed: false })));
  const row = rows.find(r => (r.kind === 'plane' ? r.board.id : r.group.id) === item.id && r.kind === item.kind);
  if (!row) return { boards, groups };
  const siblings = rows.filter(r => r.parentId === row.parentId && r.depth === row.depth).length;
  const to = row.index + dir;
  if (to < 0 || to >= siblings) return { boards, groups };
  // Moving back by one lands AFTER the next sibling, hence +2 before the shift.
  return moveItem(boards, groups, item, { parentId: row.parentId, index: dir === 1 ? row.index + 2 : to });
}

/**
 * Where a drop on a row lands, from where on the row the pointer is.
 *
 * On a folder the row has three bands: the top third drops ABOVE it, the middle
 * drops INTO it (as its front-most child), the bottom third drops below it. On
 * a plane, halves. A drop with no coordinate lands above the row rather than
 * below it: an unknown position must not silently become "one lower".
 */
export function targetFor(row: TreeRow, y: number, top: number, height: number): DropTarget {
  const at = Number.isFinite(y) ? (y - top) / (height || 1) : 0;
  if (row.kind === 'group') {
    if (at >= 1 / 3 && at <= 2 / 3) return { parentId: row.group.id, index: 0 };
    return { parentId: row.parentId, index: at < 1 / 3 ? row.index : row.index + 1 };
  }
  return { parentId: row.parentId, index: at < 0.5 ? row.index : row.index + 1 };
}

/** A layout change's result: both halves of the tree, always together. */
export interface TreeState { boards: Artboard[]; groups: LayerGroup[] }

/**
 * The eye of a plane or a folder, flipped. Unknown item = the same arrays.
 */
export function toggleEyeOf(boards: Artboard[], groups: LayerGroup[], item: LayerItem): TreeState {
  if (item.kind === 'group') {
    if (!groups.some(g => g.id === item.id)) return { boards, groups };
    return { boards, groups: groups.map(g => (g.id === item.id ? { ...g, hidden: !g.hidden } : g)) };
  }
  if (!boards.some(b => b.id === item.id)) return { boards, groups };
  return { boards: boards.map(b => (b.id === item.id ? { ...b, hidden: !b.hidden } : b)), groups };
}

/** A folder renamed (80 characters at most). Empty or unchanged = the same arrays. */
export function renameGroup(boards: Artboard[], groups: LayerGroup[], groupId: string, name: string): TreeState {
  const clean = name.trim().slice(0, 80);
  const g = groups.find(x => x.id === groupId);
  if (!g || !clean || g.name === clean) return { boards, groups };
  return { boards, groups: groups.map(x => (x.id === groupId ? { ...x, name: clean } : x)) };
}

/**
 * A new, empty folder. Beside the selected plane when there is one (in the
 * same folder), at the top level otherwise. Refused past MAX_GROUPS.
 */
export function addGroup(
  boards: Artboard[], groups: LayerGroup[], name: string, stamp: number, besideId: string | null = null,
): TreeState & { id: string | null } {
  if (groups.length >= MAX_GROUPS) return { boards, groups, id: null };
  const beside = besideId ? boards.find(b => b.id === besideId) : undefined;
  const parent = beside?.groupId && groups.some(g => g.id === beside.groupId) ? beside.groupId : null;
  const group: LayerGroup = { id: newGroupId(stamp), name: name.slice(0, 80), parentId: parent };
  return { boards, groups: [...groups, group], id: group.id };
}

/**
 * Removes a folder and KEEPS what it held: its planes and sub-folders move up
 * to where the folder was, at the same place in the stack.
 */
export function dissolveGroup(boards: Artboard[], groups: LayerGroup[], groupId: string): TreeState {
  const g = groups.find(x => x.id === groupId);
  if (!g) return { boards, groups };
  return {
    boards: boards.map(b => (b.groupId === groupId ? { ...b, groupId: g.parentId } : b)),
    groups: groups.filter(x => x.id !== groupId).map(x => (x.parentId === groupId ? { ...x, parentId: g.parentId } : x)),
  };
}

/**
 * Removes a folder WITH everything in it: its sub-folders and their planes.
 * Returns the ids of the planes it took off the board.
 *
 * ⚠️ The files are not touched: a folder deleted by mistake comes back with
 * Ctrl+Z, pictures included (planeHistory never deletes a file).
 */
export function deleteGroupDeep(
  boards: Artboard[], groups: LayerGroup[], groupId: string,
): TreeState & { removed: string[] } {
  if (!groups.some(x => x.id === groupId)) return { boards, groups, removed: [] };
  const byId = new Map(groups.map(g => [g.id, g]));
  const gone = new Set(groups.filter(g => chainOf(g.id, byId).some(x => x.id === groupId)).map(g => g.id));
  const removed = membersOf(groupId, boards, groups);
  const out = new Set(removed);
  return {
    boards: boards.filter(b => !out.has(b.id)),
    groups: groups.filter(g => !gone.has(g.id)),
    removed,
  };
}

/**
 * Right-click « bring to front / forward / backward / send to back » on a
 * plane, in TREE terms: among its siblings, inside its folder. Reordering the
 * flat array instead tore a plane out of its folder's block, so the panel and
 * the board disagreed about who was in front.
 */
export function arrangeItem(
  boards: Artboard[], groups: LayerGroup[], item: LayerItem, how: 'front' | 'forward' | 'backward' | 'back',
): TreeState {
  if (how === 'forward') return stepItem(boards, groups, item, -1);
  if (how === 'backward') return stepItem(boards, groups, item, 1);
  const rows = buildRows(boards, groups.map(g => ({ ...g, collapsed: false })));
  const row = rows.find(r => r.kind === item.kind && (r.kind === 'plane' ? r.board.id : r.group.id) === item.id);
  if (!row) return { boards, groups };
  const siblings = rows.filter(r => r.parentId === row.parentId && r.depth === row.depth).length;
  if (how === 'front') return row.index === 0 ? { boards, groups } : moveItem(boards, groups, item, { parentId: row.parentId, index: 0 });
  return row.index === siblings - 1 ? { boards, groups } : moveItem(boards, groups, item, { parentId: row.parentId, index: siblings });
}

/**
 * Ctrl+G: the chosen planes put into a NEW folder, one block in the stack.
 *
 * The folder sits where the planes' folder is when they all share one, at the
 * top level otherwise, and takes the place of the front-most of them. The
 * planes keep who covers whom among themselves. Fewer than one plane, or past
 * MAX_GROUPS: the same arrays and no id.
 */
export function groupPlanes(
  boards: Artboard[], groups: LayerGroup[], ids: string[], name: string, stamp: number,
): TreeState & { id: string | null } {
  const want = new Set(ids);
  const chosen = boards.filter(b => want.has(b.id));
  if (chosen.length === 0 || groups.length >= MAX_GROUPS) return { boards, groups, id: null };
  const parents = new Set(chosen.map(b => b.groupId ?? null));
  const only = parents.size === 1 ? [...parents][0] ?? null : null;
  const parentId = only && groups.some(g => g.id === only) ? only : null;
  const group: LayerGroup = { id: newGroupId(stamp), name: name.slice(0, 80), parentId };
  const nextGroups = [...groups, group];
  // Rewritten from the tree, like every tree change: a folder takes the place
  // of its front-most plane, so the chosen planes close ranks there.
  const tagged = boards.map(b => (want.has(b.id) ? { ...b, groupId: group.id } : b));
  return { boards: orderFromNodes(tagged, buildNodes(tagged, nextGroups)), groups: nextGroups, id: group.id };
}

/**
 * Layers a model handed over FRONT FIRST, as the board stores them: back
 * first. The split's answer is reversed before it is stacked (doc 92 §25).
 */
export function stackFrontFirst<T>(frontFirst: readonly T[]): T[] {
  return [...frontFirst].reverse();
}

/**
 * « Reverse the order » on a folder: its direct children (planes and
 * sub-folders) swap front for back, as one block each; nothing outside the
 * folder moves. For the splits made before the order was fixed, and for any
 * folder built upside down (doc 92 §25).
 */
export function reverseGroup(boards: Artboard[], groups: LayerGroup[], groupId: string): TreeState {
  if (!groups.some(g => g.id === groupId)) return { boards, groups };
  const root = buildNodes(boards, groups);
  const find = (list: Node[]): Node | undefined => {
    for (const n of list) {
      if (n.item.kind === 'group' && n.item.id === groupId) return n;
      const hit = find(n.children);
      if (hit) return hit;
    }
    return undefined;
  };
  const node = find(root);
  if (!node || node.children.length < 2) return { boards, groups };
  node.children.reverse();
  const next = orderFromNodes(boards, root);
  return next.every((b, i) => b === boards[i]) ? { boards, groups } : { boards: next, groups };
}
