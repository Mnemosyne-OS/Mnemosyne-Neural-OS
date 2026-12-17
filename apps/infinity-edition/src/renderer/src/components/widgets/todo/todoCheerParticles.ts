// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoCheerParticles — what each celebration is MADE of.
 *
 * Split from the component so the six bursts are data, not drawing code: a
 * function that takes an origin and a viewport and returns particles can be
 * asserted on (does 'confetti' actually spread across the width? does every
 * particle start inside the screen?) without a canvas, a clock or a browser.
 * The component owns exactly one loop and one draw switch.
 *
 * Randomness is injected so a test can pin it.
 */
import { CHEER_COLORS, CHEER_EMOJI, type CheerKind } from './todoCheer';

/** Index a fixed palette without ever handing back `undefined` — a particle
 *  with no colour is drawn in whatever the canvas last used, which looks like a
 *  rendering bug rather than a missing entry. */
function pick(list: readonly string[], rand: () => number, fallback: string): string {
  const i = Math.min(list.length - 1, Math.max(0, Math.floor(rand() * list.length)));
  return list[i] ?? fallback;
}

export type ParticleShape = 'rect' | 'circle' | 'star' | 'ring' | 'glyph';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radians. */
  rot: number;
  vrot: number;
  size: number;
  color: string;
  shape: ParticleShape;
  glyph?: string;
  /** Downward acceleration per frame at 60fps. Negative floats upward. */
  gravity: number;
  /** Velocity kept per frame (1 = none). */
  drag: number;
  /** Seconds lived / seconds to live. */
  age: number;
  ttl: number;
  /** Horizontal sway amplitude — what makes falling paper look like paper. */
  sway: number;
}

export interface Viewport { w: number; h: number }

function base(x: number, y: number, rand: () => number): Particle {
  return {
    x, y, vx: 0, vy: 0,
    rot: rand() * Math.PI * 2,
    vrot: (rand() - 0.5) * 0.3,
    size: 8,
    color: pick(CHEER_COLORS, rand, '#ffffff'),
    shape: 'rect',
    gravity: 0.35,
    drag: 0.99,
    age: 0,
    ttl: 2.4,
    sway: 0,
  };
}

/**
 * Builds the burst.
 *
 * `at` is where the click happened, in screen pixels. Every kind is anchored to
 * it rather than to the centre of the window: a celebration that always erupts
 * from the middle of the screen has nothing to do with the button that was
 * pressed, and reads as an unrelated animation playing over the app.
 */
export function spawnCheer(
  kind: CheerKind,
  at: { x: number; y: number },
  view: Viewport,
  rand: () => number = Math.random,
): Particle[] {
  const out: Particle[] = [];
  const push = (n: number, make: (p: Particle, i: number) => Particle) => {
    for (let i = 0; i < n; i++) out.push(make(base(at.x, at.y, rand), i));
  };

  switch (kind) {
    case 'confetti':
      push(110, p => ({
        ...p,
        shape: 'rect',
        // A wide launch: confetti that leaves from a single point looks like a
        // firework made of paper.
        x: at.x + (rand() - 0.5) * Math.min(view.w * 0.7, 420),
        y: at.y - rand() * 40,
        vx: (rand() - 0.5) * 6,
        vy: -6 - rand() * 9,
        size: 5 + rand() * 7,
        vrot: (rand() - 0.5) * 0.5,
        gravity: 0.32,
        sway: 0.4 + rand() * 1.2,
        ttl: 2.0 + rand() * 1.0,
      }));
      break;

    case 'fireworks': {
      const bursts = 3;
      for (let b = 0; b < bursts; b++) {
        const cx = at.x + (rand() - 0.5) * Math.min(view.w * 0.5, 320);
        const cy = at.y - 60 - rand() * 160;
        const hue = pick(CHEER_COLORS, rand, '#ffffff');
        for (let i = 0; i < 46; i++) {
          const a = (i / 46) * Math.PI * 2 + rand() * 0.1;
          const speed = 3 + rand() * 5;
          const p = base(cx, cy, rand);
          out.push({
            ...p,
            shape: 'circle',
            color: hue,
            size: 2 + rand() * 3,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            gravity: 0.09,
            drag: 0.96,
            // Staggered so the three bursts do not fire on the same frame.
            age: -b * 0.28,
            ttl: 1.6 + rand() * 0.6,
          });
        }
      }
      break;
    }

    case 'stars':
      push(50, p => ({
        ...p,
        shape: 'star',
        x: at.x + (rand() - 0.5) * Math.min(view.w * 0.5, 300),
        y: at.y + rand() * 60,
        vx: (rand() - 0.5) * 3,
        vy: -3 - rand() * 5,
        size: 6 + rand() * 10,
        // Floating up and slowing, not falling: a star that obeys gravity is a
        // rock.
        gravity: -0.02,
        drag: 0.985,
        vrot: (rand() - 0.5) * 0.12,
        ttl: 2.0 + rand() * 0.9,
      }));
      break;

    case 'emoji':
      push(34, p => ({
        ...p,
        shape: 'glyph',
        glyph: pick(CHEER_EMOJI, rand, '✨'),
        x: at.x + (rand() - 0.5) * Math.min(view.w * 0.8, 520),
        y: at.y - 20 - rand() * 60,
        vx: (rand() - 0.5) * 4,
        vy: -5 - rand() * 7,
        size: 16 + rand() * 16,
        gravity: 0.3,
        vrot: (rand() - 0.5) * 0.2,
        sway: 0.6 + rand() * 1.0,
        ttl: 2.2 + rand() * 0.8,
      }));
      break;

    case 'rings': {
      for (let i = 0; i < 5; i++) {
        const p = base(at.x, at.y, rand);
        out.push({
          ...p,
          shape: 'ring',
          size: 6,
          // The ring grows through vy, read as a radius rate by the drawer.
          vy: 5 + i * 1.6,
          vx: 0,
          gravity: 0,
          drag: 1,
          age: -i * 0.12,
          ttl: 1.1,
        });
      }
      push(40, p => {
        const a = rand() * Math.PI * 2;
        const speed = 2 + rand() * 6;
        return {
          ...p,
          shape: 'circle',
          size: 2 + rand() * 3,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          gravity: 0.14,
          drag: 0.95,
          ttl: 1.4 + rand() * 0.5,
        };
      });
      break;
    }

    case 'spiral':
      push(70, (p, i) => {
        const a = (i / 70) * Math.PI * 6;
        const speed = 1.5 + (i / 70) * 7;
        return {
          ...p,
          shape: 'circle',
          size: 3 + rand() * 4,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 2,
          gravity: 0.1,
          drag: 0.975,
          age: -(i / 70) * 0.5,
          ttl: 1.8 + rand() * 0.6,
        };
      });
      break;
  }

  return out;
}

/**
 * Advances one particle by `dt` seconds, normalised to 60fps so the motion is
 * the same on a 144Hz screen. Mutates in place — this runs on a few hundred
 * objects per frame, and a fresh object each time is garbage for nothing.
 *
 * A particle with a negative age has not been launched yet: it holds still,
 * which is how the staggered bursts work.
 */
export function stepParticle(p: Particle, dt: number): void {
  p.age += dt;
  if (p.age < 0) return;
  const k = dt * 60;
  p.vy += p.gravity * k;
  p.vx *= Math.pow(p.drag, k);
  p.vy *= Math.pow(p.drag, k);
  p.x += (p.vx + (p.sway ? Math.sin(p.age * 6) * p.sway : 0)) * k;
  if (p.shape !== 'ring') p.y += p.vy * k;
  p.rot += p.vrot * k;
}

/** 1 at birth, 0 at death; used as alpha. Clamped, so a particle that overran
 *  its ttl by a frame fades out rather than going negative and inverting. */
export function particleAlpha(p: Particle): number {
  if (p.age < 0) return 0;
  return Math.max(0, Math.min(1, 1 - p.age / p.ttl));
}

export function isDead(p: Particle): boolean {
  return p.age >= p.ttl;
}
