// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import {
  bonusOfColor, hueOf, applySpineBonus, progressOf, createTally,
  LIFE_EVERY, BOMB_EVERY, WEAPON_POINTS, SHIELD_MS, MALUS_POINTS, WEAPON_CYCLE, type SpineWords,
} from './arcadeSpines';
import { MAX_LIVES, MAX_BOMBS, START_LIVES, START_BOMBS, WEAPON_MS, shipExplodes, shipDown, stepCombat, SHIP_DEBRIS } from './arcadeCombat';
import { createArcade, stepArcade, drawArcadeHud, type ArcadeState, type ArcadeLabels } from './arcadeGame';
import { createPilot, flatProjector } from './starPilot';
import { SPINE_TAXONOMY } from '../../lib/spineColors';

import { createCombat } from './arcadeCombat';
/** The rules these tests were written for: the easy level (the game before levels), coin in. */
function oldRules(a: ArcadeState): void {
  a.level = 'easy';
  a.combat = createCombat(a.combat.seed, 'easy');
  a.phase = 'ready';
}


const WORDS: SpineWords = {
  life: 'LIFE', bomb: 'BOMB', double: 'X2', shield: 'SHIELD', malus: 'MALUS',
  weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' },
};
const AT = { x: 0, y: 0, z: 0 };
const CAM = flatProjector({ x: 0, y: 0, scale: 1 });

function playing(): ArcadeState {
  const s = createArcade();
  oldRules(s);
  s.on = true;
  s.phase = 'playing';
  return s;
}

describe('arcadeSpines — the colour decides, as it is drawn', () => {
  it('reads the six families from their hue, and grey from a lack of colour', () => {
    expect(bonusOfColor('#66bb6a')).toBe('life');   // Task green
    expect(bonusOfColor('#ef5350')).toBe('weapon'); // Concern red
    expect(bonusOfColor('#ff4081')).toBe('weapon'); // Emotional pink sits with the reds
    expect(bonusOfColor('#ffd600')).toBe('double'); // Decision yellow
    expect(bonusOfColor('#ffb300')).toBe('double'); // Document amber
    expect(bonusOfColor('#4fc3f7')).toBe('bomb');   // Flow blue
    expect(bonusOfColor('#26a69a')).toBe('bomb');   // Person teal
    expect(bonusOfColor('#7c4dff')).toBe('shield'); // Resonance violet
    expect(bonusOfColor('#90a4ae')).toBe('malus');  // Reference grey
    expect(bonusOfColor('#fff')).toBe('malus');
  });

  it('🎭 a colour it cannot read carries no bonus, never a guessed one', () => {
    expect(bonusOfColor('var(--accent)')).toBeNull();
    expect(bonusOfColor('rgb(1,2,3)')).toBeNull();
    expect(bonusOfColor('')).toBeNull();
    expect(hueOf('#12')).toBeNull();
  });

  it('every spine of the taxonomy lands in a family', () => {
    for (const taxon of Object.values(SPINE_TAXONOMY)) expect(bonusOfColor(taxon.color)).not.toBeNull();
  });
});

describe('arcadeSpines — what each colour pays', () => {
  it(`green: a life every ${LIFE_EVERY}, never past the cap`, () => {
    const s = playing();
    for (let i = 1; i < LIFE_EVERY; i++) applySpineBonus(s, 'life', 10, 0, AT, WORDS);
    expect(s.combat.lives).toBe(START_LIVES);
    expect(progressOf(s.combat.tally, 'life')).toBeCloseTo((LIFE_EVERY - 1) / LIFE_EVERY);
    applySpineBonus(s, 'life', 10, 0, AT, WORDS);
    expect(s.combat.lives).toBe(START_LIVES + 1);
    expect(s.combat.texts.some((t) => t.text === 'LIFE')).toBe(true);
    for (let i = 0; i < LIFE_EVERY * 10; i++) applySpineBonus(s, 'life', 10, 0, AT, WORDS);
    expect(s.combat.lives).toBe(MAX_LIVES);
  });

  it(`red: every ${WEAPON_POINTS} points taken on reds, the next weapon, for its usual time`, () => {
    const s = playing();
    applySpineBonus(s, 'weapon', WEAPON_POINTS - 1, 0, AT, WORDS);
    expect(s.combat.weapon).toBe('base');
    applySpineBonus(s, 'weapon', 1, 500, AT, WORDS);
    expect(s.combat.weapon).toBe(WEAPON_CYCLE[0]);
    expect(s.combat.weaponUntil).toBe(500 + WEAPON_MS);
    expect(s.combat.tally.redPoints).toBe(0);
    // A big hit crossing the line twice walks two steps, and keeps the rest.
    applySpineBonus(s, 'weapon', WEAPON_POINTS * 2 + 30, 900, AT, WORDS);
    expect(s.combat.weapon).toBe(WEAPON_CYCLE[2]);
    expect(s.combat.tally.redPoints).toBe(30);
    applySpineBonus(s, 'weapon', WEAPON_POINTS, 1000, AT, WORDS);
    expect(s.combat.weapon).toBe(WEAPON_CYCLE[0]);
  });

  it('yellow: the star counts twice', () => {
    const s = playing();
    s.score = 40;
    applySpineBonus(s, 'double', 40, 0, AT, WORDS);
    expect(s.score).toBe(80);
  });

  it(`blue: a bomb every ${BOMB_EVERY}, never past the cap`, () => {
    const s = playing();
    for (let i = 1; i < BOMB_EVERY; i++) applySpineBonus(s, 'bomb', 10, 0, AT, WORDS);
    expect(s.combat.bombs).toBe(START_BOMBS);
    applySpineBonus(s, 'bomb', 10, 0, AT, WORDS);
    expect(s.combat.bombs).toBe(START_BOMBS + 1);
    for (let i = 0; i < BOMB_EVERY * 10; i++) applySpineBonus(s, 'bomb', 10, 0, AT, WORDS);
    expect(s.combat.bombs).toBe(MAX_BOMBS);
  });

  it('violet: a shield, and a later one never shortens a longer guard', () => {
    const s = playing();
    applySpineBonus(s, 'shield', 10, 1000, AT, WORDS);
    expect(s.combat.invulnerableUntil).toBe(1000 + SHIELD_MS);
    s.combat.invulnerableUntil = 1e9;
    applySpineBonus(s, 'shield', 10, 2000, AT, WORDS);
    expect(s.combat.invulnerableUntil).toBe(1e9);
  });

  it('grey: the star pays nothing and costs points, never below zero', () => {
    const s = playing();
    s.score = 1000 + 40;
    applySpineBonus(s, 'malus', 40, 0, AT, WORDS);
    expect(s.score).toBe(1000 - MALUS_POINTS);
    s.score = 20;
    applySpineBonus(s, 'malus', 20, 0, AT, WORDS);
    expect(s.score).toBe(0);
  });

  it('no bonus touches nothing', () => {
    const s = playing();
    s.score = 40;
    applySpineBonus(s, null, 40, 0, AT, WORDS);
    expect([s.score, s.combat.lives, s.combat.bombs, s.combat.tally]).toEqual([40, START_LIVES, START_BOMBS, createTally()]);
  });

  it('a shot star pays its colour through the frame', () => {
    const s = playing();
    s.missiles.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 5, pierce: 0, damage: 1 });
    stepArcade(s, 1, 10, CAM, new Map([[1, { sx: 0, sy: 0 }], [2, { sx: 999, sy: 999 }]]),
      () => ({ degree: 0, color: '#ffd600' }), { chain: 'CHAIN', spine: WORDS });
    expect(s.score).toBe(20);
  });
});

describe('arcadeCombat — the ship blows up', () => {
  it('the last life blows it up: debris, rings, a flash, and it is no longer drawn', () => {
    const s = playing();
    const ship = { ...createPilot(), active: true };
    s.combat.lives = 1;
    s.combat.bullets.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10 });
    stepCombat(s, 1, 1000, CAM, ship, 1, { chain: 'C', pickup: { spread: '', rapid: '', laser: '', bomb: '', shield: '', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' } });
    expect(s.combat.events).toContain('shipDown');
    expect(shipDown(s)).toBe(true);
    expect(s.particles.length).toBe(SHIP_DEBRIS);
    expect(s.combat.rings.length).toBe(3);
    expect(s.combat.flash?.color).toBe('#ffffff');
  });

  it('a hit that leaves a life does not blow it up', () => {
    const s = playing();
    const ship = { ...createPilot(), active: true };
    s.combat.bullets.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10 });
    stepCombat(s, 1, 1000, CAM, ship, 1, { chain: 'C', pickup: { spread: '', rapid: '', laser: '', bomb: '', shield: '', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' } });
    expect(s.combat.events).not.toContain('shipDown');
    expect(shipDown(s)).toBe(false);
    expect(s.particles).toHaveLength(0);
  });

  it('a new round brings the ship back', () => {
    const s = playing();
    s.combat.lives = 0;
    shipExplodes(s, createPilot(), 1, 5);
    expect(shipDown(s)).toBe(true);
    s.combat.lives = 3;
    s.combat.shipDownAt = 0;
    expect(shipDown(s)).toBe(false);
  });
});

describe('arcadeGame — the readout on the sides, and the colour table', () => {
  function recorder() {
    const texts: Array<{ t: string; x: number; align: string }> = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(),
      strokeText: vi.fn(), fillText(this: { textAlign: string }, t: string, x: number) { texts.push({ t, x, align: this.textAlign }); },
      fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '', textAlign: 'left', lineWidth: 1, lineJoin: 'round',
    } as unknown as CanvasRenderingContext2D;
    return { ctx, texts };
  }
  const LABELS: ArcadeLabels = {
    score: 'SCORE', best: 'BEST', over: 'OVER', newBest: 'NEW', again: 'AGAIN', ready: 'READY', down: 'DOWN', chain: 'CHAIN',
    weapon: WORDS.weapon, pickup: { spread: '', rapid: '', laser: '', bomb: '', shield: '', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' },
    wave: 'WAVE', enemies: 'ENEMIES', stars: 'STARS', accuracy: 'ACC', time: 'TIME', maxCombo: 'COMBO', legend: 'COLOURS',
    spine: { life: 'green', weapon: 'red', double: 'yellow', bomb: 'blue', shield: 'violet', malus: 'grey' },
  };

  it('score on the left, wave and kills on the right', () => {
    const s = playing();
    s.score = 1234;
    s.kills = 10;
    s.combat.enemyKills = 3;
    s.combat.wave = 4;
    const { ctx, texts } = recorder();
    drawArcadeHud(ctx, s, LABELS, 800, 600, 1000, '#fff', '#000');
    expect(texts.find((x) => x.t === 'SCORE 1234')).toMatchObject({ x: 16, align: 'left' });
    expect(texts.find((x) => x.t === 'WAVE 4')).toMatchObject({ x: 784, align: 'right' });
    expect(texts.some((x) => x.t === 'ENEMIES 3 · STARS 7')).toBe(true);
    // No shot yet: no accuracy to give.
    expect(texts.some((x) => x.t.startsWith('ACC —'))).toBe(true);
  });

  it('the colour table lists each colour with its progress', () => {
    const s = playing();
    s.combat.tally.life = 2;
    s.combat.tally.redPoints = 640;
    const { ctx, texts } = recorder();
    drawArcadeHud(ctx, s, LABELS, 800, 600, 1000, '#fff', '#000');
    expect(texts.some((x) => x.t === 'COLOURS')).toBe(true);
    expect(texts.some((x) => x.t === `green 2/${LIFE_EVERY}`)).toBe(true);
    expect(texts.some((x) => x.t === `red 640/${WEAPON_POINTS}`)).toBe(true);
    expect(texts.some((x) => x.t === 'yellow')).toBe(true);
  });

  it('a map too short for the table leaves it out rather than on the score', () => {
    const { ctx, texts } = recorder();
    drawArcadeHud(ctx, playing(), LABELS, 800, 300, 1000, '#fff', '#000');
    expect(texts.some((x) => x.t === 'COLOURS')).toBe(false);
  });

  it('the end says the wave reached and what was shot down', () => {
    const s = playing();
    s.phase = 'over';
    s.combat.lives = 0;
    s.combat.wave = 6;
    s.combat.maxCombo = 5;
    const { ctx, texts } = recorder();
    drawArcadeHud(ctx, s, LABELS, 800, 600, 1000, '#fff', '#000');
    const report = texts.find((x) => x.t.startsWith('WAVE 6   ENEMIES'));
    expect(report?.t).toContain('COMBO ×5');
  });
});
