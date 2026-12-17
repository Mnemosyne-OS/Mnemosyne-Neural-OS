// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Leaving Settings › Mail with unsaved changes asks first (doc 154 §8.1).
 *
 * The seam, mounted for real: the container, its rail, and the real Mail page
 * on the shared bridge mock. The three answers, a save that fails (the person
 * stays, the error is on the page), the ← close button, and the deep link.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import SettingsContent from './SettingsContent';
import { setLang } from '../../i18n/useI18n';
import { openSettingsAt, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../lib/settingsDeepLink';

const mail = () => (window.mnemo as unknown as { mail: Record<'status' | 'save' | 'verify', ReturnType<typeof vi.fn>> }).mail;

async function openMail(onClose: () => void = () => {}) {
  await act(async () => { render(<SettingsContent onClose={onClose} onReset={() => {}} />); });
  await act(async () => { fireEvent.click(screen.getByLabelText('Mail')); });
  await screen.findByTestId('mail-user');
}
const typeAddress = () => fireEvent.change(screen.getByTestId('mail-user'), { target: { value: 'tony@ex.com' } });
const goShortcuts = async () => { await act(async () => { fireEvent.click(screen.getByLabelText('Shortcuts')); }); };

beforeEach(() => {
  vi.clearAllMocks();
  // The link is module state: one left pending by a test would steer the next mount.
  consumeSettingsDeepLink();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  mail().status.mockResolvedValue({ success: true, data: { state: 'none', hasPassword: false } });
  mail().save.mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  consumeSettingsDeepLink();
});

describe('the Settings leave guard', () => {
  it('leaves without a word when nothing is modified', async () => {
    await openMail();
    await goShortcuts();
    expect(screen.queryByTestId('settings-leave-dialog')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('mail-settings')).toBeNull());
  });

  it('« Annuler » stays on Mail with the typed value intact', async () => {
    await openMail();
    typeAddress();
    await goShortcuts();
    expect(await screen.findByTestId('settings-leave-dialog')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByTestId('settings-leave-cancel')); });
    expect(screen.queryByTestId('settings-leave-dialog')).toBeNull();
    expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com');
    expect(mail().save).not.toHaveBeenCalled();
  });

  it('« Ne pas enregistrer » leaves and saves nothing', async () => {
    await openMail();
    typeAddress();
    await goShortcuts();
    await act(async () => { fireEvent.click(await screen.findByTestId('settings-leave-discard')); });
    await waitFor(() => expect(screen.queryByTestId('mail-settings')).toBeNull());
    expect(mail().save).not.toHaveBeenCalled();
  });

  it('« Enregistrer » saves what is on screen, then leaves', async () => {
    await openMail();
    typeAddress();
    fireEvent.change(screen.getByTestId('mail-password'), { target: { value: 'abcd' } });
    await goShortcuts();
    await act(async () => { fireEvent.click(await screen.findByTestId('settings-leave-save')); });
    await waitFor(() => expect(screen.queryByTestId('mail-settings')).toBeNull());
    expect(mail().save).toHaveBeenCalledTimes(1);
    expect(mail().save.mock.calls[0]![0]).toMatchObject({ password: 'abcd', account: { user: 'tony@ex.com' } });
  });

  it('🚨 a save that fails keeps the person on Mail, with the error', async () => {
    mail().save.mockResolvedValue({ success: false, error: 'BAD_IMAP' });
    await openMail();
    typeAddress();
    await goShortcuts();
    await act(async () => { fireEvent.click(await screen.findByTestId('settings-leave-save')); });
    await waitFor(() => expect(screen.queryByTestId('settings-leave-dialog')).toBeNull());
    expect(screen.getByTestId('mail-settings')).toBeTruthy();
    expect(screen.getByTestId('mail-saved').textContent).not.toBe('');
    expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com');
  });

  it('the ← close button asks too, and closes only on an answer that leaves', async () => {
    const onClose = vi.fn();
    await openMail(onClose);
    typeAddress();
    await act(async () => { fireEvent.click(screen.getByLabelText('Close')); });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(await screen.findByTestId('settings-leave-cancel')); });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByLabelText('Close')); });
    await act(async () => { fireEvent.click(await screen.findByTestId('settings-leave-discard')); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a deep link to another page asks before taking the person away', async () => {
    await openMail();
    typeAddress();
    await act(async () => { openSettingsAt({ page: 'agents' }); });
    expect(await screen.findByTestId('settings-leave-dialog')).toBeTruthy();
    expect(screen.getByTestId('mail-settings')).toBeTruthy();
  });

  it('🚨 « Annuler » drops the link that asked: a later visit is not steered by it', async () => {
    await openMail();
    typeAddress();
    // A payload link stays pending for its page; staying on Mail must not keep it.
    await act(async () => { openSettingsAt({ page: 'vaults', vaultPath: 'C:/Users/tony/notes' }); });
    expect(peekSettingsDeepLink()).not.toBeNull();
    await act(async () => { fireEvent.click(await screen.findByTestId('settings-leave-cancel')); });
    expect(screen.getByTestId('mail-settings')).toBeTruthy();
    expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com');
    expect(peekSettingsDeepLink()).toBeNull();
  });

  it('🚨 a search hit asks before leaving a modified page, as the rail does (§11.4)', async () => {
    await openMail();
    typeAddress();
    const search = screen.getByRole('searchbox', { name: 'Search settings' });
    fireEvent.change(search, { target: { value: 'shortcuts' } });
    // A page without tabs: the hit leaves through the search's own door, not a link.
    const hit = screen.getAllByRole('option').find(o => o.textContent?.includes('Shortcuts'));
    expect(hit, 'no « Shortcuts » line').toBeTruthy();
    await act(async () => { fireEvent.click(hit!); });
    expect(screen.getByTestId('mail-settings')).toBeTruthy();
    expect(await screen.findByTestId('settings-leave-dialog')).toBeTruthy();
    expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com');

    // Leaving without saving leaves Mail, and saves nothing.
    await act(async () => { fireEvent.click(screen.getByTestId('settings-leave-discard')); });
    await waitFor(() => expect(screen.queryByTestId('mail-settings')).toBeNull());
    expect(mail().save).not.toHaveBeenCalled();
  });

  it('🚨 a deep link to the page already open asks nothing: nothing is left (audit 2026-11-14)', async () => {
    await openMail();
    typeAddress();
    await act(async () => { openSettingsAt({ page: 'mail' }); });
    expect(screen.queryByTestId('settings-leave-dialog')).toBeNull();
    expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com');
    // A page-only link is served by being there: nothing stays pending.
    expect(peekSettingsDeepLink()).toBeNull();
  });
});
