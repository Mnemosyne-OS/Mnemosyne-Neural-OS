// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GiftCelebration.test.tsx — what the panel claims, and what it refuses to.
 *
 * The number is the whole risk here. It has to be the MEASURED delta, because
 * a panel showing the new total would be congratulating someone for money that
 * was already theirs. And the wording has to never claim a gift, because the
 * app cannot tell one from a purchase.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GiftCelebration, { countProgress } from './GiftCelebration';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
});

describe('a licence arriving', () => {
  it('states the fact, and never says it was a gift', () => {
    render(<GiftCelebration event={{ kind: 'license', purchased: false }} onClose={() => {}} />);
    expect(screen.getByText('Your Engramm is active')).toBeTruthy();
    // 🚨 The app cannot tell a purchase from a present, so it claims neither.
    // Telling a paying customer they were given one is the failure to avoid.
    expect(screen.queryByText(/gift|given|offert/i)).toBeNull();
    expect(screen.queryByText(/thank you/i)).toBeNull();
  });

  it('thanks a buyer when the purchase is known', () => {
    render(<GiftCelebration event={{ kind: 'license', purchased: true }} onClose={() => {}} />);
    expect(screen.getByText('Your Engramm is active, thank you!')).toBeTruthy();
  });
});

describe('the count, at every clock the browser can hand it', () => {
  it('never goes below zero, whatever the frame timestamp says', () => {
    // 🚨 THE DEFECT THIS EXISTS FOR. A frame is stamped with the moment it
    // STARTED, which can precede the `performance.now()` taken when it was
    // requested, so the first tick legitimately gets a NEGATIVE elapsed.
    // Clamped only at the top, it rendered "+$-166.55".
    for (const elapsed of [-500, -1, 0]) {
      expect(countProgress(elapsed), String(elapsed)).toBe(0);
    }
  });

  it('never goes past one, and lands exactly on it', () => {
    expect(countProgress(900)).toBe(1);
    expect(countProgress(5000)).toBe(1);
  });

  it('rises, and eases rather than running straight', () => {
    const half = countProgress(450);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
    // Ease-out: past the halfway point in time, more than half the distance.
    expect(half).toBeGreaterThan(0.5);
    expect(countProgress(200)).toBeLessThan(countProgress(600));
  });

  it('answers a finished count for a clock it cannot read', () => {
    // Better a number that is right than an animation that never starts.
    expect(countProgress(Number.NaN)).toBe(1);
    expect(countProgress(100, 0)).toBe(1);
  });
});

describe('credits arriving', () => {
  it('shows the delta that arrived, and never a negative one', async () => {
    render(
      <GiftCelebration event={{ kind: 'credits', amountMicro: 5_000_000, purchased: false }} onClose={() => {}} />,
    );
    const panel = screen.getByTestId('gift-celebration');
    // 🚨 The frame timestamp is when that frame STARTED, which can precede the
    // `performance.now()` taken when it was requested. Clamped only at the top,
    // the first tick rendered "+$-166.55" — a negative amount, in the panel
    // whose whole job is to state a real one.
    expect(panel.textContent).not.toMatch(/\$-/);
    await waitFor(() => expect(screen.getByText('+$5.00')).toBeTruthy(), { timeout: 3000 });
    expect(panel.textContent).not.toMatch(/\$-/);
    expect(screen.getByText('Credits added')).toBeTruthy();
  });

  it('shows the right amount before anything animates', () => {
    // 🚨 The correct number is the DEFAULT. A window that is minimised or
    // otherwise not painting gets no frames, and the first version froze at
    // "+$0.00" there. The count is the enhancement, never the source of truth.
    render(
      <GiftCelebration event={{ kind: 'credits', amountMicro: 9_000_000, purchased: false }} onClose={() => {}} />,
    );
    expect(screen.getByText('+$9.00')).toBeTruthy();
  });

  it('thanks a buyer whose pack landed', async () => {
    render(
      <GiftCelebration event={{ kind: 'credits', amountMicro: 1_000_000, purchased: true }} onClose={() => {}} />,
    );
    await waitFor(() => expect(screen.getByText('Credits added, thank you!')).toBeTruthy());
    // The body points at where each cost can be read, not at how credits work.
    expect(screen.getByText(/cost of every action is listed in the wallet/)).toBeTruthy();
  });
});

describe('closing', () => {
  it('closes on the button, the overlay and Escape', async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <GiftCelebration event={{ kind: 'license', purchased: false }} onClose={onClose} />,
    );

    fireEvent.click(screen.getByText('Thanks'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('gift-celebration'));
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(<GiftCelebration event={{ kind: 'license', purchased: false }} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(3));
  });

  it('does not close itself', () => {
    // ⛔ Same rule as every other outcome panel: the human closes it. A box that
    // vanishes on a timer is indistinguishable from one that never appeared.
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<GiftCelebration event={{ kind: 'license', purchased: false }} onClose={onClose} />);
    vi.advanceTimersByTime(60_000);
    expect(onClose).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
