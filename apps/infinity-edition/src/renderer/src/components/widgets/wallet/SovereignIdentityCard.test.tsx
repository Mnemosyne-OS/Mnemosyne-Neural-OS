// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SovereignIdentityCard.test.tsx — claiming a pseudonym is a signed, permanent
 * on-chain action gated on an ACTIVE license. The card only hides the form for
 * an unlicensed wallet — enforcement is server-side — so what matters here is
 * that a hidden form is genuinely hidden, that the debounced availability
 * check cannot race the claim button into a false "ok", and that the gate's
 * two license-specific refusals never fall through to "invalid alias" (which
 * would blame the name for a problem that has nothing to do with it).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, screen, act, fireEvent } from '@testing-library/react';
import { SovereignIdentityCard } from './SovereignIdentityCard';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('a license not read yet', () => {
  it('🎭 says it is checking, never « locked », in both variants', () => {
    render(<SovereignIdentityCard isLicenseActive={null} />);
    expect(screen.queryByText('Pseudonym locked')).toBeNull();
    expect(screen.queryByPlaceholderText('your-name')).toBeNull();
    cleanup();
    render(<SovereignIdentityCard isLicenseActive={null} variant="inline" />);
    expect(screen.queryByText('Pseudonym locked')).toBeNull();
    expect(mockMnemo.hubProfile.me).not.toHaveBeenCalled();
  });
});

describe('an unlicensed wallet', () => {
  it('shows the locked state and never renders the claim form', async () => {
    render(<SovereignIdentityCard isLicenseActive={false} />);
    expect(screen.getByText('Pseudonym locked')).toBeTruthy();
    expect(screen.queryByPlaceholderText('your-name')).toBeNull();
    // Unlicensed never calls hubProfile.me — nothing to resolve for it.
    expect(mockMnemo.hubProfile.me).not.toHaveBeenCalled();
  });
});

describe('a licensed wallet with no pseudonym yet', () => {
  it('shows the claim form once the profile lookup resolves', async () => {
    mockMnemo.hubProfile.me.mockResolvedValue({ success: true, data: { profile: null } });
    render(<SovereignIdentityCard isLicenseActive={true} />);
    expect(await screen.findByPlaceholderText('your-name')).toBeTruthy();
  });

  it('🎭 a failed lookup says so, and never offers to claim a name it could not read', async () => {
    mockMnemo.hubProfile.me.mockRejectedValue(new Error('offline'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<SovereignIdentityCard isLicenseActive={true} />);
    expect(await screen.findByText('Could not load your hub profile')).toBeTruthy();
    expect(screen.queryByPlaceholderText('your-name')).toBeNull();
    expect(errSpy).toHaveBeenCalledWith('[SovereignIdentityCard] hubProfile.me failed:', expect.any(Error));
  });

  it('🎭 a refused lookup is not « no pseudonym » either', async () => {
    mockMnemo.hubProfile.me.mockResolvedValue({ success: false, error: 'WALLET_LOCKED' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<SovereignIdentityCard isLicenseActive={true} variant="inline" />);
    expect(await screen.findByText('Could not load your hub profile')).toBeTruthy();
    expect(screen.queryByPlaceholderText('your-name')).toBeNull();
  });

  it('🚨 a lookup that never answers stops saying « checking » after 15 s', async () => {
    vi.useFakeTimers();
    mockMnemo.hubProfile.me.mockReturnValue(new Promise(() => {}));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<SovereignIdentityCard isLicenseActive={true} />);
    expect(screen.getByText('Checking…')).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByText('Could not load your hub profile')).toBeTruthy();
  });

  it('shows the claimed pseudonym instead when one already exists', async () => {
    mockMnemo.hubProfile.me.mockResolvedValue({
      success: true,
      data: { profile: { alias: 'ada', wallet: '0x' + '1'.repeat(40), claimedAt: '2026-01-01T00:00:00.000Z' } },
    });
    render(<SovereignIdentityCard isLicenseActive={true} />);
    expect(await screen.findByText('@ada')).toBeTruthy();
    expect(screen.queryByPlaceholderText('your-name')).toBeNull();
  });
});

describe('the debounced availability check', () => {
  beforeEach(() => {
    mockMnemo.hubProfile.me.mockResolvedValue({ success: true, data: { profile: null } });
  });

  it('does not check on every keystroke — only after the debounce settles', async () => {
    vi.useFakeTimers();
    render(<SovereignIdentityCard isLicenseActive={true} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const input = screen.getByPlaceholderText('your-name');
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.change(input, { target: { value: 'ad' } });
    fireEvent.change(input, { target: { value: 'ada' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(mockMnemo.hubProfile.check).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mockMnemo.hubProfile.check).toHaveBeenCalledTimes(1);
    expect(mockMnemo.hubProfile.check).toHaveBeenCalledWith('ada');
  });

  it('the claim button stays disabled until the check comes back OK', async () => {
    let resolveCheck!: (v: unknown) => void;
    mockMnemo.hubProfile.check.mockReturnValue(new Promise(r => { resolveCheck = r; }));
    render(<SovereignIdentityCard isLicenseActive={true} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.change(screen.getByPlaceholderText('your-name'), { target: { value: 'ada' } });

    const claimBtn = () => screen.getByText('Reserve').closest('button') as HTMLButtonElement;
    // Typed, but the check has not resolved: no premature "ok".
    await act(async () => { await new Promise(r => setTimeout(r, 500)); });
    expect(claimBtn().disabled).toBe(true);

    await act(async () => {
      resolveCheck({ success: true, data: { valid: true, available: true } });
      await Promise.resolve();
    });
    expect(claimBtn().disabled).toBe(false);
  });

  it('shows taken, not ok, for an unavailable name — and disables the button', async () => {
    mockMnemo.hubProfile.check.mockResolvedValue({ success: true, data: { valid: true, available: false } });
    render(<SovereignIdentityCard isLicenseActive={true} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.change(screen.getByPlaceholderText('your-name'), { target: { value: 'ada' } });
    await act(async () => { await new Promise(r => setTimeout(r, 500)); });
    expect(screen.getByText(/Already taken/)).toBeTruthy();
    expect((screen.getByText('Reserve').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a failed check degrades to invalid, never a false ok', async () => {
    mockMnemo.hubProfile.check.mockRejectedValue(new Error('offline'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<SovereignIdentityCard isLicenseActive={true} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.change(screen.getByPlaceholderText('your-name'), { target: { value: 'ada' } });
    await act(async () => { await new Promise(r => setTimeout(r, 500)); });
    expect(errSpy).toHaveBeenCalledWith('[SovereignIdentityCard] hubProfile.check failed:', expect.any(Error));
    expect((screen.getByText('Reserve').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the claim button (double-submit guard)', () => {
  beforeEach(() => {
    mockMnemo.hubProfile.me.mockResolvedValue({ success: true, data: { profile: null } });
    mockMnemo.hubProfile.check.mockResolvedValue({ success: true, data: { valid: true, available: true } });
  });

  async function readyToClaim() {
    render(<SovereignIdentityCard isLicenseActive={true} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.change(screen.getByPlaceholderText('your-name'), { target: { value: 'ada' } });
    await act(async () => { await new Promise(r => setTimeout(r, 500)); });
  }

  it('never fires two claims for one in-flight request', async () => {
    let resolveClaim!: (v: unknown) => void;
    mockMnemo.hubProfile.claim.mockReturnValue(new Promise(r => { resolveClaim = r; }));
    await readyToClaim();
    const btn = screen.getByText('Reserve').closest('button') as HTMLButtonElement;
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await act(async () => {
      resolveClaim({ success: true, data: { profile: { alias: 'ada', wallet: '0x1', claimedAt: '2026-01-01T00:00:00.000Z' } } });
      await Promise.resolve();
    });
    expect(mockMnemo.hubProfile.claim).toHaveBeenCalledTimes(1);
  });

  it('shows the claimed name on success', async () => {
    mockMnemo.hubProfile.claim.mockResolvedValue({
      success: true, data: { profile: { alias: 'ada', wallet: '0x1', claimedAt: '2026-01-01T00:00:00.000Z' } },
    });
    await readyToClaim();
    fireEvent.click(screen.getByText('Reserve'));
    expect(await screen.findByText('@ada')).toBeTruthy();
  });

  it('reflects a wallet that already had an alias, even on a non-success response', async () => {
    // The gate's "wallet_has_alias" shape: not `success`, but a profile is
    // still attached — the UI must not read this as a failed claim.
    mockMnemo.hubProfile.claim.mockResolvedValue({
      success: false, error: 'wallet_has_alias',
      data: { profile: { alias: 'existing', wallet: '0x1', claimedAt: '2026-01-01T00:00:00.000Z' } },
    });
    await readyToClaim();
    fireEvent.click(screen.getByText('Reserve'));
    expect(await screen.findByText('@existing')).toBeTruthy();
  });

  it('shows the WALLET_LOCKED reason, not a generic failure', async () => {
    mockMnemo.hubProfile.claim.mockResolvedValue({ success: false, error: 'WALLET_LOCKED' });
    await readyToClaim();
    fireEvent.click(screen.getByText('Reserve'));
    expect(await screen.findByText('No sovereign wallet available to sign the submission. Set up your wallet first.')).toBeTruthy();
  });

  it('never blames the ALIAS for a license_required refusal', async () => {
    mockMnemo.hubProfile.claim.mockResolvedValue({ success: false, error: 'license_required' });
    await readyToClaim();
    fireEvent.click(screen.getByText('Reserve'));
    expect(await screen.findByText(/needs an active license/)).toBeTruthy();
    expect(screen.queryByText(/3–20 chars/)).toBeNull();
  });

  it('never blames the ALIAS for a license_unavailable (chain unreachable) refusal', async () => {
    mockMnemo.hubProfile.claim.mockResolvedValue({ success: false, error: 'license_unavailable' });
    await readyToClaim();
    fireEvent.click(screen.getByText('Reserve'));
    expect(await screen.findByText(/Your name is still free/)).toBeTruthy();
  });

  it('reads alias_taken as taken, and anything else as invalid', async () => {
    mockMnemo.hubProfile.claim.mockResolvedValue({ success: false, error: 'alias_taken' });
    await readyToClaim();
    fireEvent.click(screen.getByText('Reserve'));
    expect(await screen.findByText(/Already taken/)).toBeTruthy();
  });

  it('surfaces a THROWN claim as an error, never swallowing it', async () => {
    mockMnemo.hubProfile.claim.mockRejectedValue(new Error('network down'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await readyToClaim();
    fireEvent.click(screen.getByText('Reserve'));
    expect(await screen.findByText('Could not load your hub profile')).toBeTruthy();
    expect(errSpy).toHaveBeenCalledWith('[SovereignIdentityCard] hubProfile.claim failed:', expect.any(Error));
  });
});
