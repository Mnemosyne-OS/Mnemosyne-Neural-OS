// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import {
  createArcade, resetRound, fire, stepArcade, pointsFor, secondsPlayed, accuracy, SHIPS, COMBO_MS,
  MAX_COMBO, HIT_RADIUS, RESTART_GUARD_MS, MISSILE_LIFE, insertCoin, type ArcadeState,
} from './arcadeGame';
import { createPilot, toView, fromView, flatProjector } from './starPilot';
import { tallyDoneAt } from './arcadeScores';

import { createCombat } from './arcadeCombat';
import { DIFFICULTIES } from './arcadeDifficulty';
/** The rules these tests were written for: the easy level (the game before levels), coin in. */
function oldRules(a: ArcadeState): void {
  a.level = 'easy';
  a.combat = createCombat(a.combat.seed, 'easy');
  a.phase = 'ready';
}


const CAM = flatProjector({ x: 0, y: 0, scale: 1 });
const INFO = () => ({ degree: 0, color: '#fff' });

function playing(): ArcadeState {
  const s = createArcade();
  oldRules(s);
  s.on = true;
  return s;
}

describe('arcadeGame — shooting', () => {
  it('the first shot starts a round with no clock: its time counts UP', () => {
    const s = playing();
    expect(s.phase).toBe('ready');
    expect(secondsPlayed(s, 1000)).toBe(0);
    expect(fire(s, createPilot(), 1, 1000)).toBe(1);
    expect(s.phase).toBe('playing');
    expect(s.startedAt).toBe(1000);
    expect(secondsPlayed(s, 84_500)).toBe(83);
    // Hours later, still playing: nothing ran out.
    stepArcade(s, 1, 1000 + 3_600_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    expect(s.phase).toBe('playing');
  });

  it('counts the shots and the hits: accuracy, and none before the first shot', () => {
    const s = playing();
    expect(accuracy(s)).toBeNull();
    fire(s, createPilot(), 1, 0);
    s.missiles = [{ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 5, pierce: 0, damage: 1 }];
    fire(s, createPilot(), 1, 1000);
    s.missiles = [{ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 5, pierce: 0, damage: 1 }];
    stepArcade(s, 1, 1001, CAM, new Map([[1, { sx: 0, sy: 0 }], [2, { sx: 999, sy: 999 }]]), INFO);
    expect(s.combat.shots).toBe(2);
    expect(s.combat.hits).toBe(1);
    expect(accuracy(s)).toBe(50);
  });

  it('reloads at the ship\'s rate', () => {
    const s = playing();
    const ship = createPilot();
    fire(s, ship, 1, 0);
    expect(fire(s, ship, 1, SHIPS.dart.fireMs - 1)).toBe(0);
    expect(fire(s, ship, 1, SHIPS.dart.fireMs)).toBe(1);
  });

  it('the saucer fires a fan of three', () => {
    const s = playing();
    s.ship = 'saucer';
    expect(fire(s, createPilot(), 1, 0)).toBe(3);
    const angles = s.missiles.map((m) => Math.atan2(m.vy, m.vx));
    expect(new Set(angles.map((a) => a.toFixed(3))).size).toBe(3);
  });

  it('missiles leave along the nose, climbing when it points up', () => {
    const s = playing();
    const ship = createPilot();
    ship.heading = 0;
    ship.pitch = 0.5;
    fire(s, ship, 1, 0);
    const m = s.missiles[0]!;
    expect(Math.atan2(m.vz, Math.hypot(m.vx, m.vy))).toBeCloseTo(0.5, 9);
  });

  it('missiles keep the same screen speed at every zoom', () => {
    const at = (scale: number) => {
      const s = playing();
      fire(s, createPilot(), scale, 0);
      return Math.hypot(s.missiles[0]!.vx, s.missiles[0]!.vy) * scale;
    };
    expect(at(3)).toBeCloseTo(at(0.5), 9);
  });

  it('a missile out of the camera sight flies on, and hits nothing until it is back', () => {
    const s = playing();
    fire(s, createPilot(), 1, 0);
    const blind = () => null;
    expect(stepArcade(s, 1, 1, blind, new Map([[1, { sx: 0, sy: 0 }]]), INFO)).toEqual([]);
    expect(s.missiles).toHaveLength(1);
  });

  it('a missile fades after its life', () => {
    const s = playing();
    fire(s, createPilot(), 1, 0);
    for (let i = 0; i < MISSILE_LIFE + 1; i++) stepArcade(s, 1, 10, CAM, new Map([[1, { sx: 5000, sy: 5000 }]]), INFO);
    expect(s.missiles).toHaveLength(0);
  });
});

describe('arcadeGame — hits and score', () => {
  it('a missile that reaches a star destroys it once, scores it and explodes', () => {
    const s = playing();
    const ship = createPilot();
    ship.heading = 0;
    fire(s, ship, 1, 0);
    const stars = new Map([[7, { sx: 30, sy: 0 }]]);
    let hits: number[] = [];
    for (let i = 0; i < 5 && hits.length === 0; i++) hits = stepArcade(s, 1, 16 * i, CAM, stars, () => ({ degree: 4, color: '#f00' }));
    expect(hits).toEqual([7]);
    expect(s.destroyed.has(7)).toBe(true);
    expect(s.score).toBe(pointsFor(4));
    expect(s.missiles).toHaveLength(0);
    expect(s.particles.length).toBeGreaterThan(0);
    expect(s.particles.every((p) => p.color === '#f00')).toBe(true);
  });

  it('never hits a star outside the radius, nor one already destroyed', () => {
    const s = playing();
    fire(s, createPilot(), 1, 0);
    s.missiles[0]!.vx = 0;
    s.missiles[0]!.vy = 0;
    const far = new Map([[1, { sx: HIT_RADIUS + 1, sy: 0 }]]);
    expect(stepArcade(s, 1, 1, CAM, far, INFO)).toEqual([]);
    s.destroyed.add(2);
    expect(stepArcade(s, 1, 2, CAM, new Map([[2, { sx: 0, sy: 0 }], [1, { sx: 999, sy: 0 }]]), INFO)).toEqual([]);
  });

  it('a hub is worth more, and the value is capped', () => {
    expect(pointsFor(0)).toBe(10);
    expect(pointsFor(10)).toBeGreaterThan(pointsFor(1));
    expect(pointsFor(1000)).toBe(pointsFor(50));
  });

  it('hits close together grow the combo, up to its cap; a pause resets it', () => {
    const s = playing();
    s.phase = 'playing';
    let now = 0;
    const hitAt = (t: number, id: number) => {
      s.missiles.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 5, pierce: 0, damage: 1 });
      stepArcade(s, 1, t, CAM, new Map([[id, { sx: 0, sy: 0 }], [-1, { sx: 999, sy: 999 }]]), INFO);
    };
    for (let i = 1; i <= MAX_COMBO + 2; i++) hitAt((now += 100), i);
    expect(s.combo).toBe(MAX_COMBO);
    hitAt((now += COMBO_MS + 1), 100);
    expect(s.combo).toBe(1);
  });
});

describe('arcadeGame — the round', () => {
  it('ends when the last life goes, keeps the record per ship, and says when it is beaten', () => {
    const s = playing();
    s.best = { dart: 50, saucer: 999, hornet: 0 };
    fire(s, createPilot(), 1, 0);
    s.score = 120;
    s.combat.lives = 0;
    stepArcade(s, 1, 60_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    expect(s.phase).toBe('over');
    expect(s.newBest).toBe(true);
    expect(s.best).toEqual({ dart: 120, saucer: 999, hornet: 0 });
  });

  it('a lower score does not touch the record', () => {
    const s = playing();
    s.best = { dart: 500, saucer: 0, hornet: 0 };
    fire(s, createPilot(), 1, 0);
    s.score = 100;
    s.combat.lives = 0;
    stepArcade(s, 1, 60_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    expect(s.newBest).toBe(false);
    expect(s.best.dart).toBe(500);
  });

  it('ends early when every star is down', () => {
    const s = playing();
    fire(s, createPilot(), 1, 0);
    stepArcade(s, 1, 10, CAM, new Map(), INFO);
    expect(s.phase).toBe('over');
  });

  it('the end-of-round bonuses make the final score, and the record', () => {
    const s = playing();
    s.best = { dart: 1, saucer: 999, hornet: 0 };
    fire(s, createPilot(), 1, 0);
    s.combat.hits = 1;
    s.combat.bestChain = 6;
    s.score = 120;
    s.combat.lives = 0;
    stepArcade(s, 1, 60_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    const bonus = s.end!.tally.reduce((sum, t) => sum + t.points, 0);
    expect(bonus).toBeGreaterThan(0);
    expect(s.score).toBe(120 + bonus);
    expect(s.best.dart).toBe(120 + bonus);
  });

  it('while the initials are asked, no new round starts', () => {
    const s = playing();
    fire(s, createPilot(), 1, 0);
    s.score = 500;
    s.combat.lives = 0;
    stepArcade(s, 1, 60_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    expect(s.end!.entry).not.toBeNull();
    const done = tallyDoneAt(60_000, s.end!.tally.length);
    expect(fire(s, createPilot(), 1, done + 10_000)).toBe(0);
    s.end!.entry = null;
    // The press after the result goes back to the insert-coin screen; it fires nothing.
    expect(fire(s, createPilot(), 1, done + 10_000)).toBe(0);
    expect(s.phase).toBe('lobby');
  });

  it('a held key cannot skip the result: a new round only once the end-of-round tally is shown', () => {
    const s = playing();
    fire(s, createPilot(), 1, 0);
    s.destroyed.add(3);
    s.combat.lives = 0;
    stepArcade(s, 1, 60_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    // Nothing scored: no name to ask, only the tally to wait for.
    expect(s.end!.entry).toBeNull();
    const done = tallyDoneAt(60_000, s.end!.tally.length);
    expect(done).toBeGreaterThan(60_000 + RESTART_GUARD_MS);
    expect(fire(s, createPilot(), 1, done - 1)).toBe(0);
    expect(s.phase).toBe('over');
    expect(fire(s, createPilot(), 1, done)).toBe(0);
    expect(s.phase).toBe('lobby');
    // Back on the insert-coin screen, every star is drawn again.
    expect(s.destroyed.size).toBe(0);
    expect(s.score).toBe(0);
    // No coin, no shot; the coin in, the next shot starts the round.
    expect(fire(s, createPilot(), 1, done + 500)).toBe(0);
    expect(insertCoin(s)).toBe(true);
    expect(fire(s, createPilot(), 1, done + 500)).toBe(1);
    expect(s.phase).toBe('playing');
  });

  it('a reset clears the shots and the score, keeps the choices and the records', () => {
    const s = playing();
    Object.assign(s, { ship: 'hornet', camera: 'chase', score: 40, kills: 3 });
    s.best = { dart: 1, saucer: 2, hornet: 3 };
    s.destroyed.add(1);
    resetRound(s);
    expect([s.ship, s.camera, s.score, s.kills, s.destroyed.size, s.phase]).toEqual(['hornet', 'chase', 0, 0, 0, 'lobby']);
    expect(s.best).toEqual({ dart: 1, saucer: 2, hornet: 3 });
  });
});

describe('arcadeGame — the coin and the levels', () => {
  it('a coin goes in only on the insert-coin screen, and the round is played at the level chosen there', () => {
    const s = createArcade();
    expect(s.phase).toBe('lobby');
    expect(s.level).toBe('normal');
    s.level = 'insane';
    expect(insertCoin(s)).toBe(true);
    expect(s.phase).toBe('ready');
    expect(s.combat.level).toBe('insane');
    expect(s.combat.lives).toBe(DIFFICULTIES.insane.lives);
    expect(insertCoin(s)).toBe(false);
  });

  it('a harder level pays its factor on the final score, said as a tally line; easy adds no line', () => {
    const s = createArcade();
    s.level = 'hard';
    insertCoin(s);
    fire(s, createPilot(), 1, 0);
    s.score = 1000;
    s.combat.lives = 0;
    stepArcade(s, 1, 60_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    const line = s.end!.tally.find((t) => t.key === 'level');
    expect(line).toBeDefined();
    const before = s.score - line!.points;
    expect(line!.points).toBe(Math.round(before * (DIFFICULTIES.hard.scoreFactor - 1)));
    const e = createArcade();
    e.level = 'easy';
    insertCoin(e);
    fire(e, createPilot(), 1, 0);
    e.score = 1000;
    e.combat.lives = 0;
    stepArcade(e, 1, 60_000, CAM, new Map([[1, { sx: 999, sy: 999 }]]), INFO);
    expect(e.end!.tally.some((t) => t.key === 'level')).toBe(false);
  });
});

describe('the isometric view', () => {
  it('toView and fromView are each other\'s inverse', () => {
    for (const [x, y] of [[0, 0], [10, -3], [-7.5, 42]] as const) {
      const v = toView(x, y, true);
      const w = fromView(v.x, v.y, true);
      expect(w.x).toBeCloseTo(x, 9);
      expect(w.y).toBeCloseTo(y, 9);
    }
  });

  it('is the 2:1 game projection: a world axis goes diagonal, the depth is halved', () => {
    const ex = toView(1, 0, true);
    expect(ex.y / ex.x).toBeCloseTo(0.5, 9);
    const ey = toView(0, 1, true);
    expect(ey.y / -ey.x).toBeCloseTo(0.5, 9);
  });

  it('changes nothing when it is off', () => {
    expect(toView(3, 4, false)).toEqual({ x: 3, y: 4 });
    expect(fromView(3, 4, false)).toEqual({ x: 3, y: 4 });
  });
});

describe('arcadeGame — what "nothing left to shoot" means', () => {
  it('the stars left in the whole drawing, not the ones on screen', () => {
    const s = createArcade();
    oldRules(s);
    s.on = true;
    fire(s, createPilot(), 1, 0);
    stepArcade(s, 1, 10, CAM, new Map(), INFO, undefined, 5);
    expect(s.phase).toBe('playing');
    stepArcade(s, 1, 20, CAM, new Map(), INFO, undefined, 0);
    expect(s.phase).toBe('over');
  });
});
