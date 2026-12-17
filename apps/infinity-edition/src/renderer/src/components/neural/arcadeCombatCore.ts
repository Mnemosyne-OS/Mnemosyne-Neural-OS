// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeCombatCore — the fight's smallest pieces: the seeded generator, the
 * floating words and shock rings, and the few numbers the bosses and the
 * stars' colours read. A leaf: it imports no other arcade module, so
 * arcadeBosses and arcadeSpines read it without importing arcadeCombat, which
 * imports them (the cycle Archify found on 2026-12-10). arcadeCombat
 * re-exports everything here: its importers did not move.
 */

/** The weapon in hand: the ship's own gun, or one a pick-up or a red star gave (for WEAPON_MS). */
export type WeaponId = 'base' | 'spread' | 'rapid' | 'laser';

export interface FloatText { x: number; y: number; z: number; text: string; color: string; life: number; max: number; size: number }
export interface Ring { x: number; y: number; z: number; radius: number; color: string; life: number; max: number }

/** Screen px: the ship is hit within this of a bullet. */
export const SHIP_RADIUS = 11;
export const MAX_LIVES = 5;
export const MAX_BOMBS = 5;
export const WEAPON_MS = 15_000;

/** The state's own generator (xorshift32): [0, 1). */
export function rand(c: { seed: number }): number {
  let x = c.seed;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  c.seed = x >>> 0 || 1;
  return c.seed / 4294967296;
}

/** A floating number or word, where something happened. */
export function popText(c: { texts: FloatText[] }, x: number, y: number, z: number, text: string, color: string, size = 13): void {
  c.texts.push({ x, y, z, text, color, life: 55, max: 55, size });
}

export function ring(c: { rings: Ring[] }, x: number, y: number, z: number, radius: number, color: string, life = 30): void {
  c.rings.push({ x, y, z, radius, color, life, max: life });
}
