// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeDifficulty — the arcade's four difficulty levels, chosen on the
 * insert-coin screen before a round (field request, 2026-10-07: "augmente un
 * peu la difficulté, si tu peux mettre plusieurs niveaux").
 *
 * `easy` is the game as it was before the levels existed, number for number.
 * `normal`, the default, is a little harder. A harder level pays more: the
 * end-of-round tally multiplies the score by `scoreFactor`, so the one score
 * table does not reward choosing the easiest level.
 */

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'insane';
export const DIFFICULTY_IDS: ReadonlyArray<DifficultyId> = ['easy', 'normal', 'hard', 'insane'];
export const DEFAULT_DIFFICULTY: DifficultyId = 'normal';

/** What a level changes. Every factor is applied on top of the wave's own growth. */
export interface DifficultySpec {
  /** Hull points the ship starts with (one hit = one point). */
  lives: number;
  /** Multiplies the wave's pace: enemy speed, charge and rest times. */
  pace: number;
  /** Multiplies the speed of every enemy bullet. */
  bullet: number;
  /** Hit points added to every regular enemy. */
  hpBonus: number;
  /** Multiplies a boss's hit points. */
  bossHp: number;
  /** Enemies added to every wave. */
  extraSize: number;
  /** Enemies added to how many may be on screen at once. */
  extraOnScreen: number;
  /** Multiplies the final score (the tally says so). */
  scoreFactor: number;
  /**
   * Multiplies the chance a kill drops a pick-up. Tougher enemies mean fewer
   * kills, and a pick-up only falls on a kill: without this, a hard round got
   * fewer weapons than an easy one (field report, 2026-10-08: « en mode
   * difficile l'arme reste la même »).
   */
  drops: number;
}

export const DIFFICULTIES: Readonly<Record<DifficultyId, DifficultySpec>> = {
  easy: { lives: 3, pace: 1, bullet: 1, hpBonus: 0, bossHp: 1, extraSize: 0, extraOnScreen: 0, scoreFactor: 1, drops: 1 },
  normal: { lives: 3, pace: 1.12, bullet: 1.1, hpBonus: 0, bossHp: 1.15, extraSize: 1, extraOnScreen: 1, scoreFactor: 1.25, drops: 1.15 },
  hard: { lives: 3, pace: 1.25, bullet: 1.2, hpBonus: 1, bossHp: 1.35, extraSize: 2, extraOnScreen: 2, scoreFactor: 1.6, drops: 1.4 },
  insane: { lives: 2, pace: 1.4, bullet: 1.3, hpBonus: 1, bossHp: 1.6, extraSize: 3, extraOnScreen: 3, scoreFactor: 2, drops: 1.7 },
};

/** True for a stored value that names a level (anything else is left at the default). */
export function isDifficulty(v: unknown): v is DifficultyId {
  return typeof v === 'string' && (DIFFICULTY_IDS as readonly string[]).includes(v);
}
