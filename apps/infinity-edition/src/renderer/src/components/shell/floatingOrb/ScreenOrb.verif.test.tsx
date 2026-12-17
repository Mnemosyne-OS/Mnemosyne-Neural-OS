// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SONDE de vérification (doc 156, passe du 2026-10-14) — laissée en place.
 *
 * P1 — the screen orb's own menu while main has not said whether the floating
 * orb is out. Its sisters (OrbPinMenu, the studio radios) disable the choice
 * until then. Does this door follow the same rule?
 *
 * P5 — the screen orb pressed while the chat window's spoken session already
 * runs in the same window: one microphone per window, so the press must take
 * the session over (voiceSession), never run two.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

import ScreenOrb from './ScreenOrb';
import { readScreenOrb, writeScreenOrb } from './screenOrbStore';
import { claimVoiceSession, onVoiceTakeover, releaseVoiceSession, voiceSessionOwner } from '../voice/voiceSession';

type Fn = { mockClear: () => void; mockReturnValueOnce: (v: unknown) => void; mock: { calls: unknown[][] } };
const orbFloat = () => window.mnemo.orbFloat as unknown as Record<"state" | "set" | "expand" | "relay" | "focusMain" | "onChanged" | "onRelay", Fn>;

beforeEach(() => {
  localStorage.removeItem('mnemo:orb_screen');
  for (const fn of Object.values(orbFloat())) fn.mockClear?.();
});

describe('P1 — the screen orb menu while main is silent', () => {
  it('« take the orb out » with main never answering: the orb must not vanish without the other one opening', async () => {
    orbFloat().state.mockReturnValueOnce(new Promise(() => {})); // main never answers
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    fireEvent.contextMenu(screen.getByTestId('screen-orb').querySelector('[data-orb-anchor]') as Element);
    const items = screen.getAllByRole('menuitem') as HTMLButtonElement[];
    const disabled = items.map(i => i.disabled);
    fireEvent.click(items[1] as Element); // « take out »
    await new Promise(r => setTimeout(r, 0));
    const screenGone = screen.queryByTestId('screen-orb') === null;
    const floatingAsked = orbFloat().set.mock.calls.some(c => c[0] === true);
    console.log(`[P1] disabled=${JSON.stringify(disabled)} screenGone=${screenGone} floatingAsked=${floatingAsked} stored.open=${readScreenOrb().open}`);
    // The sisters' rule: either the choice is off, or the screen orb stays until the floating one is asked for.
    expect(disabled[1] || !screenGone || floatingAsked).toBe(true);
  });
});

describe('P5 — one microphone per window', () => {
  it('pressing the screen orb takes the session over from the chat window', async () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    claimVoiceSession('chat-canvas');
    const takeovers: string[] = [];
    const off = onVoiceTakeover(o => takeovers.push(o));
    render(<ScreenOrb />);
    fireEvent.click(screen.getByTestId('screen-orb').querySelector('[data-orb-anchor]') as Element);
    await waitFor(() => expect(screen.getByTestId('pinned-orb-live')).toBeTruthy());
    await waitFor(() => expect(voiceSessionOwner()).toBe('screen-orb'));
    console.log(`[P5] takeovers=${JSON.stringify(takeovers)} owner=${voiceSessionOwner()}`);
    expect(takeovers).toContain('screen-orb');
    off();
    releaseVoiceSession('screen-orb');
  });
});
