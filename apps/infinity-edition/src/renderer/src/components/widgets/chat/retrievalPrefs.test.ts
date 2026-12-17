// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * retrievalPrefs — one source for settings two surfaces read. The failures that
 * matter here are the ones where an unset preference becomes a decision.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  RETRIEVAL_KEYS, readTopK, readQueryMode, readRagStrategy, readRagFocusK,
  readLambda, readThinkingMode, resolveFocusStrategy, mirrorRetrievalPrefs,
} from './retrievalPrefs';

describe('retrievalPrefs', () => {
  beforeEach(() => localStorage.clear());

  it('an unset top-K is 5, never 0', () => {
    // `Number(null)` and `Number('')` are both 0 — and a top-K of 0 means
    // "retrieve nothing", which is not what an untouched setting says.
    expect(readTopK()).toBe(5);
    localStorage.setItem(RETRIEVAL_KEYS.topK, '');
    expect(readTopK()).toBe(5);
    localStorage.setItem(RETRIEVAL_KEYS.topK, 'lots');
    expect(readTopK()).toBe(5);
  });

  it('reads a real top-K', () => {
    localStorage.setItem(RETRIEVAL_KEYS.topK, '12');
    expect(readTopK()).toBe(12);
  });

  it('falls back on every unknown value rather than passing it through', () => {
    for (const junk of ['', 'SEMANTIC', 'null']) {
      localStorage.setItem(RETRIEVAL_KEYS.queryMode, junk);
      expect(readQueryMode()).toBe('HYBRID');
      localStorage.setItem(RETRIEVAL_KEYS.ragStrategy, junk);
      expect(readRagStrategy()).toBe('auto');
      localStorage.setItem(RETRIEVAL_KEYS.thinkingMode, junk);
      expect(readThinkingMode()).toBe('balanced');
    }
  });

  it('honours the settings that ARE set', () => {
    localStorage.setItem(RETRIEVAL_KEYS.queryMode, 'UNIFIED');
    localStorage.setItem(RETRIEVAL_KEYS.ragStrategy, 'phyllotaxis');
    localStorage.setItem(RETRIEVAL_KEYS.ragFocusK, '8');
    localStorage.setItem(RETRIEVAL_KEYS.lambda, '0.8');
    localStorage.setItem(RETRIEVAL_KEYS.thinkingMode, 'visionary');
    expect(readQueryMode()).toBe('UNIFIED');
    expect(readRagStrategy()).toBe('phyllotaxis');
    expect(readRagFocusK()).toBe(8);
    expect(readLambda()).toBe(0.8);
    expect(readThinkingMode()).toBe('visionary');
  });

  it("'auto' focus-K stays 'auto' — it is a mode, not a number", () => {
    expect(readRagFocusK()).toBe('auto');
    localStorage.setItem(RETRIEVAL_KEYS.ragFocusK, 'auto');
    expect(readRagFocusK()).toBe('auto');
    // A stored 0 is not a count either.
    localStorage.setItem(RETRIEVAL_KEYS.ragFocusK, '0');
    expect(readRagFocusK()).toBe('auto');
  });

  it('lambda rejects a zero written by a broken slider', () => {
    localStorage.setItem(RETRIEVAL_KEYS.lambda, '0');
    expect(readLambda()).toBe(0.5);
  });

  it('🚨 a blocked localStorage falls back to defaults AND logs — not a silent catch', () => {
    const getItem = vi.spyOn(window.localStorage, 'getItem')
      .mockImplementation(() => { throw new Error('SecurityError'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(readTopK()).toBe(5);
      expect(warn).toHaveBeenCalledTimes(1);
      // A second blocked read must not spam the console — same "say it once"
      // pattern as useTextToSpeech's bridge warning.
      expect(readQueryMode()).toBe('HYBRID');
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      getItem.mockRestore();
      warn.mockRestore();
    }
  });
});

/**
 * 'auto' is answered by the thinking mode, and that rule used to be written out
 * in the chat AND in the voice assistant. The mirror to main needed the same
 * answer, and a third copy of a two-line rule is how three surfaces come to
 * retrieve differently from one set of settings.
 */
describe('resolveFocusStrategy', () => {
  it('a strategy the human pinned always wins', () => {
    expect(resolveFocusStrategy('topk', 'visionary')).toBe('topk');
    expect(resolveFocusStrategy('mmr', 'visionary')).toBe('mmr');
  });

  it("on 'auto' the thinking mode decides", () => {
    expect(resolveFocusStrategy('auto', 'rigorous')).toBe('mmr');
    expect(resolveFocusStrategy('auto', 'balanced')).toBe('mmr');
    expect(resolveFocusStrategy('auto', 'visionary')).toBe('phyllotaxis');
  });
});

/**
 * These settings live in localStorage, which main cannot read — so the surfaces
 * main drives (the capture browser's Ask panel) answered on the defaults while
 * the chat used whatever was tuned. The mirror is how they find out.
 */
describe('mirrorRetrievalPrefs', () => {
  const bridge = () => (window as unknown as { mnemo: { retrieval: { setPrefs: ReturnType<typeof vi.fn> } } }).mnemo.retrieval.setPrefs;

  beforeEach(() => { bridge().mockClear(); });

  it('sends the RESOLVED strategy — main never learns the word "auto"', () => {
    mirrorRetrievalPrefs({
      topK: 15, queryMode: 'UNIFIED', lambda: 0.8,
      ragStrategy: 'auto', ragFocusK: 'auto', thinkingMode: 'visionary',
    });
    expect(bridge()).toHaveBeenCalledWith({
      topK: 15, queryMode: 'UNIFIED', lambda: 0.8, focusStrategy: 'phyllotaxis',
    });
  });

  it("🎭 omits the focus size on 'auto' — absent leaves it to main's gearbox, 0 would not", () => {
    mirrorRetrievalPrefs({
      topK: 5, queryMode: 'HYBRID', lambda: 0.5,
      ragStrategy: 'mmr', ragFocusK: 'auto', thinkingMode: 'balanced',
    });
    expect(bridge().mock.calls[0]![0]).not.toHaveProperty('focusK');
    mirrorRetrievalPrefs({
      topK: 5, queryMode: 'HYBRID', lambda: 0.5,
      ragStrategy: 'mmr', ragFocusK: 9, thinkingMode: 'balanced',
    });
    expect(bridge().mock.calls[1]![0]).toMatchObject({ focusK: 9 });
  });

  it('falls back to storage when the caller holds nothing', () => {
    localStorage.setItem(RETRIEVAL_KEYS.topK, '25');
    localStorage.setItem(RETRIEVAL_KEYS.queryMode, 'UNIFIED');
    mirrorRetrievalPrefs();
    expect(bridge()).toHaveBeenCalledWith(expect.objectContaining({ topK: 25, queryMode: 'UNIFIED' }));
  });

  it('🚨 a mirror that fails must not take the settings change down with it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    bridge().mockRejectedValueOnce(new Error('IPC gone'));
    try {
      expect(() => mirrorRetrievalPrefs()).not.toThrow();
      // A macrotask, not two microtasks: the rejection travels through the
      // mock's own async wrapper, and restoring the spy too early sends the
      // warning to the real console — where the assertion cannot see it and
      // the test fails for a reason that has nothing to do with the code.
      await new Promise(r => setTimeout(r, 0));
      expect(warn).toHaveBeenCalled();
    } finally { warn.mockRestore(); }
  });

  it('🚨 an absent bridge is survivable too — an older preload must not break the chat', () => {
    const w = window as unknown as { mnemo: unknown };
    const real = w.mnemo;
    w.mnemo = {};
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => mirrorRetrievalPrefs()).not.toThrow();
    } finally { w.mnemo = real; warn.mockRestore(); }
  });
});
