// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConversationManager.test.ts — the two races findings #18/#19 named, with a
 * real (fake-timer) IPC mock in control of WHEN each save actually lands.
 *
 * The hook had no dedicated test file beyond the pure conversationSignature
 * helper — exactly where a stale read-modify-write racing the debounced
 * autosave, and a delete with no isStreaming guard, would be caught by a real
 * test with controllable IPC mock timing, and by nothing else.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConversationManager, activeSignature } from './useConversationManager';
import type { Message } from './chatTypes';
import { rememberOutcome, clearOutcomes } from './verificationOutcomes';

const t = (k: string) => k;

function harness(initial: { messages: Message[]; isStreaming?: boolean; convIdSeed?: string }) {
  const props = {
    messages: initial.messages,
    setMessages: vi.fn(),
    isStreaming: initial.isStreaming ?? false,
    vecMode: 'disabled' as VectorizationMode,
    setVecMode: vi.fn(),
    targetVaultId: '',
    setTargetVaultId: vi.fn(),
    ragScopeVaultIds: [] as string[],
    setRagScopeVaultIds: vi.fn(),
    inputRef: { current: null },
    t,
  };
  const { result, rerender } = renderHook((p) => useConversationManager(p), { initialProps: props });
  return {
    result,
    props,
    /** Re-renders with new `messages`/`isStreaming` — simulates a live state update. */
    update: (over: Partial<typeof props>) => {
      Object.assign(props, over);
      rerender(props);
    },
  };
}

const userMsg = (content: string): Message => ({ role: 'user', content });
const replyMsg = (content: string, streaming = false): Message => ({ role: 'mnemosyne', content, streaming });

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(window.mnemo.conversation.save).mockClear().mockResolvedValue(true);
  vi.mocked(window.mnemo.conversation.get).mockClear().mockResolvedValue(null);
  vi.mocked(window.mnemo.conversation.delete).mockClear().mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('🚨 rename/recolor/pin of the ACTIVE conversation no longer races its own autosave', () => {
  it('a rename lands with the LIVE messages, not a stale get() snapshot, and is not later reverted', async () => {
    const h = harness({ messages: [userMsg('hello')] });
    const convId = h.result.current.convId;

    // A reply just streamed in — the autosave effect schedules its 500ms timer
    // with THIS content in its closure.
    h.update({ messages: [userMsg('hello'), replyMsg('a fresh reply')] });

    // Before that timer fires, the user renames the conversation from the sidebar.
    await act(async () => { await h.result.current.renameConversation(convId, '  My Chat  '); });

    // The rename's own save must have already landed, with the trimmed title
    // AND the live reply content — never a get()-sourced stale copy.
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
    const firstCall = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { title: string; messages: unknown[] };
    expect(firstCall.title).toBe('My Chat');
    expect(firstCall.messages).toHaveLength(2);
    // get() was never consulted for the active conversation's own metadata edit.
    expect(window.mnemo.conversation.get).not.toHaveBeenCalled();

    // Advance past the 500ms debounce window — the ORIGINAL autosave timer, if it
    // survived with its stale pre-rename closure, would revert the title here.
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    for (const call of vi.mocked(window.mnemo.conversation.save).mock.calls) {
      expect((call[0] as { title: string }).title, 'a later autosave reverted the rename').toBe('My Chat');
    }
  });

  it('setConversationColor on the active conversation writes immediately, live-state-sourced', async () => {
    const h = harness({ messages: [userMsg('hello'), replyMsg('reply')] });
    const convId = h.result.current.convId;

    await act(async () => { await h.result.current.setConversationColor(convId, '#ff0000'); });

    expect(window.mnemo.conversation.get).not.toHaveBeenCalled();
    const call = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { color?: string };
    expect(call.color).toBe('#ff0000');
  });

  it('clearing the color (undefined) is honoured, not silently kept', async () => {
    const h = harness({ messages: [userMsg('hello'), replyMsg('reply')] });
    const convId = h.result.current.convId;
    await act(async () => { await h.result.current.setConversationColor(convId, '#ff0000'); });
    await act(async () => { await h.result.current.setConversationColor(convId, undefined); });
    const lastCall = vi.mocked(window.mnemo.conversation.save).mock.calls.at(-1)?.[0] as { color?: string };
    expect(lastCall.color).toBeUndefined();
  });

  it('togglePinned on the active conversation flips from live state, not a stale get()', async () => {
    const h = harness({ messages: [userMsg('hello'), replyMsg('reply')] });
    const convId = h.result.current.convId;

    await act(async () => { await h.result.current.togglePinned(convId); });
    expect(window.mnemo.conversation.get).not.toHaveBeenCalled();
    let call = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { pinned?: boolean };
    expect(call.pinned).toBe(true);

    await act(async () => { await h.result.current.togglePinned(convId); });
    call = vi.mocked(window.mnemo.conversation.save).mock.calls[1]?.[0] as { pinned?: boolean };
    expect(call.pinned).toBeUndefined(); // false is written as `undefined`, matching the on-disk convention
  });

  it('rename/recolor/pin of an INACTIVE conversation still goes through get()+save (no live state to race)', async () => {
    const h = harness({ messages: [userMsg('hello')] });
    vi.mocked(window.mnemo.conversation.get).mockResolvedValue({
      id: 'other-conv', title: 'old', messages: [], updatedAt: '', vectorizationMode: 'disabled',
    } as never);

    await act(async () => { await h.result.current.renameConversation('other-conv', 'new title'); });
    expect(window.mnemo.conversation.get).toHaveBeenCalledWith('other-conv');
    const saved = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { title: string };
    expect(saved.title).toBe('new title');
  });
});

// 🚨 A save that FAILED used to be marked as done. `saveActiveConversationNow`
// stamps the signature before the IPC settles (for a documented reason: it
// stops a duplicate autosave from the re-render a rename causes), and every
// caller discards its result — so a refused write left the reply and the
// rename on screen, off the disk, with nothing scheduled to try again.
describe('🚨 a refused immediate save is un-marked and retried by the autosave', () => {
  it('a rename whose write main refuses lands on the next autosave, with the same title', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(window.mnemo.conversation.save).mockResolvedValueOnce(false);
    const h = harness({ messages: [userMsg('hello'), replyMsg('a fresh reply')] });
    const convId = h.result.current.convId;

    await act(async () => { await h.result.current.renameConversation(convId, 'Kept'); });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
    expect(error, 'a failed write must be said, not swallowed').toHaveBeenCalled();

    // The autosave is re-armed by the failure itself: no new message, no edit.
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(2);
    const retry = vi.mocked(window.mnemo.conversation.save).mock.calls[1]?.[0] as { title: string; messages: unknown[] };
    expect(retry.title).toBe('Kept');
    expect(retry.messages).toHaveLength(2);
    error.mockRestore();
  });

  it('an immediate save that THROWS is treated the same way, and the caller does not blow up', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(window.mnemo.conversation.save).mockRejectedValueOnce(new Error('EPIPE'));
    const h = harness({ messages: [userMsg('hello'), replyMsg('reply')] });
    const convId = h.result.current.convId;

    await act(async () => { await h.result.current.setConversationColor(convId, '#ff0000'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(2);
    const retry = vi.mocked(window.mnemo.conversation.save).mock.calls[1]?.[0] as { color?: string };
    expect(retry.color).toBe('#ff0000');
    error.mockRestore();
  });

  it('a successful immediate save is NOT followed by a duplicate autosave', async () => {
    const h = harness({ messages: [userMsg('hello')] });
    const convId = h.result.current.convId;
    h.update({ messages: [userMsg('hello'), replyMsg('a fresh reply')] });
    await act(async () => { await h.result.current.renameConversation(convId, 'Once'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
  });

  it('an autosave that main refuses is not marked as saved either — the next run writes again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(window.mnemo.conversation.save).mockResolvedValueOnce(false);
    const h = harness({ messages: [userMsg('hello'), replyMsg('reply')] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();

    // Same content, no edit: the effect re-runs on an unrelated dep and must
    // find the file still unsaved.
    h.update({ isStreaming: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });
});

describe('🚨 deleteConversation guards the active conversation while it is streaming', () => {
  it('refuses to delete the active conversation mid-stream', async () => {
    const h = harness({ messages: [userMsg('hello'), replyMsg('partial…', true)], isStreaming: true });
    const convId = h.result.current.convId;

    await act(async () => { await h.result.current.deleteConversation(convId); });

    expect(window.mnemo.conversation.delete, 'the file was deleted out from under an active stream').not.toHaveBeenCalled();
  });

  it('deletes the active conversation once streaming has ended', async () => {
    const h = harness({ messages: [userMsg('hello'), replyMsg('done')], isStreaming: false });
    const convId = h.result.current.convId;

    await act(async () => { await h.result.current.deleteConversation(convId); });

    expect(window.mnemo.conversation.delete).toHaveBeenCalledWith(convId, undefined);
  });

  it('deleting a DIFFERENT conversation is unaffected by the active one streaming', async () => {
    const h = harness({ messages: [userMsg('hello'), replyMsg('partial…', true)], isStreaming: true });

    await act(async () => { await h.result.current.deleteConversation('some-other-conv-id'); });

    expect(window.mnemo.conversation.delete).toHaveBeenCalledWith('some-other-conv-id', undefined);
  });
});

// The autosave waits 500 ms and its timer closes over the conversation that
// scheduled it. Leaving that conversation inside the window let the timer run
// against the next one. `setMessages` is a mock here, so the switch and the
// greeting re-render go in ONE act: a render in between would schedule a timer
// for the new id, clear the old one, and hide the defect.
describe('🚨 the pending autosave belongs to the conversation that scheduled it', () => {
  const saves = () => vi.mocked(window.mnemo.conversation.save).mock.calls
    .map((c) => c[0] as { id: string; title: string; messages: unknown[] });

  it('a new conversation started inside the window keeps an empty title, and the old one is saved with its last reply', async () => {
    const h = harness({ messages: [userMsg('first question')] });
    const oldId = h.result.current.convId;
    h.update({ messages: [userMsg('first question'), replyMsg('the last reply')] });

    act(() => {
      h.result.current.newConversation();
      h.update({ messages: [replyMsg('hi')] });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(h.result.current.convId).not.toBe(oldId);
    expect(h.result.current.convTitle, 'the new conversation took the old one’s title').toBe('');
    const old = saves().filter((c) => c.id === oldId);
    expect(old.at(-1)?.messages, 'the last reply of the old conversation never reached the disk').toHaveLength(2);
  });

  it('deleting the active conversation inside the window never writes it back, even while the delete is in flight', async () => {
    vi.mocked(window.mnemo.conversation.delete).mockImplementation(
      () => new Promise((resolve) => { setTimeout(() => resolve(true), 1000); }),
    );
    const h = harness({ messages: [userMsg('q')] });
    const id = h.result.current.convId;
    h.update({ messages: [userMsg('q'), replyMsg('a')] });

    await act(async () => {
      const deleting = h.result.current.deleteConversation(id);
      await vi.advanceTimersByTimeAsync(1000);
      await deleting;
      h.update({ messages: [replyMsg('hi')] });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(window.mnemo.conversation.delete).toHaveBeenCalledWith(id, undefined);
    expect(saves().filter((c) => c.id === id), 'the deleted conversation was written back').toHaveLength(0);
  });

  it('a rename cancels the pending autosave for good: a new conversation does not replay it over the rename', async () => {
    const h = harness({ messages: [userMsg('first question')] });
    const oldId = h.result.current.convId;
    h.update({ messages: [userMsg('first question'), replyMsg('a')] });
    await act(async () => { await h.result.current.renameConversation(oldId, 'Kept'); });

    act(() => {
      h.result.current.newConversation();
      h.update({ messages: [replyMsg('hi')] });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    for (const call of saves().filter((c) => c.id === oldId)) {
      expect(call.title, 'a stale autosave reverted the rename on disk').toBe('Kept');
    }
  });

  it('an autosave that already ran is not run again by the next new conversation', async () => {
    const h = harness({ messages: [userMsg('q'), replyMsg('a')] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);

    act(() => {
      h.result.current.newConversation();
      h.update({ messages: [replyMsg('hi')] });
    });
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
  });
});

// Same defect through the other door: a conversation opened from the history
// inside the 500 ms window. The switch and the re-render with the loaded
// messages share ONE act, as in the app where React batches them.
describe('🚨 opening a conversation from the history inside the window', () => {
  const saves = () => vi.mocked(window.mnemo.conversation.save).mock.calls
    .map((c) => c[0] as { id: string; title: string; messages: unknown[] });
  const loaded = (messages: unknown[]) => ({
    id: 'c-loaded', title: 'Loaded title', createdAt: 0, updatedAt: 0, vectorizationMode: 'disabled', messages,
  } as never);
  const open = async (h: ReturnType<typeof harness>) => {
    await act(async () => {
      await h.result.current.loadConversation('c-loaded');
      h.update({ messages: h.props.setMessages.mock.calls.at(-1)![0] as Message[] });
    });
  };

  it('keeps the loaded title on screen and on disk, and the old conversation still gets its last reply', async () => {
    vi.mocked(window.mnemo.conversation.get).mockResolvedValue(loaded([
      { role: 'user', content: 'other question' }, { role: 'mnemosyne', content: 'other answer' },
    ]));
    const h = harness({ messages: [userMsg('first question')] });
    const oldId = h.result.current.convId;
    h.update({ messages: [userMsg('first question'), replyMsg('the last reply')] });

    await open(h);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(h.result.current.convTitle, 'the old conversation’s timer renamed the one just opened').toBe('Loaded title');
    for (const c of saves().filter((s) => s.id === 'c-loaded')) {
      expect(c.title, 'the opened conversation was written under the old one’s title').toBe('Loaded title');
    }
    expect(saves().filter((s) => s.id === oldId).at(-1)?.messages).toHaveLength(2);
  });

  it('the old conversation’s last reply reaches the disk even when the opened one saves at once', async () => {
    // A verdict that came back while the opened conversation was away changes
    // its signature on load, so its own autosave is scheduled right away, and
    // that clears whatever timer is pending.
    clearOutcomes();
    rememberOutcome(2000, { status: 'failed', code: 'VERIFY_TIMEOUT' });
    vi.mocked(window.mnemo.conversation.get).mockResolvedValue(loaded([
      { role: 'user', content: 'other question' },
      { role: 'mnemosyne', content: 'other answer', verification: { status: 'pending', startedAt: 2000 } },
    ]));
    const h = harness({ messages: [userMsg('first question')] });
    const oldId = h.result.current.convId;
    h.update({ messages: [userMsg('first question'), replyMsg('the last reply')] });

    await open(h);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(saves().filter((s) => s.id === oldId).at(-1)?.messages, 'the last reply of the old conversation never reached the disk').toHaveLength(2);
    clearOutcomes();
  });

  it('a save that answers after the load does not stamp its signature on the opened conversation', async () => {
    // Not reachable with today's main (both handlers are synchronous, so the
    // save answers first); a slower save must not make opening a conversation
    // rewrite it.
    let answerSave: (ok: boolean) => void = () => {};
    vi.mocked(window.mnemo.conversation.save).mockImplementationOnce(() => new Promise<boolean>((r) => { answerSave = r; }));
    vi.mocked(window.mnemo.conversation.get).mockResolvedValue(loaded([
      { role: 'user', content: 'other question' }, { role: 'mnemosyne', content: 'other answer' },
    ]));
    const h = harness({ messages: [userMsg('first question')] });
    h.update({ messages: [userMsg('first question'), replyMsg('the last reply')] });

    await open(h);
    await act(async () => { answerSave(true); });
    // The widget restores the saved read scope after a load: the effect runs
    // again with the same content.
    h.update({ ragScopeVaultIds: [] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(saves().filter((s) => s.id === 'c-loaded'), 'opening the conversation rewrote it').toHaveLength(0);
  });

  it('the open conversation clicked again inside the window keeps its last reply', async () => {
    // A disk like main's: synchronous handlers, so a save sent first is read back.
    const disk = new Map<string, unknown>();
    vi.mocked(window.mnemo.conversation.save).mockImplementation(async (c) => { disk.set((c as { id: string }).id, c); return true; });
    vi.mocked(window.mnemo.conversation.get).mockImplementation(async (id) => (disk.get(id) ?? null) as never);
    const h = harness({ messages: [userMsg('q'), replyMsg('a')] });
    const id = h.result.current.convId;
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    h.update({ messages: [userMsg('q'), replyMsg('a'), userMsg('q2'), replyMsg('the last reply')] });

    await act(async () => { await h.result.current.loadConversation(id); });

    const shown = h.props.setMessages.mock.calls.at(-1)?.[0] as Message[] | undefined;
    expect(shown, 'the last reply vanished from the screen').toHaveLength(4);
  });
});

describe('🚨 the old conversation’s save does not mark a new one as already on disk', () => {
  it('a new conversation that repeats the old one word for word is still saved', async () => {
    // A spoken command answers the same words every time (« ouvre Atlas » → « Atlas »),
    // so two conversations can have the same content. The flushed save of the old
    // one answers after the new one has reset its signature.
    const words = [replyMsg('hi'), userMsg('ouvre Atlas'), replyMsg('Atlas')];
    const h = harness({ messages: [replyMsg('hi'), userMsg('ouvre Atlas')] });
    h.update({ messages: words });

    await act(async () => {
      h.result.current.newConversation();
      h.update({ messages: [replyMsg('hi')] });
    });
    const newId = h.result.current.convId;
    h.update({ messages: [...words] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(vi.mocked(window.mnemo.conversation.save).mock.calls.filter((c) => (c[0] as { id: string }).id === newId),
      'the new conversation was never written').toHaveLength(1);
  });
});

describe('🚨 a new conversation takes its title from the first user message', () => {
  it('the first autosave writes the first user message as the title, not "untitled"', async () => {
    // `convTitle` is the empty STRING until a title exists — the 2026-09-04
    // rework chained it with `??`, so this fallback was unreachable and every
    // conversation was saved as chat.untitled for as long as it lived.
    const h = harness({ messages: [userMsg('Explain the retrieval bench'), replyMsg('sure')] });

    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { title: string };
    expect(saved.title).toBe('Explain the retrieval bench');
    // The auto-title also becomes the live title the sidebar shows.
    expect(h.result.current.convTitle).toBe('Explain the retrieval bench');
  });

  it('the auto-title is capped at 60 characters', async () => {
    const long = 'x'.repeat(200);
    harness({ messages: [userMsg(long), replyMsg('ok')] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    const saved = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { title: string };
    expect(saved.title).toHaveLength(60);
  });

  it('a rename wins over the auto-title on every later save', async () => {
    const h = harness({ messages: [userMsg('first question'), replyMsg('a')] });
    const convId = h.result.current.convId;
    await act(async () => { await h.result.current.renameConversation(convId, 'Kept'); });
    h.update({ messages: [userMsg('first question'), replyMsg('a'), userMsg('second'), replyMsg('b')] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    for (const call of vi.mocked(window.mnemo.conversation.save).mock.calls) {
      expect((call[0] as { title: string }).title).toBe('Kept');
    }
  });
});

describe('activeSignature — the lock is part of what gets saved (doc 77 R6)', () => {
  const msgs = [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'a' }];

  // The lock can be set or lifted without a single message changing. Left out
  // of the signature, the autosave saw "nothing changed" and the lock never
  // reached the file (verification pass of 2026-09-30, mutant M35).
  it('changes when the lock is set, and again when it is lifted', () => {
    const open = activeSignature(msgs, undefined);
    const locked = activeSignature(msgs, { vaults: ['Journal'] });
    expect(locked).not.toBe(open);
    expect(activeSignature(msgs, undefined)).toBe(open);
  });

  it('changes when a vault joins the lock', () => {
    expect(activeSignature(msgs, { vaults: ['Journal', 'Thoughts'] }))
      .not.toBe(activeSignature(msgs, { vaults: ['Journal'] }));
  });
});

describe('a verdict that came back while its conversation was away (doc 129, M69)', () => {
  it('replaces the pending mark when the conversation is opened again', async () => {
    clearOutcomes();
    rememberOutcome(1000, { status: 'failed', code: 'VERIFY_TIMEOUT' });
    vi.mocked(window.mnemo.conversation.get).mockResolvedValue({
      id: 'c2', title: 'Other', createdAt: 0, updatedAt: 0,
      messages: [{ role: 'user', content: 'q' }, { role: 'mnemosyne', content: 'a', verification: { status: 'pending', startedAt: 1000 } }],
    } as never);
    const h = harness({ messages: [userMsg('hello')] });
    await act(async () => { await h.result.current.loadConversation('c2'); });
    const loaded = h.props.setMessages.mock.calls.at(-1)![0] as Message[];
    expect(loaded[1]!.verification).toEqual({ status: 'failed', code: 'VERIFY_TIMEOUT' });
    clearOutcomes();
  });
});

describe('the voice session’s command flag reaches the file and comes back', () => {
  // Main files a spoken session whose every answer is an action in the command
  // history (conversationKind). The flag only exists if the chat carries it:
  // both maps here list message fields one by one, and a field left out of
  // either is dropped in silence — on save, or at the next reload.
  it('an autosave writes it on the answer, and only there', async () => {
    harness({ messages: [
      { role: 'user', content: 'ouvre Atlas', spoken: true },
      { role: 'mnemosyne', content: 'Atlas', spoken: true, command: true },
      { role: 'user', content: 'qu’est-ce que le cœur ?', spoken: true },
      { role: 'mnemosyne', content: 'Le cœur est…', spoken: true },
    ] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    const saved = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { messages: Array<{ command?: boolean }> };
    expect(saved.messages.map((m) => m.command)).toEqual([undefined, true, undefined, undefined]);
  });

  it('opening the conversation again keeps it', async () => {
    vi.mocked(window.mnemo.conversation.get).mockResolvedValue({
      id: 'c3', title: 'Atlas', createdAt: 0, updatedAt: 0,
      messages: [
        { role: 'user', content: 'ouvre Atlas', spoken: true },
        { role: 'mnemosyne', content: 'Atlas', spoken: true, command: true },
      ],
    } as never);
    const h = harness({ messages: [userMsg('hello')] });
    await act(async () => { await h.result.current.loadConversation('c3'); });
    const loaded = h.props.setMessages.mock.calls.at(-1)![0] as Message[];
    expect(loaded.map((m) => m.command)).toEqual([undefined, true]);
  });
});

describe('the memory an answer read survives a reload', () => {
  // Only altRagSources was in both maps: a reopened answer showed its images
  // in the side panel and none of the passages it read.
  const SRC = [{ vault: 'psy', text: 'la sémiotique sociale', score: 0.8, filePath: 'C:/cours/a.pdf' }];

  it('an autosave writes the current tab sources', async () => {
    harness({ messages: [userMsg('q'), { role: 'mnemosyne', content: 'a', ragSources: SRC }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    const saved = vi.mocked(window.mnemo.conversation.save).mock.calls[0]?.[0] as { messages: Array<{ ragSources?: unknown }> };
    expect(saved.messages[1]?.ragSources).toEqual(SRC);
  });

  it('opening the conversation again gives them back', async () => {
    vi.mocked(window.mnemo.conversation.get).mockResolvedValue({
      id: 'c4', title: 'psy', createdAt: 0, updatedAt: 0,
      messages: [{ role: 'user', content: 'q' }, { role: 'mnemosyne', content: 'a', ragSources: SRC }],
    } as never);
    const h = harness({ messages: [userMsg('hello')] });
    await act(async () => { await h.result.current.loadConversation('c4'); });
    const loaded = h.props.setMessages.mock.calls.at(-1)![0] as Message[];
    expect(loaded[1]?.ragSources).toEqual(SRC);
  });
});
