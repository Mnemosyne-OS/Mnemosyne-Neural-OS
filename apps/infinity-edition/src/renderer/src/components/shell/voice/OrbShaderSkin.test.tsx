// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The shader skins (mercury, prism, lava): offered with the other orbs, a
 * still disc instead of a blank hole when WebGL is missing (jsdom has none),
 * the same body size as the SVG skins, and the motion each phase promises.
 * The GLSL itself cannot run here: it is checked in a real browser.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { OrbSkin } from './OrbSkin';
import { ORB_PRESET_IDS, ORB_SHADER_SKIN_IDS, coerceOrbFace, isShaderSkin } from './orbFaceConfig';
import { createShaderMotion, shaderOrbLayout, shaderPalette, stepShaderMotion, type ShaderMotion } from './shader/shaderMotion';
import { SHADER_BODY_RADIUS } from './shader/shaderSources';
import type { OrbPhase } from './orbPhaseTime';

vi.mock('../../widgets/chat/useTextToSpeech', () => ({ getTtsLevel: () => 0 }));

const DT = 1 / 60;

function run(m: ShaderMotion, phase: OrbPhase, seconds: number, level = 0, color = '#8b7bff'): void {
  for (let t = 0; t < seconds; t += DT) stepShaderMotion(m, phase, level, color, DT);
}

/** Distance of each satellite drop from the mother. */
function satelliteDistances(m: ShaderMotion): number[] {
  const mother = m.drops[0]!;
  return m.drops.slice(1).map(d => Math.hypot(d.x - mother.x, d.y - mother.y));
}

describe('OrbShaderSkin: offered and stored', () => {
  it('offers mercury, prism and lava with the other orbs, and a stored one survives coercion', () => {
    for (const id of ORB_SHADER_SKIN_IDS) {
      expect(ORB_PRESET_IDS).toContain(id);
      expect(coerceOrbFace({ skin: id }).skin).toBe(id);
      expect(isShaderSkin(id)).toBe(true);
    }
    expect(isShaderSkin('aurora')).toBe(false);
  });
});

describe('OrbShaderSkin: without WebGL', () => {
  it('shows a still disc in the state colour, live or still, instead of a blank hole', () => {
    for (const skin of ORB_SHADER_SKIN_IDS) {
      for (const still of [true, false]) {
        const { container, unmount } = render(<OrbSkin skin={skin} phase="idle" color="#4ea1ff" size={142} still={still} />);
        const host = container.querySelector(`[data-orb-shader="${skin}"]`) as HTMLElement | null;
        expect(host).not.toBeNull();
        if (still) {
          const disc = host!.querySelector('[data-orb-fallback]') as HTMLElement | null;
          expect(disc).not.toBeNull();
          expect(disc!.style.background).toContain('rgb(78, 161, 255)'); // #4ea1ff, as the DOM writes it back
          expect(host!.querySelector('canvas')).toBeNull();
        }
        unmount();
      }
    }
  });

  it('keeps the box the caller asked for, so the layout around the orb does not move', () => {
    const { container } = render(<OrbSkin skin="lava" phase="idle" color="#8b7bff" size={58} still />);
    const host = container.querySelector('[data-orb-shader="lava"]') as HTMLElement;
    expect(host.style.width).toBe('58px');
    expect(host.style.height).toBe('58px');
  });
});

describe('shaderOrbLayout', () => {
  it('gives every shader body the SVG skins\' radius (r 52 in a 120 box), big or small', () => {
    for (const skin of ORB_SHADER_SKIN_IDS) {
      for (const size of [44, 58, 142, 300]) {
        const { pad, zoom } = shaderOrbLayout(skin, size);
        const bodyPx = (SHADER_BODY_RADIUS[skin] / zoom) * (size * pad) / 2;
        expect(bodyPx / size).toBeCloseTo(52 / 120, 3);
      }
    }
  });

  it('leaves big orbs room to overflow their box, and keeps small glyphs close to theirs', () => {
    expect(shaderOrbLayout('mercury', 142).pad).toBeGreaterThanOrEqual(1.5);
    expect(shaderOrbLayout('mercury', 44).pad).toBeLessThan(1.3);
  });
});

describe('shaderMotion: phases', () => {
  it('eases the weights toward the phase instead of cutting', () => {
    const m = createShaderMotion('idle', '#8b7bff');
    run(m, 'thinking', DT);
    expect(m.w[2]).toBeGreaterThan(0);
    expect(m.w[2]).toBeLessThan(0.2);
    run(m, 'thinking', 2);
    expect(m.w[2]).toBeGreaterThan(0.99);
    expect(m.w[0] + m.w[1] + m.w[2] + m.w[3]).toBeCloseTo(1, 3);
  });

  it('runs the skin clock at the shared phase speed: thinking races, idle drifts', () => {
    const a = createShaderMotion('idle', '#8b7bff'), b = createShaderMotion('thinking', '#8b7bff');
    run(a, 'idle', 1); run(b, 'thinking', 1);
    expect(b.t - 2.5).toBeGreaterThan((a.t - 2.5) * 3);
  });

  it('eases the palette when the state colour changes, so blue does not snap to amber', () => {
    const m = createShaderMotion('listening', '#4ea1ff');
    const blue = shaderPalette('#4ea1ff').c1, amber = shaderPalette('#f5a623').c1;
    run(m, 'thinking', DT, 0, '#f5a623');
    const r = m.palette.c1[0];
    expect(r).toBeGreaterThan(blue[0] + 0.01);
    expect(r).toBeLessThan(amber[0] - 0.01);
    run(m, 'thinking', 2, 0, '#f5a623');
    expect(m.palette.c1[0]).toBeCloseTo(amber[0], 2);
  });

  it('reads no voice outside speech, even if a level is handed in', () => {
    const m = createShaderMotion('listening', '#8b7bff');
    run(m, 'listening', 1, 0.9);
    expect(m.voice.level).toBe(0);
  });
});

describe('shaderMotion: lava', () => {
  it('gathers every drop into the mother while listening', () => {
    const m = createShaderMotion('idle', '#8b7bff');
    run(m, 'listening', 3);
    const mother = m.drops[0]!;
    for (const d of satelliteDistances(m)) expect(d).toBeLessThan(mother.r);
  });

  it('throws the drops into a ring around a smaller core while thinking', () => {
    const m = createShaderMotion('idle', '#8b7bff');
    run(m, 'thinking', 3);
    for (const d of satelliteDistances(m)) expect(d).toBeGreaterThan(0.45);
    expect(m.drops[0]!.r).toBeLessThan(0.3);
  });

  it('ejects a drop on a syllable, and its spring brings it back', () => {
    const m = createShaderMotion('speaking', '#8b7bff');
    run(m, 'speaking', 1, 0);
    const before = Math.max(...satelliteDistances(m));
    stepShaderMotion(m, 'speaking', 1, '#8b7bff', DT); // the attack
    expect(m.voice.onsetFired).toBe(true);
    const outward = m.drops.slice(1).some(d => (d.x * d.vx + d.y * d.vy) / Math.max(1e-6, Math.hypot(d.x, d.y)) > 0.8);
    expect(outward).toBe(true);
    let peak = 0;
    for (let i = 0; i < 20; i++) { stepShaderMotion(m, 'speaking', 0, '#8b7bff', DT); peak = Math.max(peak, ...satelliteDistances(m)); }
    expect(peak).toBeGreaterThan(before + 0.1);
    run(m, 'speaking', 2, 0);
    expect(Math.max(...satelliteDistances(m))).toBeLessThan(before + 0.05);
  });

  it('writes every drop where the shader reads it (uB[7])', () => {
    const m = createShaderMotion('idle', '#8b7bff');
    run(m, 'thinking', 0.5);
    m.drops.forEach((d, i) => {
      expect(m.dropBuf[i * 3]).toBeCloseTo(d.x, 5);
      expect(m.dropBuf[i * 3 + 1]).toBeCloseTo(d.y, 5);
      expect(m.dropBuf[i * 3 + 2]).toBeCloseTo(d.r, 5);
    });
  });

  it('gives two orbs their own drops', () => {
    const a = createShaderMotion('speaking', '#8b7bff'), b = createShaderMotion('idle', '#8b7bff');
    run(a, 'speaking', 0.5, 0);
    stepShaderMotion(a, 'speaking', 1, '#8b7bff', DT);
    expect(b.drops.every(d => d.vx === 0 && d.vy === 0)).toBe(true);
  });
});

describe('shaderMotion: prism ring', () => {
  it('starts a ring on a syllable and does not restart it while it is still bright', () => {
    const m = createShaderMotion('speaking', '#8b7bff');
    run(m, 'speaking', 1, 0);
    expect(m.ring.a).toBeLessThan(0.25);
    stepShaderMotion(m, 'speaking', 1, '#8b7bff', DT);
    expect(m.ring.a).toBeGreaterThan(0.5);
    expect(m.ring.r).toBeLessThan(0.1);
    run(m, 'speaking', 0.2, 0);
    const r = m.ring.r;
    stepShaderMotion(m, 'speaking', 1, '#8b7bff', DT); // a second attack 0.2 s later
    expect(m.voice.onsetFired).toBe(true);
    expect(m.ring.r).toBeGreaterThan(r);
  });

  it('starts no ring outside speech', () => {
    const m = createShaderMotion('thinking', '#8b7bff');
    run(m, 'thinking', 1, 1);
    expect(m.ring.a).toBeLessThan(0.01);
  });
});
