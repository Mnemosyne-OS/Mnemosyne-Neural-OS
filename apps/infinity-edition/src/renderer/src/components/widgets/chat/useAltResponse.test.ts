// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAltResponse.test.ts — the alt tab must not be able to hang the whole chat.
 *
 * `generateAltResponse` sets `isStreaming` true and only clears it from inside the
 * onChunk/onStage listeners or the infer() promise settling. Before this test file
 * existed, the hook had ZERO coverage and NO safety timeout at all — unlike
 * useInferenceRunner.startInfer, which has a 300s initial + 60s per-token-stall
 * timer specifically to guarantee termination even when the stream never sends
 * `done: true`. A hung alt-response stream left isGeneratingAlt/isStreaming stuck
 * true forever, which also blocks send()/new/load conversation for the rest of
 * the session — this is what the timeout tests below guard against.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAltResponse, type UseAltResponseParams } from './useAltResponse';
import type { Message, ChatVaultEntry } from './chatTypes';

vi.mock('../../../lib/modelErrors', () => ({ localizeModelError: (m: string) => m }));

const infer = vi.fn();
const NOTES_VAULT: ChatVaultEntry = {
  id: 'notes-1', name: 'Notes', type: 'notes', state: 'ready', chronicleCount: 3,
};

/** Drives the hook with a two-message conversation; the mnemosyne reply is at index 1. */
function runner(overrides: Partial<UseAltResponseParams> = {}) {
  let messages: Message[] = overrides.messages ?? [
    { role: 'user', content: 'q' },
    { role: 'mnemosyne', content: 'the first answer' },
  ];
  const setMessages = vi.fn((u: unknown) => {
    messages = typeof u === 'function' ? (u as (p: Message[]) => Message[])(messages) : (u as Message[]);
  });
  const setIsStreaming = vi.fn();
  const cleanupRef: React.MutableRefObject<(() => void) | null> = { current: null };
  const params: UseAltResponseParams = {
    messages,
    setMessages: setMessages as never,
    isStreaming: false,
    setIsStreaming,
    vaultList: [NOTES_VAULT],
    cleanupRef,
    personaBlock: '',
    mbtiLens: undefined as never,
    profile: null,
    lang: 'en',
    topK: 5,
    queryMode: 'HYBRID',
    thinkingMode: undefined as never,
    lambda: 0.5,
    openMind: false,
    voiceMode: false,
    companionVoice: false,
    protectedLock: undefined,
    t: (k: string) => k,
    ...overrides,
  };
  const hook = renderHook((props: UseAltResponseParams) => useAltResponse(props), { initialProps: params });
  return { hook, reply: () => messages[1] as Message, setIsStreaming, cleanupRef };
}

beforeEach(() => {
  vi.clearAllMocks();
  (window as unknown as { mnemo: unknown }).mnemo = {
    model: {
      infer,
      onChunk: vi.fn(() => vi.fn()),
      onStage: vi.fn(() => vi.fn()),
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a hung stream is terminated, not stuck forever', () => {
  it('a stream with no chunks and no resolution is cut off after 300s', async () => {
    vi.useFakeTimers();
    // infer() never resolves — the exact shape of a hung provider call.
    infer.mockReturnValue(new Promise(() => {}));
    const { hook, reply, setIsStreaming } = runner();

    await act(async () => { hook.result.current.generateAltResponse(1); });
    expect(reply().isGeneratingAlt).toBe(true);

    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });

    expect(reply().isGeneratingAlt, 'the alt tab never terminated').toBe(false);
    expect(reply().altContent).toContain('chat.errorLocalTimeout');
    // The last setIsStreaming(false) call is what unblocks send()/new/load elsewhere.
    expect(setIsStreaming).toHaveBeenLastCalledWith(false);
  });

  it('a stream that stalls mid-token after the first chunk is cut off after 60s', async () => {
    vi.useFakeTimers();
    let onChunk: ((c: { text: string; done: boolean }) => void) | undefined;
    (window as unknown as { mnemo: { model: { onChunk: (fn: never) => () => void } } }).mnemo.model.onChunk = vi.fn((fn) => {
      onChunk = fn as never;
      return vi.fn();
    });
    infer.mockReturnValue(new Promise(() => {})); // never resolves; only the chunk stream matters here
    const { hook, reply } = runner();

    await act(async () => { hook.result.current.generateAltResponse(1); });
    // One real token arrives, resetting the timer to the 60s stall window.
    await act(async () => { onChunk?.({ text: 'partial', done: false }); });
    expect(reply().altContent).toBe('partial');

    // 299s more (short of the 300s initial ceiling) but past the 60s stall window.
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });

    expect(reply().isGeneratingAlt, 'a per-token stall was not caught').toBe(false);
    expect(reply().altContent, 'partial content already received must be kept, not overwritten by the error').toBe('partial');
  });

  it('a normal completion within the window clears the timer (no timeout fires after)', async () => {
    vi.useFakeTimers();
    infer.mockResolvedValue({ success: true, ragSources: [] });
    const { hook, reply } = runner();

    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(reply().isGeneratingAlt).toBe(false);
    expect(reply().altContent).not.toContain('errorLocalTimeout');

    // If the safety timer were not cleared on completion, this would still fire
    // and stomp the already-finished message back into an error state.
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    expect(reply().altContent).not.toContain('errorLocalTimeout');
  });
});

describe('guard clauses', () => {
  it('does nothing when the target message is not a mnemosyne reply', async () => {
    const { hook, reply } = runner({
      messages: [{ role: 'user', content: 'q' }, { role: 'user', content: 'also user' }],
    });
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(reply().isGeneratingAlt).toBeUndefined();
    expect(infer).not.toHaveBeenCalled();
  });

  it('does nothing when already streaming', async () => {
    const { hook, reply } = runner({ isStreaming: true });
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(reply().isGeneratingAlt).toBeUndefined();
    expect(infer).not.toHaveBeenCalled();
  });

  it('does nothing when there is no notes vault to switch to', async () => {
    const { hook, reply } = runner({ vaultList: [] });
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(reply().isGeneratingAlt).toBeUndefined();
    expect(infer).not.toHaveBeenCalled();
  });
});

describe('an alternative refused for want of credit carries the packs', () => {
  it.each([
    ['no_account', 'no_account'],
    ['CLOUD_CREDITS_EXHAUSTED', 'exhausted'],
  ] as const)('%s sets altCreditBlock on the message, so the doors are drawn under the alternative', async (errorCode, reason) => {
    infer.mockResolvedValue({ success: false, error: 'refused', errorCode });
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(reply().altContent).toContain('refused');
    expect(reply().altCreditBlock, 'the refusal left no way on').toEqual({ reason });
    expect(reply().creditBlock, 'the first answer is not the one refused').toBeUndefined();
  });

  it('a refusal buying does not fix sets nothing', async () => {
    infer.mockResolvedValue({ success: false, error: 'bad key', errorCode: 'CLOUD_AUTH_FAILED' });
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(reply().altCreditBlock).toBeUndefined();
  });
});

describe('a finished alternative leaves NOTHING subscribed', () => {
  /**
   * Same defect as the main runner had, in the file that copied its shape: the
   * chunk rail was dropped on every path, the STAGE rail only by Stop/unmount.
   * An alternative that simply finished left a `model:inferStage` listener
   * behind, still writing `pipelineStage` onto the message index it captured.
   */
  let unsubStage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    unsubStage = vi.fn();
    (window as unknown as { mnemo: { model: Record<string, unknown> } }).mnemo.model.onStage =
      vi.fn(() => unsubStage);
  });

  it('drops the stage rail when the answer comes back', async () => {
    infer.mockResolvedValue({ success: true, ragSources: [] });
    const { hook } = runner();
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(unsubStage, 'one leaked stage listener per alternative answer').toHaveBeenCalled();
  });

  it('drops it on a refusal too', async () => {
    infer.mockResolvedValue({ success: false, error: 'nope' });
    const { hook } = runner();
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(unsubStage).toHaveBeenCalled();
  });

  it('releases the cleanup slot only while it is still ours', async () => {
    const cleanupRef: { current: (() => void) | null } = { current: null };
    const newerTurn = vi.fn();
    infer.mockImplementation(async () => {
      // Stop, then a brand-new turn claiming the slot while this call is in flight.
      cleanupRef.current = newerTurn;
      return { success: true, ragSources: [] };
    });
    const { hook } = runner({ cleanupRef });
    await act(async () => { await hook.result.current.generateAltResponse(1); });
    expect(cleanupRef.current, 'the alternative wiped a newer turn out of Stop\'s reach').toBe(newerTurn);
  });
});
