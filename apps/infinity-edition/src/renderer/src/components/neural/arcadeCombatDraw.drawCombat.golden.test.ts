// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * drawCombat, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario builds one fight by hand (enemies of every kind, a boss,
 * bullets and mines, pick-ups, rings, texts, a flash) and paints it at a
 * scripted series of clock readings. What is recorded per frame: the ordered
 * journal of every 2D-context call and property set, with the frame's own
 * `drawEnemy` calls written into the same journal, and the flash left after.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
// @vitest-environment node
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { drawCombat } from './arcadeCombatDraw';
import { createCombat } from './arcadeCombat';
import type { Enemy, EnemyKind } from './arcadeEnemyKinds';
import { createArcade, type ArcadeState } from './arcadeGame';
import { flatProjector, type Projector } from './starPilot';
import { recordingContext, checkGolden, playTwice, plain } from '../../testing/goldenKit';

const FLAT: Projector = flatProjector({ x: 400, y: 300, scale: 1 });
/** Loses what is below z = -100 (behind the camera), and scales the rest by depth. */
const DEEP: Projector = (x, y, z = 0) => (z < -100 ? null : { sx: 400 + x * 2, sy: 300 + y * 2, k: 1 + z / 50, depth: z });

function enemy(id: number, kind: EnemyKind, x: number, y: number, extra: Partial<Enemy> = {}): Enemy {
  return {
    id, kind, x, y, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 0, chargeAt: 0, burstLeft: 0, burstAt: 0,
    orbit: 1, hitAt: -Infinity, ...extra,
  };
}

interface Extra { ship?: { x: number; y: number; z: number }; bossNames?: Partial<Record<'hydra' | 'warden', string>>; unit?: number }
interface Frame { now: number; project?: Projector; bossLabel?: string; extra?: Extra; width?: number; before?: (s: ArcadeState) => void }
interface Scenario { name: string; setup: (s: ArcadeState) => void; frames: Frame[] }

const SHIP = { x: 0, y: 0, z: 0 };

const SCENARIOS: Scenario[] = [
  {
    name: 'nothing on screen',
    setup: () => {},
    frames: [{ now: 100 }, { now: 100, extra: { ship: SHIP } }],
  },
  {
    name: 'a named boss hit, then healed of its flash, then without a name, past its life',
    setup: (s) => {
      s.combat.wave = 2;
      s.combat.enemies.push(enemy(1, 'boss', 50, 50, { hp: 30, design: 'hydra', hitAt: 950 }));
    },
    frames: [
      { now: 1000, bossLabel: 'BOSS', extra: { bossNames: { hydra: 'Hydra' }, unit: 0.5 } },
      { now: 2000, width: 1200 },
      { now: 2000, extra: { bossNames: { warden: 'Warden' } }, before: (s) => { const b = s.combat.enemies[0]; if (b) b.hp = -3; } },
      { now: 2000, before: (s) => { const b = s.combat.enemies[0]; if (b) delete b.design; } },
    ],
  },
  {
    name: 'every kind: a sniper aiming (with and without the ship), charging, tough ones with a bar, one off screen',
    setup: (s) => {
      s.combat.wave = 4;
      s.combat.enemies.push(
        enemy(1, 'sniper', 100, -50, { chargeAt: 400 }),
        enemy(2, 'gunner', -80, 20, { chargeAt: 900 }),
        enemy(3, 'tank', 30, 120, { hp: 4 }),
        enemy(4, 'chaser', -150, -150),
        enemy(5, 'splitter', 60, 60, { hp: -1 }),
        enemy(6, 'gunner', 0, 0, { z: -500 }),
        enemy(7, 'sniper', 200, 0, { chargeAt: 0 }),
        enemy(8, 'satellite', 10, 10),
      );
    },
    frames: [
      { now: 1000, extra: { ship: SHIP } },
      { now: 1000 },
      { now: 3000, project: DEEP, extra: { ship: { x: 0, y: 0, z: -400 } } },
      { now: 3000, project: DEEP, extra: { ship: { x: 0, y: 0, z: 40 } } },
    ],
  },
  {
    name: 'bullets, mines, pick-ups, rings and texts, some behind the camera',
    setup: (s) => {
      const c = s.combat;
      c.bullets.push(
        { x: 10, y: 10, z: 0, vx: 0, vy: 0, vz: 0, life: 50 },
        { x: 20, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 500, mine: true },
        { x: 0, y: 0, z: -300, vx: 0, vy: 0, vz: 0, life: 50 },
        { x: -30, y: 5, z: 20, vx: 0, vy: 0, vz: 0, life: 50 },
        { x: 5, y: 5, z: -300, vx: 0, vy: 0, vz: 0, life: 500, mine: true },
      );
      c.pickups.push(
        { x: 40, y: 40, z: 0, kind: 'spread', life: 300 },
        { x: -40, y: 40, z: 0, kind: 'drone', life: 20 },
        { x: 0, y: 0, z: -300, kind: 'bomb', life: 300 },
      );
      c.rings.push(
        { x: 0, y: 0, z: 0, radius: 60, color: '#ff9f43', life: 20, max: 30 },
        { x: 0, y: 0, z: -300, radius: 60, color: '#fff', life: 20, max: 30 },
        { x: 50, y: 0, z: 0, radius: 1, color: '#0f0', life: 29, max: 30 },
      );
      c.texts.push(
        { x: 0, y: 0, z: 0, text: '+250', color: '#fff', size: 12, life: 50, max: 55 },
        { x: 10, y: 0, z: 0, text: 'CHAIN', color: '#ffd54a', size: 18, life: 5, max: 55 },
        { x: 0, y: 0, z: -300, text: 'gone', color: '#fff', size: 12, life: 30, max: 55 },
      );
    },
    frames: [{ now: 500 }, { now: 500, project: DEEP }],
  },
  {
    name: 'a flash fading, then gone',
    setup: (s) => { s.combat.flash = { color: '#ff3b3b', at: 1000 }; },
    frames: [{ now: 1000 }, { now: 1200 }, { now: 1260 }, { now: 1300 }],
  },
  {
    name: 'a warden shielded by its satellite, a spiral spinning, a lancer aiming',
    setup: (s) => {
      s.combat.wave = 3;
      s.combat.enemies.push(
        enemy(20, 'boss', 0, 0, { hp: 40, design: 'warden' }),
        enemy(21, 'satellite', 80, 0, { parent: 20, hp: 1 }),
        enemy(22, 'boss', 100, 100, { hp: 40, design: 'spiral', spinUntil: 5000, spinAngle: 1 }),
        enemy(23, 'boss', -100, 100, { hp: 40, design: 'lancer', beamAt: 900, beamAngle: 0.3, beamSweep: 1 }),
      );
    },
    frames: [{ now: 1000, extra: { unit: 1, ship: SHIP } }, { now: 2200, extra: { unit: 2 } }],
  },
];

function play(sc: Scenario): unknown {
  const s = createArcade();
  s.on = true;
  s.phase = 'playing';
  s.combat = createCombat(1, 'normal');
  sc.setup(s);
  const { ctx, journal } = recordingContext();
  return sc.frames.map((f) => {
    f.before?.(s);
    journal.length = 0;
    const drawEnemy = (e: Enemy) => { journal.push(['drawEnemy', e.id, e.kind]); };
    drawCombat(ctx, s, f.project ?? FLAT, f.now, f.width ?? 800, 600, drawEnemy, f.bossLabel, f.extra);
    // One line per call: the reference stays readable in a diff.
    return { calls: journal.map((c) => JSON.stringify(c)), flash: plain(s.combat.flash) };
  });
}

const GOLDEN = join(__dirname, 'arcadeCombatDraw.drawCombat.golden.json');

describe('drawCombat, pinned (golden)', () => {
  it('every scripted frame paints exactly what it painted before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
