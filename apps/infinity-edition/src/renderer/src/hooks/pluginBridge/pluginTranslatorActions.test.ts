// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginTranslatorActions.test.ts — a cartridge chooses its translation model
 * only among the ones the host offers, and a translation reads no memory.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';
import { routeForChoice, translatorChoices, translationMaxTokens, withoutThinking, TRANSLATE_TEXT_MAX } from './pluginTranslatorActions';

const getConfig = () => vi.mocked(window.mnemo.model.getConfig);
const getInstalled = () => vi.mocked(window.mnemo.model.getInstalled);
const infer = () => vi.mocked(window.mnemo.model.infer);
const translate = (payload: Record<string, unknown>) => cartridgeActions['translator.translate']!.handler({ pluginId: 'p', payload });

const installed = [
  { id: 'qwen35-4b', label: 'Qwen 3.5 4B', task: 'chat' },
  { id: 'nomic-embed', label: 'Nomic', task: 'embedding' },
];

beforeEach(() => {
  getConfig().mockReset().mockResolvedValue({ mode: 'cloud', local: { activeModel: 'qwen35-4b' }, cloud: { provider: 'mnemo', model: 'gemini-3.1-flash-lite' } } as never);
  getInstalled().mockReset().mockResolvedValue(installed as never);
  infer().mockReset().mockResolvedValue({ success: true, text: 'Hello' } as never);
});

describe('what a cartridge may translate with', () => {
  it('offers the installed chat models as free, never an embedder, and the priced Mnemosyne tiers', () => {
    const { current, choices } = translatorChoices({ config: { mode: 'cloud', cloud: { provider: 'mnemo', model: 'mnemo-cloud' } }, installed });
    expect(choices.map((c) => c.id)).toEqual(['local:qwen35-4b', 'cloud:mnemo-cloud', 'cloud:mnemo-cloud-deep']);
    expect(choices[0]).toMatchObject({ route: 'local', free: true });
    expect(choices[1]!.free).toBe(false);
    expect(current?.id).toBe('cloud:mnemo-cloud');
  });
  it('offers another provider only its configured model, and reads a local config as local', () => {
    const { current, choices } = translatorChoices({ config: { mode: 'local', local: { activeModel: 'qwen35-4b' }, cloud: { provider: 'openai', model: 'gpt-4o' } }, installed });
    expect(choices.map((c) => c.id)).toEqual(['local:qwen35-4b', 'cloud:gpt-4o']);
    expect(current?.id).toBe('local:qwen35-4b');
  });
  it('reads the tier Settings saves as its Gemini name (the deep one is ×6, never left unnamed)', () => {
    const deep = translatorChoices({ config: { mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.5-flash' } }, installed });
    expect(deep.current?.id).toBe('cloud:mnemo-cloud-deep');
    const lite = translatorChoices({ config: { mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.1-flash-lite' } }, installed });
    expect(lite.current?.id).toBe('cloud:mnemo-cloud');
  });
  it('names no current model in hybrid, where the route is decided per call', () => {
    const { current, choices } = translatorChoices({ config: { mode: 'hybrid', local: { activeModel: 'qwen35-4b' }, cloud: { provider: 'mnemo', model: 'mnemo-cloud' } }, installed });
    expect(current).toBeNull();
    expect(choices).toHaveLength(3);
  });
  it('labels the Mnemosyne tiers in the person language, as Settings does', () => {
    const { choices } = translatorChoices({ config: { cloud: { provider: 'mnemo' } }, installed: [] });
    expect(choices.map((c) => c.label)).toEqual([expect.stringMatching(/^Mnemosyne Cloud · (?!api\.)/), expect.stringMatching(/×6\)$/)]);
    expect(choices[0]!.label).not.toContain('api.catalog');
  });
  it('routes an offered id, and nothing else', () => {
    const { choices } = translatorChoices({ config: { cloud: { provider: 'mnemo' } }, installed });
    expect(routeForChoice('local:qwen35-4b', choices)).toEqual({ forceMode: 'local', localModelId: 'qwen35-4b' });
    expect(routeForChoice('cloud:mnemo-cloud-deep', choices)).toEqual({ forceMode: 'cloud', cloudModelId: 'mnemo-cloud-deep' });
    expect(routeForChoice('cloud:gpt-5-pro', choices)).toBeNull();
    expect(routeForChoice('local:nomic-embed', choices)).toBeNull();
  });
  it('leaves room for the answer in proportion to the text', () => {
    expect(translationMaxTokens('court')).toBe(256);
    expect(translationMaxTokens('x'.repeat(4000))).toBe(2000);
    expect(translationMaxTokens('x'.repeat(40_000))).toBe(8192);
  });
});

describe('translator.translate', () => {
  it('runs the chosen local model, without memory, and says which model made it', async () => {
    const out = await translate({ text: 'Bonjour', sourceLang: 'fr', targetLang: 'en', model: 'local:qwen35-4b' });
    const req = infer().mock.calls[0]![0] as Record<string, unknown>;
    expect(req).toMatchObject({ forceMode: 'local', localModelId: 'qwen35-4b', disableRAG: true, thinking: 'off', prompt: 'Bonjour' });
    expect(req.cloudModelId).toBeUndefined();
    expect(out).toMatchObject({ text: 'Hello', model: 'local:qwen35-4b' });
  });
  it('refuses a model it did not offer, before any inference', async () => {
    await expect(translate({ text: 'Bonjour', model: 'cloud:gpt-5-pro' })).rejects.toThrow('MODEL_NOT_OFFERED');
    expect(infer()).not.toHaveBeenCalled();
  });
  it('with no choice keeps the host route, and names it', async () => {
    const out = await translate({ text: 'Bonjour', targetLang: 'en' });
    const req = infer().mock.calls[0]![0] as Record<string, unknown>;
    expect(req.forceMode).toBeUndefined();
    expect(req.disableRAG).toBe(true);
    expect(out).toMatchObject({ model: 'cloud:mnemo-cloud' });
  });
  it('reads « current » as no choice', async () => {
    const out = await translate({ text: 'Bonjour', model: 'current' });
    expect((infer().mock.calls[0]![0] as Record<string, unknown>).forceMode).toBeUndefined();
    expect(out).toMatchObject({ model: 'cloud:mnemo-cloud' });
  });
  it('gives the translation without a reasoning model thoughts', async () => {
    infer().mockResolvedValue({ success: true, text: '<think>The user wants English.</think>\nHello' } as never);
    expect(await translate({ text: 'Bonjour' })).toMatchObject({ text: 'Hello' });
    expect(withoutThinking('<think>still thinking')).toBe('');
    expect(withoutThinking('Hello <think>x</think>world')).toBe('Hello world');
  });
  it('refuses a text too long instead of translating half of it', async () => {
    await expect(translate({ text: 'x'.repeat(TRANSLATE_TEXT_MAX + 1) })).rejects.toThrow('TEXT_TOO_LONG');
    expect(infer()).not.toHaveBeenCalled();
  });
  it('says the engine error', async () => {
    infer().mockResolvedValue({ success: false, error: 'LLM_ABORTED' } as never);
    await expect(translate({ text: 'Bonjour' })).rejects.toThrow('LLM_ABORTED');
  });
});
