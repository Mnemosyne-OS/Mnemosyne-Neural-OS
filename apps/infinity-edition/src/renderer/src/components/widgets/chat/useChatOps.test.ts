// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatOps.test.ts — the model call around the draft.
 *
 * The case that earns this file is the timeout: its sibling `useTaskPlan`
 * aborts the model when it gives up, and doing the same here would kill the
 * answer the person is reading, because this one runs right after a turn.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatOps, useOpsRequest } from './useChatOps';
import { emptyTodoData } from '../todo/todoShared';
import type { OpsStateStores } from './chatOpsState';

const t = (key: string) => key;

const infer = vi.fn();
const abort = vi.fn(async () => undefined);

const stores: OpsStateStores = {
  todo: { ...emptyTodoData(), wip: [{ id: 't1', text: 'Appeler la banque', completed: false }] },
  todoReady: true,
  agenda: { events: [] },
  agendaReady: true,
};

beforeEach(() => {
  infer.mockReset();
  abort.mockReset();
  (window as unknown as { mnemo: unknown }).mnemo = { model: { infer, abort } };
});

afterEach(() => { vi.useRealTimers(); });

describe('useChatOps', () => {
  it('drafts the changes the model answered with', async () => {
    infer.mockResolvedValue({ success: true, text: '{"taskOps":[{"op":"complete","task":"t1","done":true}]}' });
    const { result } = renderHook(() => useChatOps());
    await act(async () => { await result.current.run('coche la tâche', stores, t, 'fr'); });
    expect(result.current.draft?.changes.map(c => c.subject)).toEqual(['Appeler la banque']);
    expect(result.current.request).toBe('coche la tâche');
    // RAG off: the subject is the two files, already in the prompt in full.
    expect(infer.mock.calls[0]?.[0]).toMatchObject({ disableRAG: true, stream: false });
  });

  it('🎭 refuses to propose anything against files nobody could read', async () => {
    const { result } = renderHook(() => useChatOps());
    await act(async () => {
      await result.current.run('coche la tâche', {
        todo: null, todoReady: false, agenda: null, agendaReady: false,
      }, t, 'fr');
    });
    expect(result.current.error).toBe('NO_STATE');
    expect(infer).not.toHaveBeenCalled();
  });

  it('🚨 gives up without aborting the model, so the reply in flight survives', async () => {
    vi.useFakeTimers();
    infer.mockReturnValue(new Promise(() => { /* never settles */ }));
    const { result } = renderHook(() => useChatOps());
    let run: Promise<void>;
    act(() => { run = result.current.run('déplace le rdv', stores, t, 'fr'); });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
      await run;
    });
    expect(result.current.error).toBe('TIMEOUT');
    expect(abort).not.toHaveBeenCalled();
    expect(result.current.draft).toBe(null);
  });

  it('reports a model that failed, and one whose answer carried no plan', async () => {
    infer.mockResolvedValue({ success: false, error: 'NO_MODEL' });
    const { result } = renderHook(() => useChatOps());
    await act(async () => { await result.current.run('ajoute une tâche', stores, t, 'fr'); });
    expect(result.current.error).toBe('MODEL_FAILED');
    expect(result.current.errorDetail).toBe('NO_MODEL');

    infer.mockResolvedValue({ success: true, text: 'Je ne peux pas.' });
    await act(async () => { await result.current.run('ajoute une tâche', stores, t, 'fr'); });
    expect(result.current.error).toBe('UNREADABLE');
  });

  it('says when the refusal is one buying credit fixes, from the raw code; clear() forgets it', async () => {
    infer.mockResolvedValue({ success: false, error: 'no grant', errorCode: 'no_account' });
    const { result } = renderHook(() => useChatOps());
    await act(async () => { await result.current.run('ajoute une tâche', stores, t, 'fr'); });
    expect(result.current.error).toBe('MODEL_FAILED');
    expect(result.current.creditRefusal).toBe('no_account');
    act(() => { result.current.clear(); });
    expect(result.current.creditRefusal).toBe(null);

    infer.mockResolvedValue({ success: false, error: 'spent', errorCode: 'CLOUD_CREDITS_EXHAUSTED' });
    await act(async () => { await result.current.run('ajoute une tâche', stores, t, 'fr'); });
    expect(result.current.creditRefusal).toBe('exhausted');

    infer.mockResolvedValue({ success: false, error: 'bad key', errorCode: 'CLOUD_AUTH_FAILED' });
    await act(async () => { await result.current.run('ajoute une tâche', stores, t, 'fr'); });
    expect(result.current.error).toBe('MODEL_FAILED');
    expect(result.current.creditRefusal).toBe(null);
  });

  it('does not start a second draft while one is running', async () => {
    let release: (v: unknown) => void = () => undefined;
    infer.mockReturnValue(new Promise(res => { release = res; }));
    const { result } = renderHook(() => useChatOps());
    let first: Promise<void>;
    act(() => {
      first = result.current.run('a', stores, t, 'fr');
      void result.current.run('b', stores, t, 'fr');
    });
    expect(infer).toHaveBeenCalledTimes(1);
    await act(async () => { release({ success: true, text: '{}' }); await first; });
  });

  it('ignores an empty request rather than asking the model about nothing', async () => {
    const { result } = renderHook(() => useChatOps());
    await act(async () => { await result.current.run('   ', stores, t, 'fr'); });
    expect(infer).not.toHaveBeenCalled();
    expect(result.current.error).toBe(null);
  });

  it('clears the draft without touching anything else', async () => {
    infer.mockResolvedValue({ success: true, text: '{"newTasks":[{"text":"X"}]}' });
    const { result } = renderHook(() => useChatOps());
    await act(async () => { await result.current.run('ajoute X', stores, t, 'fr'); });
    await waitFor(() => expect(result.current.draft).not.toBe(null));
    act(() => { result.current.clear(); });
    expect(result.current.draft).toBe(null);
    expect(result.current.request).toBe(null);
  });
});

/**
 * The cable, which is the piece no unit test would have covered: the request is
 * noticed DURING a turn and must be handed over once, after it.
 */
describe('useOpsRequest', () => {
  it('🚨 holds the request until the answer is finished, then hands it over once', () => {
    const onReady = vi.fn();
    const { result, rerender } = renderHook(
      ({ streaming }) => useOpsRequest(streaming, onReady),
      { initialProps: { streaming: true } },
    );
    act(() => { result.current('déplace le rdv'); });
    // Beside the answer would fight it for the model lock.
    expect(onReady).not.toHaveBeenCalled();
    rerender({ streaming: false });
    expect(onReady).toHaveBeenCalledWith('déplace le rdv');
  });

  it('🪤 hands it over even when nothing was streaming when it was asked', () => {
    // The toolbox route, and the case a ref alone gets wrong: no input of the
    // effect changes, so the request sits there until an unrelated re-render.
    const onReady = vi.fn();
    const { result } = renderHook(() => useOpsRequest(false, onReady));
    act(() => { result.current('coche la tâche'); });
    expect(onReady).toHaveBeenCalledWith('coche la tâche');
  });

  it('🚨 hands one request over exactly once, however often the widget re-renders', () => {
    const onReady = vi.fn();
    // 🪤 A NEW callback identity on every render, which is what the widget
    // does: its `onOpsRequest` is rebuilt whenever the To-do or the Agenda
    // store changes, so the effect re-runs constantly. Re-rendering with a
    // STABLE callback proves nothing — no input of the effect changes, it does
    // not run again, and the mutation that drops the clear survives.
    const { result, rerender } = renderHook(
      ({ streaming }) => useOpsRequest(streaming, r => onReady(r)),
      { initialProps: { streaming: true } },
    );
    act(() => { result.current('annule la réunion'); });
    rerender({ streaming: false });
    rerender({ streaming: false });
    rerender({ streaming: false });
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('keeps only the latest request when a second turn goes out first', () => {
    const onReady = vi.fn();
    const { result, rerender } = renderHook(
      ({ streaming }) => useOpsRequest(streaming, onReady),
      { initialProps: { streaming: true } },
    );
    act(() => { result.current('premier'); });
    act(() => { result.current('second'); });
    rerender({ streaming: false });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledWith('second');
  });

  it('asks for nothing when nothing was asked', () => {
    const onReady = vi.fn();
    const { rerender } = renderHook(
      ({ streaming }) => useOpsRequest(streaming, onReady),
      { initialProps: { streaming: true } },
    );
    rerender({ streaming: false });
    expect(onReady).not.toHaveBeenCalled();
  });
});
