// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * drawArcadeHud, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario builds one arcade state by hand and paints the readout at a
 * scripted series of clock readings (and states changed between them), with
 * the full labels or the bare ones the older callers pass. What is recorded per
 * frame: the ordered journal of every 2D-context call and property set.
 * Swapping two draw steps changes the journal.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
// @vitest-environment node
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { drawArcadeHud, createArcade, type ArcadeState, type ArcadeLabels } from './arcadeGame';
import { createCombat } from './arcadeCombat';
import type { Enemy } from './arcadeEnemyKinds';
import type { EndLabels } from './arcadeScores';
import { recordingContext, checkGolden, playTwice } from '../../testing/goldenKit';

const END: EndLabels = {
  over: 'OVER', down: 'DOWN', newBest: 'NEW BEST', again: 'AGAIN',
  tally: { lives: 'LIVES', accuracy: 'ACC', chain: 'CHAIN', level: 'LEVEL' },
  total: 'TOTAL', enterName: 'NAME', entryHint: 'type', table: 'TABLE',
  ship: { dart: 'Dart', saucer: 'Saucer', hornet: 'Hornet' },
};

/** What the older callers and tests pass: no optional label at all. */
const BARE: ArcadeLabels = {
  score: 'SCORE', best: 'BEST', over: 'TIME UP', newBest: 'NEW BEST', again: 'FIRE AGAIN', ready: 'READY',
  down: 'SHOT DOWN', chain: 'CHAIN',
  weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' },
  pickup: { spread: 'S', rapid: 'R', laser: 'L', bomb: 'B', shield: 'H', drone: 'D', orb: 'O', homing: 'M' },
};
const FULL: ArcadeLabels = {
  ...BARE,
  embedWait: 'EMBEDDING', wave: 'WAVE', enemies: 'FOES', stars: 'STARS', accuracy: 'HIT', time: 'T',
  maxCombo: 'MAX', legend: 'COLOURS',
  spine: { life: 'Life', weapon: 'Weapon', double: 'Double', bomb: 'Bomb', shield: 'Shield', malus: 'Malus' },
  end: END, boss: 'BOSS', bossNames: { hydra: 'Hydra' }, newEnemy: 'NEW', enemyNames: { weaver: 'Weaver' },
  addonLost: '-1', enraged: 'RAGE', hull: 'HULL',
};
/** Full labels without a tally screen and without the colour table. */
const NO_END: ArcadeLabels = { ...FULL, end: undefined, spine: undefined };

const boss = (design?: Enemy['design']): Enemy => ({
  id: 9, kind: 'boss', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: 20, nextShot: 0, chargeAt: 0, burstLeft: 0,
  burstAt: 0, orbit: 1, hitAt: 0, ...(design ? { design } : {}),
});

function arcade(): ArcadeState {
  const s = createArcade();
  s.on = true;
  s.combat = createCombat(1, 'normal');
  return s;
}

interface Frame { now: number; labels?: ArcadeLabels; width?: number; height?: number; before?: (s: ArcadeState) => void }
interface Scenario { name: string; setup: (s: ArcadeState) => void; frames: Frame[] }

const SCENARIOS: Scenario[] = [
  {
    name: 'the lobby, bare labels, then the full ones on a short map',
    setup: () => {},
    frames: [{ now: 1000, labels: BARE }, { now: 1000, labels: FULL, height: 300 }, { now: 1000, labels: FULL, height: 600 }],
  },
  {
    name: 'ready, then waiting for an embedding, in and out of play',
    setup: (s) => { s.phase = 'ready'; },
    frames: [
      { now: 10, labels: FULL },
      { now: 20, labels: FULL, before: (s) => { s.embedWait = true; } },
      { now: 30, labels: BARE },
      { now: 40, labels: FULL, before: (s) => { s.phase = 'playing'; } },
    ],
  },
  {
    name: 'playing: combo, accuracy, bombs, a fresh weapon, the wave, the newcomer and the boss banners',
    setup: (s) => {
      s.phase = 'playing';
      s.score = 4321;
      s.best.dart = 9000;
      s.combo = 3;
      s.lastKillAt = 900;
      s.kills = 12;
      s.startedAt = 1;
      const c = s.combat;
      c.enemyKills = 5;
      c.shots = 40;
      c.hits = 17;
      c.bombs = 3;
      c.weapon = 'spread';
      c.weaponSince = 800;
      c.weaponUntil = 15800;
      c.wave = 2;
      c.waveAt = 500;
      c.newKind = 'weaver';
      c.newKindAt = 500;
      c.bossAt = 600;
      c.enemies.push(boss('hydra'));
      c.lives = 2;
      c.hurtAt = 950;
      c.shieldUntil = 5000;
      c.addons.push('drone', 'orb');
      c.tally = { life: 5, bomb: 7, redPoints: 420, weaponStep: 0 };
    },
    frames: [
      { now: 1000, labels: FULL },
      { now: 1000, labels: BARE },
      { now: 2000, labels: FULL },
      { now: 2500, labels: FULL, before: (s) => { s.combat.enemies = [boss()]; s.combat.newKind = 'tank'; } },
      { now: 3500, labels: { ...FULL, enemyNames: undefined, bossNames: undefined, boss: undefined } },
      { now: 13500, labels: FULL, before: (s) => { s.combat.lives = 1; s.combat.weapon = 'laser'; } },
      { now: 13700, labels: FULL },
      { now: 20000, labels: FULL, before: (s) => { s.combat.lives = 4; } },
    ],
  },
  {
    name: 'playing with nothing yet: wave 0, no shot, the ship\'s own gun, no bombs',
    setup: (s) => { s.phase = 'playing'; s.startedAt = 1; s.combat.bombs = 0; s.combat.bossAt = 0; },
    frames: [{ now: 100, labels: FULL }, { now: 100, labels: BARE }],
  },
  {
    name: 'over with the tally screen: down, then time up with a new best, before and after the restart guard',
    setup: (s) => {
      s.phase = 'over';
      s.score = 7777;
      s.startedAt = 1;
      s.overAt = 61001;
      s.kills = 30;
      s.combat.enemyKills = 9;
      s.combat.shots = 0;
      s.combat.maxCombo = 6;
      s.combat.wave = 3;
      s.combat.lives = 0;
      s.end = { tally: [{ key: 'lives', detail: '0 × 500', points: 0 }], entry: null, rank: null };
      s.table = [{ name: 'AAA', score: 9999, ship: 'dart', at: 1, level: 'normal' }];
    },
    frames: [
      { now: 61500, labels: FULL },
      { now: 70000, labels: FULL, before: (s) => { s.combat.lives = 2; s.newBest = true; s.combat.shots = 10; s.combat.hits = 4; } },
    ],
  },
  {
    name: 'over without the tally screen: with and without the report, new best, the restart hint',
    setup: (s) => {
      s.phase = 'over';
      s.score = 1200;
      s.startedAt = 1;
      s.overAt = 125001;
      s.kills = 4;
      s.combat.enemyKills = 1;
      s.combat.wave = 0;
      s.combat.lives = 0;
    },
    frames: [
      { now: 125500, labels: NO_END },
      { now: 125500, labels: BARE },
      { now: 127000, labels: NO_END, before: (s) => { s.combat.lives = 3; s.newBest = true; s.combat.shots = 3; s.combat.hits = 9; } },
      { now: 127000, labels: FULL, before: (s) => { s.end = null; } },
    ],
  },
];

function play(sc: Scenario): unknown {
  const s = arcade();
  sc.setup(s);
  const { ctx, journal } = recordingContext();
  return sc.frames.map((f) => {
    f.before?.(s);
    journal.length = 0;
    drawArcadeHud(ctx, s, f.labels ?? FULL, f.width ?? 800, f.height ?? 600, f.now, '#e0e0e0', '#101010');
    // One line per call: the reference stays readable in a diff.
    return journal.map((c) => JSON.stringify(c));
  });
}

const GOLDEN = join(__dirname, 'arcadeGame.drawArcadeHud.golden.json');

describe('drawArcadeHud, pinned (golden)', () => {
  it('every scripted frame paints exactly what it painted before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
