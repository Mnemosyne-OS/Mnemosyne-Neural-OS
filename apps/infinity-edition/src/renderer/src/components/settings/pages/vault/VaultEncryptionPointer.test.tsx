// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultEncryptionPointer.test.tsx — Vaults › Maintenance says whether the
 * vaults are encrypted on disk and opens Backup › Security, where it is set
 * (audit SH-12, 2026-11-14).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import VaultEncryptionPointer from './VaultEncryptionPointer';
import { setLang } from '../../../../i18n/useI18n';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../../lib/settingsDeepLink';

const status = () => (window.mnemo.vaultEncryption as unknown as { status: ReturnType<typeof vi.fn> }).status;
const data = (over: Record<string, unknown>) => ({ success: true, data: { armed: false, envelope: null, createdAt: null, osKeystoreAvailable: true, activationPending: false, ...over } });

let saved: unknown;
beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  consumeSettingsDeepLink();
  saved = status().getMockImplementation();
});
afterEach(() => {
  cleanup();
  status().mockImplementation(saved as never);
  consumeSettingsDeepLink();
});

async function stateShown(): Promise<HTMLElement> {
  render(<VaultEncryptionPointer />);
  const line = screen.getByTestId('vault-encryption-state');
  await waitFor(() => expect(line.getAttribute('data-state')).not.toBe('loading'));
  return line;
}

describe('the encryption card of Vaults › Maintenance', () => {
  it('says the vaults are encrypted when they are', async () => {
    status().mockResolvedValue(data({ armed: true }));
    expect((await stateShown()).textContent).toBe('The vaults are encrypted at rest.');
  });

  it('says they are in cleartext when nothing is armed', async () => {
    status().mockResolvedValue(data({}));
    expect((await stateShown()).textContent).toBe('The vaults are stored in cleartext on disk.');
  });

  it('says an activation was started and not finished', async () => {
    status().mockResolvedValue(data({ activationPending: true }));
    expect((await stateShown()).textContent).toBe('Activation started, not finished.');
  });

  it('🚨 a refusal or a bridge that throws says the state is unread, never « cleartext »', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    status().mockResolvedValue({ success: false, error: 'BOOM' });
    const line = await stateShown();
    expect(line.getAttribute('data-state')).toBe('unread');
    expect(line.getAttribute('role')).toBe('alert');
    cleanup();
    status().mockRejectedValue(new Error('gone'));
    expect((await stateShown()).getAttribute('data-state')).toBe('unread');
    err.mockRestore();
  });

  it('the button opens Backup & Restore › Security', async () => {
    status().mockResolvedValue(data({}));
    await stateShown();
    const open = screen.getByTestId('vault-encryption-open');
    expect(open.textContent).toContain('Backup & Restore › Security');
    fireEvent.click(open);
    expect(peekSettingsDeepLink()).toEqual({ page: 'backup', tab: 'security' });
  });
});
