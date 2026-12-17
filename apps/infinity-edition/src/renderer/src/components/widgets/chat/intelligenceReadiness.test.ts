// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * intelligenceReadiness — the verdicts, and above all the ones that must NOT be
 * reached: an unread probe may never be rendered as an empty wallet.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  interpretReadiness,
  recommendLocalModel,
  remainingUsdMicro,
  hasEverBeenReady,
  markEverReady,
  INTELLIGENCE_SEEN_KEY,
  type ReadinessProbes,
} from './intelligenceReadiness';

/** Everything answered, and everything is empty — the plain first-run machine. */
const EMPTY: ReadinessProbes = {
  cloudProviders: [],
  vertexConfigured: false,
  readyLocalModels: 0,
  credits: { kind: 'unreadable' },
};

const account = (granted: number, used: number, status = 'active') =>
  ({ kind: 'account', status, grantedUsdMicro: granted, usedUsdMicro: used }) as const;

describe('interpretReadiness', () => {
  it('one stored cloud key is enough', () => {
    expect(interpretReadiness({ ...EMPTY, cloudProviders: ['gemini'] })).toBe('ready');
  });

  it('a Vertex service account is a route of its own', () => {
    expect(interpretReadiness({ ...EMPTY, vertexConfigured: true })).toBe('ready');
  });

  it('a local GGUF on disk is enough — no network involved', () => {
    expect(interpretReadiness({ ...EMPTY, readyLocalModels: 1 })).toBe('ready');
  });

  it('an active account with credit left is enough', () => {
    expect(interpretReadiness({ ...EMPTY, credits: account(8_000_000, 1_000_000) })).toBe('ready');
  });

  it('nothing configured, credits answered "no account" → none', () => {
    expect(interpretReadiness({ ...EMPTY, credits: account(0, 0, 'inactive') })).toBe('none');
  });

  it('an active account spent to the last micro → exhausted, not none', () => {
    // "Top up" and "choose an intelligence" are different sentences to a user who
    // already made that choice and paid for it.
    expect(interpretReadiness({ ...EMPTY, credits: account(8_000_000, 8_000_000) })).toBe('exhausted');
  });

  it('overspend is floored, not negative — still exhausted', () => {
    expect(interpretReadiness({ ...EMPTY, credits: account(8_000_000, 9_000_000) })).toBe('exhausted');
    expect(remainingUsdMicro(account(8_000_000, 9_000_000))).toBe(0);
  });

  // ── The lies this module exists to prevent ────────────────────────────────

  it('an unreadable credit gate is NEVER an empty wallet', () => {
    // Offline, locked wallet, gate 404 — all indistinguishable from here. The
    // sponsored route is genuinely unusable, so the screen may say so; it may
    // not claim a balance it never read.
    expect(interpretReadiness(EMPTY)).toBe('offline');
  });

  it('a failed key probe blocks every negative verdict', () => {
    // We cannot even assert "no key configured" — so we assert nothing.
    expect(interpretReadiness({ ...EMPTY, cloudProviders: null })).toBe('unknown');
    expect(interpretReadiness({ ...EMPTY, cloudProviders: null, credits: account(0, 0, 'inactive') }))
      .toBe('unknown');
  });

  it('a failed local-model probe blocks every negative verdict too', () => {
    expect(interpretReadiness({ ...EMPTY, readyLocalModels: null })).toBe('unknown');
  });

  it('but a failed probe never hides a route that DID answer', () => {
    // Unknown outranks the negatives, never a working route: this user can chat.
    expect(interpretReadiness({ ...EMPTY, cloudProviders: null, readyLocalModels: 2 })).toBe('ready');
    expect(interpretReadiness({ ...EMPTY, readyLocalModels: null, cloudProviders: ['openai'] })).toBe('ready');
  });

  it('vertexConfigured alone is ignored when its own probe failed', () => {
    // It rides model:getCloudKeyStatus — a stale `true` next to a null provider
    // list is not evidence of anything.
    expect(interpretReadiness({ ...EMPTY, cloudProviders: null, vertexConfigured: true })).toBe('unknown');
  });
});

describe('recommendLocalModel', () => {
  const REGISTRY = [
    { id: 'tiny',  label: 'Qwen 0.8B',  task: 'chat', minRamGb: 2 },
    { id: 'small', label: 'Qwen 2B',    task: 'chat', minRamGb: 4 },
    { id: 'big',   label: 'Qwen 9B',    task: 'chat', minRamGb: 12 },
    { id: 'embed', label: 'e5',         task: 'embedding', minRamGb: 1 },
  ];

  it('recommends the largest chat model that fits free memory', () => {
    expect(recommendLocalModel(REGISTRY, 8)).toEqual({ model: REGISTRY[1], ramGb: 8 });
    expect(recommendLocalModel(REGISTRY, 16)).toEqual({ model: REGISTRY[2], ramGb: 16 });
  });

  it('never recommends an embedder as a chat model', () => {
    expect(recommendLocalModel(REGISTRY, 1.5)).toEqual({ model: null, ramGb: 1.5 });
  });

  it('says so when nothing fits, instead of proposing the smallest anyway', () => {
    expect(recommendLocalModel(REGISTRY, 1)).toEqual({ model: null, ramGb: 1 });
  });

  it('makes NO claim when memory or the registry could not be read', () => {
    expect(recommendLocalModel(REGISTRY, null)).toBeNull();
    expect(recommendLocalModel(null, 16)).toBeNull();
    expect(recommendLocalModel([], 16)).toBeNull();
  });
});

describe('hasEverBeenReady / markEverReady', () => {
  beforeEach(() => localStorage.removeItem(INTELLIGENCE_SEEN_KEY));

  it('unset — never latched — is false', () => {
    expect(hasEverBeenReady()).toBe(false);
  });

  it('markEverReady latches it, permanently', () => {
    markEverReady();
    expect(hasEverBeenReady()).toBe(true);
  });

  it('🚨 a blocked localStorage READ defaults to true AND logs — was the one silent catch of the pair', () => {
    // markEverReady() (3 lines below the source) already logged on this exact
    // failure; hasEverBeenReady() silently returning `true` with no trail was
    // the asymmetry.
    const getItem = vi.spyOn(window.localStorage, 'getItem')
      .mockImplementation(() => { throw new Error('SecurityError'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(hasEverBeenReady()).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      getItem.mockRestore();
      warn.mockRestore();
    }
  });

  it('a blocked localStorage WRITE is caught and logged (the already-fixed side)', () => {
    const setItem = vi.spyOn(window.localStorage, 'setItem')
      .mockImplementation(() => { throw new Error('QuotaExceededError'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => markEverReady()).not.toThrow();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      setItem.mockRestore();
      warn.mockRestore();
    }
  });
});
