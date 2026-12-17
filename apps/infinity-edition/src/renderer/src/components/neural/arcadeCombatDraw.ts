// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeCombatDraw — what the fight looks like on the map: enemies (through
 * the frame's `drawEnemy`), the boss's life bar and its extras, the sniper's
 * aim, enemy bullets and mines, pick-ups, shock rings, floating texts, and the
 * flash over the whole map. Drawing only: the rules are arcadeCombat's.
 */
import type { ArcadeState } from './arcadeGame';
import type { Projector } from './starPilot';
import { drawPickupOrb } from './arcadePowerFx';
import { drawBossExtras, type BossDesign } from './arcadeBosses';
import {
  ENEMIES, ENEMY_LOOK, HIT_FLASH_MS, enemyHp, wavePace, type Enemy,
} from './arcadeEnemyKinds';
import type { Ring } from './arcadeCombatCore';

/**
 * Enemies (a red dart, or the 3D model under the chase camera via `drawEnemy`),
 * enemy bullets, pick-ups, shock rings and floating texts; then the flash over
 * the whole map.
 */
export function drawCombat(
  ctx: CanvasRenderingContext2D, s: ArcadeState, project: Projector, now: number,
  width: number, height: number, drawEnemy: (e: Enemy) => void, bossLabel = 'BOSS',
  extra: { ship?: { x: number; y: number; z: number }; bossNames?: Partial<Record<BossDesign, string>>; unit?: number } = {},
): void {
  const c = s.combat;
  const pace = wavePace(c.wave);
  ctx.save();
  // The boss's life, across the top of the screen while it fights.
  const boss = c.enemies.find((e) => e.kind === 'boss');
  if (boss) drawBossLife(ctx, c, boss, now, width, bossLabel, extra.bossNames);
  for (const e of c.enemies) {
    if (e.kind === 'boss') drawBossExtras(ctx, c, e, project, now, pace, extra.unit ?? 1);
    drawEnemy(e);
    const at = project(e.x, e.y, e.z);
    if (!at) continue;
    drawEnemyMarks(ctx, c, e, at, project, now, pace, extra.ship);
  }
  ctx.fillStyle = '#ff4b4b';
  for (const b of c.bullets) {
    const at = project(b.x, b.y, b.z);
    if (!at) continue;
    if (b.mine) {
      drawMine(ctx, b, at, now);
      continue;
    }
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.arc(at.sx, at.sy, 2.6 * Math.min(2.5, Math.max(0.6, at.k)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of c.pickups) {
    const at = project(p.x, p.y, p.z);
    if (!at) continue;
    // Glowing, pulsing, bobbing, turning (arcadePowerFx); each out of step with the next.
    drawPickupOrb(ctx, at.sx, at.sy, at.k, p.kind, p.life, now, (p.x * 0.013 + p.y * 0.007) % 6.283);
  }
  drawRings(ctx, c.rings, project);
  ctx.lineJoin = 'round';
  for (const f of c.texts) {
    const at = project(f.x, f.y, f.z);
    if (!at) continue;
    const age = f.max - f.life;
    ctx.globalAlpha = Math.min(1, f.life / 20);
    ctx.font = `800 ${f.size}px monospace`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(f.text, at.sx, at.sy - 14 - age * 0.7);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, at.sx, at.sy - 14 - age * 0.7);
  }
  if (c.flash) {
    const t = (now - c.flash.at) / 260;
    if (t < 1) {
      ctx.globalAlpha = (1 - t) * 0.35;
      ctx.fillStyle = c.flash.color;
      ctx.fillRect(0, 0, width, height);
    } else c.flash = null;
  }
  ctx.restore();
}

/** The boss's life bar across the top, white when hit, with its name and what it has left. */
function drawBossLife(
  ctx: CanvasRenderingContext2D, c: ArcadeState['combat'], boss: Enemy, now: number, width: number,
  bossLabel: string, bossNames: Partial<Record<BossDesign, string>> | undefined,
): void {
  const full = enemyHp(Math.max(1, c.wave), 'boss');
  const w = Math.min(420, width * 0.5), x = (width - w) / 2, y = 88;
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#3a0716';
  ctx.fillRect(x, y, w, 8);
  ctx.fillStyle = now - boss.hitAt < HIT_FLASH_MS ? '#ffffff' : '#ff2d6f';
  ctx.fillRect(x, y, (w * Math.max(0, boss.hp)) / full, 8);
  ctx.font = '800 12px monospace';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  const name = boss.design ? bossNames?.[boss.design] : undefined;
  const title = `${bossLabel}${name ? ` · ${name}` : ''} · ${Math.max(0, boss.hp)}/${full}`;
  ctx.strokeText(title, width / 2, y - 6);
  ctx.fillStyle = '#ff9fbd';
  ctx.fillText(title, width / 2, y - 6);
}

/** What an enemy on screen shows around it: a sniper's aim, the charge's ring, a tough one's life. */
function drawEnemyMarks(
  ctx: CanvasRenderingContext2D, c: ArcadeState['combat'], e: Enemy, at: { sx: number; sy: number; k: number },
  project: Projector, now: number, pace: number, ship: { x: number; y: number; z: number } | undefined,
): void {
  const k = Math.min(2.5, Math.max(0.6, at.k));
  // A sniper aiming: a thin line to the ship, brighter as the shot comes.
  if (e.kind === 'sniper' && e.chargeAt !== 0 && ship) {
    const to = project(ship.x, ship.y, ship.z);
    if (to) {
      const t = Math.min(1, (now - e.chargeAt) / Math.max(1, ENEMIES.sniper.chargeMs / pace));
      ctx.globalAlpha = 0.2 + 0.6 * t;
      ctx.strokeStyle = ENEMY_LOOK.sniper.color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(at.sx, at.sy);
      ctx.lineTo(to.sx, to.sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // Charging: a ring that tightens until it fires.
  if (e.chargeAt !== 0) {
    const t = Math.min(1, (now - e.chargeAt) / Math.max(1, ENEMIES[e.kind].chargeMs));
    ctx.globalAlpha = 0.5 + 0.5 * t;
    ctx.strokeStyle = '#ffe14a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(at.sx, at.sy, (26 - 14 * t) * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  // A tough one shows what it has left.
  const full = enemyHp(Math.max(1, c.wave), e.kind);
  if (full > 2 && e.kind !== 'boss') {
    const w = 26 * k;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#330d4d';
    ctx.fillRect(at.sx - w / 2, at.sy - 20 * k, w, 4);
    ctx.fillStyle = '#b36bff';
    ctx.fillRect(at.sx - w / 2, at.sy - 20 * k, (w * Math.max(0, e.hp)) / full, 4);
  }
}

/** A mine: a pulsing spiked ball (the bullets' red is set back after it). */
function drawMine(ctx: CanvasRenderingContext2D, b: { x: number }, at: { sx: number; sy: number; k: number }, now: number): void {
  // A mine: a pulsing spiked ball.
  const k = Math.min(2.5, Math.max(0.6, at.k));
  const r = (5 + Math.sin(now * 0.012 + b.x) * 1.5) * k;
  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = ENEMY_LOOK.layer.color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + now * 0.002;
    ctx.moveTo(at.sx + Math.cos(a) * r, at.sy + Math.sin(a) * r);
    ctx.lineTo(at.sx + Math.cos(a) * r * 1.8, at.sy + Math.sin(a) * r * 1.8);
  }
  ctx.stroke();
  ctx.fillStyle = ENEMY_LOOK.layer.color;
  ctx.beginPath();
  ctx.arc(at.sx, at.sy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ff4b4b';
}

/** The shock rings, growing as they fade, sized in view units whatever the zoom. */
function drawRings(ctx: CanvasRenderingContext2D, rings: ReadonlyArray<Ring>, project: Projector): void {
  for (const g of rings) {
    const at = project(g.x, g.y, g.z);
    if (!at) continue;
    const t = 1 - g.life / g.max;
    const unitPx = project(g.x + 1, g.y, g.z);
    const pxPerUnit = unitPx ? Math.hypot(unitPx.sx - at.sx, unitPx.sy - at.sy) || 1 : 1;
    ctx.globalAlpha = (1 - t) * 0.8;
    ctx.strokeStyle = g.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(at.sx, at.sy, Math.max(4, g.radius * pxPerUnit * t), 0, Math.PI * 2);
    ctx.stroke();
  }
}
