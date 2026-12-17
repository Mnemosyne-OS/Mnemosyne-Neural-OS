// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The far view explained once after onboarding (doc 31 §14.14, Tony
 * 2026-10-16: « au premier démarrage débloque le canvas et affiche une modale
 * avec la souris qui explique la vue de loin »). Pinned: shown only when
 * queued (or forced in dev mode), closed for good by « Got it » or Escape, its
 * three gestures animated; and the end of onboarding's writer unlocks the board.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import FarViewIntro from './FarViewIntro';
import { doneFarViewIntro, farViewIntroPending, queueFarViewIntro } from './farViewIntroStore';
import { readCanvasUnlocked, writeCanvasUnlocked } from '../../theme/useCanvasUnlock';
import { DEV_FLAG_FAR_VIEW_INTRO, setDevFlag, setDevMode } from '../../lib/devMode';

beforeEach(() => {
  doneFarViewIntro();
  setDevFlag(DEV_FLAG_FAR_VIEW_INTRO, false);
  setDevMode(false);
});

describe('FarViewIntro', () => {
  it('shows nothing until it is queued', () => {
    render(<FarViewIntro />);
    expect(screen.queryByTestId('far-view-intro')).toBeNull();
  });

  it('shows once when queued, with its gestures animated, and « Got it » ends it for good', () => {
    render(<FarViewIntro />);
    act(() => { queueFarViewIntro(); });
    const dialog = screen.getByTestId('far-view-intro');
    expect(dialog.textContent).toContain('Ctrl + 9');
    expect(dialog.querySelectorAll('animate, animateTransform').length).toBeGreaterThan(3);
    fireEvent.click(screen.getByText('Got it'));
    expect(screen.queryByTestId('far-view-intro')).toBeNull();
    expect(farViewIntroPending()).toBe(false);
  });

  it('closes on Escape, for good', () => {
    queueFarViewIntro();
    render(<FarViewIntro />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('far-view-intro')).toBeNull();
    expect(farViewIntroPending()).toBe(false);
  });

  it('shows in dev mode with its switch on, and writes nothing', () => {
    render(<FarViewIntro />);
    act(() => { setDevMode(true); setDevFlag(DEV_FLAG_FAR_VIEW_INTRO, true); });
    expect(screen.getByTestId('far-view-intro')).toBeTruthy();
    expect(farViewIntroPending()).toBe(false);
  });
});

describe('the end of onboarding', () => {
  it('unlocks the board through the same flag the board reads', () => {
    writeCanvasUnlocked(false);
    expect(readCanvasUnlocked()).toBe(false);
    expect(writeCanvasUnlocked(true)).toBe(true);
    expect(readCanvasUnlocked()).toBe(true);
    writeCanvasUnlocked(false);
  });
});
