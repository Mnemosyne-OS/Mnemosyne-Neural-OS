// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * todoArrivalStore.test.ts — the slot the arrival card reads, and the one
 * promise its callers depend on.
 *
 * 🚨 Every caller of `announceArrival` is a BRIDGE (`todoBridge`,
 * `todoOpBridge`, `agendaBridge`, `agendaOpBridge`). By the time it runs, the
 * file is already written, and the same promise is what answers the agent — so
 * an exception raised while BUILDING a card reported WRITE_FAILED for a write
 * that had just succeeded. WRITE_FAILED is the one answer that makes an agent
 * retry, so the tasks land twice.
 *
 * `agendaPlan.ts` carries that failure in a comment, written after it happened
 * (`importAgendaPlan` returned no `filed`, the notice threw). Nothing in the
 * code enforced it; this file is what holds the line that now does.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  announceArrival, pushArrival, readArrivals, resetArrivals, closeArrival, subscribeArrivals,
} from './todoArrivalStore';
import type { TodoArrival } from './todoArrival';

const card = (over: Partial<TodoArrival> = {}): TodoArrival => ({
  kind: 'filed',
  key: 'mcp::c-1',
  source: 'mcp',
  listKey: 'c-1',
  listLabel: 'Backlog',
  added: 2,
  created: false,
  at: 10,
  ...over,
});

beforeEach(() => { resetArrivals(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('announceArrival', () => {
  it('puts a built notice up', () => {
    announceArrival(() => card());
    expect(readArrivals()).toHaveLength(1);
  });

  it('puts nothing up when the builder refuses (a non-event)', () => {
    announceArrival(() => null);
    expect(readArrivals()).toHaveLength(0);
  });

  it('does NOT throw when the builder does — the write it announces is already on disk', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => { /* asserted below */ });
    expect(() => announceArrival(() => { throw new Error('unreadable outcome shape'); })).not.toThrow();
    expect(readArrivals()).toHaveLength(0);
    // ⛔ Not a silent catch: losing a card is acceptable, losing the reason is not.
    expect(spy).toHaveBeenCalled();
  });

  it('does not throw when a SUBSCRIBER throws either', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => { /* asserted below */ });
    subscribeArrivals(() => { throw new Error('a card failed to render'); });
    expect(() => announceArrival(() => card())).not.toThrow();
    expect(readArrivals()).toHaveLength(1);
    expect(spy).toHaveBeenCalled();
  });
});

describe('the slot itself', () => {
  it('hands back the SAME array until something changes', () => {
    // useSyncExternalStore re-renders forever on a snapshot that is a fresh
    // object every read.
    const first = readArrivals();
    expect(readArrivals()).toBe(first);
    pushArrival(card());
    expect(readArrivals()).not.toBe(first);
    const after = readArrivals();
    expect(readArrivals()).toBe(after);
  });

  it('closing an unknown key changes nothing, and does not re-emit', () => {
    pushArrival(card());
    const before = readArrivals();
    closeArrival('nobody::nothing');
    expect(readArrivals()).toBe(before);
  });

  it('closing a known key removes it', () => {
    pushArrival(card());
    closeArrival('mcp::c-1');
    expect(readArrivals()).toHaveLength(0);
  });
});

/**
 * 🎭 THIS ONE READS TEXT, AND SAYS SO. It does not prove the guard works — the
 * cases above do that. It proves nobody went back round it.
 *
 * `pushArrival` cannot be un-exported: `TodoArrivalCard.test.tsx` drives the card
 * through it in 48 places, which is the right seam for a card test. So the only
 * thing standing between a bridge and the raw push is this. Measured: switching
 * one bridge back to `pushArrival(notice)` passes every other test in the repo.
 */
describe('no bridge goes round announceArrival', () => {
  const HERE = join(__dirname, '..');
  const BRIDGES = [
    'todo/todoBridge.ts',
    'todo/todoOpBridge.ts',
    'agenda/agendaBridge.ts',
    'agenda/agendaOpBridge.ts',
  ];

  it('names four bridges, and all four exist', () => {
    // A path typo would make the loop below pass by reading nothing.
    for (const f of BRIDGES) expect(readFileSync(join(HERE, f), 'utf-8').length).toBeGreaterThan(0);
  });

  it.each(BRIDGES)('%s announces through the guard, never pushes raw', (file) => {
    const src = readFileSync(join(HERE, file), 'utf-8');
    expect(src, `${file} builds a card outside the guard; a throw there answers the agent WRITE_FAILED for a write that succeeded`)
      .not.toMatch(/\bpushArrival\s*\(/);
    expect(src).toMatch(/\bannounceArrival\s*\(/);
  });
});
