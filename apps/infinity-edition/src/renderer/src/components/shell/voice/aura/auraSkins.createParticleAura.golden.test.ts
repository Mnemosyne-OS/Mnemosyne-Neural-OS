// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * createParticleAura's paint, pinned before it is split (CONVENTIONS §4.3).
 *
 * One painter (through createAuraPainter('particles')), a scripted series of
 * scenes: more syllable waves than the pool holds, the push rising then easing
 * back, a long frame that lets the waves die, long listening frames that draw
 * the cloud in and reborn the points that reach her, the swirl while she
 * thinks. Per frame: the journal (digest, counts, and the whole of
 * it on the first frame of the runs marked `keep`).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { createAuraPainter } from './auraSkins';
import { installGlowSprites, paintFrames, runs } from './auraGolden';
import { checkGolden, playTwice } from '../../../../testing/goldenKit';

installGlowSprites();

const SCENARIOS = [{
  name: 'every phase, the pools filled and emptied',
  frames: runs(
    [{ phase: 'idle', dt: 1 / 60, keep: true }, 1],
    [{ phase: 'speaking', dt: 0.05, level: 0.8, onset: 1, onsetFired: true, loud: 1, keep: true }, 8],
    [{ phase: 'speaking', dt: 0.05, level: 0.1, onset: 0.1, loud: 0.2 }, 3],
    [{ phase: 'speaking', dt: 3, level: 0.1 }, 1],
    [{ phase: 'listening', dt: 0.5, keep: true }, 5],
    [{ phase: 'thinking', dt: 0.05 }, 2],
    [{ phase: 'loading', dt: 0.05 }, 1],
    [{ phase: 'greeting', dt: 0.05 }, 1],
  ),
}];

describe('createParticleAura paint (golden)', () => {
  it('replays the reference', async () => {
    const record = await playTwice(SCENARIOS, (s) => paintFrames(() => createAuraPainter('particles')!, s.frames));
    checkGolden(join(__dirname, 'auraSkins.createParticleAura.golden.json'), record);
  });
});
