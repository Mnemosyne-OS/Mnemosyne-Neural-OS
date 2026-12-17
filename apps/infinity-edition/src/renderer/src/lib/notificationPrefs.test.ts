// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The rules that keep a corrupted key, or a storage that refuses to answer,
 * from silently removing an alert channel nobody asked to remove.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  readNotificationPrefs, writeNotificationPref, resetNotificationPrefs,
  readOsNotificationState, DEFAULT_NOTIFICATION_PREFS, NOTIFICATION_PREFS_EVENT,
} from './notificationPrefs';

beforeEach(() => { window.localStorage.clear(); resetNotificationPrefs(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('readNotificationPrefs', () => {
  it('is every channel ON before anyone has chosen', () => {
    expect(readNotificationPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it('round-trips one switch without disturbing the others', () => {
    writeNotificationPref('alarmOsToast', false);
    expect(readNotificationPrefs()).toEqual({
      agentArrivalSound: true, agentArrivalRing: DEFAULT_NOTIFICATION_PREFS.agentArrivalRing,
      alarmOsToast: false, alarmTaskbarFlash: true,
    });
  });

  // 🎭 The whole point: an unreadable value is the DEFAULT, and the default is
  // ON. Falling back to off would remove a channel nobody turned off.
  it.each([
    ['not JSON',    'garbage{'],
    ['not object',  '"nope"'],
    ['null',        'null'],
  ])('falls back to every channel ON for %s', (_label, raw) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.localStorage.setItem('mnemo_notification_prefs', raw);
    resetNotificationPrefs();
    expect(readNotificationPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it('treats a missing field as ON, so an older file gains new channels', () => {
    window.localStorage.setItem('mnemo_notification_prefs', JSON.stringify({ alarmOsToast: false }));
    resetNotificationPrefs();
    expect(readNotificationPrefs()).toEqual({
      agentArrivalSound: true, agentArrivalRing: DEFAULT_NOTIFICATION_PREFS.agentArrivalRing,
      alarmOsToast: false, alarmTaskbarFlash: true,
    });
  });

  // 🎭 A ring id nobody ships is not a sound. Handing it to the player would
  // either fall back silently or say nothing at all.
  it.each([
    ['unknown', 'foghorn'],
    ['a number', 7],
    ['empty',    ''],
  ])('falls back to the default ring for %s', (_label, ring) => {
    window.localStorage.setItem('mnemo_notification_prefs', JSON.stringify({ agentArrivalRing: ring }));
    resetNotificationPrefs();
    expect(readNotificationPrefs().agentArrivalRing).toBe(DEFAULT_NOTIFICATION_PREFS.agentArrivalRing);
  });

  it('keeps a ring that really exists', () => {
    writeNotificationPref('agentArrivalRing', 'klaxon');
    expect(readNotificationPrefs().agentArrivalRing).toBe('klaxon');
  });

  it('only an explicit false is off — a truthy junk value is not a switch', () => {
    window.localStorage.setItem('mnemo_notification_prefs', JSON.stringify({ alarmOsToast: 'no' }));
    resetNotificationPrefs();
    expect(readNotificationPrefs().alarmOsToast).toBe(true);
  });

  it('survives a storage that throws, and still reports every channel ON', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readNotificationPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });
});

describe('writeNotificationPref', () => {
  it('announces the change so a mounted alarm engine obeys without a reload', () => {
    const seen = vi.fn();
    window.addEventListener(NOTIFICATION_PREFS_EVENT, seen);
    writeNotificationPref('alarmTaskbarFlash', false);
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener(NOTIFICATION_PREFS_EVENT, seen);
  });

  // The click has to do something on screen even when nothing can be persisted.
  it('still changes the live value when storage refuses to keep it', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    writeNotificationPref('agentArrivalSound', false);
    expect(readNotificationPrefs().agentArrivalSound).toBe(false);
  });

  it('the new value is already readable when the event fires', () => {
    let atEvent: boolean | null = null;
    const onEvt = () => { atEvent = readNotificationPrefs().alarmOsToast; };
    window.addEventListener(NOTIFICATION_PREFS_EVENT, onEvt);
    writeNotificationPref('alarmOsToast', false);
    window.removeEventListener(NOTIFICATION_PREFS_EVENT, onEvt);
    expect(atEvent).toBe(false);
  });
});

describe('readOsNotificationState', () => {
  const original = globalThis.Notification;
  afterEach(() => {
    if (original) (globalThis as { Notification?: unknown }).Notification = original;
    else delete (globalThis as { Notification?: unknown }).Notification;
  });

  function withPermission(p: unknown): void {
    (globalThis as { Notification?: unknown }).Notification = { permission: p };
  }

  it.each([
    ['granted', 'granted'],
    ['denied',  'denied'],
    ['default', 'default'],
  ])('reports %s as itself', (given, expected) => {
    withPermission(given);
    expect(readOsNotificationState()).toBe(expected);
  });

  // 🎭 An environment with no API has told us nothing. Reading that as a refusal
  // would accuse a desktop nobody measured.
  it('reports no API as unsupported, never as denied', () => {
    delete (globalThis as { Notification?: unknown }).Notification;
    expect(readOsNotificationState()).toBe('unsupported');
  });

  it('reports an unrecognised permission as "not asked yet", not as a refusal', () => {
    withPermission('something-else');
    expect(readOsNotificationState()).toBe('default');
  });
});
