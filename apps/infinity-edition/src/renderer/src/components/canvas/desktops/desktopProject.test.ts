// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * desktopProject.test.ts — one dashboard, one project.
 *
 * What these pin is mostly what must NOT happen: a card landing on a desktop
 * that never claimed its project, a desktop quietly changing allegiance, and
 * two worktrees of one repo being treated as two projects.
 */
import { describe, it, expect } from 'vitest';
import {
  projectKeyOf, desktopForProject, learnProject, projectLabel,
  showsUnroutedCards, setUnroutedVisibility, namedDesktopAction, type RoutableDesktop,
} from './desktopProject';

const desk = (id: string, name: string, project?: string | null): RoutableDesktop =>
  ({ id, name, ...(project !== undefined ? { project } : {}) });

describe('projectKeyOf', () => {
  it('compares a Windows path and a POSIX one as the same project', () => {
    expect(projectKeyOf('C:\\Users\\ada\\Documents\\Projects\\_MNEMOSYNE OS'))
      .toBe(projectKeyOf('C:/Users/ada/Documents/Projects/_MNEMOSYNE OS'));
  });

  it('ignores case, because Windows hands the same folder back either way', () => {
    expect(projectKeyOf('C:/Dev/Bakery')).toBe(projectKeyOf('c:/dev/BAKERY'));
  });

  it('ignores a trailing separator', () => {
    expect(projectKeyOf('C:/Dev/Bakery/')).toBe(projectKeyOf('C:/Dev/Bakery'));
  });

  /**
   * 🚨 The decision this file exists for. The worktree does not
   * matter when two agents work on the same project: the project itself does. Two agents in two worktrees are two agents on ONE project.
   */
  it('resolves a worktree to the project that owns it', () => {
    const root = 'C:/Users/ada/Documents/Projects/_MNEMOSYNE OS';
    expect(projectKeyOf(`${root}/.claude/worktrees/agent-aa3f308c114087176`)).toBe(projectKeyOf(root));
    expect(projectKeyOf(`${root}\\.claude\\worktrees\\agent-other`)).toBe(projectKeyOf(root));
  });

  it('never turns a missing tree into a project', () => {
    // 🎭 A session with no cwd publishes no tree at all — doc 93 counted 91 of
    // 288 like that. A card with no project must route NOWHERE, not somewhere.
    expect(projectKeyOf(null)).toBeNull();
    expect(projectKeyOf(undefined)).toBeNull();
    expect(projectKeyOf('   ')).toBeNull();
    expect(projectKeyOf(42 as unknown as string)).toBeNull();
  });
});

describe('desktopForProject', () => {
  const desktops = [desk('d1', 'dev OS', 'c:/dev/os'), desk('d2', 'Bakery shop', 'c:/dev/bakery'), desk('d3', 'scratch')];

  it('routes on the BINDING, never on the name', () => {
    // The whole point: « dev OS » and `_MNEMOSYNE OS` have nothing in common as
    // strings, and guessing between them is how a card lands on the wrong one.
    expect(desktopForProject(desktops, 'c:/dev/os')?.id).toBe('d1');
    expect(desktopForProject(desktops, 'c:/dev/bakery')?.id).toBe('d2');
  });

  it('answers null for a project nobody has claimed', () => {
    // 🎭 Null is the answer that makes the card ASK, so it must not be confused
    // with an error or quietly replaced by a default desktop.
    expect(desktopForProject(desktops, 'c:/dev/unknown')).toBeNull();
    expect(desktopForProject(desktops, null)).toBeNull();
  });

  it('never routes to a desktop that was never bound', () => {
    expect(desktopForProject(desktops, undefined as unknown as string)).toBeNull();
    expect(desktops.find(d => d.id === 'd3')?.project).toBeUndefined();
  });
});

describe('learnProject', () => {
  it('binds a free desktop to the project of the first card put on it', () => {
    const before = [desk('d1', 'dev OS'), desk('d2', 'Bakery shop')];
    const after = learnProject(before, 'd1', 'c:/dev/os');
    expect(after.find(d => d.id === 'd1')?.project).toBe('c:/dev/os');
    expect(after.find(d => d.id === 'd2')?.project).toBeUndefined();
  });

  /**
   * 🚨 « un dashboard un projet ». A desktop that already answers for one
   * project does not start answering for another because a card from elsewhere
   * was dropped on it — that would make every earlier card's route wrong at
   * once, and nothing on screen would say why.
   */
  it('never re-binds a desktop that already has a project', () => {
    const before = [desk('d1', 'dev OS', 'c:/dev/os')];
    expect(learnProject(before, 'd1', 'c:/dev/bakery')).toBe(before);
  });

  it('refuses a project a DIFFERENT desktop already answers for', () => {
    // Two desktops on one project would make routing a coin toss.
    const before = [desk('d1', 'dev OS', 'c:/dev/os'), desk('d2', 'copy')];
    expect(learnProject(before, 'd2', 'c:/dev/os')).toBe(before);
  });

  it('does nothing without a project, and says so by giving the same list back', () => {
    const before = [desk('d1', 'dev OS')];
    expect(learnProject(before, 'd1', null)).toBe(before);
    expect(learnProject(before, 'nope', 'c:/dev/os')).toBe(before);
  });
});

/**
 * The box that keeps a board with no project from collecting every homeless
 * agent card. It is an opt-OUT: nothing is hidden anywhere until a human says
 * so about that board, and only an explicit `false` ever says it.
 */
describe('showsUnroutedCards', () => {
  const withFlag = (id: string, project: string | null, showsUnrouted?: boolean): RoutableDesktop =>
    ({ id, name: id, project, ...(showsUnrouted === undefined ? {} : { showsUnrouted }) });

  it('shows them wherever nobody has said otherwise', () => {
    expect(showsUnroutedCards([withFlag('free', null)], 'free')).toBe(true);
  });

  /**
   * ⛔ `project` is NOT consulted, and a test has to die if someone derives from
   * it again. Tony turned that default down on a measurement: 91 sessions of 288
   * carry no working tree (doc 93), so hiding on a BOUND desktop took a third of
   * the cards off the board he works on, and an arriving card was pinned,
   * answered `ok: true`, and drawn nowhere.
   */
  it('gives a bound desktop the same answer as an unbound one', () => {
    expect(showsUnroutedCards([withFlag('os', 'c:/dev/os')], 'os')).toBe(true);
    expect(showsUnroutedCards([withFlag('os', 'c:/dev/os')], 'os'))
      .toBe(showsUnroutedCards([withFlag('os', null)], 'os'));
  });

  /**
   * 🚨 The only thing that hides anything, and it has to work on a bound desktop
   * as well — otherwise the one board « compta » could become is the one board
   * where the answer is ignored.
   */
  it('hides them where the human said no, bound or not', () => {
    expect(showsUnroutedCards([withFlag('compta', null, false)], 'compta')).toBe(false);
    expect(showsUnroutedCards([withFlag('os', 'c:/dev/os', false)], 'os')).toBe(false);
  });

  it('honours an explicit yes, which is what a stored answer looks like', () => {
    // It agrees with the default today; storing it is still the human's answer,
    // and it must not be read as "undecided" (see setUnroutedVisibility).
    expect(showsUnroutedCards([withFlag('compta', null, true)], 'compta')).toBe(true);
  });

  /**
   * 🎭 The failure this must not reintroduce. Hiding on an unknown desktop is
   * how a card vanishes with nothing on screen to explain it — the reason the
   * old rule drew homeless cards on every board.
   */
  it('shows them when the desktop cannot be found, and when there is no desktop', () => {
    const list = [withFlag('os', 'c:/dev/os')];
    expect(showsUnroutedCards(list, 'ghost')).toBe(true);
    expect(showsUnroutedCards(list, null)).toBe(true);
    expect(showsUnroutedCards(list, undefined)).toBe(true);
    expect(showsUnroutedCards([], 'os')).toBe(true);
  });
});

describe('setUnroutedVisibility', () => {
  it('records the answer on the desktop named, and on no other', () => {
    const before = [desk('d1', 'dev OS', 'c:/dev/os'), desk('d2', 'compta')];
    const after = setUnroutedVisibility(before, 'd2', false);
    expect(after).not.toBe(before);
    expect(after[1]!.showsUnrouted).toBe(false);
    expect(after[0]!.showsUnrouted).toBeUndefined();
  });

  /**
   * 🚨 Written even when it matches what was being derived. « compta » already
   * showed them, so a store that skipped this write would lose the decision the
   * moment that desktop was bound to something — and the human, having seen the
   * switch move, would have no reason to say it twice.
   */
  it('writes an answer that agrees with the derived one', () => {
    const before = [desk('d1', 'compta')];
    const after = setUnroutedVisibility(before, 'd1', true);
    expect(after).not.toBe(before);
    expect(after[0]!.showsUnrouted).toBe(true);
  });

  it('keeps the binding it found', () => {
    const before = [desk('d1', 'dev OS', 'c:/dev/os')];
    expect(setUnroutedVisibility(before, 'd1', true)[0]!.project).toBe('c:/dev/os');
  });

  it('gives the same list back when that is already the stored answer', () => {
    const before = [{ id: 'd1', name: 'compta', showsUnrouted: false }];
    expect(setUnroutedVisibility(before, 'd1', false)).toBe(before);
  });

  it('gives the same list back for a desktop that does not exist', () => {
    const before = [desk('d1', 'compta')];
    expect(setUnroutedVisibility(before, 'nope', false)).toBe(before);
  });
});

describe('projectLabel', () => {
  it('shows the tail, because a badge read from the left identifies nothing', () => {
    expect(projectLabel('c:/users/ada/documents/projects/_mnemosyne os')).toBe('_mnemosyne os');
    expect(projectLabel('c:/dev/bakery')).toBe('bakery');
  });

  it('has no label for no project', () => {
    expect(projectLabel(null)).toBeNull();
    expect(projectLabel('')).toBeNull();
  });
});

describe('namedDesktopAction — what « Open the Dev desktop » will do (doc 131)', () => {
  const d = (id: string, name: string) => ({ id, name }) as unknown as RoutableDesktop;
  it('open / create / full, and two boards of the name are AMBIGUOUS, never « create »', () => {
    expect(namedDesktopAction([d('a', 'Perso'), d('b', 'Dev')], 'Dev', true)).toBe('open');
    expect(namedDesktopAction([d('a', 'Perso')], 'Dev', true)).toBe('create');
    expect(namedDesktopAction([d('a', 'Perso')], 'Dev', false)).toBe('full');
    expect(namedDesktopAction([d('a', 'dev'), d('b', 'Dev')], 'Dev', true)).toBe('ambiguous');
    expect(namedDesktopAction([d('a', 'dev'), d('b', 'Dev')], 'Dev', false)).toBe('ambiguous');
  });
});
