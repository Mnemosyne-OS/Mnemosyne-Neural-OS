// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardCalibrationCard.test.tsx — a calibration that heard only silence.
 *
 * 2026-11-14 (renvois-sans-lien): « The microphone returned silence: see the
 * microphone chosen in Settings › Voice » was prose. The refusal now comes
 * with a button to the Voice page's Listening tab, where the microphone is
 * picked and tested.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import GuardCalibrationCard from './GuardCalibrationCard';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../../lib/settingsDeepLink';

// The capture opens a microphone the test does not have: it answers at once and
// sends nothing. The verdict is the one a silent room gives.
vi.mock('../../../../lib/guard/guardCapture', () => ({
  GuardCaptureFailed: class extends Error { code = 'MIC_FAILED'; },
  startGuardCapture: vi.fn().mockResolvedValue({ deviceLabel: 'Mic A', stop: () => {} }),
}));
vi.mock('../../../../lib/guard/guardSignal', () => ({
  LevelWindows: class { push() { return []; } },
  calibrationFrom: () => ({ ok: false, reason: 'silent' }),
}));

afterEach(() => { cleanup(); consumeSettingsDeepLink(); vi.useRealTimers(); });

async function settings(): Promise<GuardSettings> {
  const res = await window.mnemo.guard.getSettings();
  return res.data!;
}

describe('GuardCalibrationCard', () => {
  it('silence heard: the refusal comes with a button to Voice, Listening tab', async () => {
    const s = await settings();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<GuardCalibrationCard settings={s} disabled={false} onMeasured={vi.fn()} />);

    await act(async () => { fireEvent.click(screen.getByTestId('guard-cal-start')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });

    expect(screen.getByRole('alert').textContent).toContain('returned silence');
    const open = screen.getByTestId('guard-cal-open-voice');
    expect(open.textContent).toBe('Voice');
    fireEvent.click(open);
    expect(peekSettingsDeepLink()).toEqual({ page: 'voice', tab: 'listen' });
  });
});
