// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The seam between the orb and the light behind it.
 *
 * OrbAura finds the orb by `data-orb-anchor` INSIDE the box it fills: if the
 * anchor sat anywhere else, the light would centre on the box and the orb would
 * float off-centre in it, with every unit test of both pieces still green.
 * So the real VoiceAssistant is mounted here (the aura itself is stubbed) and
 * what is checked is the wiring: the chosen look reaches the aura, the anchor
 * shares its parent, and 'none' mounts nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

vi.mock('./OrbAura', () => ({
  default: (p: { skin: string; phase: string }) => <canvas data-testid="orb-aura" data-skin={p.skin} data-phase={p.phase} />,
}));

// The loader measures an SVG path, which jsdom does not lay out.
vi.mock('../InfinityLoader', () => ({ default: () => null }));

import { VoiceAssistant } from './VoiceAssistant';

function mount(variant: 'inline' | 'overlay') {
  return render(
    <VoiceAssistant
      open
      variant={variant}
      orbSize={120}
      onClose={() => {}}
      lang="fr"
      widgets={[]}
      onAction={() => {}}
    />,
  );
}

beforeEach(() => {
  localStorage.removeItem('mnemo:orb_face');
});

describe('VoiceAssistant — the light behind the orb', () => {
  for (const variant of ['inline', 'overlay'] as const) {
    it(`${variant}: mounts the chosen look next to the orb it must centre on`, async () => {
      localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'warp' }));
      mount(variant);
      const aura = await screen.findByTestId('orb-aura');
      expect(aura.getAttribute('data-skin')).toBe('warp');
      expect(aura.parentElement?.querySelector('[data-orb-anchor]')).not.toBeNull();
    });
  }

  it('gives the default look to a config saved before the aura existed', async () => {
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora' }));
    mount('inline');
    expect((await screen.findByTestId('orb-aura')).getAttribute('data-skin')).toBe('neural');
  });

  it('mounts nothing when the aura is turned off', async () => {
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'none' }));
    mount('inline');
    // Let the lazy chunk settle before asserting an absence.
    await waitFor(() => expect(document.querySelector('[data-orb-anchor]')).not.toBeNull());
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId('orb-aura')).toBeNull();
  });
});
