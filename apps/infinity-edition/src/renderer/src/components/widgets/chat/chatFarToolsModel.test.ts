// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * chatFarToolsModel — what a short press on the chat's far icons moves to
 * (doc 59 §6.11). The scope written here is the one the next answer reads, so
 * the values must be the scope pill's own.
 */
import { describe, it, expect } from 'vitest';
import { FAR_SCOPES, isFreshConversation, nextFarScope, nextThinkingMode, scopeIdsFor } from './chatFarToolsModel';
import { SCOPE_AUTO, SCOPE_OFF, scopeModeOf } from './chatScopeSelection';
import { THINKING_MODES } from './thinkingModes';

describe('scopeIdsFor', () => {
  it('writes the values the scope pill writes, and reads back as the same scope', () => {
    expect(scopeIdsFor('all')).toEqual([]);
    expect(scopeIdsFor('auto')).toEqual([SCOPE_AUTO]);
    expect(scopeIdsFor('off')).toEqual([SCOPE_OFF]);
    for (const s of FAR_SCOPES) expect(scopeModeOf(scopeIdsFor(s))).toBe(s);
  });
});

describe('nextFarScope', () => {
  it('walks all → auto → off → all', () => {
    expect(nextFarScope([])).toBe('auto');
    expect(nextFarScope([SCOPE_AUTO])).toBe('off');
    expect(nextFarScope([SCOPE_OFF])).toBe('all');
  });

  it('goes from a hand-picked set back to all, never off (a press is not the stronger claim)', () => {
    expect(nextFarScope(['v1', 'v2'])).toBe('all');
  });
});

describe('nextThinkingMode', () => {
  it('walks the modes in the rail order and comes back to the first', () => {
    const ids = THINKING_MODES.map(m => m.id);
    for (let i = 0; i < ids.length; i++) {
      expect(nextThinkingMode(ids[i]!)).toBe(ids[(i + 1) % ids.length]);
    }
  });
});

describe('isFreshConversation', () => {
  it('is fresh with only her greeting, or nothing', () => {
    expect(isFreshConversation([])).toBe(true);
    expect(isFreshConversation([{ role: 'mnemosyne' }])).toBe(true);
  });

  it('is not fresh once the person said something, spoken or typed', () => {
    expect(isFreshConversation([{ role: 'mnemosyne' }, { role: 'user' }])).toBe(false);
  });
});
