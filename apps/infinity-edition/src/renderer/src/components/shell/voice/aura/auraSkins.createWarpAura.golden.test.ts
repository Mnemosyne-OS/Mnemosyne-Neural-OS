// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * createWarpAura's paint, pinned before it is split (CONVENTIONS §4.3).
 *
 * One painter (through createAuraPainter('warp')), a scripted series of
 * scenes: the streak speed of every phase, more syllable attacks than the ring
 * pool holds, a long frame that sends streaks past the edge and lets the rings
 * die, long listening frames that pull streaks into her and reborn them far
 * out, the swirl while she thinks. Per frame: the journal (digest, counts, and the whole of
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
    [{ phase: 'greeting', dt: 1 / 60, keep: true }, 1],
    [{ phase: 'speaking', dt: 0.05, level: 0.8, onset: 1, onsetFired: true, loud: 1, keep: true }, 6],
    [{ phase: 'speaking', dt: 2, level: 0.5, onset: 0.5, keep: true }, 1],
    [{ phase: 'listening', dt: 0.5, keep: true }, 4],
    [{ phase: 'thinking', dt: 0.05, keep: true }, 3],
    [{ phase: 'loading', dt: 0.05, keep: true }, 2],
  ),
}];

describe('createWarpAura paint (golden)', () => {
  it('replays the reference', async () => {
    const record = await playTwice(SCENARIOS, (s) => paintFrames(() => createAuraPainter('warp')!, s.frames));
    checkGolden(join(__dirname, 'auraSkins.createWarpAura.golden.json'), record);
  });
});
