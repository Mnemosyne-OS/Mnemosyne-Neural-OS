// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoRingPrefs.test.ts — the sound a NEW reminder starts with.
 *
 * The claim being held is a narrow one, and it is the one that could hurt: this
 * remembers a choice for the NEXT alarm and changes nothing that already exists.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { readToneDefaults, writeToneDefaults } from './todoRingPrefs';
import { makeAlarm } from './todoAlarm';
import { defaultTone } from './todoShared';

const KEY = 'mnemo_todo_ring_defaults';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('todoRingPrefs', () => {
  it('starts on the loud default when nothing was ever chosen', () => {
    expect(readToneDefaults()).toEqual(defaultTone());
  });

  it('hands the last choice to the next reminder', () => {
    writeToneDefaults({ ring: 'klaxon', volume: 0.4, ringSeconds: 10 });
    expect(readToneDefaults()).toEqual({ ring: 'klaxon', volume: 0.4, ringSeconds: 10 });
    const alarm = makeAlarm(5, 'minute', 1_000, readToneDefaults());
    expect(alarm.ring).toBe('klaxon');
    expect(alarm.volume).toBe(0.4);
    expect(alarm.ringSeconds).toBe(10);
  });

  it('🚨 repairs junk instead of trusting it — this is localStorage', () => {
    localStorage.setItem(KEY, '{"ring":"foghorn","volume":9,"ringSeconds":-4}');
    expect(readToneDefaults()).toEqual({ ring: 'chime', volume: 1, ringSeconds: 0.5 });
  });

  it('falls back on a value that is not even JSON', () => {
    localStorage.setItem(KEY, 'not json at all');
    expect(readToneDefaults()).toEqual(defaultTone());
  });

  it('storing never throws — a full quota costs the next alarm its head start, nothing else', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => writeToneDefaults({ ring: 'bell', volume: 1, ringSeconds: 3 })).not.toThrow();
  });

  it('a reminder made with no remembered choice still gets a full sound', () => {
    const alarm = makeAlarm(5, 'minute', 1_000);
    expect(alarm.ring).toBe('chime');
    expect(alarm.volume).toBeGreaterThan(0);
    expect(alarm.ringSeconds).toBeGreaterThan(0);
    expect(alarm.sound).toBe(true);
  });
});
