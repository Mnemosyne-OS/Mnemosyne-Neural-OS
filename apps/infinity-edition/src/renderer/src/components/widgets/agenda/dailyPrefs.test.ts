// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The assistant's day, its choices (doc 154 lots 3-4): every outward default
 * is OFF, and Telegram takes the switch AND the confirmation.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_DAILY_PREFS, readDailyPrefs, readGivenDay, readSkippedDay, resetDailyPrefs, writeDailyPrefs, writeGivenDay, writeSkippedDay } from './dailyPrefs';

beforeEach(() => {
  localStorage.clear();
  resetDailyPrefs();
});

describe('dailyPrefs', () => {
  it('nothing stored: no briefing, no Telegram, quiet for meetings with people, no journal', () => {
    expect(readDailyPrefs()).toEqual(DEFAULT_DAILY_PREFS);
    expect(DEFAULT_DAILY_PREFS).toEqual({ briefingTime: null, briefingTelegram: false, telegramConsentAt: null, quietMode: 'people', journalTime: null, myDayAutoOpen: true });
  });

  it('🚨 the hour of the journal is OFF when unreadable (doc 154 lot 6)', () => {
    localStorage.setItem('mnemo:daily-prefs', JSON.stringify({ journalTime: '21h' }));
    expect(readDailyPrefs().journalTime).toBeNull();
    resetDailyPrefs();
    localStorage.setItem('mnemo:daily-prefs', JSON.stringify({ journalTime: '21:30' }));
    expect(readDailyPrefs().journalTime).toBe('21:30');
  });

  it('🚨 a garbled store falls back to OFF, never to « send »', () => {
    localStorage.setItem('mnemo:daily-prefs', JSON.stringify({ briefingTime: '25:99', briefingTelegram: 'yes', telegramConsentAt: 'never', quietMode: 'loud' }));
    expect(readDailyPrefs()).toEqual(DEFAULT_DAILY_PREFS);
    resetDailyPrefs();
    localStorage.setItem('mnemo:daily-prefs', '{not json');
    expect(readDailyPrefs()).toEqual(DEFAULT_DAILY_PREFS);
  });

  it('🚨 the Telegram switch without the confirmation does not stick', () => {
    expect(writeDailyPrefs({ briefingTelegram: true }).briefingTelegram).toBe(false);
    // Also when the stored file says so by hand.
    resetDailyPrefs();
    localStorage.setItem('mnemo:daily-prefs', JSON.stringify({ briefingTelegram: true }));
    expect(readDailyPrefs().briefingTelegram).toBe(false);
  });

  it('withdrawing the confirmation turns the switch off with it', () => {
    writeDailyPrefs({ telegramConsentAt: '2026-10-14T08:00:00.000Z' });
    expect(writeDailyPrefs({ briefingTelegram: true }).briefingTelegram).toBe(true);
    expect(writeDailyPrefs({ telegramConsentAt: null }).briefingTelegram).toBe(false);
  });

  it('keeps a well-formed hour and the given day', () => {
    expect(writeDailyPrefs({ briefingTime: '07:30' }).briefingTime).toBe('07:30');
    resetDailyPrefs();
    expect(readDailyPrefs().briefingTime).toBe('07:30');
    expect(readGivenDay()).toBeNull();
    writeGivenDay('2026-10-14');
    expect(readGivenDay()).toBe('2026-10-14');
    localStorage.setItem('mnemo:briefing-given-day', 'hier');
    expect(readGivenDay()).toBeNull();
  });
});

describe('the skipped day, the setting own mark', () => {
  it('is written, read, and cleared, apart from the delivered day', () => {
    writeGivenDay('2026-10-14');
    writeSkippedDay('2026-10-14');
    expect(readSkippedDay()).toBe('2026-10-14');
    writeSkippedDay(null);
    expect(readSkippedDay()).toBeNull();
    expect(readGivenDay()).toBe('2026-10-14');
  });
});
