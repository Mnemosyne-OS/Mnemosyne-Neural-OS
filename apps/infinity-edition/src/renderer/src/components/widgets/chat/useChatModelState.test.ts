// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatModelState — the chat's live view of which model runs.
 *
 * The route can now be switched from OUTSIDE this window: the capture
 * browser's Ask panel offers the routes this machine can run and applies the
 * choice from main. Without the bridge below the pill would go on naming the
 * model the other window just replaced, until a reload — the same « two
 * surfaces disagreeing about one stored fact » the attention needed a bridge
 * for, and the reason this file exists at all.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatModelState } from './useChatModelState';

const model = () => (window as unknown as {
  mnemo: { model: { getConfig: ReturnType<typeof vi.fn>; onConfigChanged: ReturnType<typeof vi.fn> } };
}).mnemo.model;

const mount = () => renderHook(() => useChatModelState({ topK: 5, setTopK: vi.fn() }));

describe('a route switched from another window', () => {
  beforeEach(() => {
    model().getConfig.mockClear();
    model().onConfigChanged.mockClear();
    model().onConfigChanged.mockReturnValue(() => {});
    model().getConfig.mockResolvedValue({ mode: 'cloud' });
  });

  it('subscribes to main on mount', () => {
    mount();
    expect(model().onConfigChanged).toHaveBeenCalledTimes(1);
  });

  it('re-reads the config when main says it changed', async () => {
    mount();
    await waitFor(() => expect(model().getConfig).toHaveBeenCalled());
    const before = model().getConfig.mock.calls.length;
    const push = model().onConfigChanged.mock.calls.at(-1)![0] as (c: unknown) => void;
    model().getConfig.mockResolvedValue({ mode: 'local' });
    act(() => { push({ llmModel: 'qwen3.5-7b' }); });
    await waitFor(() => expect(model().getConfig.mock.calls.length).toBeGreaterThan(before));
  });

  it('⚠️ unsubscribes on unmount — a pushed change must not reach a dead hook', () => {
    const off = vi.fn();
    model().onConfigChanged.mockReturnValue(off);
    mount().unmount();
    expect(off).toHaveBeenCalled();
  });

  it('🚨 an older preload with no bridge is survivable — the chat must still mount', () => {
    // The cleanup calls what the subscribe returned; an undefined one there
    // throws at unmount, which fails the NEXT test rather than this one.
    model().onConfigChanged.mockReturnValue(undefined);
    expect(() => mount().unmount()).not.toThrow();
  });

  it('still follows the pill in its OWN window', async () => {
    mount();
    await waitFor(() => expect(model().getConfig).toHaveBeenCalled());
    const before = model().getConfig.mock.calls.length;
    act(() => { window.dispatchEvent(new CustomEvent('mnemo:modelChanged', { detail: {} })); });
    await waitFor(() => expect(model().getConfig.mock.calls.length).toBeGreaterThan(before));
  });
});
