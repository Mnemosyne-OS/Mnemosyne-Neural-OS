// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoCheer.test.ts — the variety is the feature, so it gets a test.
 *
 * True randomness happily plays the same burst four times running, which reads
 * as "it only has one" — exactly the impression six kinds exist to avoid. The
 * picker therefore refuses to repeat the last one, and that refusal is the
 * behaviour worth pinning.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  CHEER_KINDS, CHEER_LINES, pickCheerKind, pickCheerLine, makeCheer,
  resetCheerHistory, emitCheer, readPendingCheer, subscribeCheer,
} from './todoCheer';
import { spawnCheer, stepParticle, particleAlpha, isDead } from './todoCheerParticles';

beforeEach(() => resetCheerHistory());

describe('pickCheerKind', () => {
  it('never returns the same kind twice in a row', () => {
    // The generator is pinned at 0, which without the rule would return the
    // first kind every single time.
    const seen = [pickCheerKind(() => 0), pickCheerKind(() => 0), pickCheerKind(() => 0)];
    expect(seen[0]).not.toBe(seen[1]);
    expect(seen[1]).not.toBe(seen[2]);
  });

  it('can reach every kind', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) seen.add(pickCheerKind());
    expect(seen.size).toBe(CHEER_KINDS.length);
  });

  it('survives a generator that returns exactly 1', () => {
    // Math.random() never does, but a seeded stub in a test might, and indexing
    // past the end would hand back undefined and draw nothing at all.
    expect(CHEER_KINDS).toContain(pickCheerKind(() => 1));
  });
});

describe('pickCheerLine', () => {
  it('stays inside the keys that exist in every locale', () => {
    for (const r of [0, 0.5, 0.999, 1]) {
      const line = pickCheerLine(() => r);
      expect(line).toBeGreaterThanOrEqual(1);
      expect(line).toBeLessThanOrEqual(CHEER_LINES);
    }
  });
});

describe('makeCheer', () => {
  it('gives every burst its own id, so two fast wins both play', () => {
    const a = makeCheer('one');
    const b = makeCheer('two');
    expect(a.id).not.toBe(b.id);
  });

  it('carries the origin point when there is one, and omits it otherwise', () => {
    expect(makeCheer('x', { x: 10, y: 20 }).at).toEqual({ x: 10, y: 20 });
    expect(makeCheer('x').at).toBeUndefined();
  });
});

describe('the cheer bus', () => {
  it('delivers the burst to a subscriber', () => {
    let seen = 0;
    const off = subscribeCheer(() => { seen += 1; });
    emitCheer(makeCheer('done'));
    expect(seen).toBe(1);
    expect(readPendingCheer()?.taskText).toBe('done');
    off();
    emitCheer(makeCheer('again'));
    expect(seen).toBe(1);
  });
});

describe('spawnCheer', () => {
  const view = { w: 1200, h: 800 };

  it('produces particles for every kind', () => {
    for (const kind of CHEER_KINDS) {
      expect(spawnCheer(kind, { x: 600, y: 400 }, view).length).toBeGreaterThan(0);
    }
  });

  it('anchors the burst near the point that was clicked', () => {
    const ps = spawnCheer('confetti', { x: 100, y: 200 }, view, () => 0.5);
    // Every launch is within the declared spread of the origin, not centred on
    // the window: a celebration that always erupts from the middle of the
    // screen has nothing to do with the button that was pressed.
    for (const p of ps) {
      expect(Math.abs(p.x - 100)).toBeLessThanOrEqual(220);
      expect(p.y).toBeLessThanOrEqual(200);
    }
  });

  it('gives every particle a colour', () => {
    for (const kind of CHEER_KINDS) {
      for (const p of spawnCheer(kind, { x: 0, y: 0 }, view)) {
        expect(p.color).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('gives every emoji particle a glyph to draw', () => {
    for (const p of spawnCheer('emoji', { x: 0, y: 0 }, view)) {
      expect(p.glyph).toBeTruthy();
    }
  });
});

describe('stepParticle', () => {
  it('holds a not-yet-launched particle still (the staggered bursts)', () => {
    const [p] = spawnCheer('fireworks', { x: 0, y: 0 }, { w: 100, h: 100 }, () => 0.5);
    if (!p) throw new Error('no particle');
    p.age = -0.2;
    const x0 = p.x;
    stepParticle(p, 0.016);
    expect(p.x).toBe(x0);
  });

  it('moves and ages a launched particle', () => {
    const p = {
      x: 0, y: 0, vx: 2, vy: 0, rot: 0, vrot: 0, size: 4, color: '#fff',
      shape: 'circle' as const, gravity: 0.3, drag: 1, age: 0, ttl: 1, sway: 0,
    };
    stepParticle(p, 1 / 60);
    expect(p.x).toBeCloseTo(2, 5);
    expect(p.vy).toBeCloseTo(0.3, 5);
    expect(p.age).toBeGreaterThan(0);
  });

  it('fades from 1 to 0 and never goes negative', () => {
    const p = {
      x: 0, y: 0, vx: 0, vy: 0, rot: 0, vrot: 0, size: 4, color: '#fff',
      shape: 'circle' as const, gravity: 0, drag: 1, age: 0, ttl: 1, sway: 0,
    };
    expect(particleAlpha(p)).toBe(1);
    p.age = 0.5;
    expect(particleAlpha(p)).toBeCloseTo(0.5, 5);
    p.age = 3;
    expect(particleAlpha(p)).toBe(0);
    expect(isDead(p)).toBe(true);
  });
});
