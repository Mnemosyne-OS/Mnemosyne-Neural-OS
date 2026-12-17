// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The routines store (doc 154 lot 5): re-normalised at every read, a routine
 * with ONE unreadable step left out whole, only explicit `enabled: true` runs,
 * one matcher for commands and routines, the examples offered once, disabled.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  markProgramsConfirmed, normalizeRoutine, phraseOwner, programsNeedingConfirm, readRoutines,
  routinesAsCommands, seedExampleRoutines, taughtCommands, writeRoutines, ROUTINES_KEY, type Routine,
} from './routines';
import { matchCustomCommand, type CustomCommand } from './customCommands';
import { renderHook } from '@testing-library/react';
import { useTaughtCommands } from './routines';
import { builtinEntries } from './intentCatalogue';
import { openableWindows } from '../components/canvas/boardAgent';

const t = (k: string) => k;

function routine(over: Partial<Routine> = {}): Routine {
  return { id: 'r1', name: 'Mode travail', phrase: 'mode travail', enabled: true, steps: [{ kind: 'open', target: 'agenda', label: 'Agenda' }], confirmedPrograms: [], ...over };
}

beforeEach(() => { localStorage.clear(); });

describe('normalizeRoutine', () => {
  it('keeps a well-formed routine', () => {
    expect(normalizeRoutine(routine())).toEqual(routine());
  });

  it('🚨 drops the WHOLE routine when one step is unreadable (never run with a hole)', () => {
    expect(normalizeRoutine({ ...routine(), steps: [{ kind: 'open', target: 'agenda' }, { kind: 'exec', cmd: 'rm -rf /' }] })).toBeNull();
    expect(normalizeRoutine({ ...routine(), steps: [{ kind: 'board', pluginId: 'x', boardId: '../evil' }] })).toBeNull();
    expect(normalizeRoutine({ ...routine(), steps: [{ kind: 'program' }] })).toBeNull();
  });

  it('only an explicit true enables a routine', () => {
    expect(normalizeRoutine({ ...routine(), enabled: 'true' })?.enabled).toBe(false);
    expect(normalizeRoutine({ ...routine(), enabled: 1 })?.enabled).toBe(false);
  });

  it('refuses a routine without an id or a name, or with too many steps', () => {
    expect(normalizeRoutine({ ...routine(), id: '' })).toBeNull();
    expect(normalizeRoutine({ ...routine(), name: ' ' })).toBeNull();
    expect(normalizeRoutine({ ...routine(), steps: Array.from({ length: 13 }, () => ({ kind: 'open', target: 'agenda' })) })).toBeNull();
  });
});

describe('readRoutines', () => {
  it('a garbled store reads empty, and a bad routine leaves the good ones', () => {
    localStorage.setItem(ROUTINES_KEY, '{not json');
    expect(readRoutines()).toEqual([]);
    localStorage.setItem(ROUTINES_KEY, JSON.stringify([routine(), { id: 'bad', name: 'x', steps: [{ kind: 'nope' }] }]));
    expect(readRoutines().map((r) => r.id)).toEqual(['r1']);
  });
});

describe('routines as taught commands', () => {
  it('🚨 a disabled routine, or one without a phrase, is never matched', () => {
    const cmds = routinesAsCommands([routine({ id: 'a', enabled: false }), routine({ id: 'b', phrase: '' }), routine({ id: 'c', phrase: 'mode soir' })]);
    expect(cmds.map((c) => c.target)).toEqual(['c']);
    expect(cmds[0]).toMatchObject({ op: 'routine', label: 'Mode travail' });
  });

  it('is matched EXACTLY by the commands\' matcher, never as a substring', () => {
    const list = taughtCommands([], [routine()]);
    expect(matchCustomCommand('Mode travail !', list)?.target).toBe('r1');
    expect(matchCustomCommand('lance le mode travail maintenant', list)).toBeNull();
  });

  it('a stored command comes FIRST: a phrase in both runs the command', () => {
    const cmd: CustomCommand = { phrase: 'mode travail', op: 'open', target: 'notes', label: 'Notes' };
    expect(matchCustomCommand('mode travail', taughtCommands([cmd], [routine()]))?.op).toBe('open');
  });

  it('phraseOwner names the command or the other routine, never the routine itself', () => {
    const cmd: CustomCommand = { phrase: 'ouvre discord', op: 'launch', target: 'd', label: 'Discord' };
    expect(phraseOwner('Ouvre Discord', [cmd], [])).toEqual({ kind: 'command', label: 'Discord' });
    expect(phraseOwner('mode travail', [], [routine()], 'r1')).toBeNull();
    expect(phraseOwner('mode travail', [], [routine()], 'other')).toEqual({ kind: 'routine', name: 'Mode travail' });
  });
});

describe('the first-run confirmation of a program', () => {
  it('asks for every program not confirmed, and again when one is added', () => {
    const r = routine({ steps: [{ kind: 'program', appId: 'discord', label: 'Discord' }, { kind: 'program', appId: 'discord', label: 'Discord' }] });
    expect(programsNeedingConfirm(r)).toEqual([{ appId: 'discord', label: 'Discord' }]);
    writeRoutines([r]);
    expect(markProgramsConfirmed('r1', ['discord'])).toBe(true);
    const confirmed = readRoutines()[0]!;
    expect(programsNeedingConfirm(confirmed)).toEqual([]);
    const grown = { ...confirmed, steps: [...confirmed.steps, { kind: 'program' as const, appId: 'spotify', label: 'Spotify' }] };
    expect(programsNeedingConfirm(grown)).toEqual([{ appId: 'spotify', label: 'Spotify' }]);
    // 🚨 Confirming adds exactly what was shown, never every program the routine holds now.
    writeRoutines([grown]);
    markProgramsConfirmed('r1', []);
    expect(readRoutines()[0]!.confirmedPrograms).toEqual(['discord']);
  });
});

describe('the examples', () => {
  it('🚨 are offered once, DISABLED, and deleting them never brings them back', () => {
    expect(seedExampleRoutines(t)).toBe(true);
    const seeded = readRoutines();
    expect(seeded.map((r) => r.id)).toEqual(['example-work', 'example-evening']);
    expect(seeded.every((r) => !r.enabled)).toBe(true);
    // Nothing runs: no enabled routine is a command.
    expect(routinesAsCommands(seeded)).toEqual([]);
    writeRoutines([]);
    expect(seedExampleRoutines(t)).toBe(false);
    expect(readRoutines()).toEqual([]);
  });

  it('use built-in windows only (no program, no desktop that may not exist)', () => {
    seedExampleRoutines(t);
    for (const r of readRoutines()) for (const s of r.steps) expect(['open', 'close']).toContain(s.kind);
  });
});

describe('useTaughtCommands', () => {
  it('is the SAME list between renders (the orb and the chat list it in callback deps)', () => {
    writeRoutines([routine()]);
    const { result, rerender } = renderHook(() => useTaughtCommands());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(first.map((c) => c.op)).toEqual(['routine']);
  });
});

describe('the windows the editor offers', () => {
  it('every built-in of the catalogue is one the board can open (an offered step that always refuses is a lie)', () => {
    const openable = new Set(openableWindows().map((w) => w.id));
    for (const e of builtinEntries('fr')) expect(openable.has(e.id), e.id).toBe(true);
  });
});
