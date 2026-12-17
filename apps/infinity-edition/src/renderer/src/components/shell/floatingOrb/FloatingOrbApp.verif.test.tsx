// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SONDE de vérification (doc 156, passe du 2026-10-14) — laissée en place.
 *
 * P2 — the floating orb page with the REAL VoiceAssistant (the shipped tests
 * stub it). A press must mount the inline session, grow the window, put the
 * light next to the orb it centres on, and a spoken « ouvre mes notes » from
 * this window must leave through the relay with the detail the board expects.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/OrbAura', () => ({ default: (p: { skin: string }) => <canvas data-testid="orb-aura" data-skin={p.skin} /> }));

import FloatingOrbApp from './FloatingOrbApp';
import { requestVoiceAction } from '../../../lib/keybindings';

type Fn = { mockClear: () => void; mock: { calls: unknown[][] } };
const orbFloat = () => window.mnemo.orbFloat as unknown as Record<"state" | "set" | "expand" | "relay" | "focusMain" | "onChanged" | "onRelay", Fn>;

beforeEach(() => {
  for (const fn of Object.values(orbFloat())) fn.mockClear?.();
  localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'warp' }));
  // The orb with her words, whose window grows: under the « orb only » default
  // this passed only because the real session errs in jsdom and the error
  // brings the words back.
  localStorage.setItem('mnemo:orb_bare', 'false');
});

describe('P2 — the floating orb page with the real voice session', () => {
  it('a press mounts the real inline session, grows the window, lights the orb, and a spoken « ouvre » reaches the relay', async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { errors.push(String(a[0]).slice(0, 200)); });
    const { container } = render(<FloatingOrbApp />);
    fireEvent.click(container.querySelector('[data-orb-anchor]') as Element);
    await waitFor(() => expect(screen.getByTestId('pinned-orb-live')).toBeTruthy());
    // The real session draws its own orb, with the anchor the light centres on.
    await waitFor(() => expect(screen.getByTestId('pinned-orb-live').querySelector('[data-orb-anchor]')).not.toBeNull());
    expect(orbFloat().expand.mock.calls.at(-1)?.[0]).toBe('live');
    const aura = await screen.findByTestId('orb-aura');
    expect(aura.getAttribute('data-skin')).toBe('warp');
    expect(aura.parentElement?.querySelector('[data-orb-anchor]')).not.toBeNull();
    // A spoken « ouvre mes notes » dispatched on THIS window goes through main.
    await act(async () => { requestVoiceAction('notes'); });
    await waitFor(() => expect(window.mnemo.orbFloat.relay).toHaveBeenCalledWith('mnemo:voice-action', { actionId: 'notes', open: false }));
    console.log(`[P2] console.error during the session: ${errors.length}`, errors.slice(0, 4));
    spy.mockRestore();
  });
});
