// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The band over the onboarding walked again (lib/onboardingTour): it shows on
 * the tour only, and its button leads back to the board without the tour's
 * end (nothing saved). And the board under the tour: a fullscreen window is
 * released and the plane sleeps until the tour ends.
 *
 * 🪤 framer-motion is mocked to plain elements by test/setup.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const h = vi.hoisted(() => ({ setLang: vi.fn() }));

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: h.setLang, languages: {} }),
  setLang: h.setLang,
  currentLang: () => 'en',
  LANGUAGES: { en: { label: 'English' }, fr: { label: 'Français' } },
}));

import Onboarding from './Onboarding';
import { isPlaneOnScreen, setCanvasNeutralized, resetPlaneLookableForTests } from '../canvas/canvasPan';
import { WIDGET_MODE_EVENT } from '../../lib/keybindings';

const save = vi.fn();

beforeEach(() => {
  save.mockReset();
  localStorage.clear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      dialog: { selectFile: vi.fn(), selectFolder: vi.fn() },
      system: { restoreBackup: vi.fn() },
      profile: { get: vi.fn().mockResolvedValue({ userName: 'Tony' }), save },
      setup: { onProposal: () => () => {}, proposalShown: vi.fn(), proposalOutcome: vi.fn() },
    },
  });
});
afterEach(() => { cleanup(); setCanvasNeutralized(false); resetPlaneLookableForTests(); });

describe('Onboarding — the tour band', () => {
  it('is not shown on a first run', () => {
    render(<Onboarding onComplete={vi.fn()} />);
    expect(screen.queryByTestId('onboarding-tour-banner')).toBeNull();
  });

  it('shows on the tour, says nothing changes, and leads back to the board saving nothing', () => {
    const onComplete = vi.fn();
    render(<Onboarding tour onComplete={onComplete} />);
    expect(screen.getByTestId('onboarding-tour-banner').textContent).toContain('onboardingTour.bannerText');
    fireEvent.click(screen.getByTestId('onboarding-tour-exit'));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('releases the fullscreen window, then keeps the board asleep until the tour ends', () => {
    setCanvasNeutralized(true, 'settings');
    const modes: unknown[] = [];
    const onMode = (e: Event) => modes.push((e as CustomEvent).detail);
    window.addEventListener(WIDGET_MODE_EVENT, onMode);
    const { unmount } = render(<Onboarding tour onComplete={vi.fn()} />);
    window.removeEventListener(WIDGET_MODE_EVENT, onMode);
    expect(modes).toEqual([{ id: 'settings', mode: 'normal' }]);
    // The window left fullscreen: the board is still covered by the tour.
    setCanvasNeutralized(false);
    expect(isPlaneOnScreen()).toBe(false);
    unmount();
    expect(isPlaneOnScreen()).toBe(true);
  });

  it('leaves the board awake on a first run', () => {
    render(<Onboarding onComplete={vi.fn()} />);
    expect(isPlaneOnScreen()).toBe(true);
  });
});
