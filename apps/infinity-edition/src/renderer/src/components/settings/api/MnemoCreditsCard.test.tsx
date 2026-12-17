// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemoCreditsCard.test.tsx — an unreachable gate is not a suspended account.
 *
 * Both rendered in the same alarming red. They are not the same claim: one is a
 * verdict the gate returned about what this person paid for, the other is a fact
 * about this laptop's network. The house rule everywhere else in this codebase is
 * that an unreachable probe is an UNKNOWN and never a failure verdict — telling a
 * paying customer in red that something is wrong with their account because their
 * wifi dropped is an accusation.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MnemoCreditsCard } from './MnemoCreditsCard';

/**
 * `waitFor` defaults to one wall-clock second, which the full suite's load can
 * eat on its own (see this suite's vitest.config note on raised budgets).
 */
const WAIT = { timeout: 8000 };

const status = vi.fn();

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  (window as unknown as { mnemo: unknown }).mnemo = { credits: { status } };
});

describe('MnemoCreditsCard — which failures are the account\'s fault', () => {
  it('paints a SUSPENDED account in the danger colour — that is a real verdict', async () => {
    status.mockResolvedValue({ success: true, data: { wallet: '0x1', status: 'suspended', grantedUsdMicro: 0, usedUsdMicro: 0 } });
    render(<MnemoCreditsCard />);
    const line = await screen.findByText(/Access suspended/i, undefined, WAIT);
    expect(line).toHaveStyle({ color: 'var(--accent-danger-text, #ff5555)' });
  });

  it('does NOT paint an unreachable gate in the danger colour', async () => {
    status.mockRejectedValue(new Error('ECONNREFUSED'));
    render(<MnemoCreditsCard />);
    const line = await screen.findByText(/unreachable/i, undefined, WAIT);
    expect(line).toHaveStyle({ color: 'var(--text-muted)' });
  });

  it('keeps an unknown code out of the account-verdict bucket too', async () => {
    status.mockResolvedValue({ success: false, error: 'GATEWAY_TIMEOUT' });
    render(<MnemoCreditsCard />);
    const line = await screen.findByText(/GATEWAY_TIMEOUT/, undefined, WAIT);
    expect(line).toHaveStyle({ color: 'var(--text-muted)' });
  });

  it('still names the account states the gate really answers', async () => {
    status.mockResolvedValue({ success: false, error: 'no_account' });
    render(<MnemoCreditsCard />);
    const line = await screen.findByText(/No credit on this wallet/i, undefined, WAIT);
    expect(line).toHaveStyle({ color: 'var(--accent-danger-text, #ff5555)' });
  });

  it('no grant, or nothing left: the packs are right in the card; a balance or a suspension: none', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    status.mockResolvedValue({ success: false, error: 'no_account' });
    const a = render(<MnemoCreditsCard />);
    expect(await screen.findByTestId('credits-card-packs', undefined, WAIT)).toBeInTheDocument();
    a.unmount();

    status.mockResolvedValue({ success: true, data: { wallet: '0x1', status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 5_000_000 } });
    const b = render(<MnemoCreditsCard />);
    expect(await screen.findByTestId('credits-card-packs', undefined, WAIT)).toBeInTheDocument();
    b.unmount();

    status.mockResolvedValue({ success: true, data: { wallet: '0x1', status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 1_000_000 } });
    const c = render(<MnemoCreditsCard />);
    await screen.findByText('$4.00', undefined, WAIT);
    expect(screen.queryByTestId('credits-card-packs')).toBeNull();
    c.unmount();

    status.mockResolvedValue({ success: true, data: { wallet: '0x1', status: 'suspended', grantedUsdMicro: 5_000_000, usedUsdMicro: 5_000_000 } });
    render(<MnemoCreditsCard />);
    await screen.findByText(/suspended/i, undefined, WAIT);
    expect(screen.queryByTestId('credits-card-packs'), 'buying does not lift a suspension').toBeNull();
    warn.mockRestore();
  });

  it('on the Credits tab the packs show beside a balance too; a suspension still gets none', async () => {
    status.mockResolvedValue({ success: true, data: { wallet: '0x1', status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 1_000_000 } });
    const a = render(<MnemoCreditsCard packs="always" />);
    await screen.findByText('$4.00', undefined, WAIT);
    expect(screen.getByTestId('credits-card-packs')).toBeInTheDocument();
    a.unmount();

    status.mockResolvedValue({ success: true, data: { wallet: '0x1', status: 'suspended', grantedUsdMicro: 5_000_000, usedUsdMicro: 1_000_000 } });
    render(<MnemoCreditsCard packs="always" />);
    await screen.findByText(/suspended/i, undefined, WAIT);
    expect(screen.queryByTestId('credits-card-packs')).toBeNull();
  });

  it('shows the balance when the gate answers with one', async () => {
    status.mockResolvedValue({
      success: true,
      data: { wallet: '0x1', status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 1_000_000 },
    });
    render(<MnemoCreditsCard />);
    await waitFor(() => expect(screen.getByText('$4.00')).toBeInTheDocument(), WAIT);
  });
});
