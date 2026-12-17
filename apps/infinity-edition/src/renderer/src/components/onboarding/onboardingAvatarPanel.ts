// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * onboardingAvatarPanel — when the full-screen onboarding has room for its
 * stage beside the steps, and how wide the steps' column is then (doc 192 §2).
 * Apart from the stage component so that file exports a component only
 * (Fast Refresh).
 *
 * @module components/onboarding/onboardingAvatarPanel
 */
import { useEffect, useState } from 'react';

/**
 * Under this window width the stage is not drawn: the widest step card
 * (960 px) and the rail must still fit, and the step is what the person came
 * to do.
 */
const MIN_WINDOW_W = 1100;

/** The steps' column beside the stage: half the window, within what a step card needs. */
export function stepsColumnWidth(windowWidth: number): number {
  return Math.round(Math.min(1120, Math.max(640, windowWidth * 0.52)));
}

/** Whether the stage is drawn, followed as the window is resized. */
export function useAvatarPanelShown(): boolean {
  const [wide, setWide] = useState(() => window.innerWidth >= MIN_WINDOW_W);
  useEffect(() => {
    const onResize = () => setWide(window.innerWidth >= MIN_WINDOW_W);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return wide;
}
