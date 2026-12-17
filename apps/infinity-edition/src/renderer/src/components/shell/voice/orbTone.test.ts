// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbTone — the switch is read fresh, a write tells the window, and the free
 * tone names the model the way the person would (doc 159 §14).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ORB_FREE_TONE_KEY, ORB_TONE_EVENT, readOrbFreeTone, writeOrbFreeTone, spokenModelIdentity, compactVoiceModel, compactChatModel } from './orbTone';

describe('the free tone switch', () => {
  beforeEach(() => { localStorage.clear(); });

  it('is off until the person turns it on, and reads what was written', () => {
    expect(readOrbFreeTone()).toBe(false);
    writeOrbFreeTone(true);
    expect(localStorage.getItem(ORB_FREE_TONE_KEY)).toBe('1');
    expect(readOrbFreeTone()).toBe(true);
    writeOrbFreeTone(false);
    expect(readOrbFreeTone()).toBe(false);
  });

  it('tells this window after every write, so a menu showing it follows', () => {
    const seen = vi.fn();
    window.addEventListener(ORB_TONE_EVENT, seen);
    writeOrbFreeTone(true);
    writeOrbFreeTone(false);
    window.removeEventListener(ORB_TONE_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('a store that refuses leaves the tone where it was, never throws', () => {
    // The store the module reads is `localStorage` itself (the test setup may
    // hand out one that is not a `Storage`), so the refusal is planted there.
    const get = vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('quota'); });
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(readOrbFreeTone()).toBe(false);
      expect(() => writeOrbFreeTone(true)).not.toThrow();
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      get.mockRestore(); set.mockRestore(); warn.mockRestore();
    }
  });
});

describe('spokenModelIdentity', () => {
  it('names a cloud model with its maker', () => {
    expect(spokenModelIdentity({ mode: 'cloud', cloud: { provider: 'grok', model: 'grok-4' } })).toBe('grok-4 (xAI)');
    expect(spokenModelIdentity({ mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.5-flash' } })).toBe('gemini-3.5-flash (Google)');
  });

  it('says a maker it does not know as is, and a provider without a model by its maker', () => {
    expect(spokenModelIdentity({ mode: 'cloud', cloud: { provider: 'acme', model: 'm1' } })).toBe('m1 (acme)');
    expect(spokenModelIdentity({ mode: 'cloud', cloud: { provider: 'anthropic' } })).toBe('Anthropic');
  });

  it('hides the model behind Mnemosyne Cloud, like the chat pill', () => {
    expect(spokenModelIdentity({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.5-flash' } })).toBe('Mnemosyne Cloud');
  });

  it('names a local model by its file, and the user\'s own server as such', () => {
    expect(spokenModelIdentity({ mode: 'local', local: { activeModel: 'qwen3-8b-q4' } })).toBe('qwen3-8b-q4 (a local model)');
    expect(spokenModelIdentity({ mode: 'cloud', cloud: { provider: 'selfhosted', model: 'llama-3.3' } })).toBe('llama-3.3 (the user\'s own server)');
  });

  it('names no one when nothing is known: the prompt must not guess', () => {
    expect(spokenModelIdentity(null)).toBeNull();
    expect(spokenModelIdentity({})).toBeNull();
    expect(spokenModelIdentity({ mode: 'local', local: {} })).toBeNull();
    expect(spokenModelIdentity({ mode: 'cloud', cloud: { provider: 'selfhosted' } })).toBeNull();
  });
});

describe('compactVoiceModel', () => {
  it('is on for a local model flagged compactVoice (LFM3), off for one that is not', () => {
    expect(compactVoiceModel({ mode: 'local', local: { activeModel: 'lfm3-1.7b-q4' } })).toBe(true);
    expect(compactVoiceModel({ mode: 'local', local: { activeModel: 'qwen35-9b-q4' } })).toBe(false);
  });

  it('is off outside local mode and when nothing is known: another model may answer', () => {
    expect(compactVoiceModel({ mode: 'hybrid', local: { activeModel: 'lfm3-1.7b-q4' } })).toBe(false);
    expect(compactVoiceModel({ mode: 'cloud', cloud: { provider: 'mnemo' } })).toBe(false);
    expect(compactVoiceModel(null)).toBe(false);
  });

  it('stays off for a compactChat-only model: the LFM2.5 8B orb keeps its full prompt', () => {
    expect(compactVoiceModel({ mode: 'local', local: { activeModel: 'lfm25-8b-a1b-q4' } })).toBe(false);
  });
});

describe('compactChatModel', () => {
  it('is on for compactChat (LFM2.5 8B) and for compactVoice (LFM3), off for another model', () => {
    expect(compactChatModel({ mode: 'local', local: { activeModel: 'lfm25-8b-a1b-q4' } })).toBe(true);
    expect(compactChatModel({ mode: 'local', local: { activeModel: 'lfm3-1.7b-q4' } })).toBe(true);
    expect(compactChatModel({ mode: 'local', local: { activeModel: 'qwen35-9b-q4' } })).toBe(false);
  });

  it('is off outside local mode and when nothing is known', () => {
    expect(compactChatModel({ mode: 'hybrid', local: { activeModel: 'lfm25-8b-a1b-q4' } })).toBe(false);
    expect(compactChatModel(null)).toBe(false);
  });
});
