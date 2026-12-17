// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import { readDefaultAlarmMinutes, writeDefaultAlarmMinutes } from './agendaPrefs';
import { MINUTES_BEFORE_PRESETS } from './agendaShared';

beforeEach(() => localStorage.clear());

describe('agendaPrefs', () => {
  it('defaults to null (no reminder) on a machine that never touched it', () => {
    expect(readDefaultAlarmMinutes()).toBeNull();
  });

  it('round-trips a chosen value', () => {
    writeDefaultAlarmMinutes(15);
    expect(readDefaultAlarmMinutes()).toBe(15);
  });

  it('clears back to null', () => {
    writeDefaultAlarmMinutes(30);
    writeDefaultAlarmMinutes(null);
    expect(readDefaultAlarmMinutes()).toBeNull();
  });

  it('reads a corrupted stored value as null, never NaN', () => {
    localStorage.setItem('mnemo:agenda-default-alarm-minutes', 'not-a-number');
    expect(readDefaultAlarmMinutes()).toBeNull();
  });

  it('an empty string is "nobody chose one", not `Number("") === 0`', () => {
    // 0 is a real lead time here ("at the time of the appointment"), so
    // reading a blank as 0 would turn a corrupted entry into a deliberate
    // setting nobody made.
    localStorage.setItem('mnemo:agenda-default-alarm-minutes', '');
    expect(readDefaultAlarmMinutes()).toBeNull();
  });

  it('refuses a value the composer cannot offer', () => {
    // The reminder box is a fixed list. A stored 999999 matched no option, so
    // the browser showed whatever it liked and the form disagreed with the
    // settings gear about what was selected.
    localStorage.setItem('mnemo:agenda-default-alarm-minutes', '999999');
    expect(readDefaultAlarmMinutes()).toBeNull();
    localStorage.setItem('mnemo:agenda-default-alarm-minutes', '7');
    expect(readDefaultAlarmMinutes()).toBeNull();
  });

  it('every preset the settings gear offers round-trips', () => {
    for (const n of MINUTES_BEFORE_PRESETS) {
      writeDefaultAlarmMinutes(n);
      expect(readDefaultAlarmMinutes(), String(n)).toBe(n);
    }
  });
});
