// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useInferenceRunner.test.ts — the refusal has to reach the user, and the consent
 * must not outlive the call.
 *
 * Doc 77 §4 named this as the one thing left uncovered: "the renderer wiring of
 * useInferenceRunner — the drift guard checks that the code EXISTS, not that it
 * runs". That gap is load-bearing. Deleting the two lines that set `protectedBlock`
 * and remember the refused turn removes the "send anyway" button entirely — the
 * guard becomes the dead end it was explicitly redesigned not to be — and every
 * errorCode drift assertion stays green, because the string comparison is still
 * there, feeding nothing.
 *
 * Three things are asserted here that no source grep can see:
 *   - a governance refusal marks the message so the choice can be offered;
 *   - consenting replays THAT turn, verbatim, with the flag on;
 *   - the flag is gone on the very next call. "Send this answer" must never
 *     quietly become "open the route".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useInferenceRunner, abortActiveStream, type InferRequest } from './useInferenceRunner';
import type { Message } from './chatTypes';
import { MEMORY_SERVED_EVENT } from '../../canvas/canvasPan';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));
vi.mock('./chatArchiver', () => ({
  detectCreateDocRequest: () => ({ matches: false }),
  runArchiver: vi.fn(),
}));
vi.mock('../../../lib/modelErrors', () => ({ localizeModelError: (m: string) => m }));

const infer = vi.fn();
const REFUSAL = {
  success: false,
  errorCode: 'PROTECTED_VAULT_CLOUD_BLOCKED',
  error: '[ERR_PROTECTED_VAULT_CLOUD_BLOCKED] …',
  protectedVaults: ['Journal Personnel'],
};

/** Drives the hook with a two-message conversation; the reply is at index 1. */
function runner() {
  let messages: Message[] = [
    { role: 'user', content: 'q' },
    { role: 'mnemosyne', content: '', streaming: true },
  ];
  const setMessages = vi.fn((u: unknown) => {
    messages = typeof u === 'function' ? (u as (p: Message[]) => Message[])(messages) : (u as Message[]);
  });
  const hook = renderHook(() => useInferenceRunner({
    setMessages: setMessages as never,
    setIsStreaming: vi.fn(),
    cleanupRef: { current: null },
    inputRef: { current: null },
  }));
  return { hook, reply: () => messages[1] as Message };
}

const request = (over: Partial<InferRequest> = {}): InferRequest => ({
  prompt: 'the exact prompt that was refused',
  systemPrompt: 'SYS',
  streamIdx: 1,
  reqTopK: 5,
  reqQueryMode: 'HYBRID',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  (window as unknown as { mnemo: unknown }).mnemo = {
    model: {
      infer,
      onChunk: vi.fn(() => vi.fn()),
      onStage: vi.fn(() => vi.fn()),
      abort: vi.fn().mockResolvedValue(undefined),
    },
  };
});

describe('a governance refusal is a decision, not a crash', () => {
  it('marks the message so the choice can be offered', async () => {
    infer.mockResolvedValue(REFUSAL);
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(reply().protectedBlock, 'the refusal left no way forward').toEqual({ vaults: ['Journal Personnel'] });
    expect(reply().error).toBe(true);
  });

  it('names the vaults rather than showing the raw provider string', async () => {
    infer.mockResolvedValue(REFUSAL);
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(reply().content).toContain('chat.errorProtectedVaultCloud');
    expect(reply().content, 'the English ERR_ string reached the user').not.toContain('ERR_PROTECTED_VAULT_CLOUD_BLOCKED');
  });

  it('an ordinary failure gets no button', async () => {
    infer.mockResolvedValue({ success: false, errorCode: 'CLOUD_QUOTA_EXHAUSTED', error: 'quota' });
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(reply().protectedBlock).toBeUndefined();
  });

  it('a spent Mnemosyne balance gets its own sentence, never the provider-quota one', async () => {
    // Seen on screen 2026-09-22: $0.00 balance, and the reply said « wait a
    // minute and retry ». Nothing refills by waiting; the sentence must say so.
    infer.mockResolvedValue({ success: false, errorCode: 'CLOUD_CREDITS_EXHAUSTED', error: 'Credit budget exhausted' });
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(reply().content).toContain('chat.errorCreditsExhausted');
    expect(reply().content).not.toContain('chat.errorCloudQuota');
    expect(reply().content, 'the raw gate prose reached the user').not.toContain('Credit budget exhausted');
  });

  it('a wallet with no credit grant is told so, never sent to check an API key', async () => {
    // Field report 2026-12-10 (packaged 2.4.5, in Spanish): « clave API
    // inválida o ausente » over a wallet the gate had refused as `no_account`.
    infer.mockResolvedValue({ success: false, errorCode: 'no_account', error: '[Mnemosyne Cloud] This wallet has no credit grant.' });
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(reply().content).toContain('chat.errorCreditsNoAccount');
    expect(reply().content).not.toContain('chat.errorCloudAuth');
  });
});

describe('a credit refusal offers the ways on (field 2026-12-10)', () => {
  // The sentence alone was a dead end: the bubble must carry the mark that
  // draws the three doors (buy, own key, a local model) under it.
  it.each([
    ['no_account', 'no_account'],
    ['CLOUD_CREDITS_EXHAUSTED', 'exhausted'],
  ] as const)('%s marks the message with its reason', async (errorCode, reason) => {
    infer.mockResolvedValue({ success: false, errorCode, error: '[Mnemosyne Cloud] refused' });
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(reply().creditBlock, 'the refusal left no way on').toEqual({ reason });
    expect(reply().error).toBe(true);
  });

  it.each(['CLOUD_QUOTA_EXHAUSTED', 'CLOUD_AUTH_FAILED', 'PROTECTED_VAULT_CLOUD_BLOCKED'])(
    '%s gets no credit doors: buying would not help', async (errorCode) => {
      infer.mockResolvedValue({ success: false, errorCode, error: 'x', protectedVaults: ['J'] });
      const { hook, reply } = runner();
      await act(async () => { await hook.result.current.startInfer(request()); });
      expect(reply().creditBlock).toBeUndefined();
    });
});

describe('consent replays THAT turn, and nothing else', () => {
  it('resends the refused request verbatim, with the flag on', async () => {
    infer.mockResolvedValue(REFUSAL);
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });

    infer.mockResolvedValue({ success: true, text: 'the answer' });
    await act(async () => { await hook.result.current.retryWithProtectedConsent(1); });

    // Rebuilding the turn from current UI state would silently answer a slightly
    // different question — scope, focused node, attachments.
    const replay = infer.mock.calls[1]?.[0] as { prompt?: string; allowProtectedCloud?: boolean };
    expect(replay?.prompt).toBe('the exact prompt that was refused');
    expect(replay?.allowProtectedCloud).toBe(true);
  });

  it('clears the refusal before replaying', async () => {
    infer.mockResolvedValue(REFUSAL);
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    infer.mockResolvedValue({ success: true, text: 'the answer' });
    await act(async () => { await hook.result.current.retryWithProtectedConsent(1); });
    await waitFor(() => expect(reply().protectedBlock).toBeUndefined());
    expect(reply().error).toBe(false);
  });

  it('does nothing for a message that was never refused', async () => {
    const { hook } = runner();
    let started: boolean | undefined;
    await act(async () => { started = await hook.result.current.retryWithProtectedConsent(1); });
    expect(started).toBe(false);
    expect(infer).not.toHaveBeenCalled();
  });

  it('the consent is spent — a second click replays nothing', async () => {
    infer.mockResolvedValue(REFUSAL);
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    infer.mockResolvedValue({ success: true, text: 'the answer' });
    await act(async () => { await hook.result.current.retryWithProtectedConsent(1); });
    infer.mockClear();
    let again: boolean | undefined;
    await act(async () => { again = await hook.result.current.retryWithProtectedConsent(1); });
    expect(again).toBe(false);
    expect(infer).not.toHaveBeenCalled();
  });
});

describe('consent is per call — it lives nowhere', () => {
  it('the NEXT question carries no consent', async () => {
    // The one that matters. "Send this answer" must never become "open the route":
    // the following turn has to be refused again if it still carries protected memory.
    infer.mockResolvedValue(REFUSAL);
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    infer.mockResolvedValue({ success: true, text: 'ok' });
    await act(async () => { await hook.result.current.retryWithProtectedConsent(1); });

    infer.mockClear();
    await act(async () => { await hook.result.current.startInfer(request({ prompt: 'a new question' })); });
    const next = infer.mock.calls[0]?.[0] as { allowProtectedCloud?: boolean };
    expect(next?.allowProtectedCloud, 'consent leaked into the next question').toBeFalsy();
  });
});

describe('the conversation lock travels with the request', () => {
  it('sends what earlier turns of this conversation read', async () => {
    infer.mockResolvedValue({ success: true, text: 'ok' });
    const { hook } = runner();
    await act(async () => {
      await hook.result.current.startInfer(request({ conversationLockVaults: ['Journal Personnel'] }));
    });
    const sent = infer.mock.calls[0]?.[0] as { conversationLockVaults?: string[] };
    expect(sent?.conversationLockVaults).toEqual(['Journal Personnel']);
  });

  it('reports back what the answer was grounded in', async () => {
    infer.mockResolvedValue({ success: true, text: 'ok', readProtectedVaults: ['Journal Personnel'] });
    const onGrounding = vi.fn();
    const hook = renderHook(() => useInferenceRunner({
      setMessages: vi.fn() as never,
      setIsStreaming: vi.fn(),
      cleanupRef: { current: null },
      inputRef: { current: null },
      onGrounding,
    }));
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(onGrounding).toHaveBeenCalledWith(['Journal Personnel']);
  });
});

describe('G21 — a cut on the last chunk lands on the message', () => {
  type Chunk = { text: string; done: boolean; cut?: 'length' | 'safety' | 'other'; finishReason?: string };
  let emit: ((c: Chunk) => void) | null = null;

  beforeEach(() => {
    emit = null;
    (window as unknown as { mnemo: { model: { onChunk: unknown } } }).mnemo.model.onChunk =
      vi.fn((cb: (c: Chunk) => void) => { emit = cb; return vi.fn(); });
    // No `text` in the result: the runner waits for done:true on the chunk rail.
    infer.mockResolvedValue({ success: true });
  });

  it('writes {kind, reason} from the done chunk, and keeps the words that arrived', async () => {
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    await act(async () => {
      emit!({ text: 'Half a', done: false });
      emit!({ text: '', done: true, cut: 'length', finishReason: 'MAX_TOKENS' });
    });
    expect(reply().content).toBe('Half a');
    expect(reply().cut).toEqual({ kind: 'length', reason: 'MAX_TOKENS' });
  });

  it('a bare done leaves the message without a cut', async () => {
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    await act(async () => {
      emit!({ text: 'Whole.', done: false });
      emit!({ text: '', done: true });
    });
    expect(reply().cut).toBeUndefined();
  });

  it('a cut with no provider word falls back to the kind, so the hint is never empty', async () => {
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    await act(async () => { emit!({ text: '', done: true, cut: 'safety' }); });
    expect(reply().cut).toEqual({ kind: 'safety', reason: 'safety' });
  });
});

describe('abortActiveStream — the widget-close case the Stop button already covered', () => {
  // Closing the chat widget mid-answer used to only drop the chunk/stage
  // listeners: the underlying model call (local compute, or a billed cloud
  // request) kept running to completion with nobody left to show it. This is
  // the function the widget's unmount effect calls instead.
  it('does nothing when no stream is active', () => {
    const cleanupRef = { current: null };
    abortActiveStream(cleanupRef);
    expect((window as unknown as { mnemo: { model: { abort: unknown } } }).mnemo.model.abort)
      .not.toHaveBeenCalled();
  });

  it('aborts the model call, runs the subscription cleanup, and drops the ref', () => {
    const unsub = vi.fn();
    const cleanupRef = { current: unsub as (() => void) | null };
    abortActiveStream(cleanupRef);
    expect((window as unknown as { mnemo: { model: { abort: unknown } } }).mnemo.model.abort)
      .toHaveBeenCalledTimes(1);
    expect(unsub).toHaveBeenCalledTimes(1);
    expect(cleanupRef.current, 'a second unmount-style call must find nothing left to abort').toBeNull();
  });

  it('a failed abort still runs the subscription cleanup — the widget does not hang on it', async () => {
    (window as unknown as { mnemo: { model: { abort: unknown } } }).mnemo.model.abort =
      vi.fn().mockRejectedValue(new Error('ipc gone'));
    const unsub = vi.fn();
    const cleanupRef = { current: unsub as (() => void) | null };
    abortActiveStream(cleanupRef);
    expect(unsub).toHaveBeenCalledTimes(1);
    expect(cleanupRef.current).toBeNull();
  });
});

describe('a finished turn leaves NOTHING subscribed', () => {
  /**
   * The chunk rail was unsubscribed on every path; the STAGE rail was not. It
   * was only dropped by Stop/unmount, so an ordinary turn — the common case —
   * left one `model:inferStage` listener behind, and the next turn left another.
   * They are not idle: each one still writes `pipelineStage` onto the message
   * index it captured, so turn 10's "searching memory" also lit up turn 1's
   * bubble. Nothing in the old suite looked at `onStage`'s return value.
   */
  type Chunk = { text: string; done: boolean };
  let emit: ((c: Chunk) => void) | null = null;
  let unsubChunk: ReturnType<typeof vi.fn>;
  let unsubStage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    emit = null;
    unsubChunk = vi.fn();
    unsubStage = vi.fn();
    const model = (window as unknown as { mnemo: { model: Record<string, unknown> } }).mnemo.model;
    model.onChunk = vi.fn((cb: (c: Chunk) => void) => { emit = cb; return unsubChunk; });
    model.onStage = vi.fn(() => unsubStage);
  });

  it('drops the stage rail when the stream ends with done:true', async () => {
    infer.mockResolvedValue({ success: true });
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    await act(async () => { emit!({ text: 'hi', done: false }); emit!({ text: '', done: true }); });
    expect(unsubStage, 'one leaked stage listener per completed turn').toHaveBeenCalled();
    expect(unsubChunk).toHaveBeenCalled();
  });

  it('drops it on a non-streaming answer too', async () => {
    infer.mockResolvedValue({ success: true, text: 'the whole answer' });
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(unsubStage).toHaveBeenCalled();
  });

  it('drops it on a refusal', async () => {
    infer.mockResolvedValue(REFUSAL);
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(unsubStage).toHaveBeenCalled();
  });

  it('drops it when the call throws', async () => {
    infer.mockRejectedValue(new Error('ipc gone'));
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(unsubStage).toHaveBeenCalled();
  });

  it('does not steal the cleanup slot a NEWER turn has claimed', async () => {
    // Stop clears `cleanupRef` itself, and the killed turn's infer promise lands
    // afterwards — sometimes after the human has already sent the next question.
    // The old tail of `finish()` nulled the ref unconditionally, which put the
    // new turn's subscriptions out of reach of Stop.
    const cleanupRef: { current: (() => void) | null } = { current: null };
    const hook = renderHook(() => useInferenceRunner({
      setMessages: vi.fn() as never,
      setIsStreaming: vi.fn(),
      cleanupRef,
      inputRef: { current: null },
    }));
    const newerTurn = vi.fn();
    infer.mockImplementation(async () => {
      // Stand in for Stop plus a brand-new turn taking the slot mid-flight.
      cleanupRef.current = newerTurn;
      return { success: true, text: 'late answer' };
    });
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(cleanupRef.current, 'the older turn wiped the newer one out of Stop\'s reach').toBe(newerTurn);
  });
});

describe('memory cut by the window reaches the message (field 2026-10-17)', () => {
  it('copies memoryTrimmed onto the reply, even when no source was read', async () => {
    // At 0 kept there is no ragSources at all: memoryTrimmed alone must open the copy.
    const trimmed = { kept: 0, found: 5, windowTokens: 4096, declared: true };
    infer.mockResolvedValue({ success: true, text: 'ok', memoryTrimmed: trimmed });
    const { hook, reply } = runner();
    await act(async () => { await hook.result.current.startInfer(request()); });
    expect(reply().memoryTrimmed).toEqual(trimmed);
  });
});

describe('an answer given memory tells the brain backdrop (doc 173 §8)', () => {
  const served = (widgetId?: string) => {
    const heard: unknown[] = [];
    const listen = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener(MEMORY_SERVED_EVENT, listen);
    const hook = renderHook(() => useInferenceRunner({
      setMessages: vi.fn() as never,
      setIsStreaming: vi.fn(),
      cleanupRef: { current: null },
      inputRef: { current: null },
      widgetId,
    }));
    return { hook, heard, stop: () => window.removeEventListener(MEMORY_SERVED_EVENT, listen) };
  };

  it('counts the sources and the images served, for the window the answer is in', async () => {
    infer.mockResolvedValue({ success: true, text: 'ok', ragSources: [{ vault: 'A', text: 'a' }, { vault: 'B', text: 'b' }], imageResults: [{}] });
    const { hook, heard, stop } = served('chat-7');
    await act(async () => { await hook.result.current.startInfer(request()); });
    stop();
    expect(heard).toEqual([{ widgetId: 'chat-7', memory: 2, images: 1 }]);
  });

  it('says nothing when nothing was served, or when it does not know its window', async () => {
    infer.mockResolvedValue({ success: true, text: 'ok' });
    const a = served('chat');
    await act(async () => { await a.hook.result.current.startInfer(request()); });
    a.stop();
    infer.mockResolvedValue({ success: true, text: 'ok', ragSources: [{ vault: 'A', text: 'a' }] });
    const b = served(undefined);
    await act(async () => { await b.hook.result.current.startInfer(request()); });
    b.stop();
    expect([...a.heard, ...b.heard]).toEqual([]);
  });
});

describe('the conversation travels with the turn', () => {
  it('sends conversationId, so the local route keeps what its image reader saw', async () => {
    infer.mockResolvedValue({ success: true, text: 'the answer' });
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request({ conversationId: 'conv-1' })); });
    expect((infer.mock.calls[0]?.[0] as { conversationId?: string })?.conversationId).toBe('conv-1');
  });
});

// Doc 207 lot 3: Settings › Harness decides whether the chat turn asks for the manual.
describe('the manual rides the request as Settings › Harness says', () => {
  afterEach(() => localStorage.clear());

  it('by default the manual is asked for, in the UI language', async () => {
    infer.mockResolvedValue({ success: true, text: 'ok' });
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request({ ragQuery: 'bonjour' })); });
    expect((infer.mock.calls[0]?.[0] as { manualLocale?: string }).manualLocale).toBe('en');
  });

  it('off: the request carries no manualLocale, so main reads no page', async () => {
    localStorage.setItem('mnemo:chat_manual_mode', 'off');
    infer.mockResolvedValue({ success: true, text: 'ok' });
    const { hook } = runner();
    await act(async () => { await hook.result.current.startInfer(request({ ragQuery: 'how do I create a vault' })); });
    expect(infer.mock.calls[0]?.[0]).not.toHaveProperty('manualLocale');
  });
});
