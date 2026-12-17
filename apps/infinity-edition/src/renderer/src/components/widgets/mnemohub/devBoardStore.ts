// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devBoardStore — the creator kanban's cards, ONE copy for every surface that
 * reads them: the kanban itself (DevBoard) and the per-app rows of the Dev tab
 * (DevCartridgesSection), which count the open tasks of each app.
 *
 * The cards used to live in a `useState` inside DevBoard, so a card added in
 * the kanban never reached another surface. Here every write goes through
 * `updateBoardCards` (persist + notify), and a write made by another renderer
 * window arrives through the `storage` event.
 *
 * The snapshot is re-read from localStorage on every call and reused while the
 * stored string is unchanged: a cleared or rewritten store is always seen, and
 * `useSyncExternalStore` still gets a stable reference.
 *
 * Pure, no React component (Fast Refresh: a .tsx exporting values and a
 * component reloads the whole Hub on every save).
 *
 * @module widgets/mnemohub/devBoardStore
 */
import { useSyncExternalStore } from 'react';

export const BOARD_COLUMNS = [
  { id: 'backlog', icon: '💡' },
  { id: 'doing', icon: '🔨' },
  { id: 'testing', icon: '🧪' },
  { id: 'done', icon: '🚀' },
] as const;
export type BoardColId = typeof BOARD_COLUMNS[number]['id'];

export interface BoardCard {
  id: string;
  text: string;
  /** Display name of the linked cartridge this note is about (optional tag). */
  app?: string;
  col: BoardColId;
}

export interface BoardState {
  cards: BoardCard[];
  /**
   * 🎭 The stored board could not be read. It shows as an empty board, but a
   * count drawn from it would be a lie: « 0 open tasks » is not « unknown ».
   */
  unreadable: boolean;
}

export const BOARD_KEY = 'mnemo_dev_board_v1';

const EMPTY: BoardState = { cards: [], unreadable: false };
const UNREADABLE: BoardState = { cards: [], unreadable: true };

let lastRaw: string | null | undefined;
let lastState: BoardState = EMPTY;

function isCard(c: unknown): c is BoardCard {
  return !!c && typeof (c as BoardCard).id === 'string' && typeof (c as BoardCard).text === 'string'
    && BOARD_COLUMNS.some(col => col.id === (c as BoardCard).col);
}

function parse(raw: string | null): BoardState {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return { cards: parsed.filter(isCard), unreadable: false };
    console.error('[DevBoard] saved board is not a list (starting empty)');
    return UNREADABLE;
  } catch (err) {
    console.error('[DevBoard] could not read saved board (starting empty):', err);
    return UNREADABLE;
  }
}

export function getBoardState(): BoardState {
  let raw: string | null;
  try {
    raw = localStorage.getItem(BOARD_KEY);
  } catch (err) {
    console.error('[DevBoard] storage unavailable:', err);
    return UNREADABLE;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastState = parse(raw);
  }
  return lastState;
}

type Listener = () => void;
const listeners = new Set<Listener>();

function emit(): void {
  for (const l of listeners) l();
}

let storageWired = false;
function wireStorage(): void {
  if (storageWired || typeof window === 'undefined') return;
  storageWired = true;
  // Another renderer window wrote (or cleared) the board.
  window.addEventListener('storage', (e) => {
    if (e.key === BOARD_KEY || e.key === null) emit();
  });
}

export function subscribeBoard(fn: Listener): () => void {
  wireStorage();
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function updateBoardCards(next: BoardCard[]): void {
  try {
    localStorage.setItem(BOARD_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('[DevBoard] could not persist board:', err);
  }
  emit();
}

export function useBoardState(): BoardState {
  return useSyncExternalStore(subscribeBoard, getBoardState, getBoardState);
}

/** Cards not in « done », counted per app tag. Untagged cards count for no app. */
export function openTasksByApp(cards: readonly BoardCard[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of cards) {
    if (c.col === 'done' || !c.app) continue;
    counts.set(c.app, (counts.get(c.app) ?? 0) + 1);
  }
  return counts;
}

/**
 * The tag a card carries for a linked cartridge. DevBoard writes this string
 * when a card is tagged, and the Dev tab rows match on the same expression.
 */
export function boardAppTag(c: { displayName?: string; id?: string; path: string }): string {
  return c.displayName ?? c.id ?? c.path;
}
