// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultAttention — the one way to write the attention, and now the one way to
 * HEAR it written elsewhere.
 *
 * The attention gained a fourth editor that does not live in this window: the
 * capture browser's Ask panel runs from main. Without the bridge the pad, the
 * chat pill and the neural map would go on showing the attention as it was
 * until a reload — two surfaces disagreeing about one stored fact, which is the
 * failure the single fact exists to prevent.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { VAULT_WEIGHTS_EVENT, publishAttention, startAttentionBridge } from './vaultAttention';

const bridge = () =>
  (window as unknown as { mnemo: { vault: { onWeightsChanged: ReturnType<typeof vi.fn> } } }).mnemo.vault.onWeightsChanged;

/** The last callback main was handed, so a test can push through it. */
function pushFromMain(payload: unknown): void {
  const cb = bridge().mock.calls.at(-1)?.[0] as ((a: unknown) => void) | undefined;
  expect(cb, 'startAttentionBridge never subscribed').toBeTypeOf('function');
  cb!(payload);
}

describe('startAttentionBridge', () => {
  beforeEach(() => {
    bridge().mockClear();
    bridge().mockReturnValue(() => {});
  });

  it('turns a push from main into the event every surface already listens to', () => {
    const heard: unknown[] = [];
    const onEvent = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener(VAULT_WEIGHTS_EVENT, onEvent);
    try {
      startAttentionBridge();
      pushFromMain({ byId: { a: 0 }, byName: { Notes: 0 } });
      expect(heard).toEqual([{ byId: { a: 0 }, byName: { Notes: 0 } }]);
    } finally {
      window.removeEventListener(VAULT_WEIGHTS_EVENT, onEvent);
    }
  });

  it('🚨 never writes back — what arrives is already on disk', () => {
    const setWeights = (window as unknown as { mnemo: { vault: { setWeights: ReturnType<typeof vi.fn> } } }).mnemo.vault.setWeights;
    setWeights.mockClear();
    startAttentionBridge();
    pushFromMain({ byId: { a: 0 }, byName: {} });
    // A write-back would be a second writer racing the first for no reason,
    // and on a failure it would report an error about someone else's gesture.
    expect(setWeights).not.toHaveBeenCalled();
  });

  it('⚠️ carries both spellings through — the neural map can only key on the name', () => {
    const heard: any[] = [];
    const onEvent = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener(VAULT_WEIGHTS_EVENT, onEvent);
    try {
      startAttentionBridge();
      // 🎭 A half-shaped push must still produce both keys: an absent `byName`
      // reaching the map as `undefined` is the empty-map bug by another route.
      pushFromMain({ byId: { a: 50 } });
      expect(heard.at(-1)).toEqual({ byId: { a: 50 }, byName: {} });
    } finally {
      window.removeEventListener(VAULT_WEIGHTS_EVENT, onEvent);
    }
  });

  it('ignores a payload that is not an object rather than dispatching nonsense', () => {
    const heard: unknown[] = [];
    const onEvent = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener(VAULT_WEIGHTS_EVENT, onEvent);
    try {
      startAttentionBridge();
      pushFromMain(null);
      pushFromMain('all of them');
      expect(heard).toEqual([]);
    } finally {
      window.removeEventListener(VAULT_WEIGHTS_EVENT, onEvent);
    }
  });

  it('gives back the unsubscriber main handed it', () => {
    const off = vi.fn();
    bridge().mockReturnValue(off);
    startAttentionBridge()();
    expect(off).toHaveBeenCalled();
  });

  it('🚨 a missing bridge is survivable AND said — a pad going stale reads as a pad bug', () => {
    bridge().mockReturnValue(undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => startAttentionBridge()()).not.toThrow();
      expect(warn).toHaveBeenCalled();
    } finally { warn.mockRestore(); }
  });
});

describe('publishAttention', () => {
  it('still persists — the bridge did not take the write path with it', async () => {
    const setWeights = (window as unknown as { mnemo: { vault: { setWeights: ReturnType<typeof vi.fn> } } }).mnemo.vault.setWeights;
    setWeights.mockClear();
    publishAttention({ byId: { a: 0 }, byName: { Notes: 0 } });
    expect(setWeights).toHaveBeenCalledWith({ a: 0 });
  });
});
