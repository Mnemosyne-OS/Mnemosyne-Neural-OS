// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The particle orb skin (Tony, 2026-10-25: « un orbe en particules, comme le
 * compagnon synchronisé avec le visage »): offered with the other orbs, drawn
 * as four depth bands of dots, bristling outward with her voice and drawn in
 * while she listens.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { OrbSkin } from './OrbSkin';
import { ORB_PRESET_IDS, coerceOrbFace } from './orbFaceConfig';
import { makeOrbParticles, orbParticleFrame, ORB_PARTICLE_CENTER } from '@mnemosyne_os/avatar/orbParticles';

vi.mock('../../widgets/chat/useTextToSpeech', () => ({ getTtsLevel: () => 0 }));

/** The dots' mean distance from the orb's centre, read back from the path data. */
function spread(d: string): number {
  const starts = [...d.matchAll(/M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)a(\d+(?:\.\d+)?)/g)];
  const dists = starts.map(m => Math.hypot(Number(m[1]) + Number(m[3]) - ORB_PARTICLE_CENTER, Number(m[2]) - ORB_PARTICLE_CENTER));
  return dists.reduce((a, b) => a + b, 0) / dists.length;
}
const shellSpread = (f: { back: string; mid: string; front: string }) => spread(f.back + f.mid + f.front);

describe('OrbSkin — particles', () => {
  it('is offered with the other orbs, and a stored « particles » survives coercion', () => {
    expect(ORB_PRESET_IDS).toContain('particles');
    expect(coerceOrbFace({ skin: 'particles' }).skin).toBe('particles');
  });

  it('draws its dots in four depth bands, every one inside the glass', () => {
    const { container } = render(<OrbSkin skin="particles" phase="idle" color="#a78bff" still />);
    const paths = [...container.querySelectorAll('g[clip-path] path')];
    expect(paths).toHaveLength(4);
    for (const p of paths) expect((p.getAttribute('d') ?? '').length).toBeGreaterThan(100);
    const cloud = makeOrbParticles();
    const f = orbParticleFrame(cloud, 3, 1, 0);
    for (const m of (f.back + f.mid + f.front + f.core).matchAll(/M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)a(\d+(?:\.\d+)?)/g)) {
      expect(Math.hypot(Number(m[1]) + Number(m[3]) - 60, Number(m[2]) - 60)).toBeLessThan(55);
    }
  });

  it('bristles outward while she speaks, and draws in while she listens', () => {
    const cloud = makeOrbParticles();
    const rest = shellSpread(orbParticleFrame(cloud, 3, 0, 0));
    expect(shellSpread(orbParticleFrame(cloud, 3, 1, 0))).toBeGreaterThan(rest * 1.15);
    expect(shellSpread(orbParticleFrame(cloud, 3, 0, 1))).toBeLessThan(rest * 0.97);
  });
});
