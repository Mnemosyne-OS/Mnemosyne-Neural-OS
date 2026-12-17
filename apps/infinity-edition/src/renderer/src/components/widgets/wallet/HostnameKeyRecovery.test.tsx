// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The form a renamed computer's owner uses to get the wallet key back. What it
 * must do: send the typed name as typed (main normalises it), say plainly when
 * the name does not open the key, and say the key was found when it was.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HostnameKeyRecovery } from './HostnameKeyRecovery';

const recover = () => window.mnemo.wallet.recoverWithHostname as ReturnType<typeof vi.fn>;

describe('HostnameKeyRecovery', () => {
  beforeEach(() => { recover().mockReset(); });

  it('sends the typed name, then says the key was found and calls back', async () => {
    recover().mockResolvedValue({ success: true, data: { recovered: ['licenceEncryptedPrivateKey'] } });
    const onRecovered = vi.fn();
    render(<HostnameKeyRecovery onRecovered={onRecovered} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'MacBook Air de Ada' } });
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy());
    expect(recover()).toHaveBeenCalledWith('MacBook Air de Ada');
    expect(onRecovered).toHaveBeenCalledOnce();
  });

  it('says the name does not open the key, and keeps the field for another try', async () => {
    recover().mockResolvedValue({ success: false, error: 'NO_MATCH' });
    render(<HostnameKeyRecovery />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'wrong' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toContain('does not open the key');
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('sends nothing for an empty name', () => {
    render(<HostnameKeyRecovery />);
    fireEvent.click(screen.getByRole('button'));
    expect(recover()).not.toHaveBeenCalled();
  });
});
