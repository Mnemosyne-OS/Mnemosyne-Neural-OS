// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbFaceStudio — the « Behind the orb » gallery. What is pinned: a pick is
 * saved and survives a look change, the live preview shows the chosen light
 * with a simulated voice, and 'none' takes the preview's voice switch away
 * (a switch that changes nothing on screen reads as a broken control).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../../../shell/voice/OrbAura', () => ({
  default: (p: { skin: string; demo?: boolean; still?: boolean }) =>
    p.skin === 'none' ? null : <canvas data-testid={p.still ? 'aura-thumb' : 'aura-live'} data-skin={p.skin} data-demo={String(!!p.demo)} />,
}));

import { OrbFaceStudio } from './OrbFaceStudio';
import { ORB_AURA_IDS, readOrbFace } from '../../../shell/voice/orbFaceConfig';

const t = (k: string) => k;

beforeEach(() => {
  localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'neural' }));
});

/** Unfolds « More settings », where everything but her look and her light lives. */
const openMore = () => fireEvent.click(screen.getByText('voice.faceMoreSettings'));

// [DOC-31 §14.14] Field 2026-10-16: « sans scroll », then « c'est fouillis, recentre tout
// et mets en secondaire ».
describe('OrbFaceStudio — the layout', () => {
  it('shows the preview, her look and the light behind her, and folds the rest', () => {
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    expect(screen.getByTestId('orb-studio-body').querySelector('[data-orb-anchor]')).not.toBeNull();
    expect(screen.getByText('voice.faceFamilyAura')).toBeTruthy();
    expect(screen.queryByText('voice.faceFull')).toBeNull();
    expect(screen.queryByText('voice.floatOrb.pinGroup')).toBeNull();
    openMore();
    expect(screen.getByText('voice.faceFull')).toBeTruthy();
    expect(screen.getAllByText('voice.floatOrb.pinGroup').length).toBeGreaterThan(0);
    // The settings take the galleries' place, so the studio never grows past the screen…
    expect(screen.queryByText('voice.faceFamilyAura')).toBeNull();
    // …and « Back » brings them back.
    fireEvent.click(screen.getByText('voice.faceBack'));
    expect(screen.getByText('voice.faceFamilyAura')).toBeTruthy();
    expect(screen.queryByText('voice.faceFull')).toBeNull();
  });

  it('shows one family at a time, opening on the one in use', () => {
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    // The stored look is an orb (aurora): the orbs show, the faces wait behind their tab.
    expect(screen.getByText('voice.facePreset.storm')).toBeTruthy();
    expect(screen.queryByText('voice.facePreset.kawaii')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'voice.faceFamilyFace' }));
    expect(screen.getByText('voice.facePreset.kawaii')).toBeTruthy();
    expect(screen.queryByText('voice.facePreset.storm')).toBeNull();
  });
});

describe('OrbFaceStudio — behind the orb', () => {
  it('shows one tile per look and the live preview speaking with the chosen one', () => {
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    expect(screen.getAllByTestId('aura-thumb')).toHaveLength(ORB_AURA_IDS.length - 1); // 'none' has no light to show
    const live = screen.getByTestId('aura-live');
    expect(live.getAttribute('data-skin')).toBe('neural');
    expect(live.getAttribute('data-demo')).toBe('true');
  });

  it('saves a pick, and a look picked afterwards keeps it', () => {
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    fireEvent.click(screen.getByText('voice.faceAura.corona'));
    expect(readOrbFace().aura).toBe('corona');
    expect(screen.getByTestId('aura-live').getAttribute('data-skin')).toBe('corona');
    fireEvent.click(screen.getByText('voice.facePreset.nebula'));
    expect(readOrbFace().skin).toBe('nebula');
    expect(readOrbFace().aura).toBe('corona');
  });

  it('turns the simulated voice off, and hides that switch when there is no light', () => {
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    openMore();
    fireEvent.click(screen.getByText('voice.faceAuraDemo'));
    expect(screen.getByTestId('aura-live').getAttribute('data-demo')).toBe('false');
    fireEvent.click(screen.getByText('voice.faceBack'));
    fireEvent.click(screen.getByText('voice.faceAura.none'));
    expect(screen.queryByTestId('aura-live')).toBeNull();
    openMore();
    expect(screen.queryByText('voice.faceAuraDemo')).toBeNull();
  });
});

describe('OrbFaceStudio — the light at rest', () => {
  it('saves « also at rest » and hides it when there is no light', () => {
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    openMore();
    expect(readOrbFace().auraAtRest).toBe(false);
    fireEvent.click(screen.getByText('voice.faceAuraRest'));
    expect(readOrbFace().auraAtRest).toBe(true);
    fireEvent.click(screen.getByText('voice.faceBack'));
    fireEvent.click(screen.getByText('voice.faceAura.none'));
    openMore();
    expect(screen.queryByText('voice.faceAuraRest')).toBeNull();
  });
});

describe('OrbFaceStudio — pin the orb above every app (doc 156)', () => {
  it('takes the orb out from the switch once main has answered', async () => {
    const set = window.mnemo.orbFloat.set as unknown as { mockClear: () => void };
    set.mockClear();
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    openMore();
    const out = screen.getByText('voice.floatOrb.toggle').closest('[role="radio"]') as HTMLButtonElement;
    await waitFor(() => expect(out.disabled).toBe(false));
    fireEvent.click(out);
    expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(true);
    await waitFor(() => expect(out.getAttribute('aria-checked')).toBe('true'));
  });
});

describe('OrbFaceStudio — when main cannot say where the orb is (verifier pass)', () => {
  it('keeps « on the screen » and « above every app » off while main is silent, never « Off »', () => {
    const state = window.mnemo.orbFloat.state as unknown as { mockReturnValueOnce: (v: unknown) => void };
    state.mockReturnValueOnce(new Promise(() => {}));
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    openMore();
    const radio = (key: string) => screen.getByText(key).closest('[role="radio"]') as HTMLButtonElement;
    expect(radio('voice.floatOrb.modeNone').disabled).toBe(false);
    expect(radio('voice.floatOrb.modeScreen').disabled).toBe(true);
    expect(radio('voice.floatOrb.toggle').disabled).toBe(true);
    expect(screen.queryByText('voice.floatOrb.stateUnreadable')).toBeNull(); // still asking
  });

  it('says it when main could not answer', async () => {
    const state = window.mnemo.orbFloat.state as unknown as { mockResolvedValueOnce: (v: unknown) => void };
    state.mockResolvedValueOnce({ success: false, error: 'boom' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<OrbFaceStudio open onClose={() => {}} t={t} />);
    openMore();
    expect(await screen.findByText('voice.floatOrb.stateUnreadable')).toBeTruthy();
    warn.mockRestore();
  });
});
