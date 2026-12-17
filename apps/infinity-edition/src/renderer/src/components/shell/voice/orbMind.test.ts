// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbMind — the open-mind switch is the orb's own and ON by default; a mode
 * chosen on the ring is the chat's next mode too (doc 159 §15).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ORB_MIND_EVENT, ORB_OPEN_MIND_KEY, readOrbOpenMind, writeOrbOpenMind } from './orbMind';
import { readLambda, readThinkingMode, RETRIEVAL_KEYS, RETRIEVAL_PREFS_EVENT, writeThinkingMode } from '../../widgets/chat/retrievalPrefs';

const setPrefs = () =>
  (window as unknown as { mnemo: { retrieval: { setPrefs: ReturnType<typeof vi.fn> } } }).mnemo.retrieval.setPrefs;

beforeEach(() => { localStorage.clear(); setPrefs().mockClear(); });

describe('the orb\'s open-mind switch', () => {
  it('is ON until the person turns it off: a spoken assistant answers the world by default', () => {
    expect(readOrbOpenMind()).toBe(true);
    writeOrbOpenMind(false);
    expect(localStorage.getItem(ORB_OPEN_MIND_KEY)).toBe('0');
    expect(readOrbOpenMind()).toBe(false);
    writeOrbOpenMind(true);
    expect(readOrbOpenMind()).toBe(true);
  });

  it('is not the chat\'s switch: the chat off leaves the orb open', () => {
    localStorage.setItem('mnemo:chat_open_mind', '0');
    expect(readOrbOpenMind()).toBe(true);
  });

  it('tells the window after a write', () => {
    const seen = vi.fn();
    window.addEventListener(ORB_MIND_EVENT, seen);
    writeOrbOpenMind(false);
    window.removeEventListener(ORB_MIND_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('a thinking mode written from the ring', () => {
  it('is the chat\'s key, with the lambda the chat would have set, mirrored to main, and the window told', () => {
    const seen = vi.fn();
    window.addEventListener(RETRIEVAL_PREFS_EVENT, seen);
    writeThinkingMode('visionary');
    window.removeEventListener(RETRIEVAL_PREFS_EVENT, seen);
    expect(localStorage.getItem(RETRIEVAL_KEYS.thinkingMode)).toBe('visionary');
    expect(readThinkingMode()).toBe('visionary');
    expect(readLambda()).toBe(0.35);
    expect(seen).toHaveBeenCalledTimes(1);
    // The mirror is what the capture browser's Ask panel retrieves with (retrievalPrefs).
    expect(setPrefs()).toHaveBeenCalledWith(expect.objectContaining({ lambda: 0.35, focusStrategy: 'phyllotaxis' }));
  });
});
