// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * readCanvasUnlocked — the endless-canvas switch, ON by default.
 *
 * The endless board is the standard (doc 59 §6.12, 2026-10-26): onboarding
 * has unlocked every newcomer's board since 2026-10-16 (doc 31 §14.14), and
 * an install that never touched the switch gets the same board. Only the
 * exact stored word 'off' locks it — a lock is a choice, never a default, so
 * an absent, unreadable or unrecognised key must never read as OFF.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readCanvasUnlocked } from './useCanvasUnlock';

const KEY = 'mnemo_canvas_unlocked';

afterEach(() => {
  localStorage.removeItem(KEY);
  vi.restoreAllMocks();
});

describe('readCanvasUnlocked', () => {
  it('is on when nothing was ever chosen', () => {
    expect(readCanvasUnlocked()).toBe(true);
  });

  it('is on for an explicit on', () => {
    localStorage.setItem(KEY, 'on');
    expect(readCanvasUnlocked()).toBe(true);
  });

  it('is off only for the exact stored word', () => {
    localStorage.setItem(KEY, 'off');
    expect(readCanvasUnlocked()).toBe(false);
  });

  it('treats anything else as the standard rather than as a lock', () => {
    for (const junk of ['0', 'false', 'no', 'OFF', ' off', '{}']) {
      localStorage.setItem(KEY, junk);
      expect(readCanvasUnlocked(), junk).toBe(true);
    }
  });

  it('stays on when storage itself throws', () => {
    // test/setup.ts installs its own in-memory localStorage object on
    // `window` rather than jsdom's native Storage — spy on that object, not
    // Storage.prototype, or the mock never engages.
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(readCanvasUnlocked()).toBe(true);
  });
});
