// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GiftPreview.wiring.test.tsx — the CABLE, from the button to the panel.
 *
 * The model knows when to celebrate, the panel knows how, and the Developer
 * page has three buttons. Every piece being right while nothing is connected is
 * the failure this repo keeps paying for (doc 96 §11), and it is exactly what a
 * module-level bus invites: the emitter and the listener never meet in a type.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import DeveloperPage from '../settings/pages/DeveloperPage';
import GiftHost from './GiftHost';
import { POLL_MS } from './useGiftWatch';
import { __resetCreditBalanceStoreForTests } from '../../hooks/useCreditBalance';
import { writeLastCredits } from './giftWatchModel';

/** Both mounted, the way the shell mounts them: side by side, not nested. */
function mountBoth() {
  return render(<><GiftHost /><DeveloperPage /></>);
}

beforeEach(() => {
  vi.clearAllMocks();
  __resetCreditBalanceStoreForTests();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  // The watcher looks on mount. Nothing has ever been recorded here, so both
  // reads are FIRST looks and must raise nothing on their own.
  window.mnemo.license = {
    getStatus: vi.fn().mockResolvedValue({ success: true, data: { licensed: true, source: 'OFFLINE' } }),
  } as unknown as typeof window.mnemo.license;
  window.mnemo.credits.status = vi.fn().mockResolvedValue({
    success: true, data: { status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 0 },
  });
});

describe('the watcher subscribes to the balance main pushes; it never polls it', () => {
  /** Drive `n` licence polls, flushing the awaited read after each. */
  async function poll(n: number) {
    for (let i = 0; i < n; i++) {
      await act(async () => { vi.advanceTimersByTime(POLL_MS); });
      for (let k = 0; k < 4; k++) await act(async () => { await Promise.resolve(); });
    }
  }

  /** Capture the push listener the store attaches, as main would call it. */
  function capturePush() {
    let push: ((a: { success: boolean; data?: unknown; error?: string }) => void) | null = null;
    const unsubscribe = vi.fn();
    window.mnemo.credits.onBalanceChanged = vi.fn((cb) => { push = cb; return unsubscribe; });
    return { push: (a: { success: boolean; data?: unknown; error?: string }) => push!(a), unsubscribe };
  }

  it('asks for ONE snapshot at mount, then nothing more however long it runs', async () => {
    // doc 284 §10 line 3: this watcher used to ask the gate every five minutes
    // and on focus. Main owns the cadence now.
    vi.useFakeTimers();
    try {
      capturePush();
      const credits = vi.fn().mockResolvedValue({ success: false, error: 'no_account' });
      window.mnemo.credits.status = credits;

      await act(async () => { mountBoth(); });
      for (let k = 0; k < 4; k++) await act(async () => { await Promise.resolve(); });
      await poll(8);
      await act(async () => { window.dispatchEvent(new Event('focus')); });

      // 🚨 The assertion that has to BITE: with the old poll this is 1 + 8.
      expect(credits).toHaveBeenCalledTimes(1);
      // The licence half still polls on its own.
      expect((window.mnemo.license.getStatus as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a pushed grant raises the credits panel', async () => {
    const { push } = capturePush();
    writeLastCredits(5_000_000); // the figure recorded by an earlier session
    await act(async () => { mountBoth(); });
    expect(screen.queryByTestId('gift-celebration')).toBeNull();

    await act(async () => { push({ success: true, data: { wallet: '0x', status: 'active', grantedUsdMicro: 10_000_000, usedUsdMicro: 0 } }); });
    expect(await screen.findByText('Credits added')).toBeTruthy();
  });

  it('a pushed failure raises nothing and records nothing', async () => {
    const { push } = capturePush();
    writeLastCredits(5_000_000);
    await act(async () => { mountBoth(); });
    await act(async () => { push({ success: false, error: 'BALANCE_ERROR: fetch failed' }); });
    expect(screen.queryByTestId('gift-celebration')).toBeNull();
  });

  it('unmounting detaches the push listener', async () => {
    const { unsubscribe } = capturePush();
    const view = render(<GiftHost />);
    await act(async () => { await Promise.resolve(); });
    view.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('the dev preview reaches the real panel', () => {
  it('raises nothing on its own', async () => {
    await act(async () => { mountBoth(); });
    // 🎭 A licensed machine with a balance, seen for the FIRST time, has been
    // given nothing. Celebrating here would fire on every fresh install.
    expect(screen.queryByTestId('gift-celebration')).toBeNull();
  });

  it('shows the licence panel, with no claim of a purchase', async () => {
    await act(async () => { mountBoth(); });
    await act(async () => { fireEvent.click(screen.getByTestId('dev-gift-license')); });

    // The panel is behind a lazy boundary now, so it arrives with its chunk.
    expect(await screen.findByTestId('gift-celebration')).toBeTruthy();
    expect(screen.getByText('Your Engramm is active')).toBeTruthy();
    expect(screen.queryByText(/thank you/i)).toBeNull();
  });

  it('shows the bought variant, which is a different sentence', async () => {
    await act(async () => { mountBoth(); });
    await act(async () => { fireEvent.click(screen.getByTestId('dev-gift-bought')); });
    expect(await screen.findByText('Your Engramm is active, thank you!')).toBeTruthy();
  });

  it('shows the credits panel, counting to the stated example', async () => {
    await act(async () => { mountBoth(); });
    await act(async () => { fireEvent.click(screen.getByTestId('dev-gift-credits')); });

    expect(await screen.findByText('Credits added')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('+$5.00')).toBeTruthy(), { timeout: 3000 });
  });

  it('closes, and leaves nothing behind', async () => {
    await act(async () => { mountBoth(); });
    await act(async () => { fireEvent.click(screen.getByTestId('dev-gift-license')); });
    await screen.findByTestId('gift-celebration');
    await act(async () => { fireEvent.click(screen.getByText('Thanks')); });
    expect(screen.queryByTestId('gift-celebration')).toBeNull();
  });

  it('queues two, and shows them one at a time', async () => {
    // Both can land in the same look: a founder who grants credits and mints a
    // licence in the same minute. Two panels stacked would be unreadable.
    await act(async () => { mountBoth(); });
    await act(async () => {
      fireEvent.click(screen.getByTestId('dev-gift-license'));
      fireEvent.click(screen.getByTestId('dev-gift-credits'));
    });
    await screen.findByTestId('gift-celebration');
    expect(screen.getAllByTestId('gift-celebration')).toHaveLength(1);
    expect(screen.getByText('Your Engramm is active')).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByText('Thanks')); });
    expect(await screen.findByText('Credits added')).toBeTruthy();
  });
});
