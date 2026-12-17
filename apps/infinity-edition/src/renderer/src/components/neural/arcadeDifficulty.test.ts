// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { DIFFICULTIES, DIFFICULTY_IDS, isDifficulty } from './arcadeDifficulty';
import { createCombat, levelHp, levelPace, difficultyOf, applyPickup, registerKill } from './arcadeCombat';
import { enemyHp, wavePace } from './arcadeEnemyKinds';
import { gaugeColor, weaponBadgeText, createArcade } from './arcadeGame';
import { levelTallyLine } from './arcadeScores';
import { createArcadeSound, ARCADE_VOLUME, VOLUME_STEPS } from './arcadeSound';

describe('arcadeDifficulty — the levels', () => {
  it('easy is the game before levels; each level after it is at least as hard and pays more', () => {
    expect(DIFFICULTIES.easy).toMatchObject({ lives: 3, pace: 1, bullet: 1, hpBonus: 0, bossHp: 1, extraSize: 0, extraOnScreen: 0, scoreFactor: 1 });
    for (let i = 1; i < DIFFICULTY_IDS.length; i++) {
      const a = DIFFICULTIES[DIFFICULTY_IDS[i - 1]!], b = DIFFICULTIES[DIFFICULTY_IDS[i]!];
      expect(b.pace).toBeGreaterThan(a.pace);
      expect(b.bullet).toBeGreaterThan(a.bullet);
      expect(b.lives).toBeLessThanOrEqual(a.lives);
      expect(b.scoreFactor).toBeGreaterThan(a.scoreFactor);
    }
  });

  it('a stored value that is not a level is not one', () => {
    expect(isDifficulty('hard')).toBe(true);
    expect(isDifficulty('nightmare')).toBe(false);
    expect(isDifficulty(2)).toBe(false);
  });

  it('the fight reads its level: hull, enemy hit points, boss hit points and pace', () => {
    const easy = createCombat(1, 'easy'), hard = createCombat(1, 'hard');
    easy.wave = hard.wave = 4;
    expect(hard.lives).toBe(DIFFICULTIES.hard.lives);
    expect(levelHp(easy, 'gunner')).toBe(enemyHp(4, 'gunner'));
    expect(levelHp(hard, 'gunner')).toBe(enemyHp(4, 'gunner') + DIFFICULTIES.hard.hpBonus);
    expect(levelHp(hard, 'boss')).toBe(Math.round(enemyHp(4, 'boss') * DIFFICULTIES.hard.bossHp));
    // A satellite stays one shot: it is its boss's shield, not a fight of its own.
    expect(levelHp(hard, 'satellite')).toBe(enemyHp(4, 'satellite'));
    expect(levelPace(easy)).toBe(wavePace(4));
    expect(levelPace(hard)).toBeCloseTo(wavePace(4) * DIFFICULTIES.hard.pace, 9);
  });

  it('an unknown level falls back to easy instead of breaking the fight', () => {
    const c = createCombat(1, 'easy');
    (c as { level: string }).level = 'nightmare';
    expect(difficultyOf(c)).toBe(DIFFICULTIES.easy);
  });

  it('the level tally line multiplies the score so far; none at ×1 or on nothing', () => {
    expect(levelTallyLine(1000, 1.6)).toEqual({ key: 'level', detail: '×1.6', points: 600 });
    expect(levelTallyLine(1000, 1)).toBeNull();
    expect(levelTallyLine(0, 2)).toBeNull();
  });
});

describe('the life gauge', () => {
  it('green, then orange, then a red that blinks', () => {
    expect(gaugeColor(5, 0)).toBe('#4ade80');
    expect(gaugeColor(3, 0)).toBe('#4ade80');
    expect(gaugeColor(2, 0)).toBe('#ffb84a');
    expect(gaugeColor(1, 0)).not.toBe(gaugeColor(1, 250));
  });
});

describe('arcadeSound — volume and coin', () => {
  function audio() {
    const gains: Array<{ gain: { value: number } }> = [];
    let osc = 0;
    const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
    class Ctx {
      currentTime = 0; sampleRate = 8000; destination = {};
      createGain() { const g = { connect: vi.fn(), gain: param() }; gains.push(g); return g; }
      createOscillator() { osc++; return { connect: vi.fn(), frequency: param(), type: '', start: vi.fn(), stop: vi.fn() }; }
      createBiquadFilter() { return { connect: vi.fn(), frequency: param(), type: '' }; }
      createBuffer(_c: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
      createBufferSource() { return { connect: vi.fn(), buffer: null, start: vi.fn(), stop: vi.fn() }; }
      close() { return Promise.resolve(); }
    }
    return { Ctor: Ctx as unknown as new () => AudioContext, gains, osc: () => osc };
  }

  it('a volume set before the first sound is the one the context starts with, and a later one changes it', () => {
    const a = audio();
    const s = createArcadeSound(a.Ctor, () => 0);
    s.setVolume(0);
    s.shot();
    expect(a.gains[0]!.gain.value).toBeCloseTo(ARCADE_VOLUME * VOLUME_STEPS[0]!, 9);
    s.setVolume(2);
    expect(a.gains[0]!.gain.value).toBeCloseTo(ARCADE_VOLUME * VOLUME_STEPS[2]!, 9);
    s.setVolume(7);
    expect(a.gains[0]!.gain.value).toBeCloseTo(ARCADE_VOLUME * VOLUME_STEPS[2]!, 9);
  });

  it('the coin is two notes', () => {
    const a = audio();
    createArcadeSound(a.Ctor, () => 0).coin();
    expect(a.osc()).toBe(2);
  });
});

describe('the weapons', () => {
  it('a harder level drops pick-ups more often (fewer kills must not mean fewer weapons)', () => {
    for (let i = 1; i < DIFFICULTY_IDS.length; i++) {
      expect(DIFFICULTIES[DIFFICULTY_IDS[i]!].drops).toBeGreaterThan(DIFFICULTIES[DIFFICULTY_IDS[i - 1]!].drops);
    }
    // The same seed, the same kills: hard drops at least as many pick-ups, and more over many.
    const count = (level: 'easy' | 'hard') => {
      const s = createArcade();
      s.level = level;
      s.combat = createCombat(7, level);
      for (let k = 0; k < 400; k++) registerKill(s, k * 5000, { x: 0, y: 0, z: 0 }, 10, 0.3, { chain: 'C' });
      return s.combat.pickups.length;
    };
    expect(count('hard')).toBeGreaterThan(count('easy'));
  });

  it('a weapon taken says when, for its banner; the badge prints its seconds left', () => {
    const s = createArcade();
    applyPickup(s, 'rapid', 1234);
    expect(s.combat.weaponSince).toBe(1234);
    expect(weaponBadgeText(s.combat, 'rapid', 'RAPID', 1234 + 4500)).toBe('RAPID  11s');
    expect(weaponBadgeText(s.combat, 'base', 'GUN', 0)).toBe('GUN');
  });
});
