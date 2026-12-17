// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureLearnCard.test.tsx — the gestures wanted at onboarding come back as a
 * modal to learn them in Settings › Gestures: 20 minutes after the first
 * board, or sooner at the first minute without mouse or keyboard. Once.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import GestureLearnCard from './GestureLearnCard';
import { readGestureLearnOffer, writeGestureLearnOffer } from '../../lib/gestureLearnOffer';
import { OPEN_SETTINGS_EVENT, peekSettingsDeepLink } from '../../lib/settingsDeepLink';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

type Mock = ReturnType<typeof vi.fn>;
const idle = (seconds: number) => (window.mnemo.system.idleSeconds as unknown as Mock).mockResolvedValue({ success: true, seconds });

beforeEach(() => { localStorage.clear(); idle(0); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const modal = () => screen.queryByTestId('gesture-learn-card');

describe('GestureLearnCard', () => {
  it('shows nothing when the gestures were not asked for', () => {
    render(<GestureLearnCard />);
    expect(modal()).toBeNull();
  });

  it('waits 20 minutes after the first board while the person is active, then comes', async () => {
    vi.useFakeTimers();
    writeGestureLearnOffer('pending');
    localStorage.setItem('mnemo:first_board_at', String(Date.now()));
    render(<GestureLearnCard />);
    await act(async () => { await vi.advanceTimersByTimeAsync(19 * 60_000); });
    expect(modal()).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(modal()).not.toBeNull();
  });

  it('comes sooner at the first minute without mouse or keyboard', async () => {
    vi.useFakeTimers();
    writeGestureLearnOffer('pending');
    localStorage.setItem('mnemo:first_board_at', String(Date.now()));
    idle(75);
    render(<GestureLearnCard />);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(modal()).not.toBeNull();
  });

  it('« Apprendre les gestes » opens Settings › Gestures and retires the offer', () => {
    writeGestureLearnOffer('pending');
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    render(<GestureLearnCard />);
    fireEvent.click(screen.getByTestId('gesture-learn-open'));
    window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
    expect(opened).toHaveBeenCalled();
    expect(peekSettingsDeepLink()?.page).toBe('gestures');
    expect(readGestureLearnOffer()).toBe('done');
    expect(modal()).toBeNull();
  });

  it('« Plus tard » retires it without opening anything', () => {
    writeGestureLearnOffer('pending');
    render(<GestureLearnCard />);
    fireEvent.click(screen.getByTestId('gesture-learn-dismiss'));
    expect(readGestureLearnOffer()).toBe('done');
    expect(modal()).toBeNull();
  });
});
