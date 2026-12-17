// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepGestures.test.tsx — « Les gestes » (Tony, 30/10): off unless picked, and
 * picking them never switches the camera on here: it leaves an offer for the
 * board to learn them in Settings › Gestures.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StepGestures from './StepGestures';
import GesturesStage from '../GesturesStage';
import { readGestureLearnOffer } from '../../../lib/gestureLearnOffer';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
  currentLang: () => 'en',
}));

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });
afterEach(() => cleanup());

describe('StepGestures', () => {
  it('is off unless picked, and continuing then leaves no offer', () => {
    const onNext = vi.fn();
    render(<StepGestures onNext={onNext} />);
    expect(screen.getByTestId('gestures-pick').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('gestures-continue'));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(readGestureLearnOffer()).toBeNull();
  });

  it('picked: the camera stays off, and the board will offer to learn them', () => {
    const onNext = vi.fn();
    render(<StepGestures onNext={onNext} />);
    fireEvent.click(screen.getByTestId('gestures-pick'));
    fireEvent.click(screen.getByTestId('gestures-continue'));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(window.mnemo.gesture.set).not.toHaveBeenCalled();
    expect(readGestureLearnOffer()).toBe('pending');
  });
});

describe('GesturesStage', () => {
  it('draws the skeleton demo, never a camera', () => {
    const { container } = render(<GesturesStage enabled={false} />);
    expect(screen.getByTestId('gestures-skeleton-demo')).toBeTruthy();
    expect(container.querySelector('video')).toBeNull();
    // 21 joints, one hand in the first scene.
    expect(container.querySelectorAll('circle').length).toBe(21);
  });
});
