// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * windowAttention.test.ts — one taskbar flash, two engines (sweep A1).
 *
 * The switch is on while ANY holder rings and off when the LAST lets go: the
 * Todo engine falling silent must not clear the flash the Agenda still needs.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { holdWindowAttention, attentionHolders, resetWindowAttention } from './windowAttention';

const attention = () => window.mnemo.window.attention as ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetWindowAttention();
  window.mnemo.window.attention = vi.fn();
});

describe('holdWindowAttention', () => {
  it('turns the flash on with the first holder and off with the last — never in between', () => {
    holdWindowAttention('todo', true);
    expect(attention()).toHaveBeenCalledTimes(1);
    expect(attention()).toHaveBeenLastCalledWith(true);

    holdWindowAttention('agenda', true);
    expect(attention()).toHaveBeenCalledTimes(1);

    // 🚨 The regression this exists for: the Todo goes quiet while the Agenda
    // still rings. The flash must stay.
    holdWindowAttention('todo', false);
    expect(attention()).toHaveBeenCalledTimes(1);
    expect(attentionHolders()).toEqual(['agenda']);

    holdWindowAttention('agenda', false);
    expect(attention()).toHaveBeenCalledTimes(2);
    expect(attention()).toHaveBeenLastCalledWith(false);
  });

  it('is idempotent per source and never repeats the same state', () => {
    holdWindowAttention('todo', true);
    holdWindowAttention('todo', true);
    expect(attention()).toHaveBeenCalledTimes(1);
    holdWindowAttention('todo', false);
    holdWindowAttention('todo', false);
    expect(attention()).toHaveBeenCalledTimes(2);
  });

  it('releasing a source that never held anything switches nothing on', () => {
    holdWindowAttention('agenda', false);
    // No flash was ever requested, so the OFF is not sent either: a call the
    // window did not need, at boot, for a state it is already in.
    expect(attention()).not.toHaveBeenCalled();
  });

  it('survives a window that refuses the request', () => {
    window.mnemo.window.attention = vi.fn(() => { throw new Error('no window'); });
    expect(() => holdWindowAttention('todo', true)).not.toThrow();
  });
});
