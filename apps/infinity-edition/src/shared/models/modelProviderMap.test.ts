// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * modelProviderMap.test.ts — the id a surface activates when it switches PROVIDER.
 *
 * What a regression here costs: picking « gemini · your key » in the capture
 * browser's route menu runs another model than the one chosen in Settings,
 * and the chat pill shows a raw id (verifier pass 2026-09-30, doc 110).
 */
import { describe, it, expect } from 'vitest';
import { providerDefaultUiId, providerSwitchUiId } from './modelProviderMap';

describe('providerSwitchUiId — the switch keeps the Settings model', () => {
  it('🚨 activates the id that carries the human\'s override, not the canonical one', () => {
    const overrides = { 'gemini-2.5-pro': 'gemini-3.6-flash', claude: 'claude-opus-4-7' };
    expect(providerDefaultUiId('gemini')).toBe('gemini');
    expect(providerSwitchUiId('gemini', overrides)).toBe('gemini-2.5-pro');
    expect(providerSwitchUiId('anthropic', overrides)).toBe('claude');
  });

  it('an empty or non-string override is no choice: the canonical id', () => {
    expect(providerSwitchUiId('openrouter', { openrouter: '' })).toBe('openrouter');
    expect(providerSwitchUiId('gemini', { 'gemini-2.5-pro': '   ' })).toBe('gemini');
    expect(providerSwitchUiId('gemini', { 'gemini-2.5-pro': 42 })).toBe('gemini');
    expect(providerSwitchUiId('gemini', null)).toBe('gemini');
  });

  it('an override of ANOTHER provider never moves this one', () => {
    expect(providerSwitchUiId('openai', { 'gemini-2.5-pro': 'gemini-3.6-flash' })).toBe('gpt4o');
  });

  it('an unknown provider stays null — never a guessed id', () => {
    expect(providerSwitchUiId('nobody', { x: 'y' })).toBeNull();
  });
});

describe('providerSwitchUiId — the last activated id comes first', () => {
  it('🚨 restores Vertex\'s tier, which no override can carry', () => {
    expect(providerSwitchUiId('vertex', {}, { vertex: 'vertex-pro' })).toBe('vertex-pro');
    expect(providerSwitchUiId('vertex', {}, undefined)).toBe('vertex-llm');
  });

  it('wins over an older override of the same provider', () => {
    expect(providerSwitchUiId('gemini', { 'gemini-2.5-pro': 'x' }, { gemini: 'gemini-2.5-flash' })).toBe('gemini-2.5-flash');
  });

  it('⛔ an id of ANOTHER provider, or an unknown one, is ignored — a hand-edited file never reroutes', () => {
    expect(providerSwitchUiId('gemini', {}, { gemini: 'claude' })).toBe('gemini');
    expect(providerSwitchUiId('gemini', {}, { gemini: 'made-up' })).toBe('gemini');
  });
});
