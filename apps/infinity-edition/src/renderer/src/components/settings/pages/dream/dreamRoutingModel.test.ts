// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dreamRoutingModel.test.ts — one select per task, read and written back
 * without losing the pin of the other leg.
 */
import { describe, expect, it } from 'vitest';
import { choiceOf, entryOf, readResolved } from './dreamRoutingModel';

describe('choiceOf / entryOf', () => {
  it('round-trips every choice', () => {
    for (const c of ['auto', 'local:', 'local:qwen3-4b', 'cloud:', 'cloud:gemini-3.5-flash']) {
      expect(choiceOf(entryOf(c))).toBe(c);
    }
    expect(choiceOf(undefined)).toBe('auto');
  });

  it('keeps the other leg pin, so auto still finds it', () => {
    const prev = { route: 'local' as const, localModelId: 'qwen3-4b', cloudModelId: 'gemini-3.5-flash' };
    expect(entryOf('cloud:gpt-5', prev)).toEqual({ route: 'cloud', localModelId: 'qwen3-4b', cloudModelId: 'gpt-5' });
    expect(entryOf('auto', prev)).toEqual({ route: 'auto', localModelId: 'qwen3-4b', cloudModelId: 'gemini-3.5-flash' });
  });

  it('a default choice clears the pin of its own leg only', () => {
    const prev = { route: 'cloud' as const, localModelId: 'qwen3-4b', cloudModelId: 'gpt-5' };
    expect(entryOf('cloud:', prev)).toEqual({ route: 'cloud', localModelId: 'qwen3-4b' });
    expect(entryOf('local:', prev)).toEqual({ route: 'local', cloudModelId: 'gpt-5' });
  });
});

describe('readResolved', () => {
  it('reads the leg and the model from main label', () => {
    expect(readResolved('local:qwen3-4b')).toEqual({ leg: 'local', model: 'qwen3-4b' });
    expect(readResolved('cloud:gemini-3.5-flash')).toEqual({ leg: 'cloud', model: 'gemini-3.5-flash' });
  });

  it('gives no model name for the unconfigured and default labels', () => {
    expect(readResolved('local:unconfigured')).toEqual({ leg: 'local', model: null });
    expect(readResolved('cloud:default')).toEqual({ leg: 'cloud', model: null });
  });

  it('an unreadable label is no leg, never a guess', () => {
    expect(readResolved(undefined)).toEqual({ leg: null, model: null });
    expect(readResolved('credits:x')).toEqual({ leg: null, model: null });
  });
});
