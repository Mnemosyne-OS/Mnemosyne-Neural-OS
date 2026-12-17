// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devBoardStore.test.ts — the kanban cards shared by DevBoard and the Dev tab
 * rows: open-task counts, unreadable storage, and notification of readers.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BOARD_KEY, boardAppTag, getBoardState, openTasksByApp, subscribeBoard, updateBoardCards, type BoardCard,
} from './devBoardStore';

const card = (id: string, app: string | undefined, col: BoardCard['col']): BoardCard => ({ id, text: id, app, col });

beforeEach(() => { localStorage.clear(); });

describe('devBoardStore', () => {
  it('counts the cards not done, per app tag, and ignores untagged cards', () => {
    const counts = openTasksByApp([
      card('a', 'A', 'backlog'), card('b', 'A', 'doing'), card('c', 'A', 'testing'),
      card('d', 'A', 'done'), card('e', 'B', 'done'), card('f', undefined, 'doing'),
    ]);
    expect(counts.get('A')).toBe(3);
    expect(counts.has('B')).toBe(false);
    expect([...counts.keys()]).toEqual(['A']);
  });

  it('reads an absent board as empty and readable', () => {
    expect(getBoardState()).toEqual({ cards: [], unreadable: false });
  });

  it('🎭 reads a corrupt or non-list board as unreadable, not as an empty board', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(BOARD_KEY, '{not json');
    expect(getBoardState().unreadable).toBe(true);
    localStorage.setItem(BOARD_KEY, '{"a":1}');
    expect(getBoardState().unreadable).toBe(true);
    err.mockRestore();
  });

  it('drops malformed cards and keeps the valid ones', () => {
    localStorage.setItem(BOARD_KEY, JSON.stringify([card('ok', 'A', 'doing'), { id: 'x', text: 'bad col', col: 'nowhere' }, null]));
    expect(getBoardState().cards.map(c => c.id)).toEqual(['ok']);
  });

  it('returns the same snapshot while the stored string is unchanged, a fresh one after a write', () => {
    localStorage.setItem(BOARD_KEY, JSON.stringify([card('a', 'A', 'doing')]));
    const first = getBoardState();
    expect(getBoardState()).toBe(first);
    updateBoardCards([card('b', 'A', 'done')]);
    const second = getBoardState();
    expect(second).not.toBe(first);
    expect(second.cards.map(c => c.id)).toEqual(['b']);
  });

  it('notifies readers on a write in this window and on a write from another window', () => {
    const fn = vi.fn();
    const off = subscribeBoard(fn);
    updateBoardCards([card('a', 'A', 'doing')]);
    expect(fn).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new StorageEvent('storage', { key: BOARD_KEY }));
    expect(fn).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new StorageEvent('storage', { key: 'something.else' }));
    expect(fn).toHaveBeenCalledTimes(2);
    off();
    updateBoardCards([]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('tags a linked cartridge by display name, then id, then path', () => {
    expect(boardAppTag({ displayName: 'My App', id: '@dev/a', path: 'p' })).toBe('My App');
    expect(boardAppTag({ id: '@dev/a', path: 'p' })).toBe('@dev/a');
    expect(boardAppTag({ path: 'p' })).toBe('p');
  });
});
