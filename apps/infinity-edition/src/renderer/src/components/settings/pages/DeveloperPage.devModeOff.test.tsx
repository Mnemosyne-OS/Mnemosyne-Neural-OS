// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DeveloperPage.devModeOff.test.tsx — turning developer mode off turns its
 * switches off (2026-11-14, dev-flags-survive-dev-mode-off).
 *
 * The button used to remove the mode's own key only. Every switch stayed in
 * localStorage, read by places that never look at the mode: the voice A/B kept
 * paying two extra cloud calls per turn, and the chat kept its « no
 * intelligence » screen, with the page that switches them off now hidden.
 *
 * Second pass: the clearing lives in `setDevMode(false)` (any way of turning the
 * mode off), and the switches checked here are read from the module's own
 * exports, so a flag left out of `DEV_SWITCHES` fails instead of passing unseen.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DeveloperPage from './DeveloperPage';
import * as devMode from '../../../lib/devMode';

const { isDevMode, setDevMode, getDevFlag, setDevFlag, DEV_FLAG_VOICE_THINKING_AB, DEV_FLAG_HUB_ADVISORY } = devMode;

/** Every DEV_FLAG_* the module exports: one added later is checked without editing this list. */
const EVERY_FLAG: string[] = Object.entries(devMode)
  .filter(([name, value]) => name.startsWith('DEV_FLAG_') && typeof value === 'string')
  .map(([, key]) => key as string);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});

describe('turning developer mode off', () => {
  it('turns off every switch the module declares, the paid voice A/B included', () => {
    setDevMode(true);
    for (const key of EVERY_FLAG) localStorage.setItem(key, key === DEV_FLAG_HUB_ADVISORY ? '2' : '1');
    render(<DeveloperPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Turn off developer mode' }));

    expect(isDevMode()).toBe(false);
    // Nine today: a module read as empty would make the next line prove nothing.
    expect(EVERY_FLAG.length).toBeGreaterThanOrEqual(9);
    expect(EVERY_FLAG.filter(key => localStorage.getItem(key) !== null)).toEqual([]);
    // The journal says when the paid A/B stopped.
    expect(window.mnemo.logs.note).toHaveBeenCalledWith(expect.stringContaining('switched OFF'));
  });

  it('clears them whatever turns the mode off, not only this page', () => {
    setDevMode(true);
    setDevFlag(DEV_FLAG_VOICE_THINKING_AB, true);

    setDevMode(false);

    expect(getDevFlag(DEV_FLAG_VOICE_THINKING_AB)).toBe(false);
  });

  it('turns the personal interface off too, which main keeps (lot 6)', () => {
    setDevMode(true);
    setDevMode(false);
    expect(window.mnemo.customInterface.set).toHaveBeenCalledWith({ enabled: false });
  });

  it('turning the mode ON leaves the personal interface alone', () => {
    setDevMode(true);
    expect(window.mnemo.customInterface.set).not.toHaveBeenCalled();
  });

  it('says on the row that it switches them off', () => {
    render(<DeveloperPage />);
    expect(screen.getByText(/turns them all off/)).toBeTruthy();
  });
});
