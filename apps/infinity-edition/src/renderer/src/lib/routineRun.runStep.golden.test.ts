// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * runStep, pinned before it is split (CONVENTIONS §4.3).
 *
 * The deps are a seam: each scenario is one step and the scripted answers of
 * the calls it makes, in order (a value, or `hang`: a promise that never
 * settles, so the step's own deadline answers). Timers are fake; the record is
 * the result, the journal of every dep call with its arguments, and how long
 * the step took on the fake clock (which deadline applied).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { runStep, type RoutineDeps } from './routineRun';
import type { RoutineStep } from './routines';
import { checkGolden, playTwice } from '../testing/goldenKit';

type Script = Array<unknown | 'hang'>;

function deps(script: Script, rec: (...e: unknown[]) => void): RoutineDeps {
  let i = 0;
  const next = (): unknown => script[i++];
  const later = <T>(name: string, ...args: unknown[]): Promise<T> => {
    rec(name, ...args);
    const a = next();
    if (a === 'hang') return new Promise<T>(() => {});
    if (a && typeof a === 'object' && 'throws' in a) return Promise.reject(new Error(String((a as { throws: unknown }).throws)));
    return Promise.resolve(a as T);
  };
  return {
    board: (action, args) => later('board', action, args),
    launchCartridge: (appId) => later('launchCartridge', appId),
    openBoard: (pluginId, boardId) => later('openBoard', pluginId, boardId),
    launchProgram: (appId) => later('launchProgram', appId),
    playPlaylist: (name) => later('playPlaylist', name),
    runAction: (step) => later('runAction', step),
    closeWindow: (target) => { rec('closeWindow', target); return next() as never; },
    settle: async () => { rec('settle'); },
  };
}

interface Scenario { name: string; step: RoutineStep; script: Script }

const desk = (id: string, name: string): RoutineStep => ({ kind: 'desktop', id, name });
const open = (target: string): RoutineStep => ({ kind: 'open', target, label: target });
const close = (target: string): RoutineStep => ({ kind: 'close', target, label: target });

const SCENARIOS: Scenario[] = [
  { name: 'desktop by id', step: desk('d1', 'Work'), script: [{ ok: true, result: {} }] },
  { name: 'desktop by id, already there', step: desk('d1', 'Work'), script: [{ ok: true, result: { already: true } }] },
  { name: 'desktop by name only', step: desk('', 'Work'), script: [{ ok: true }] },
  { name: 'desktop id gone, found by its name', step: desk('d1', 'Work'), script: [{ ok: false, error: 'NO_DESKTOP: no such id' }, { ok: true, result: { already: true } }] },
  { name: 'desktop id gone, name gone too', step: desk('d1', 'Work'), script: [{ ok: false, error: 'NO_DESKTOP' }, { ok: false, error: 'NO_DESKTOP: none named Work' }] },
  { name: 'desktop id gone, no name to retry', step: desk('d1', ''), script: [{ ok: false, error: 'NO_DESKTOP' }] },
  { name: 'desktop refused for another reason', step: desk('d1', 'Work'), script: [{ ok: false, error: 'busy right now' }] },
  { name: 'desktop refused with no words', step: desk('d1', 'Work'), script: [{ ok: false }] },
  { name: 'desktop never answers: no retry by name', step: desk('d1', 'Work'), script: ['hang'] },
  { name: 'open a cartridge', step: open('cartridge:@mnemosyne-plugins/atlas'), script: [{ success: true }] },
  { name: 'open a cartridge, refused', step: open('cartridge:x'), script: [{ success: false, error: 'NOT_INSTALLED' }] },
  { name: 'open a cartridge, refused with no code', step: open('cartridge:x'), script: [{ success: false }] },
  { name: 'open a cartridge that never answers', step: open('cartridge:x'), script: ['hang'] },
  { name: 'open a built-in', step: open('agenda'), script: [{ ok: true }] },
  { name: 'open a built-in, already open', step: open('agenda'), script: [{ ok: true, result: { already: true } }] },
  { name: 'open a built-in, refused', step: open('agenda'), script: [{ ok: false, error: 'UNKNOWN_WIDGET: agenda' }] },
  { name: 'a board opened', step: { kind: 'board', pluginId: 'p', boardId: 'b', label: 'B' }, script: ['opened'] },
  { name: 'a board refused', step: { kind: 'board', pluginId: 'p', boardId: 'b', label: 'B' }, script: ['not-declared'] },
  { name: 'a board that never answers', step: { kind: 'board', pluginId: 'p', boardId: 'b', label: 'B' }, script: ['hang'] },
  { name: 'a program launched', step: { kind: 'program', appId: 'notepad', label: 'N' }, script: [{ success: true }] },
  { name: 'a program refused', step: { kind: 'program', appId: 'notepad', label: 'N' }, script: [{ success: false, error: 'NOT_ON_SHELF' }] },
  { name: 'a program refused with no code', step: { kind: 'program', appId: 'notepad', label: 'N' }, script: [{ success: false }] },
  { name: 'a program that never answers', step: { kind: 'program', appId: 'notepad', label: 'N' }, script: ['hang'] },
  { name: 'a playlist plays', step: { kind: 'playlist', name: 'Focus' }, script: [{ success: true }] },
  { name: 'a playlist refused with detail', step: { kind: 'playlist', name: 'Focus' }, script: [{ success: false, error: 'NO_PLAYLIST: Focus', detail: 'd'.repeat(320) }] },
  { name: 'a playlist main timed out', step: { kind: 'playlist', name: 'Focus' }, script: [{ success: false, error: 'TIMEOUT' }] },
  { name: 'a playlist refused with no words', step: { kind: 'playlist', name: 'Focus' }, script: [{ success: false, error: '  ' }] },
  { name: 'a playlist that never answers', step: { kind: 'playlist', name: 'Focus' }, script: ['hang'] },
  { name: 'close one window', step: close('agenda'), script: [{ done: true }] },
  { name: 'close a window that is not open', step: close('agenda'), script: [{ done: false, reason: 'not-open' }] },
  { name: 'close with nobody listening', step: close('agenda'), script: [{ done: false, reason: 'no-listener' }] },
  { name: 'close with no reason', step: close('agenda'), script: [{ done: false }] },
  { name: 'close with nothing in front', step: close('agenda'), script: [{ done: false, reason: 'no-target' }] },
  {
    name: 'close all: three windows',
    step: close('all'),
    script: [{ ok: true, result: { windows: [{ id: 'a' }, { id: 7 }, {}, { id: 'b' }, { id: 'c' }] } }, { ok: true }, { ok: true }, { ok: true }],
  },
  { name: 'close all: nothing open', step: close('all'), script: [{ ok: true, result: { windows: [] } }] },
  { name: 'close all: no list in the answer', step: close('all'), script: [{ ok: true }] },
  { name: 'close all: the list refused', step: close('all'), script: [{ ok: false, error: 'NO_BOARD' }] },
  { name: 'close all: the second close refused', step: close('all'), script: [{ ok: true, result: { windows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } }, { ok: true }, { ok: false, error: 'PINNED: kept' }] },
  { name: 'close all: a close never answers', step: close('all'), script: [{ ok: true, result: { windows: [{ id: 'a' }] } }, 'hang'] },
];

async function play(s: Scenario): Promise<unknown> {
  const journal: unknown[][] = [];
  const start = Date.now();
  let settled: unknown = 'pending';
  const p = runStep(s.step, deps(s.script, (...e) => { journal.push(e); })).then((r) => { settled = { result: r, after: Date.now() - start }; });
  await vi.runAllTimersAsync();
  await p;
  return { ...(settled as object), journal };
}

const GOLDEN = join(__dirname, 'routineRun.runStep.golden.json');

describe('runStep, pinned (golden)', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-11T09:00:00Z') }); });
  afterEach(() => { vi.useRealTimers(); });

  it('every scripted step answers exactly what it answered before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
