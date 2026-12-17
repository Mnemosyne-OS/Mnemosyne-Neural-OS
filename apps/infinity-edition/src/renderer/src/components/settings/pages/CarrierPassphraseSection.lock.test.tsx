// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CarrierPassphraseSection.lock.test.tsx — « Lock now » says what it closes and
 * asks first (2026-11-14, carrier-lock-now-no-warning), and the card tells the
 * page when the passphrase changed (security-encryption-blocked-and-stale).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CarrierPassphraseSection from './CarrierPassphraseSection';

const UNLOCKED = { passphraseSet: true, unlocked: true, machineTrusted: true, osKeystoreAvailable: true };
const NONE_YET = { passphraseSet: false, unlocked: true, machineTrusted: false, osKeystoreAvailable: true };

const original = window.mnemo.carrier.status;
beforeEach(() => { localStorage.setItem('mnemo_lang', 'en'); });
afterEach(() => { window.mnemo.carrier.status = original; vi.clearAllMocks(); });

describe('« Lock now »', () => {
  it('says what locking closes, and locks only once confirmed', async () => {
    window.mnemo.carrier.status = vi.fn().mockResolvedValue({ success: true, data: UNLOCKED });
    const lock = vi.mocked(window.mnemo.carrier.lock);
    render(<CarrierPassphraseSection />);

    expect((await screen.findByTestId('carrier-lock-explain')).textContent).toMatch(/stay closed until it is typed again/);
    fireEvent.click(screen.getByRole('button', { name: /Lock now/ }));
    expect(lock).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toMatch(/API keys and accounts/);
    fireEvent.click(within(dialog).getByRole('button', { name: /Lock now/ }));
    await waitFor(() => expect(lock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('on a trusted machine, says the lock lasts until the next start, and names the way to be asked each time', async () => {
    // Second pass: main forgets the key in memory and keeps the trust
    // (carrierKey.lockCarrier), so the next start opens everything without the passphrase.
    window.mnemo.carrier.status = vi.fn().mockResolvedValue({ success: true, data: UNLOCKED });
    render(<CarrierPassphraseSection />);

    expect((await screen.findByTestId('carrier-lock-explain')).textContent).toMatch(/or until the next start.*“Forget this machine”/);
    fireEvent.click(screen.getByRole('button', { name: /Lock now/ }));
    expect(screen.getByRole('dialog').textContent).toMatch(/or until the next start/);
  });

  it('on a machine that is not trusted, the lock holds until the passphrase is typed: no « next start »', async () => {
    window.mnemo.carrier.status = vi.fn().mockResolvedValue({ success: true, data: { ...UNLOCKED, machineTrusted: false } });
    render(<CarrierPassphraseSection />);

    const line = await screen.findByTestId('carrier-lock-explain');
    expect(line.textContent).toMatch(/stay closed until it is typed again\.$/);
    expect(line.textContent).not.toMatch(/next start/);
  });

  it('Cancel, or Escape, keeps the secrets open', async () => {
    window.mnemo.carrier.status = vi.fn().mockResolvedValue({ success: true, data: UNLOCKED });
    const lock = vi.mocked(window.mnemo.carrier.lock);
    render(<CarrierPassphraseSection />);

    fireEvent.click(await screen.findByRole('button', { name: /Lock now/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Lock now/ }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(lock).not.toHaveBeenCalled();
  });
});

describe('the page hears about a new passphrase', () => {
  it('calls onChanged once the passphrase is set', async () => {
    window.mnemo.carrier.status = vi.fn().mockResolvedValue({ success: true, data: NONE_YET });
    const onChanged = vi.fn();
    render(<CarrierPassphraseSection onChanged={onChanged} />);

    fireEvent.change(await screen.findByPlaceholderText('Choose a passphrase'), { target: { value: 'a long enough passphrase' } });
    fireEvent.change(screen.getByPlaceholderText('Type it again'), { target: { value: 'a long enough passphrase' } });
    fireEvent.click(screen.getByRole('button', { name: /Set the passphrase/ }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });
});
