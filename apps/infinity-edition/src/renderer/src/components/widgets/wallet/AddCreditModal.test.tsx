// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AddCreditModal.test.tsx — the "Add credit" chooser: what shows up while the
 * gate is being asked, what shows up when it cannot be reached, and that a
 * pack purchase reaches the browser exactly once, via the URL main built —
 * never one the renderer assembled itself.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AddCreditModal } from './AddCreditModal';
import { mockMnemo } from '../../../../../test/setup';
import { PURCHASE_CREDITS_KEY } from '../../gifts/giftWatchModel';

const t = (k: string) => k;

const PACKS_OFFER = {
  success: true,
  data: {
    enabled: true,
    license: null,
    packs: [
      { id: 'pack10', usdMicro: 10_000_000, url: 'https://pay.example/pack10' },
      { id: 'pack25', usdMicro: 25_000_000, url: 'https://pay.example/pack25' },
    ],
  },
};
const NO_OFFER = { success: true, data: { enabled: false, packs: [], license: null } };

async function mount() {
  const view = render(<AddCreditModal onClose={vi.fn()} t={t} />);
  await act(async () => { await Promise.resolve(); });
  return view;
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('while the gate has not answered yet', () => {
  it('shows the card tile as checking, not soon', async () => {
    let resolve!: (v: unknown) => void;
    mockMnemo.credits.purchaseOptions.mockReturnValue(new Promise(r => { resolve = r; }));
    render(<AddCreditModal onClose={vi.fn()} t={t} />);
    expect(screen.getByText('wallet.addCredit.checking')).toBeTruthy();
    await act(async () => { resolve(PACKS_OFFER); await Promise.resolve(); });
  });
});

describe('when the rail is off', () => {
  it('shows every tile as soon, disabled, none live', async () => {
    mockMnemo.credits.purchaseOptions.mockResolvedValue(NO_OFFER);
    await mount();
    // All three tiles (stripe/usdt/code) are dormant — none has been turned on.
    expect(screen.getAllByText('wallet.addCredit.soon')).toHaveLength(3);
    expect(screen.queryByText('$10')).toBeNull();
  });
});

describe('when the gate cannot be reached', () => {
  it('logs and degrades to the dormant tiles with an offline note, never throwing', async () => {
    mockMnemo.credits.purchaseOptions.mockRejectedValue(new Error('offline'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await mount();
    expect(screen.getAllByText('wallet.addCredit.soon')).toHaveLength(3);
    expect(screen.getByText('wallet.addCredit.offline')).toBeTruthy();
    expect(errSpy).toHaveBeenCalledWith(
      '[AddCreditModal] purchase options unavailable:', expect.any(Error),
    );
  });

  it('does not write a state update after the modal unmounts mid-fetch', async () => {
    let reject!: (e: unknown) => void;
    mockMnemo.credits.purchaseOptions.mockReturnValue(new Promise((_, r) => { reject = r; }));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<AddCreditModal onClose={vi.fn()} t={t} />);
    unmount();
    // The rejection lands after the component is gone; the `cancelled` guard
    // must stop it from touching state (React 18 would not throw either way,
    // but a stray console.error here would mean the guard was bypassed).
    await act(async () => { reject(new Error('too late')); await Promise.resolve(); });
    expect(errSpy).not.toHaveBeenCalled();
  });
});

describe('when packs are live', () => {
  beforeEach(() => { mockMnemo.credits.purchaseOptions.mockResolvedValue(PACKS_OFFER); });

  it('renders one button per pack, priced', async () => {
    await mount();
    expect(screen.getByText('$10')).toBeTruthy();
    expect(screen.getByText('$25')).toBeTruthy();
  });

  it('opens the confirm step without touching the browser yet', async () => {
    await mount();
    fireEvent.click(screen.getByText('$10'));
    expect(screen.getByText('wallet.addCredit.confirm.go')).toBeTruthy();
    expect(mockMnemo.openExternal).not.toHaveBeenCalled();
  });

  it('backing out of the confirm step is inert — no stamp, no browser call', async () => {
    await mount();
    fireEvent.click(screen.getByText('$10'));
    fireEvent.click(screen.getByText('wallet.addCredit.confirm.cancel'));
    expect(mockMnemo.openExternal).not.toHaveBeenCalled();
    expect(localStorage.getItem(PURCHASE_CREDITS_KEY)).toBeNull();
    // Back to the chooser, not stuck on the confirm panel.
    expect(screen.getByText('$10')).toBeTruthy();
  });

  it('going ahead opens the PACK-SPECIFIC url exactly once and stamps the checkout', async () => {
    await mount();
    fireEvent.click(screen.getByText('$25'));
    fireEvent.click(screen.getByText('wallet.addCredit.confirm.go'));
    expect(mockMnemo.openExternal).toHaveBeenCalledTimes(1);
    expect(mockMnemo.openExternal).toHaveBeenCalledWith('https://pay.example/pack25');
    // A local trace that a checkout was opened, not that it was paid.
    expect(localStorage.getItem(PURCHASE_CREDITS_KEY)).not.toBeNull();
  });

  it('returns to the chooser after going, so the panel cannot be resubmitted by staying open', async () => {
    await mount();
    fireEvent.click(screen.getByText('$10'));
    fireEvent.click(screen.getByText('wallet.addCredit.confirm.go'));
    expect(screen.queryByText('wallet.addCredit.confirm.go')).toBeNull();
  });
});
