// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * unloadConfirmPref.test.ts — silence is not consent.
 *
 * The preference that stops a dialog asking is the kind that goes wrong in one
 * direction only: a reader that says "don't ask" when it should not have turns
 * an accidental click from across the board into a dropped engine, on a machine
 * where nobody ever chose that. So the default is ASK, and only the exact
 * stored word moves it.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { skipsUnloadConfirm, setSkipUnloadConfirm } from './unloadConfirmPref';

const KEY = 'mnemo:runtime_unload_confirm';

afterEach(() => {
  localStorage.removeItem(KEY);
  vi.restoreAllMocks();
});

describe('skipsUnloadConfirm', () => {
  it('asks when nothing was ever chosen', () => {
    expect(skipsUnloadConfirm()).toBe(false);
  });

  it('stops asking only for the exact stored word', () => {
    localStorage.setItem(KEY, 'skip');
    expect(skipsUnloadConfirm()).toBe(true);
  });

  it('treats anything else as a decision never made', () => {
    // A truthiness test here would read '0', 'false', even 'ask' as consent.
    for (const junk of ['1', 'true', 'ask', 'SKIP', ' skip', '']) {
      localStorage.setItem(KEY, junk);
      expect(skipsUnloadConfirm(), junk).toBe(false);
    }
  });

  it('asks when the store itself throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(skipsUnloadConfirm()).toBe(false);
  });
});

describe('setSkipUnloadConfirm', () => {
  it('remembers the choice', () => {
    setSkipUnloadConfirm(true);
    expect(skipsUnloadConfirm()).toBe(true);
  });

  it('brings the question back when unticked', () => {
    setSkipUnloadConfirm(true);
    setSkipUnloadConfirm(false);
    expect(skipsUnloadConfirm()).toBe(false);
    // Cleared rather than written as a second word: one key, one meaning.
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('does not throw when the store refuses', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    expect(() => setSkipUnloadConfirm(true)).not.toThrow();
  });
});
