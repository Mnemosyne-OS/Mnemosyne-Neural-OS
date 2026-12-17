// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * studioBoardStore.test.ts — geometry, lineage, and what survives a reload.
 *
 * The board is where iteration becomes visible, so the failures worth guarding
 * are the ones that make it unreadable: a child landing on top of its sibling,
 * a duplicate that loses the picture it was meant to compare against, and a
 * plane restored from disk still spinning for a call nobody is making.
 */
import { describe, it, expect } from 'vitest';
import {
  makeBoard, placeChild, placeFirst, placeLayers, duplicateBoard, parseBoards, serializeBoards,
  newBoardId, DEFAULT_BOARD_W, BOARD_GAP, MAX_BOARDS, normaliseAngle, snapAngle,
  moveToIndex, bringToFront, sendToBack, bringForward, sendBackward,
  type Artboard,
} from './studioBoardStore';

const board = (over: Partial<Artboard> = {}): Artboard =>
  makeBoard({ prompt: 'p', route: 'gemini', at: 1, status: 'ready', ...over });

describe('placement', () => {
  it('puts a child to the right of its parent', () => {
    const parent = board({ x: 100, y: 50 });
    expect(placeChild(parent, [parent])).toEqual({ x: 100 + DEFAULT_BOARD_W + BOARD_GAP, y: 50 });
  });

  it('stacks siblings downward instead of on top of each other', () => {
    const parent = board({ id: 'p', x: 0, y: 0 });
    const first = board({ id: 'c1', ...placeChild(parent, [parent]) });
    const second = placeChild(parent, [parent, first]);
    expect(second.x).toBe(first.x);
    expect(second.y).toBeGreaterThan(first.y);
  });

  it('reuses a lane a plane was dragged out of', () => {
    // Placement reads the occupied space, not a sibling count: a plane the user
    // moved away must not leave a hole its next sibling refuses to fill.
    const parent = board({ id: 'p', x: 0, y: 0 });
    const moved = board({ id: 'c1', x: 2000, y: 2000, parentId: 'p' });
    expect(placeChild(parent, [parent, moved])).toEqual({ x: DEFAULT_BOARD_W + BOARD_GAP, y: 0 });
  });

  it('puts the first plane under the eye, not at the origin', () => {
    expect(placeFirst({ x: 500, y: 300 })).toEqual({ x: 500 - DEFAULT_BOARD_W / 2, y: 300 - DEFAULT_BOARD_W / 2 });
  });
});

describe('placing the layers of a split design', () => {
  const overlap = (a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number) =>
    a.x < b.x + w && a.x + w > b.x && a.y < b.y + h && a.y + h > b.y;

  it('keeps them together in a half-size grid beside the source, top-aligned', () => {
    const src = board({ id: 'src', x: 0, y: 0, w: 400 });
    const { w, spots } = placeLayers(src, 4, [src], 600);
    expect(w).toBe(200);
    // Two columns, two rows, read left to right then down.
    expect(spots[0]!.y).toBe(0);
    expect(spots[1]!.y).toBe(0);
    expect(spots[2]!.x).toBe(spots[0]!.x);
    expect(spots[2]!.y).toBeGreaterThanOrEqual(300);
    for (const s of spots) expect(s.x).toBeGreaterThanOrEqual(src.x + src.w);
    // The whole block spans less than twice the source's width: together.
    expect(Math.max(...spots.map(s => s.x)) + w - spots[0]!.x).toBeLessThan(2 * src.w);
  });

  it('leaves a gap between neighbours, or two layers read as one picture', () => {
    const src = board({ id: 'src', x: 0, y: 0, w: 400 });
    const { w, spots } = placeLayers(src, 4, [src], 400);
    expect(spots[1]!.x - spots[0]!.x).toBeGreaterThan(w);
    expect(spots[2]!.y - spots[0]!.y).toBeGreaterThan(w);
  });

  it('never stacks two layers on one another', () => {
    const src = board({ id: 'src', x: 0, y: 0, w: 400 });
    const { w, spots } = placeLayers(src, 5, [src], 400);
    for (let i = 0; i < spots.length; i += 1) {
      for (let j = i + 1; j < spots.length; j += 1) expect(overlap(spots[i]!, spots[j]!, w, w)).toBe(false);
    }
  });

  it('moves the whole grid past a plane already sitting beside the source', () => {
    const src = board({ id: 'src', x: 0, y: 0, w: 400 });
    const old = board({ id: 'old', x: 450, y: 0, w: 320 });
    const { w, spots } = placeLayers(src, 2, [src, old], 400);
    for (const s of spots) expect(overlap(s, old, w, w) || overlap(old, s, old.w, old.w)).toBe(false);
  });

  it('puts a single layer alone, right beside the source', () => {
    const src = board({ id: 'src', x: 10, y: 20, w: 400 });
    const { spots } = placeLayers(src, 1, [src], 400);
    expect(spots).toEqual([{ x: 10 + 400 + 40, y: 20 }]);
  });
});

describe('duplicating', () => {
  it('keeps the picture and the settings, and points at its source', () => {
    const source = board({ id: 's', path: 'C:/gen/a.png', aspect: '16:9', model: 'm', savedTo: 'C:/vault/a.png' });
    const copy = duplicateBoard(source, [source], 99);
    expect(copy.path).toBe('C:/gen/a.png');
    expect(copy.aspect).toBe('16:9');
    expect(copy.parentId).toBe('s');
    expect(copy.id).not.toBe(source.id);
    // A duplicate is not a second promotion: it has been saved nowhere of its own.
    expect(copy.savedTo).toBeNull();
  });

  it('does not land on top of the original', () => {
    const source = board({ id: 's', x: 10, y: 10 });
    const copy = duplicateBoard(source, [source], 99);
    expect(copy.x === source.x && copy.y === source.y).toBe(false);
  });
});

describe('what survives a reload', () => {
  it('never restores a plane as still drawing', () => {
    // Nothing is generating for it any more, and a spinner that can never stop
    // is worse than an error line.
    const stored = serializeBoards([board({ id: 'x', status: 'pending', path: null })]);
    const [back] = parseBoards(stored);
    expect(back?.status).toBe('error');
    expect(back?.error).toBe('INTERRUPTED');
  });

  it('drops a malformed entry without losing the board', () => {
    const raw = JSON.stringify([
      { id: 'good', prompt: 'kept', x: 0, y: 0 },
      { prompt: 'no id', x: 0, y: 0 },
      { id: 'nan', prompt: 'no position' },
      'not even an object',
    ]);
    expect(parseBoards(raw).map(b => b.id)).toEqual(['good']);
  });

  it('answers an unreadable store with an empty board rather than a crash', () => {
    expect(parseBoards('{{{')).toEqual([]);
    expect(parseBoards(null)).toEqual([]);
    expect(parseBoards('"a string"')).toEqual([]);
  });

  it('caps what it keeps, so a board nobody prunes cannot fill the store', () => {
    const many = Array.from({ length: MAX_BOARDS + 20 }, (_, i) => board({ id: `b${i}` }));
    expect(parseBoards(serializeBoards(many))).toHaveLength(MAX_BOARDS);
  });

  it('keeps a reported bill across a reload, and nothing that is not one', () => {
    // A cost is user data that survived app versions: a string or a negative
    // must not reach the plane, and "none reported" stays null, never 0.
    const raw = JSON.stringify([
      { id: 'paid', prompt: 'p', x: 0, y: 0, costUsd: 0.04 },
      { id: 'text', prompt: 'p', x: 0, y: 0, costUsd: '0.04' },
      { id: 'neg', prompt: 'p', x: 0, y: 0, costUsd: -1 },
      { id: 'none', prompt: 'p', x: 0, y: 0 },
    ]);
    expect(parseBoards(raw).map(b => [b.id, b.costUsd])).toEqual([
      ['paid', 0.04], ['text', null], ['neg', null], ['none', null],
    ]);
  });

  it('stores paths, never pixels', () => {
    const stored = serializeBoards([board({ path: 'C:/gen/a.png' })]);
    expect(stored).toContain('C:/gen/a.png');
    expect(stored).not.toContain('data:image');
  });
});

describe('ids', () => {
  it('are unique within the same millisecond', () => {
    const a = newBoardId(1000);
    const b = newBoardId(1000);
    expect(a).not.toBe(b);
  });
});

describe('angles', () => {
  it('keeps every angle in (-180, 180]', () => {
    expect(normaliseAngle(270)).toBe(-90);
    expect(normaliseAngle(-270)).toBe(90);
    expect(normaliseAngle(360)).toBe(0);
    expect(normaliseAngle(1080)).toBe(0);
    expect(normaliseAngle(180)).toBe(180);
  });

  it('never answers -0, which renders as "-0" in a label', () => {
    expect(Object.is(normaliseAngle(-360), 0)).toBe(true);
  });

  it('refuses a number that is not one', () => {
    expect(normaliseAngle(Number.NaN)).toBe(0);
    expect(normaliseAngle(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('snaps to a right angle when the hand lands close to one', () => {
    // Straightening a plane by hand is the one thing a free rotation makes
    // impossible; the snap is what gives it back.
    expect(snapAngle(2)).toBe(0);
    expect(snapAngle(-3.5)).toBe(0);
    expect(snapAngle(88)).toBe(90);
    expect(snapAngle(178)).toBe(180);
    // …and leaves a deliberate tilt alone.
    expect(snapAngle(12)).toBe(12);
  });

  it('clamps a stored angle on the way in', () => {
    // A board is user data that survived app versions.
    expect(makeBoard({ prompt: 'p', route: 'gemini', at: 1, rot: 1080 }).rot).toBe(0);
    expect(makeBoard({ prompt: 'p', route: 'gemini', at: 1, rot: 270 }).rot).toBe(-90);
    expect(makeBoard({ prompt: 'p', route: 'gemini', at: 1 }).rot).toBe(0);
  });
});

describe('stacking', () => {
  const board = (id: string) => makeBoard({ id, prompt: id, route: 'gemini', at: 1 });
  const ids = (list: Artboard[]) => list.map(b => b.id).join('');
  const three = () => [board('a'), board('b'), board('c')];

  it('puts a plane in front of everything, and behind everything', () => {
    // Later in the array means drawn later, which means on top.
    expect(ids(bringToFront(three(), 'a'))).toBe('bca');
    expect(ids(sendToBack(three(), 'c'))).toBe('cab');
  });

  it('moves one step at a time', () => {
    expect(ids(bringForward(three(), 'a'))).toBe('bac');
    expect(ids(sendBackward(three(), 'c'))).toBe('acb');
  });

  it('leaves the order alone at the ends rather than wrapping around', () => {
    // A plane already in front that jumped to the back on one more press would
    // be a control nobody could use twice.
    expect(ids(bringForward(three(), 'c'))).toBe('abc');
    expect(ids(sendBackward(three(), 'a'))).toBe('abc');
    expect(ids(bringToFront(three(), 'c'))).toBe('abc');
  });

  it('keeps every other plane in its order', () => {
    const many = [board('a'), board('b'), board('c'), board('d'), board('e')];
    expect(ids(bringToFront(many, 'b'))).toBe('acdeb');
    expect(ids(sendToBack(many, 'd'))).toBe('dabce');
  });

  it('ignores a plane that is not there instead of scrambling the board', () => {
    expect(ids(bringToFront(three(), 'ghost'))).toBe('abc');
    expect(ids(moveToIndex(three(), 'ghost', 0))).toBe('abc');
  });
});
