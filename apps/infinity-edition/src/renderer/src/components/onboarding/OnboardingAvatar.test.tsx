// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OnboardingAvatar.test.tsx — the finale shows the face picked (Tony, 30/10:
 * « les avatars switch pas »): drawn flat in the middle of the ring, a second
 * click on it goes back to the brain alone.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import OnboardingAvatar from './OnboardingAvatar';
import { AVATAR_FAMILIES } from './avatarFamilies';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));
vi.mock('../canvas/brain/BrainBackdrop', () => ({ default: () => null }));
vi.mock('./BrainArcs', () => ({ default: () => null }));
vi.mock('../widgets/avatarStudio/FaceThumb', () => ({
  FaceThumbById: ({ face }: { face: string }) => <span data-testid="face-thumb">{face}</span>,
}));

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

const firstFace = () => AVATAR_FAMILIES[0]!.faces[0]!;
const preview = () => screen.queryByTestId('onboarding-face-preview');

describe('OnboardingAvatar finale', () => {
  it('shows no face in the middle before one is picked', () => {
    render(<OnboardingAvatar finale />);
    expect(preview()).toBeNull();
  });

  it('shows the face picked in the middle, and the brain again on a second click', () => {
    render(<OnboardingAvatar finale />);
    const tile = screen.getByRole('radio', { name: `profile.face.${firstFace()}` });
    fireEvent.click(tile);
    expect(preview()?.textContent).toBe(firstFace());
    // Its 3D scene comes over the flat preview, layered on the brain, never replacing it.
    expect(screen.getByTestId('onboarding-face-scene')).toBeTruthy();
    fireEvent.click(tile);
    expect(preview()).toBeNull();
    expect(screen.queryByTestId('onboarding-face-scene')).toBeNull();
  });

  it('never shows a face outside the finale', () => {
    render(<OnboardingAvatar />);
    expect(preview()).toBeNull();
  });
});
