// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * runningLlmModel.test.ts — which row of Settings › Intelligence is drawn as the
 * model that answers (INT-01, 2026-11-14).
 *
 * The page read its model from its own localStorage blob. The chat pill, the orb
 * and the onboarding write main alone, so the page showed another model, and a
 * Save made for the memory sent that stale id back as the route.
 */
import { describe, expect, it } from 'vitest';
import { chatLocalModelFromConfig, isSendableLlm, overridesFromConfig, runningLlmFromConfig } from './runningLlmModel';

describe('runningLlmFromConfig', () => {
  it('local mode names its model', () => {
    expect(runningLlmFromConfig({ mode: 'local', local: { activeModel: 'lfm3-1.7b-q4' } }))
      .toEqual({ kind: 'row', id: 'lfm3-1.7b-q4' });
  });

  it('local mode with no model named is a route the page cannot show', () => {
    expect(runningLlmFromConfig({ mode: 'local', local: {} })).toEqual({ kind: 'unlisted' });
  });

  it('the id the provider was last activated with wins: a tier stays as chosen', () => {
    expect(runningLlmFromConfig({
      mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.5-flash' }, lastCloudUiIds: { gemini: 'gemini-2.5-flash' },
    })).toEqual({ kind: 'row', id: 'gemini-2.5-flash' });
  });

  it('a last id that belongs to another provider is not trusted', () => {
    expect(runningLlmFromConfig({
      mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude-opus-5' }, lastCloudUiIds: { anthropic: 'gpt4o' },
    })).toEqual({ kind: 'row', id: 'claude' });
  });

  it('an older config without that map goes through the chat pill mapping', () => {
    expect(runningLlmFromConfig({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.5-flash' } }))
      .toEqual({ kind: 'row', id: 'mnemo-cloud-deep' });
    expect(runningLlmFromConfig({ mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude-opus-5' } }))
      .toEqual({ kind: 'row', id: 'claude' });
    expect(runningLlmFromConfig({ cloud: { provider: 'selfhosted', baseUrl: 'http://10.0.0.12:8000/v1' } }))
      .toEqual({ kind: 'row', id: 'selfhosted' });
    expect(runningLlmFromConfig({ mode: 'cloud', cloud: { provider: 'vertex', model: 'gemini-3.6-flash' } }))
      .toEqual({ kind: 'row', id: 'vertex-pro' });
  });

  it('a provider the chat mapping does not name falls back to its first row (Alibaba)', () => {
    expect(runningLlmFromConfig({ mode: 'cloud', cloud: { provider: 'qwen', model: 'qwen3-max' } }))
      .toEqual({ kind: 'row', id: 'qwen' });
  });

  it('a provider no row names is unlisted, so a save leaves it alone', () => {
    expect(runningLlmFromConfig({ mode: 'cloud', cloud: { provider: 'someone-else', model: 'x' } }))
      .toEqual({ kind: 'unlisted' });
  });

  it('a config that names no route is unknown, never a guess', () => {
    expect(runningLlmFromConfig({})).toEqual({ kind: 'unknown' });
    expect(runningLlmFromConfig(null)).toEqual({ kind: 'unknown' });
  });
});

/**
 * Second pass, F1: « used by the chat » on a delete confirmation was read from
 * the page's draft. It is what main has loaded: `local.activeModel` when the
 * mode lets a local model answer.
 */
describe('chatLocalModelFromConfig', () => {
  it('local and hybrid name the local model the chat answers with', () => {
    expect(chatLocalModelFromConfig({ mode: 'local', local: { activeModel: ' custom-big ' } })).toBe('custom-big');
    expect(chatLocalModelFromConfig({ mode: 'hybrid', local: { activeModel: 'mistral-7b-q4' } })).toBe('mistral-7b-q4');
  });

  it('cloud mode leaves no local model in use, whatever local.activeModel still says', () => {
    expect(chatLocalModelFromConfig({ mode: 'cloud', local: { activeModel: 'mistral-7b-q4' } })).toBeNull();
    expect(chatLocalModelFromConfig({ local: { activeModel: 'mistral-7b-q4' } })).toBeNull();
  });

  it('no model named, or no config, is none', () => {
    expect(chatLocalModelFromConfig({ mode: 'local', local: {} })).toBeNull();
    expect(chatLocalModelFromConfig(null)).toBeNull();
  });
});

/**
 * Second pass, F2: main keeps `local.activeModel` on an added model removed
 * since; sent back, the id went down main's cloud branch (« qwen » → Alibaba).
 */
describe('isSendableLlm', () => {
  const none = new Set<string>();

  it('a cloud id and a catalogue local id may be sent', () => {
    expect(isSendableLlm('claude', none)).toBe(true);
    expect(isSendableLlm('gpt4o', none)).toBe(true);
    expect(isSendableLlm('qwen35-2b-q4', none)).toBe(true);
  });

  it('an added model may be sent while the list names it, and not once it is gone', () => {
    expect(isSendableLlm('custom-qwen2-5-7b', new Set(['custom-qwen2-5-7b']))).toBe(true);
    expect(isSendableLlm('custom-qwen2-5-7b', none)).toBe(false);
  });

  it('an empty id is never sent', () => {
    expect(isSendableLlm('', none)).toBe(false);
  });
});

describe('overridesFromConfig', () => {
  it('keeps the string choices and drops anything else', () => {
    expect(overridesFromConfig({ cloudModelOverrides: { selfhosted: 'qwen2.5:14b', claude: '', bad: 3 } }))
      .toEqual({ selfhosted: 'qwen2.5:14b', claude: '' });
    expect(overridesFromConfig({})).toEqual({});
  });
});
