// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ChatModelPill.test.ts — pins the config→active-model mapping of the on-the-fly
 * switcher. This mapping is what keeps the pill truthful: a wrong id here shows
 * the user a model they are NOT running.
 */
import { describe, it, expect } from 'vitest';
import { activeIdFromConfig, pillLabel } from './chatModelOptions';
import { manifestAccent } from '../vaultTileUtils';

const opts = [
  { id: 'mnemo-cloud', label: 'Mnemosyne Cloud', group: 'cloud' as const },
  { id: 'gemini-2.5-pro', label: 'Gemini Pro', group: 'cloud' as const },
  { id: 'claude', label: 'Claude', group: 'cloud' as const },
];

describe('pillLabel — the chrome names what will be sent', () => {
  const anthropic = { id: 'claude', label: 'Anthropic', group: 'cloud' as const };

  it('appends the configured model to the provider name', () => {
    // The whole point: a model chosen in Settings has to be visible in the chat,
    // otherwise the pill says "Anthropic" while a model nobody can see is called.
    expect(pillLabel({ mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude-opus-5' } }, anthropic, 'Model'))
      .toBe('Anthropic · claude-opus-5');
    expect(pillLabel({ mode: 'cloud', cloud: { provider: 'gemini', model: 'deep-research-pro-preview-12-2025' } }, anthropic, 'Model'))
      .toContain('deep-research-pro-preview-12-2025');
  });

  it('says only the provider when there is no model to name', () => {
    expect(pillLabel({ mode: 'cloud', cloud: { provider: 'anthropic' } }, anthropic, 'Model')).toBe('Anthropic');
    // Mnemosyne Cloud chooses server-side — naming a model would be inventing one.
    expect(pillLabel({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'x' } }, anthropic, 'Model')).toBe('Anthropic');
  });

  it('leaves local models alone and falls back when nothing is active', () => {
    const local = { id: 'qwen2-3b-q4', label: 'Qwen 2.5 3B', group: 'local' as const };
    expect(pillLabel({ mode: 'local', local: { activeModel: 'qwen2-3b-q4' } }, local, 'Model')).toBe('Qwen 2.5 3B');
    expect(pillLabel({}, undefined, 'Model')).toBe('Model');
  });
});

describe('activeIdFromConfig — the pill must name the model actually running', () => {
  it('local mode → the active local GGUF id', () => {
    expect(activeIdFromConfig({ mode: 'local', local: { activeModel: 'deepseek-r1-7b-q4' } }, opts))
      .toBe('deepseek-r1-7b-q4');
  });

  it('mnemo provider → the credit-gated Mnemosyne Cloud entry', () => {
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'anything' } }, opts))
      .toBe('mnemo-cloud');
  });

  it('mnemo tells its two tiers apart by the model behind them', () => {
    // One wallet, two burn rates — lighting the wrong row would hide a 6× decision.
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.5-flash' } }, opts))
      .toBe('mnemo-cloud-deep');
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.1-flash-lite' } }, opts))
      .toBe('mnemo-cloud');
  });

  it('still resolves when cloud.model holds a real model name, not a UI id', () => {
    // cloud.model used to store the catalogue id — that WAS the bug (the id was being
    // sent to the provider as the model). Configs written since hold the real name,
    // and both shapes have to keep lighting the right row.
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude-opus-5' } }, opts)).toBe('claude');
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude' } }, opts)).toBe('claude');
    // Gemini is the only two-row provider; the tier decides which row is lit.
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.6-flash' } }, opts)).toBe('gemini-2.5-pro');
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.5-flash' } }, opts)).toBe('gemini-2.5-flash');
  });

  it('vertex maps by tier: pro model → vertex-pro, anything else → vertex-llm', () => {
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'vertex', model: 'gemini-2.5-pro' } }, opts)).toBe('vertex-pro');
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'vertex', model: 'gemini-2.5-flash' } }, opts)).toBe('vertex-llm');
  });

  it('vertex post-migration: gemini-3.6-flash (ex-Pro tier) → vertex-pro, gemini-3.5-flash → vertex-llm', () => {
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'vertex', model: 'gemini-3.6-flash' } }, opts)).toBe('vertex-pro');
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'vertex', model: 'gemini-3.5-flash' } }, opts)).toBe('vertex-llm');
  });

  it('plain cloud providers store the UI id in cloud.model', () => {
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude' } }, opts)).toBe('claude');
  });

  it('unknown model falls back to the provider first option, else null', () => {
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'gemini', model: 'exotic' } }, opts)).toBe('gemini-2.5-pro');
    expect(activeIdFromConfig({ mode: 'cloud', cloud: { provider: 'nope', model: 'exotic' } }, opts)).toBeNull();
  });
});

describe('manifestAccent — user color must yield the rgba() the tiles derive alphas from', () => {
  it('valid #rrggbb → rgba(r, g, b, 1)', () => {
    expect(manifestAccent('#7c4dff')).toBe('rgba(124, 77, 255, 1)');
    expect(manifestAccent('#FF0000')).toBe('rgba(255, 0, 0, 1)');
  });

  it('invalid or absent → null (type palette applies)', () => {
    expect(manifestAccent(undefined)).toBeNull();
    expect(manifestAccent('')).toBeNull();
    expect(manifestAccent('#fff')).toBeNull();
    expect(manifestAccent('rgba(1,2,3,1)')).toBeNull();
    expect(manifestAccent('#gggggg')).toBeNull();
  });
});
