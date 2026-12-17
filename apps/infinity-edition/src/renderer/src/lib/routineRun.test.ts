// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Running a routine (doc 154 lot 5): in order, a moment between two steps,
 * stopped at the FIRST refusal with the step and its code, and a routine that
 * launches a program for the first time runs nothing until the person
 * confirms on screen. Nothing real is launched: every step is simulated.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ACTION_TIMEOUT_MS, codeOf, reportSentence, runRoutine, PLAYLIST_TIMEOUT_MS, CLOSE_ALL_TIMEOUT_MS, startRoutine, startSentence, stepLabel, STEP_TIMEOUT_MS,
  type ConfirmOutcome, type RoutineDeps,
} from './routineRun';
import { readRoutines, writeRoutines, type Routine, type RoutineStep } from './routines';
import { ROUTINE_PLAYLIST_BUDGET_MS } from '../../../shared/plugins/routinePlaylist';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);

function fakeDeps(over: Partial<RoutineDeps> = {}) {
  const calls: string[] = [];
  const deps: RoutineDeps = {
    board: vi.fn(async (action: string, args: Record<string, unknown>) => {
      calls.push(`board:${action}:${JSON.stringify(args)}`);
      if (action === 'windows') return { ok: true, result: { windows: [{ id: 'notes' }, { id: 'todo' }] } };
      return { ok: true, result: {} };
    }),
    launchCartridge: vi.fn(async (id: string) => { calls.push(`cartridge:${id}`); return { success: true }; }),
    openBoard: vi.fn(async (p: string, b: string) => { calls.push(`board-open:${p}/${b}`); return 'opened'; }),
    launchProgram: vi.fn(async (id: string) => { calls.push(`program:${id}`); return { success: true }; }),
    playPlaylist: vi.fn(async (n: string) => { calls.push(`playlist:${n}`); return { success: true }; }),
    runAction: vi.fn(async (s: { cartridgeId: string; action: string; args: Record<string, unknown> }) => { calls.push(`action:${s.cartridgeId}/${s.action}:${JSON.stringify(s.args)}`); return { success: true }; }),
    closeWindow: vi.fn((target: string) => { calls.push(`close:${target}`); return { done: true, label: target }; }),
    settle: vi.fn(async () => { calls.push('settle'); }),
    ...over,
  };
  return { deps, calls };
}

function routine(steps: RoutineStep[], over: Partial<Routine> = {}): Routine {
  return { id: 'r1', name: 'Mode travail', phrase: 'mode travail', enabled: true, steps, confirmedPrograms: [], ...over };
}

const ALL: RoutineStep[] = [
  { kind: 'desktop', id: 'd2', name: 'Travail' },
  { kind: 'open', target: 'agenda', label: 'Agenda' },
  { kind: 'open', target: 'cartridge:mnemo-crm', label: 'CRM' },
  { kind: 'board', pluginId: 'mnemo-clio', boardId: 'exploded', label: 'Clio · Vue éclatée' },
  { kind: 'program', appId: 'discord', label: 'Discord' },
  { kind: 'playlist', name: 'Jazz' },
  { kind: 'close', target: 'neural', label: 'Neural' },
];

beforeEach(() => { localStorage.clear(); });

describe('runRoutine', () => {
  it('runs every step IN ORDER, each with the call its control makes, a moment between two', async () => {
    const { deps, calls } = fakeDeps();
    const report = await runRoutine(routine(ALL), deps);
    expect(report.stoppedAt).toBeNull();
    expect(report.outcomes.every((o) => o.ok)).toBe(true);
    expect(calls).toEqual([
      'board:switchDesktop:{"desktop":"d2"}', 'settle',
      'board:openWindow:{"id":"agenda"}', 'settle',
      // 🚨 a cartridge opens by the person's launcher, never the board's agent call
      'cartridge:mnemo-crm', 'settle',
      'board-open:mnemo-clio/exploded', 'settle',
      'program:discord', 'settle',
      'playlist:Jazz', 'settle',
      'close:neural',
    ]);
  });

  it('🚨 stops at the FIRST refusal and names the step and its code', async () => {
    const { deps, calls } = fakeDeps({ launchProgram: vi.fn(async () => ({ success: false, error: 'NOT_ALLOWED' })) });
    const report = await runRoutine(routine(ALL), deps);
    expect(report.stoppedAt).toBe(4);
    expect(report.outcomes).toHaveLength(5);
    expect(report.outcomes[4]).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    expect(calls).not.toContain('playlist:Jazz');
    expect(reportSentence(report, t)).toBe('routines.stopped(Mode travail|5|7|routines.step.program(Discord)|routines.refused.NOT_ALLOWED (NOT_ALLOWED))');
  });

  it('a board refusal reads its code from the board\'s words', async () => {
    const { deps } = fakeDeps({ board: vi.fn(async () => ({ ok: false, error: 'NO_DESKTOP: no desktop "x". Desktops: …' })) });
    const report = await runRoutine(routine([{ kind: 'desktop', id: '', name: 'x' }]), deps);
    expect(report.outcomes[0]).toMatchObject({ ok: false, code: 'NO_DESKTOP' });
  });

  it('a desktop re-created since (new id) is found again by its name', async () => {
    const board = vi.fn(async (_a: string, args: Record<string, unknown>) => (args.desktop === 'd2' ? { ok: false, error: 'NO_DESKTOP: gone' } : { ok: true, result: {} }));
    const { deps } = fakeDeps({ board });
    const report = await runRoutine(routine([{ kind: 'desktop', id: 'd2', name: 'Travail' }]), deps);
    expect(report.stoppedAt).toBeNull();
    expect(board.mock.calls.map((c) => c[1])).toEqual([{ desktop: 'd2' }, { desktop: 'Travail' }]);
  });

  it('a window not open is already closed (done); nobody listening is a refusal', async () => {
    const notOpen = fakeDeps({ closeWindow: vi.fn(() => ({ done: false, reason: 'not-open' as const })) });
    expect((await runRoutine(routine([{ kind: 'close', target: 'notes', label: 'Notes' }]), notOpen.deps)).outcomes[0]).toMatchObject({ ok: true, already: true });
    const deaf = fakeDeps({ closeWindow: vi.fn(() => ({ done: false, reason: 'no-listener' as const })) });
    expect((await runRoutine(routine([{ kind: 'close', target: 'notes', label: 'Notes' }]), deaf.deps)).outcomes[0]).toMatchObject({ ok: false, code: 'NO_LISTENER' });
  });

  it('« close all » closes every window the board lists, one by one', async () => {
    const { deps, calls } = fakeDeps();
    await runRoutine(routine([{ kind: 'close', target: 'all', label: 'all' }]), deps);
    expect(calls).toEqual(['board:windows:{}', 'board:closeWindow:{"id":"notes"}', 'board:closeWindow:{"id":"todo"}']);
  });

  it('a board that did not open is a refusal by its outcome', async () => {
    const { deps } = fakeDeps({ openBoard: vi.fn(async () => 'full') });
    const report = await runRoutine(routine([ALL[3]!]), deps);
    expect(report.outcomes[0]).toMatchObject({ ok: false, code: 'FULL' });
  });

  it('a step that never answers is a TIMEOUT refusal (rule 9), never a hang', async () => {
    vi.useFakeTimers();
    try {
      const { deps } = fakeDeps({ launchProgram: vi.fn(() => new Promise<never>(() => {})) });
      const p = runRoutine(routine([{ kind: 'program', appId: 'x', label: 'X' }]), deps);
      await vi.advanceTimersByTimeAsync(STEP_TIMEOUT_MS + 1);
      expect((await p).outcomes[0]).toMatchObject({ ok: false, code: 'TIMEOUT' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a step that throws is a refusal, never an exception out of the routine', async () => {
    const { deps } = fakeDeps({ playPlaylist: vi.fn(async () => { throw new Error('BOOM: bridge gone'); }) });
    const report = await runRoutine(routine([{ kind: 'playlist', name: 'x' }]), deps);
    expect(report.outcomes[0]).toMatchObject({ ok: false, code: 'BOOM' });
  });
});

describe('the playlist step', () => {
  it('🚨 main\'s TIMEOUT is not « stopped »: the music may still start, and that is what is said', async () => {
    const { deps } = fakeDeps({ playPlaylist: vi.fn(async () => ({ success: false, error: 'TIMEOUT' })) });
    const report = await runRoutine(routine([{ kind: 'playlist', name: 'Jazz' }]), deps);
    expect(report.outcomes[0]).toMatchObject({ ok: false, code: 'PLAYLIST_LATE' });
  });

  it('the renderer waits main\'s whole budget and overrun before giving up', async () => {
    vi.useFakeTimers();
    try {
      const { deps } = fakeDeps({ playPlaylist: vi.fn(() => new Promise<never>(() => {})) });
      const p = runRoutine(routine([{ kind: 'playlist', name: 'Jazz' }]), deps);
      let done = false;
      void p.then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(ROUTINE_PLAYLIST_BUDGET_MS + 15_000);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(PLAYLIST_TIMEOUT_MS);
      expect((await p).outcomes[0]).toMatchObject({ ok: false, code: 'PLAYLIST_LATE' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('MnemoPlayer\'s refusal says its words: the playlists it has', async () => {
    const detail = 'NO_PLAYLIST: no playlist named "Sport"; your playlists: Jazz, Rock';
    const { deps } = fakeDeps({ playPlaylist: vi.fn(async () => ({ success: false, error: 'NO_PLAYLIST', detail })) });
    const report = await runRoutine(routine([{ kind: 'playlist', name: 'Sport' }]), deps);
    expect(report.outcomes[0]).toMatchObject({ code: 'NO_PLAYLIST', detail });
    expect(reportSentence(report, t)).toContain('routines.refused.NO_PLAYLIST (NO_PLAYLIST) — no playlist named "Sport"; your playlists: Jazz, Rock');
  });
});

describe('« close every window »', () => {
  it('is bounded as a whole: a canvas that stops answering is a refusal, never a hang', async () => {
    vi.useFakeTimers();
    try {
      // Each close answers, but slowly: under its own 15 s, never under the whole step's.
      const board = vi.fn(async (action: string) => (action === 'windows'
        ? { ok: true, result: { windows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } }
        : new Promise<{ ok: boolean }>((r) => { setTimeout(() => r({ ok: true }), 10_000); })));
      const { deps } = fakeDeps({ board });
      const p = runRoutine(routine([{ kind: 'close', target: 'all', label: 'all' }]), deps);
      let outcome: unknown = null;
      void p.then((r) => { outcome = r.outcomes[0]; });
      await vi.advanceTimersByTimeAsync(CLOSE_ALL_TIMEOUT_MS + 1);
      expect(outcome).toMatchObject({ ok: false, code: 'TIMEOUT' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('startRoutine', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('runs a routine with no program at once', async () => {
    writeRoutines([routine([{ kind: 'open', target: 'agenda', label: 'Agenda' }])]);
    const { deps } = fakeDeps();
    const confirm = vi.fn();
    const start = await startRoutine('r1', { deps, confirm });
    expect(start.status).toBe('ran');
    expect(confirm).not.toHaveBeenCalled();
    expect(startSentence(start, 'Mode travail', t)).toBe('routines.ran(Mode travail|1)');
  });

  it('🚨 the first run of a routine that launches a program runs NOTHING: the confirmation is on screen', async () => {
    writeRoutines([routine([{ kind: 'open', target: 'agenda', label: 'Agenda' }, { kind: 'program', appId: 'discord', label: 'Discord' }])]);
    const { deps, calls } = fakeDeps();
    const held: { run?: () => Promise<unknown> } = {};
    const confirm = vi.fn(async (_r: Routine, _p: string[], go: () => Promise<unknown>) => { held.run = go; return true; });
    const start = await startRoutine('r1', { deps, confirm });
    expect(start).toEqual({ status: 'confirm', programs: ['Discord'] });
    expect(calls).toEqual([]);
    // The click on « Lancer » runs it, and the confirmation is kept.
    await held.run?.();
    expect(calls).toContain('program:discord');
    expect(readRoutines()[0]!.confirmedPrograms).toEqual(['discord']);
    // The second time, no question.
    const again = await startRoutine('r1', { deps, confirm });
    expect(again.status).toBe('ran');
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('🚨 a program added while the box sat on screen is NOT confirmed, and nothing runs: the box asks again', async () => {
    writeRoutines([routine([{ kind: 'program', appId: 'discord', label: 'Discord' }])]);
    const { deps, calls } = fakeDeps();
    const held: { run?: () => Promise<ConfirmOutcome> } = {};
    const confirm = vi.fn(async (_r: Routine, programs: string[], go: () => Promise<ConfirmOutcome>) => { held.run = go; expect(programs).toEqual(['Discord']); return true; });
    await startRoutine('r1', { deps, confirm });
    writeRoutines([routine([{ kind: 'program', appId: 'discord', label: 'Discord' }, { kind: 'program', appId: 'spotify', label: 'Spotify' }])]);
    expect(await held.run!()).toEqual({ kind: 'reask', programs: ['Spotify'], actions: [] });
    expect(readRoutines()[0]!.confirmedPrograms).toEqual(['discord']);
    expect(calls).toEqual([]);
    // Confirmed once more (the box showed Spotify), the routine read AT the click runs.
    const second = await held.run!();
    expect(second.kind).toBe('ran');
    expect(calls).toEqual(['program:discord', 'settle', 'program:spotify']);
  });

  it('a confirmation that could not be shown runs nothing, and says so', async () => {
    writeRoutines([routine([{ kind: 'program', appId: 'discord', label: 'Discord' }])]);
    const { deps, calls } = fakeDeps();
    const start = await startRoutine('r1', { deps, confirm: async () => false });
    expect(start).toEqual({ status: 'failed', code: 'CONFIRM_UNAVAILABLE' });
    expect(calls).toEqual([]);
  });

  it('a routine deleted since the phrase was read is said missing', async () => {
    const { deps } = fakeDeps();
    expect(await startRoutine('gone', { deps })).toEqual({ status: 'missing' });
  });
});

describe('words', () => {
  it('codeOf reads the leading code, else a short message', () => {
    expect(codeOf('NOT_OPEN: no open window')).toBe('NOT_OPEN');
    expect(codeOf(undefined)).toBe('FAILED');
    expect(codeOf('something odd happened')).toBe('something odd happened');
  });

  it('every step has its label', () => {
    for (const s of ALL) expect(stepLabel(s, t)).toMatch(/^routines\.step\./);
    expect(stepLabel({ kind: 'close', target: 'all', label: '' }, t)).toBe('routines.step.closeAll');
  });
});

describe('the app action step of an adopted file (doc 154 §5.2)', () => {
  const action = { kind: 'action' as const, cartridgeId: '@mnemosyne-plugins/mnemo-atlas', action: 'focus', args: { structure: 'heart' }, label: 'atlas › focus' };
  const adopted = (steps: Routine['steps']) => routine([], { steps, source: { file: 'coeur.json', hash: 'aaaaaaaaaaaaaaaa' } });

  it('goes to main\'s runAction with its app, its action and its arguments, in order with the others', async () => {
    const { deps, calls } = fakeDeps();
    const report = await runRoutine(adopted([action, { kind: 'open', target: 'agenda', label: 'Agenda' }]), deps);
    expect(report.stoppedAt).toBeNull();
    expect(calls).toEqual(['action:@mnemosyne-plugins/mnemo-atlas/focus:{"structure":"heart"}', 'settle', 'board:openWindow:{"id":"agenda"}']);
  });

  it('stops the routine at its refusal, with the door\'s code and words', async () => {
    const { deps, calls } = fakeDeps({ runAction: vi.fn(async () => ({ success: false, error: 'SPEND_REFUSED' })) });
    const report = await runRoutine(adopted([action, { kind: 'open', target: 'agenda', label: 'Agenda' }]), deps);
    expect(report.stoppedAt).toBe(0);
    expect(report.outcomes[0]).toMatchObject({ ok: false, code: 'SPEND_REFUSED' });
    expect(calls).not.toContain('board:openWindow:{"id":"agenda"}');
  });

  it('🚨 main\'s TIMEOUT is not « stopped »: the app may still do it (ACTION_LATE)', async () => {
    const { deps } = fakeDeps({ runAction: vi.fn(async () => ({ success: false, error: 'TIMEOUT' })) });
    expect((await runRoutine(adopted([action]), deps)).outcomes[0]).toMatchObject({ ok: false, code: 'ACTION_LATE' });
  });

  it('the renderer waits main\'s whole budget and overrun before giving up', async () => {
    vi.useFakeTimers();
    try {
      const { deps } = fakeDeps({ runAction: vi.fn(() => new Promise<never>(() => {})) });
      const p = runRoutine(adopted([action]), deps);
      let done = false;
      void p.then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(ROUTINE_PLAYLIST_BUDGET_MS + 15_000);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(ACTION_TIMEOUT_MS);
      expect((await p).outcomes[0]).toMatchObject({ ok: false, code: 'ACTION_LATE' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('has its label, and its refusals their sentence', () => {
    expect(stepLabel(action, t)).toBe('routines.step.action(atlas › focus)');
    const report = { routineId: 'r1', name: 'Cœur', total: 1, outcomes: [{ index: 0, step: action, ok: false, code: 'NO_ACTION' }], stoppedAt: 0 };
    expect(reportSentence(report, t)).toContain('routines.refused.NO_ACTION (NO_ACTION)');
  });
});
