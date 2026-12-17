// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The briefing's settings (doc 154 lot 3): off by default, an hour already
 * past today starts tomorrow, and Telegram takes two gestures.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DailyAssistantSettings from './DailyAssistantSettings';
import { readDailyPrefs, readGivenDay, readSkippedDay, resetDailyPrefs, writeGivenDay } from '../../widgets/agenda/dailyPrefs';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';
import en from '../../../i18n/locales/en.json';

beforeEach(() => {
  localStorage.clear();
  resetDailyPrefs();
});

// MAIL-1 (2026-11-14): the briefing card never spoke of mail, and the box that
// puts the inbox in the briefing lives on Settings › Mail.
describe('DailyAssistantSettings — the mail line of the briefing (MAIL-1)', () => {
  const status = () => (window.mnemo.mail as unknown as { status: ReturnType<typeof vi.fn> }).status;
  const account = {
    preset: 'gmail', imap: { host: 'imap.gmail.com', port: 993, security: 'tls' }, smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' },
    user: 'someone@example.com', inBriefing: true,
  };

  it('says the inbox is in the briefing, and its button opens Settings › Mail', async () => {
    status().mockResolvedValueOnce({ success: true, data: { state: 'ok', hasPassword: true, account } });
    render(<DailyAssistantSettings />);
    await waitFor(() => expect(screen.getByTestId('briefing-mail-state').textContent).toBe(en.briefing.settingsMailIn));
    fireEvent.click(screen.getByTestId('briefing-mail-open'));
    expect(peekSettingsDeepLink()?.page).toBe('mail');
    consumeSettingsDeepLink();
  });

  it('a box left unticked reads « not included »; a status that could not be read is said as such', async () => {
    status().mockResolvedValueOnce({ success: true, data: { state: 'ok', hasPassword: true, account: { ...account, inBriefing: false } } });
    const { unmount } = render(<DailyAssistantSettings />);
    await waitFor(() => expect(screen.getByTestId('briefing-mail-state').textContent).toBe(en.briefing.settingsMailOut));
    unmount();

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    status().mockResolvedValueOnce({ success: false, error: 'STORE_UNREADABLE' });
    render(<DailyAssistantSettings />);
    await waitFor(() => expect(screen.getByTestId('briefing-mail-state').textContent).toBe(en.briefing.settingsMailUnread));
    warn.mockRestore();
  });

  // What main really answers for an account file it cannot read (mailHandlers.ts:79):
  // a success carrying state « unreadable », not a failure.
  it('an account file main could not read is said as such, never as « no account »', async () => {
    status().mockResolvedValueOnce({ success: true, data: { state: 'unreadable', hasPassword: false } });
    render(<DailyAssistantSettings />);
    await waitFor(() => expect(screen.getByTestId('briefing-mail-state').textContent).toBe(en.briefing.settingsMailUnread));
    expect(screen.getByTestId('briefing-mail-state').textContent).not.toBe(en.briefing.settingsMailNone);
  });

  // Main saves an account without its app password, and reads no inbox without one
  // (NO_PASSWORD): a ticked box is then not « included ».
  it('a ticked box on an account saved without its app password says what is missing, with the button', async () => {
    status().mockResolvedValueOnce({ success: true, data: { state: 'ok', hasPassword: false, account } });
    render(<DailyAssistantSettings />);
    await waitFor(() => expect(screen.getByTestId('briefing-mail-state').textContent).toBe(en.briefing.settingsMailNoPassword));
    expect(screen.getByTestId('briefing-mail-state').textContent).not.toBe(en.briefing.settingsMailIn);
    fireEvent.click(screen.getByTestId('briefing-mail-open'));
    expect(peekSettingsDeepLink()?.page).toBe('mail');
    consumeSettingsDeepLink();
  });
});

describe('DailyAssistantSettings', () => {
  it('is off by default, and switching on offers an hour', () => {
    render(<DailyAssistantSettings />);
    const on = screen.getByTestId('briefing-on') as HTMLInputElement;
    expect(on.checked).toBe(false);
    expect(screen.queryByTestId('briefing-time')).toBeNull();
    fireEvent.click(on);
    expect(readDailyPrefs().briefingTime).toBe('08:00');
    fireEvent.change(screen.getByTestId('briefing-time'), { target: { value: '23:59' } });
    expect(readDailyPrefs().briefingTime).toBe('23:59');
  });

  it('🚨 switched on at 15:00 then set to 15:02: the skip is cleared, today is still due', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 14, 15, 0));
    try {
      render(<DailyAssistantSettings />);
      fireEvent.click(screen.getByTestId('briefing-on'));
      expect(readSkippedDay()).toBe('2026-10-14');
      fireEvent.change(screen.getByTestId('briefing-time'), { target: { value: '15:02' } });
      expect(readSkippedDay()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a briefing already delivered today is never undone by the setting', () => {
    writeGivenDay('2026-10-14');
    render(<DailyAssistantSettings />);
    fireEvent.click(screen.getByTestId('briefing-on'));
    fireEvent.change(screen.getByTestId('briefing-time'), { target: { value: '23:59' } });
    expect(readGivenDay()).toBe('2026-10-14');
  });

  it('🚨 Telegram stays greyed until the person confirms the text leaves the machine', () => {
    render(<DailyAssistantSettings />);
    const sw = screen.getByTestId('briefing-telegram') as HTMLInputElement;
    expect(sw.disabled).toBe(true);
    fireEvent.click(screen.getByTestId('briefing-telegram-consent'));
    expect(readDailyPrefs().telegramConsentAt).not.toBeNull();
    expect((screen.getByTestId('briefing-telegram') as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId('briefing-telegram'));
    expect(readDailyPrefs().briefingTelegram).toBe(true);
    // Taking the confirmation back turns the switch off.
    fireEvent.click(screen.getByTestId('briefing-telegram-consent'));
    expect(readDailyPrefs().briefingTelegram).toBe(false);
  });

  it('« do not disturb »: meetings with people by default, the choice stored', () => {
    render(<DailyAssistantSettings />);
    expect((screen.getByTestId('quiet-people') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByTestId('quiet-all'));
    expect(readDailyPrefs().quietMode).toBe('all');
    fireEvent.click(screen.getByTestId('quiet-off'));
    expect(readDailyPrefs().quietMode).toBe('off');
  });

  it('🚨 the evening journal: off by default, its hour and its skip are its OWN (doc 154 lot 6)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 14, 22, 0));
    try {
      render(<DailyAssistantSettings />);
      const on = screen.getByTestId('journal-on') as HTMLInputElement;
      expect(on.checked).toBe(false);
      expect(screen.queryByTestId('journal-time')).toBeNull();
      fireEvent.click(on);
      // 21:00 offered, already past at 22:00: tomorrow's is the first, and the briefing is untouched.
      expect(readDailyPrefs().journalTime).toBe('21:00');
      expect(readDailyPrefs().briefingTime).toBeNull();
      expect(readSkippedDay('journal')).toBe('2026-10-14');
      expect(readSkippedDay()).toBeNull();
      fireEvent.change(screen.getByTestId('journal-time'), { target: { value: '23:30' } });
      expect(readDailyPrefs().journalTime).toBe('23:30');
      expect(readSkippedDay('journal')).toBeNull();
      fireEvent.click(screen.getByTestId('journal-on'));
      expect(readDailyPrefs().journalTime).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
