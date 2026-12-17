// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * faceLabels.test.ts — every move a face can play has its label in the seven
 * languages (the Studio shows the move playing, by name), and three choices of
 * doc 180 §34: no wide yawn while someone only reads, a move asked of her
 * asleep is played once she is up, the glad scenes linger in her mood.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFaceAnimator, EXPRESSIONS, SEQUENCES, SLEEP_AFTER_S, WAIT_AFTER_S, WAKE_S, type FaceInput, type MoveId } from '@mnemosyne_os/avatar/faceAnimator';
import { EMOTIONS } from '@mnemosyne_os/avatar/faceEmotions';
import { ANIMAL_MOVES } from '@mnemosyne_os/avatar/faceSpecies';
import { SCENES } from '@mnemosyne_os/avatar/faceScenes';
import { FS } from '@mnemosyne_os/avatar/faceShapes';
import { MOOD_REST } from '@mnemosyne_os/avatar/faceMood';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const still: FaceInput = { voice: 0, spectrum: null, lookGoal: { x: 0, y: 0 }, motion: true };
const DT = 1 / 60;

describe('the moves and their names', () => {
  it('every move has its label in the seven languages', () => {
    const ids = [...Object.keys(EXPRESSIONS), ...Object.keys(SEQUENCES), ...Object.keys(EMOTIONS), ...Object.keys(ANIMAL_MOVES), ...Object.keys(SCENES)];
    for (const lang of ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh']) {
      const moves = (JSON.parse(readFileSync(join(__dirname, '../../../i18n/locales', `${lang}.json`), 'utf8')) as { avatarStudio: { moves: Record<string, string> } }).avatarStudio.moves;
      for (const id of ids) expect(moves[id], `${lang} ${id}`).toBeTruthy();
    }
  });
});

describe('three choices', () => {
  it('twenty seconds still is someone reading: no wide yawn before a long quiet', () => {
    const seen: MoveId[] = [];
    for (const seed of [41, 42, 43]) {
      const a = createFaceAnimator(seeded(seed), { lifeRandom: seeded(seed + 9), onMove: id => seen.push(id) });
      for (let f = 0; f < 60 * (WAIT_AFTER_S + 120); f++) a.step(DT, still);
    }
    expect(seen.length).toBeGreaterThan(30);
    expect(seen).not.toContain('yawnLong');
  });

  it('a move asked of her asleep: she wakes, then plays it', () => {
    const a = createFaceAnimator(seeded(44), { lifeRandom: seeded(45) });
    let r = a.step(DT, still);
    for (let f = 0; f < 60 * (SLEEP_AFTER_S + 40); f++) r = a.step(DT, still);
    expect(r.sleep).toBeGreaterThan(0.9);
    a.express('joy');
    let smile = 0;
    for (let f = 0; f < 60 * (WAKE_S + 3); f++) { r = a.step(DT, still); smile = Math.max(smile, Math.min(r.weights[FS.smileL] ?? 0, r.weights[FS.smileR] ?? 0)); }
    expect(r.sleep).toBeLessThan(0.05);
    expect(smile).toBeGreaterThan(0.5);
  });

  it('a laugh played on purpose lingers in her mood', () => {
    const a = createFaceAnimator(seeded(46), { lifeRandom: seeded(47) });
    for (let f = 0; f < 30; f++) a.step(DT, { ...still, gestures: false });
    a.express('laugh');
    for (let f = 0; f < 60 * 8; f++) a.step(DT, { ...still, gestures: false });
    expect(a.mood().valence).toBeGreaterThan(MOOD_REST.valence + 0.15);
  });
});
