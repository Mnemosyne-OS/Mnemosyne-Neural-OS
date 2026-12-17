// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WalletWidget.test.tsx — community links render real brand logos.
 *
 * The Discord button used to show an emoji (💬); it now embeds an inline SVG
 * brand mark. A community button with an EMPTY url stays hidden, which is what
 * became of Reddit; X went the other way and got its account. These tests pin both directions.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { requestLicensePurchase, takeLicensePurchaseIntent } from '../../lib/licensePurchaseIntent';
import { createRef } from 'react';
import WalletWidget from './WalletWidget';
import { mockMnemo } from '../../../../test/setup';

const renderWidget = () => {
  // These specs assert the FULL wallet (license hero, credits, community links) —
  // that content lives in the 'full' view; the widget now defaults to a 'compact'
  // dashboard, so pin the full view here. (The compact summary is a separate view.)
  try { localStorage.setItem('mnemo:wallet_view', 'full'); } catch { /* ignore */ }
  return render(
    <WalletWidget
      id={'wallet' as never}
      initialX={0}
      initialY={0}
      zIndex={1}
      canvasRef={createRef<HTMLDivElement>()}
      others={[]}
      onFocus={vi.fn()}
      onClose={vi.fn()}
      onDragEnd={vi.fn()}
      onResizeEnd={vi.fn()}
      onGuide={vi.fn()}
    />,
  );
};

describe('WalletWidget community links', () => {
  beforeEach(() => {
    localStorage.clear();
    mockMnemo.wallet.get.mockResolvedValue({ address: null });
    mockMnemo.wallet.verifyLicense.mockResolvedValue({ success: true, verified: false });
    mockMnemo.openExternal.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders the Discord button with an SVG brand logo (no emoji)', async () => {
    renderWidget();

    const discordBtn = await screen.findByRole('button', { name: 'Discord' });

    expect(discordBtn.querySelector('svg')).not.toBeNull();
    expect(discordBtn.textContent).not.toContain('💬');
  });

  it('opens the X account, which is configured', async () => {
    renderWidget();

    await screen.findByText('Discord');
    fireEvent.click(screen.getByText('X'));
    expect(mockMnemo.openExternal).toHaveBeenCalledWith('https://x.com/MNEMOSYNE_OS');
  });

  it('opens the community URL via openExternal', async () => {
    renderWidget();

    fireEvent.click(await screen.findByText('Discord'));
    expect(mockMnemo.openExternal).toHaveBeenCalledWith('https://mnemosyne-os.io/discord');
  });

  it('hides the Reddit button while its URL is empty', async () => {
    // The Reddit link no longer leads to the community. Emptying the URL is
    // what hides it, the same mechanism the
    // X button has always used, so restoring it is one string.
    renderWidget();

    await screen.findByText('Discord');
    expect(screen.queryByText('Reddit')).toBeNull();
  });

  it('shows logo buttons in the licensed state too', async () => {
    mockMnemo.wallet.get.mockResolvedValue({ address: '0x' + 'a'.repeat(40) });
    mockMnemo.wallet.verifyLicense.mockResolvedValue({ success: true, verified: true });

    renderWidget();

    const discordBtn = await screen.findByRole('button', { name: 'Discord' });
    expect(discordBtn.querySelector('svg')).not.toBeNull();
  });
});

/**
 * License display persistence — a licensed user must NEVER see "NO LICENCE"
 * while the re-check is in flight (or offline); an unknown status shows the
 * pulsing ∞ "checking" hero instead of a premature verdict.
 */
describe('WalletWidget license display state', () => {
  const ADDRESS = '0x' + 'a'.repeat(40);

  beforeEach(() => {
    localStorage.clear();
    mockMnemo.wallet.get.mockResolvedValue({ address: ADDRESS });
    mockMnemo.wallet.verifyLicense.mockResolvedValue({ success: true, verified: false });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the checking state first, then the verdict, and persists it', async () => {
    let resolveVerify!: (v: unknown) => void;
    mockMnemo.wallet.verifyLicense.mockReturnValue(new Promise(r => { resolveVerify = r; }));

    renderWidget();

    expect(await screen.findByText('VERIFYING…')).toBeInTheDocument();
    expect(screen.queryByText('NO LICENCE')).toBeNull();
    expect(screen.queryByText('INFINITY EDITION')).toBeNull();

    resolveVerify({ success: true, verified: true });
    expect(await screen.findByText('INFINITY EDITION')).toBeInTheDocument();
    expect(localStorage.getItem('mnemo:wallet_license_status')).toBe('active');
  });

  it('trusts a persisted active license immediately (no flash while re-checking)', async () => {
    localStorage.setItem('mnemo:wallet_license_status', 'active');
    mockMnemo.wallet.verifyLicense.mockReturnValue(new Promise(() => {})); // never settles

    renderWidget();

    expect(await screen.findByText('INFINITY EDITION')).toBeInTheDocument();
    expect(screen.queryByText('NO LICENCE')).toBeNull();
    expect(screen.queryByText('VERIFYING…')).toBeNull();
  });

  it('keeps the persisted status when the check fails (offline boot)', async () => {
    localStorage.setItem('mnemo:wallet_license_status', 'active');
    mockMnemo.wallet.verifyLicense.mockRejectedValue(new Error('IPC dead'));

    renderWidget();

    expect(await screen.findByText('INFINITY EDITION')).toBeInTheDocument();
    expect(screen.queryByText('NO LICENCE')).toBeNull();
    expect(localStorage.getItem('mnemo:wallet_license_status')).toBe('active');
  });

  // 02/11: cache wiped with localStorage, main busy at boot → NO LICENCE for a holder.
  it('with no persisted verdict, a late check never becomes NO LICENCE, and is asked again', async () => {
    vi.useFakeTimers();
    try {
      mockMnemo.wallet.verifyLicense.mockReturnValueOnce(new Promise(() => {})); // first call never answers
      mockMnemo.wallet.verifyLicense.mockResolvedValue({ success: true, verified: true });
      renderWidget();
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      expect(screen.queryByText('NO LICENCE')).toBeNull();
      expect(screen.getByText('VERIFYING…')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      expect(screen.getByText('INFINITY EDITION')).toBeInTheDocument();
      expect(localStorage.getItem('mnemo:wallet_license_status')).toBe('active');
    } finally {
      vi.useRealTimers();
    }
  });

  it('downgrades to NO LICENCE only on a definitive negative verdict', async () => {
    localStorage.setItem('mnemo:wallet_license_status', 'active');
    mockMnemo.wallet.verifyLicense.mockResolvedValue({ success: true, verified: false });

    renderWidget();

    expect(await screen.findByText('NO LICENCE')).toBeInTheDocument();
    expect(localStorage.getItem('mnemo:wallet_license_status')).toBe('inactive');
  });
});

/** Founder-granted Infinity credits — shown only when the gate reports a grant. */
describe('WalletWidget Infinity credits', () => {
  const ADDRESS = '0x' + 'a'.repeat(40);

  beforeEach(() => {
    localStorage.clear();
    mockMnemo.wallet.get.mockResolvedValue({ address: ADDRESS });
    mockMnemo.wallet.verifyLicense.mockResolvedValue({ success: true, verified: true });
    mockMnemo.credits.status.mockResolvedValue({
      success: true,
      data: { wallet: ADDRESS, status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 1_500_000 },
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the granted credits with the remaining balance', async () => {
    renderWidget();

    expect(await screen.findByText(/Infinity Credits/)).toBeInTheDocument();
    expect(screen.getByText('$3.50')).toBeInTheDocument();
    expect(screen.getByText(/\$1\.50 used \/ \$5\.00/)).toBeInTheDocument();
  });

  it('hides the credits section when the wallet has no grant', async () => {
    mockMnemo.credits.status.mockResolvedValue({ success: false, error: 'no_account' });

    renderWidget();

    expect(await screen.findByText('INFINITY EDITION')).toBeInTheDocument();
    expect(screen.queryByText(/Infinity Credits/)).toBeNull();
  });

  it('flags a suspended grant', async () => {
    mockMnemo.credits.status.mockResolvedValue({
      success: true,
      data: { wallet: ADDRESS, status: 'suspended', grantedUsdMicro: 5_000_000, usedUsdMicro: 0 },
    });

    renderWidget();

    expect(await screen.findByText(/Infinity Credits/)).toBeInTheDocument();
    expect(screen.getByText('Access suspended by the founder.')).toBeInTheDocument();
  });
});

describe('WalletWidget, a license wall asked for the purchase', () => {
  beforeEach(() => {
    localStorage.clear();
    mockMnemo.wallet.get.mockResolvedValue({ address: null });
    mockMnemo.wallet.verifyLicense.mockResolvedValue({ success: true, verified: false });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('opens the full view, where the Buy button lives, without overwriting the compact choice', async () => {
    // Without this the Buy button never mounts, the request expires in silence,
    // and the Hub's 🔑 lands on a bare wallet (the press it exists to avoid).
    renderWidget();
    localStorage.setItem('mnemo:wallet_view', 'compact');
    cleanup();
    render(
      <WalletWidget
        id={'wallet' as never} initialX={0} initialY={0} zIndex={1}
        canvasRef={createRef<HTMLDivElement>()} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
    expect(screen.getByText(/⤢/)).toBeTruthy();
    await act(async () => { requestLicensePurchase(); });
    expect(screen.queryByText(/⤢/)).toBeNull();
    expect(localStorage.getItem('mnemo:wallet_view')).toBe('compact');
    takeLicensePurchaseIntent();
  });

  it("opens the confirmation in the full view even when the compact banner's Buy button was on screen", async () => {
    // The compact banner holds a Buy button too. The request is taken once:
    // had the banner's button taken it before the view turned, the full
    // view's button would have found nothing and no confirmation would open.
    mockMnemo.wallet.get.mockResolvedValue({ address: '0x1111111111111111111111111111111111111111' });
    mockMnemo.wallet.getBalance.mockResolvedValue({ ethBalance: '0', usdcBalance: '0' });
    mockMnemo.credits.status.mockResolvedValue({ success: false });
    mockMnemo.credits.purchaseOptions.mockResolvedValue({
      success: true,
      data: { enabled: true, packs: [], license: { usdMicro: 70_000_000, url: 'https://pay.example/x' } },
    });
    localStorage.setItem('mnemo_lang', 'en');
    localStorage.setItem('mnemo:wallet_view', 'compact');
    render(
      <WalletWidget
        id={'wallet' as never} initialX={0} initialY={0} zIndex={1}
        canvasRef={createRef<HTMLDivElement>()} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
    // The verdict lands, the banner sells the licence with its button.
    expect(await screen.findByTestId('wallet-promo')).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Buy the license/ })).toBeTruthy();

    await act(async () => { requestLicensePurchase(); });
    await act(async () => { await Promise.resolve(); });

    expect(screen.queryByTestId('wallet-promo')).toBeNull();
    expect(await screen.findByText('Continue')).toBeTruthy();
  });
});
