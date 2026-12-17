// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * auraGolden — what the aura painters' golden references share (CONVENTIONS
 * §4.3): a scripted series of scenes played through one painter against
 * goldenKit's `recordingContext()`.
 *
 * - The glow sprites (auraKit's `glowSprite`) are fake canvases named after
 *   their colour, so every `drawImage` of a glow says WHICH glow it drew.
 * - `Math.random` is seeded per play (the painters use their own seeded PRNG;
 *   this only keeps a stray call from making the reference flaky).
 * - Per frame: the journal's length, a digest of it, a count per operation,
 *   and the journal itself on the frames marked `keep` (a full journal of
 *   every frame would weigh megabytes; the digest still fails on any change).
 *
 * Test-only: imported by `*.golden.test.ts` files, never by the app.
 */
import { vi } from 'vitest';
import { createHash } from 'node:crypto';
import { recordingContext } from '../../../../testing/goldenKit';
import { BAND_COUNT, seeded, type AuraPainter, type AuraPhase, type AuraScene } from './auraKit';

/** Makes every glow sprite a named fake canvas: `sprite(rgba(...))`. Call once, at the top of the file. */
export function installGlowSprites(): void {
  const real = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string, opts?: ElementCreationOptions) => {
    if (tag !== 'canvas') return real(tag, opts);
    let name = 'sprite';
    const g = {
      createRadialGradient: () => ({ addColorStop: (o: number, c: string) => { if (o === 0) name = `sprite(${c})`; } }),
      fillRect: () => undefined,
      fillStyle: '',
    };
    return { width: 0, height: 0, getContext: () => g, get __golden() { return name; } };
  }) as unknown as typeof document.createElement);
}

/** One scripted frame: what changes from the default scene, and whether to keep its whole journal. */
export interface AuraFrame {
  phase: AuraPhase;
  dt: number;
  level?: number;
  onset?: number;
  onsetFired?: boolean;
  /** How loud the spectrum is, 0..1 (each band its own wave of it). */
  loud?: number;
  keep?: boolean;
}

/** Expands `[frame, count]` pairs into a flat list of frames (only the first of each run kept, if asked). */
export function runs(...list: Array<[AuraFrame, number]>): AuraFrame[] {
  return list.flatMap(([f, n]) => Array.from({ length: n }, (_, i) => ({ ...f, keep: f.keep === true && i === 0 })));
}

function sceneOf(f: AuraFrame, t: number): AuraScene {
  const bands = new Float32Array(BAND_COUNT);
  const loud = f.loud ?? 0;
  for (let i = 0; i < BAND_COUNT; i++) bands[i] = loud * (0.5 + 0.5 * Math.sin(i * 0.9 + t * 3));
  return {
    w: 800, h: 600, cx: 400, cy: 300, r: 60, t, dt: f.dt,
    level: f.level ?? 0, onset: f.onset ?? 0, onsetFired: f.onsetFired ?? false,
    bands, phase: f.phase, color: '#a78bff',
  };
}

function opCounts(journal: unknown[][]): Record<string, number> {
  const ops: Record<string, number> = {};
  for (const e of journal) {
    const op = e[0] === 'set' ? `set ${String(e[1])}` : String(e[0]);
    ops[op] = (ops[op] ?? 0) + 1;
  }
  return ops;
}

/** Plays the frames through a fresh painter and returns one record per frame. */
export function paintFrames<P extends AuraPainter>(
  make: () => P, frames: readonly AuraFrame[], extra?: (painter: P) => Record<string, unknown>,
): unknown[] {
  const random = vi.spyOn(Math, 'random').mockImplementation(seeded(99));
  const painter = make();
  const { ctx, journal } = recordingContext({ width: 800, height: 600 });
  let t = 0;
  const out: unknown[] = [];
  for (const f of frames) {
    t += f.dt;
    journal.length = 0;
    painter.paint(ctx, sceneOf(f, t));
    const lines = journal.map(e => e.join(' '));
    out.push({
      phase: f.phase,
      n: lines.length,
      digest: createHash('sha1').update(lines.join('\n')).digest('hex'),
      ops: opCounts(journal),
      ...(extra ? extra(painter) : {}),
      ...(f.keep ? { calls: lines } : {}),
    });
  }
  random.mockRestore();
  return out;
}
