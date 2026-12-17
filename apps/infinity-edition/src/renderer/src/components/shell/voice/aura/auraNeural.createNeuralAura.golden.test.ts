// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * createNeuralAura's paint, pinned before it is split (CONVENTIONS §4.3).
 *
 * One painter per scenario, a scripted series of scenes through every phase:
 * the loading heartbeat, arcs coming in while she listens, arcs going out and
 * shockwaves while she speaks (more attacks than the wave pool holds), sparks
 * while she thinks, long frames that run pulses past their last hop and let
 * the waves and the rim die out. Per frame: the journal (digest, counts, and
 * the whole of it on three frames), the live pulses and arcs,
 * the rim light.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { createNeuralAura } from './auraNeural';
import { installGlowSprites, paintFrames, runs, type AuraFrame } from './auraGolden';
import { checkGolden, playTwice } from '../../../../testing/goldenKit';
import type { ShapeConfig } from '../../../canvas/neuralShapeCloud';

installGlowSprites();

const SPHERE: ShapeConfig = { topology: 'spherical', primeFamily: 'standard', primeSeed: 1, disablePrimes: false };
const CYLINDER: ShapeConfig = { topology: 'cylindrical', primeFamily: 'standard', primeSeed: 3, disablePrimes: true };

interface Scenario { name: string; figure: ShapeConfig; seed: number; frames: AuraFrame[] }

const LIFE: AuraFrame[] = runs(
  [{ phase: 'idle', dt: 1 / 60, keep: true }, 2],
  [{ phase: 'loading', dt: 0.1 }, 8],
  [{ phase: 'listening', dt: 0.05 }, 10],
  [{ phase: 'speaking', dt: 0.05, level: 0.7, onset: 1, onsetFired: true, loud: 0.9, keep: true }, 9],
  [{ phase: 'speaking', dt: 0.05, level: 0.4, onset: 0.3, loud: 0.5 }, 6],
  [{ phase: 'thinking', dt: 0.05, keep: true }, 4],
  [{ phase: 'greeting', dt: 0.05 }, 2],
  [{ phase: 'speaking', dt: 0.5, level: 1, onset: 1, onsetFired: true, loud: 1 }, 3],
  [{ phase: 'idle', dt: 1 }, 2],
);

const SCENARIOS: Scenario[] = [
  { name: 'a sphere through every phase', figure: SPHERE, seed: 7, frames: LIFE },
  {
    name: 'another figure and seed, speaking then listening at once',
    figure: CYLINDER,
    seed: 3,
    frames: runs(
      [{ phase: 'speaking', dt: 0.08, level: 0.9, onset: 1, onsetFired: true, loud: 0.8 }, 6],
      [{ phase: 'listening', dt: 0.08 }, 6],
      [{ phase: 'loading', dt: 0.3 }, 4],
    ),
  },
];

describe('createNeuralAura paint (golden)', () => {
  it('replays the reference', async () => {
    const record = await playTwice(SCENARIOS, (s) => paintFrames(
      () => createNeuralAura(s.seed, s.figure), s.frames,
      (p) => ({ pulses: p.livePulses(), arcs: p.liveArcs(), rim: p.rimLight() }),
    ));
    checkGolden(join(__dirname, 'auraNeural.createNeuralAura.golden.json'), record);
  });
});
