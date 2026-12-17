// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeSpines — what a star's COLOUR does when it is shot down.
 *
 * Every star is drawn in its spine's colour, and that colour is what the human
 * sees coming. So the bonus is decided by the colour ON SCREEN (its hue), not
 * by the spine's id: a spine recoloured in the Spine Manager plays as the
 * colour it now wears, and a spine the table has never heard of still plays.
 *
 *   green  → a life every LIFE_EVERY greens
 *   red    → every WEAPON_POINTS points taken on reds, the weapon changes
 *   yellow → the star's points count double
 *   blue   → a bomb every BOMB_EVERY blues
 *   violet → a shield for SHIELD_MS
 *   grey   → malus: no points, and MALUS_POINTS off the score
 *
 * 🎭 A colour that cannot be read is NO bonus, never a guessed one.
 */
import { sparkle, GOLD } from './arcadePowerFx';
import type { ArcadeState } from './arcadeGame';
import {
  popText, WEAPON_MS, MAX_LIVES, MAX_BOMBS, type WeaponId,
} from './arcadeCombatCore';

/** What a star's colour pays when it is shot down (see BONUS_COLOR and applySpineBonus). */
export type SpineBonus = 'life' | 'weapon' | 'double' | 'bomb' | 'shield' | 'malus';
/** The table's order, as the legend lists it. */
export const SPINE_BONUSES: ReadonlyArray<SpineBonus> = ['life', 'weapon', 'double', 'bomb', 'shield', 'malus'];

export const LIFE_EVERY = 4;
export const BOMB_EVERY = 5;
export const WEAPON_POINTS = 1000;
export const SHIELD_MS = 3000;
export const MALUS_POINTS = 50;
/** Below this saturation a colour reads as grey, whatever its hue. */
export const GREY_SATURATION = 0.22;

/** The colour the legend draws each bonus in: what that family looks like on the map. */
export const BONUS_COLOR: Readonly<Record<SpineBonus, string>> = {
  life: '#66bb6a', weapon: '#ef5350', double: '#ffd600', bomb: '#4fc3f7', shield: '#9575cd', malus: '#90a4ae',
};

/** The order red points walk the weapons through. */
export const WEAPON_CYCLE: ReadonlyArray<Exclude<WeaponId, 'base'>> = ['spread', 'rapid', 'laser'];

/** What the colours have added up to in this round. */
export interface SpineTally { life: number; bomb: number; redPoints: number; weaponStep: number }

/** A round's colour tally, all at zero. */
export function createTally(): SpineTally {
  return { life: 0, bomb: 0, redPoints: 0, weaponStep: 0 };
}

/** Hue in degrees and saturation (HSL), or null when the text is not a hex colour. */
export function hueOf(color: string): { hue: number; sat: number } | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  const raw = m?.[1];
  if (!raw) return null;
  const hex = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let hue = 0;
  if (d !== 0) {
    if (max === r) hue = 60 * (((g - b) / d) % 6);
    else if (max === g) hue = 60 * ((b - r) / d + 2);
    else hue = 60 * ((r - g) / d + 4);
  }
  if (hue < 0) hue += 360;
  return { hue, sat };
}

/** The bonus a star of this colour carries, or null (unreadable colour). */
export function bonusOfColor(color: string): SpineBonus | null {
  const h = hueOf(color);
  if (!h) return null;
  if (h.sat < GREY_SATURATION) return 'malus';
  const { hue } = h;
  if (hue >= 330 || hue < 20) return 'weapon';
  if (hue < 65) return 'double';
  if (hue < 160) return 'life';
  if (hue < 250) return 'bomb';
  return 'shield';
}

/** How far the counting bonuses are towards their next reward, 0..1 (null = not a counter). */
export function progressOf(t: SpineTally, bonus: SpineBonus): number | null {
  if (bonus === 'life') return (t.life % LIFE_EVERY) / LIFE_EVERY;
  if (bonus === 'bomb') return (t.bomb % BOMB_EVERY) / BOMB_EVERY;
  if (bonus === 'weapon') return Math.min(1, t.redPoints / WEAPON_POINTS);
  return null;
}

/** Short words that pop where the reward happened. */
export interface SpineWords {
  life: string;
  bomb: string;
  double: string;
  shield: string;
  malus: string;
  weapon: Record<WeaponId, string>;
}

/**
 * A star of this colour went down and scored `gained` (already in the score).
 * Applies its colour's bonus or malus, and says so where it happened.
 */
export function applySpineBonus(
  s: ArcadeState, bonus: SpineBonus | null, gained: number, now: number,
  at: { x: number; y: number; z: number }, words: SpineWords, unit = 1,
): void {
  if (!bonus) return;
  const c = s.combat;
  const t = c.tally;
  if (bonus === 'double') {
    s.score += gained;
    popText(c, at.x, at.y + 4, at.z, words.double, BONUS_COLOR.double, 13);
    // A gold burst where it paid (arcadePowerFx).
    sparkle(s.particles, at.x, at.y, at.z, GOLD, unit, 12);
  } else if (bonus === 'malus') {
    s.score = Math.max(0, s.score - gained - MALUS_POINTS);
    popText(c, at.x, at.y + 4, at.z, words.malus, BONUS_COLOR.malus, 14);
  } else if (bonus === 'life') {
    t.life++;
    if (t.life % LIFE_EVERY === 0 && c.lives < MAX_LIVES) {
      c.lives++;
      c.events.push('pickup');
      popText(c, at.x, at.y + 4, at.z, words.life, BONUS_COLOR.life, 16);
    }
  } else if (bonus === 'bomb') {
    t.bomb++;
    if (t.bomb % BOMB_EVERY === 0 && c.bombs < MAX_BOMBS) {
      c.bombs++;
      c.events.push('pickup');
      popText(c, at.x, at.y + 4, at.z, words.bomb, BONUS_COLOR.bomb, 16);
    }
  } else if (bonus === 'shield') {
    c.invulnerableUntil = Math.max(c.invulnerableUntil, now + SHIELD_MS);
    c.shieldUntil = Math.max(c.shieldUntil, now + SHIELD_MS);
    popText(c, at.x, at.y + 4, at.z, words.shield, BONUS_COLOR.shield, 14);
  } else {
    t.redPoints += gained;
    while (t.redPoints >= WEAPON_POINTS) {
      t.redPoints -= WEAPON_POINTS;
      const next = WEAPON_CYCLE[t.weaponStep % WEAPON_CYCLE.length] ?? 'spread';
      t.weaponStep++;
      c.weapon = next;
      c.weaponUntil = now + WEAPON_MS;
      c.weaponSince = now;
      c.events.push('pickup');
      popText(c, at.x, at.y + 4, at.z, words.weapon[next], BONUS_COLOR.weapon, 17);
    }
  }
}
