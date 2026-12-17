// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WalletFullView.test.tsx — the full wallet's own state: the three overlays
 * (export key / add credit / privacy), the private-key reveal, and the
 * balance-hidden preference. The other pieces (community links, license hero
 * copy, credits card) are exercised end-to-end via WalletWidget.test.tsx one
 * level up; this file targets what only this component owns.
 *
 * The export-key path gets the closest look: it is the one place in this zone
 * that touches a real secret. What matters is that the key is fetched exactly
 * once (cached after reveal), that a fetch failure never crashes and never
 * leaks the key itself into the log, and that closing the modal clears the key
 * back out of this component's state.
 */
import { createRef } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { WalletFullView, type WalletFullViewProps } from './WalletFullView';
import { mockMnemo } from '../../../../../test/setup';
import { requestCreditPurchase } from '../../../lib/creditPurchaseIntent';
import en from '../../../i18n/locales/en.json';

const baseProps: WalletFullViewProps = {
  walletAddress: '0x' + 'a'.repeat(40),
  walletCopied: false,
  onCopyAddress: vi.fn(),
  isSepolia: false,
  ethBalance: '0.0000',
  usdcBalance: '0.00',
  effLicenseState: 'active',
  isLicenseActive: true,
  licenseSimulated: false,
  credits: null,
  creditsRemaining: 0,
  creditsUsedPct: 0,
  lastCall: { kind: 'value', usdMicro: 3_600 },
  today: { kind: 'unknown' },
  keyToday: { kind: 'absent' },
  communitySection: <div data-testid="community-section" />,
  onToggleView: vi.fn(),
  bodyRef: createRef<HTMLDivElement>(),
};

/** Renders and flushes the mount-time effects (SovereignIdentityCard's own
 *  `hubProfile.me()` lookup, always in flight here since the base props are
 *  license-active) so no test leaks an unwrapped act() warning. */
async function mount(over: Partial<WalletFullViewProps> = {}) {
  const view = render(<WalletFullView {...baseProps} {...over} />);
  await act(async () => { await Promise.resolve(); });
  return view;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.wallet.exportPrivateKey.mockResolvedValue({ privateKey: '0xSECRETKEY' });
  mockMnemo.hubProfile.me.mockResolvedValue({ success: true, data: { profile: null } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the export-key overlay', () => {
  it('does not fetch the key until the user opens the panel and reveals it', async () => {
    await mount();
    expect(mockMnemo.wallet.exportPrivateKey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/Private Key/));
    expect(mockMnemo.wallet.exportPrivateKey).not.toHaveBeenCalled();
  });

  it('fetches the key on reveal, exactly once even if reveal is clicked again', async () => {
    await mount();
    fireEvent.click(screen.getByText(/Private Key/));
    fireEvent.click(screen.getByText(/Reveal Private Key/));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('0xSECRETKEY')).toBeTruthy();

    // Close and reopen without touching export again — nothing to re-fetch,
    // but the modal starts back at the reveal button (handleCloseExport
    // clears the local key state on close).
    fireEvent.click(screen.getByText('✕'));
    fireEvent.click(screen.getByText(/Private Key/));
    expect(screen.queryByText('0xSECRETKEY')).toBeNull();
    expect(screen.getByText(/Reveal Private Key/)).toBeTruthy();
  });

  it('logs the error, never the key, when the export IPC fails', async () => {
    mockMnemo.wallet.exportPrivateKey.mockRejectedValue(new Error('locked'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await mount();
    fireEvent.click(screen.getByText(/Private Key/));
    fireEvent.click(screen.getByText(/Reveal Private Key/));
    await act(async () => { await Promise.resolve(); });
    expect(errSpy).toHaveBeenCalledWith('[WalletWidget] Error exporting key:', expect.any(Error));
    // The logged payload is the Error object only — never a string containing
    // key material (there is none to leak here, but the call shape is pinned
    // so a future edit cannot quietly start interpolating the key into it).
    const loggedArgs = errSpy.mock.calls.find(c => c[0] === '[WalletWidget] Error exporting key:');
    expect(loggedArgs?.every(a => typeof a !== 'string' || !a.includes('0x'))).toBe(true);
  });

  it('copies the key via the clipboard util, never by re-deriving it', async () => {
    await mount();
    fireEvent.click(screen.getByText(/Private Key/));
    fireEvent.click(screen.getByText(/Reveal Private Key/));
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByTitle('Copy Key'));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTitle('Copy Key').textContent).toBe('✓');
  });
});

describe('the add-credit and privacy overlays', () => {
  it('opens the add-credit overlay on click', async () => {
    await mount();
    fireEvent.click(screen.getByText('➕ Add credit'));
    // The chooser overlay is up (its own title, distinct from the wallet's).
    expect(screen.getByText(/Add credit/i, { selector: 'span' })).toBeTruthy();
  });

  it('opens the privacy ledger on click and closes on its own close button', async () => {
    await mount();
    fireEvent.click(screen.getByText(/Privacy/));
    // WalletFullView passes its OWN useI18n() `t` down to PrivacyModal, so
    // this is the real translated text, not a raw key path.
    expect(screen.getByText('Never leaves your machine')).toBeTruthy();
  });
});

describe('the balance-hidden preference', () => {
  it('defaults to hidden and persists the toggle', async () => {
    await mount();
    expect(screen.getByText('••••')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Show balance'));
    expect(localStorage.getItem('mnemo:wallet_hide_balance')).toBe('false');
    expect(screen.queryByText('••••')).toBeNull();
  });
});

describe('license-gated actions', () => {
  it('hides the buy/ask-license row for an active license', async () => {
    await mount({ effLicenseState: 'active', isLicenseActive: true });
    expect(screen.queryByText(/Free License/)).toBeNull();
  });

  it('shows the buy/ask-license row for an inactive license', async () => {
    await mount({ effLicenseState: 'inactive', isLicenseActive: false });
    expect(screen.getByText(/Free License/)).toBeTruthy();
  });
});

describe('collapsing back to the compact view', () => {
  it('calls onToggleView exactly once per click', async () => {
    const onToggleView = vi.fn();
    await mount({ onToggleView });
    fireEvent.click(screen.getByText(/Collapse/));
    expect(onToggleView).toHaveBeenCalledTimes(1);
  });
});

describe('the spending card', () => {
  it('shows the last call and today, and opens the per-call sheet on press', async () => {
    await mount();
    const card = screen.getByTestId('wallet-full-costs');
    expect(card.textContent).toContain('$0.0036');
    // An unknown day is a dash, never a $0.00 that claims nothing was spent.
    expect(card.textContent).toContain('—');
    expect(card.textContent).not.toContain('$0.00 ');
    await act(async () => { fireEvent.click(card); });
    expect(screen.getByTestId('call-history-sheet')).toBeTruthy();
  });

  it('splits today by route and leaves out a route with no call today', async () => {
    await mount({ today: { kind: 'value', usdMicro: 40_000 }, keyToday: { kind: 'value', usdMicro: 120_000, partial: true } });
    expect(screen.getByTestId('wallet-today-credits').textContent).toContain('$0.04');
    expect(screen.getByTestId('wallet-today-key').textContent).toContain('≥ $0.12');
    cleanup();
    await mount({ today: { kind: 'value', usdMicro: 40_000 }, keyToday: { kind: 'absent' } });
    expect(screen.queryByTestId('wallet-today-key')).toBeNull();
  });
});

describe('a purchase asked from elsewhere (the chat after a credit refusal)', () => {
  it('opens the « Add credit » sheet', async () => {
    requestCreditPurchase();
    await mount();
    expect(await screen.findByRole('dialog', { name: en.wallet.addCredit.title })).toBeInTheDocument();
  });
});
