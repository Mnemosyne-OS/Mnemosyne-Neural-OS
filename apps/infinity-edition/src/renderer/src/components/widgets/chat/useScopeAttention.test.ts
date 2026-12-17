// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useScopeAttention — the seam, not the rules.
 *
 * The rules live in chatScopeSelection and are pinned there. Every one of them
 * can be right while nothing calls them: the report that started this work was
 * « le vault select n'a pas suivi » on a codebase where the projection did not
 * exist and every pure function around it passed.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useScopeAttention } from './useScopeAttention';
import { SCOPE_AUTO, SCOPE_OFF } from './chatScopeSelection';
import type { ChatVaultEntry } from './chatTypes';

const v = (id: string, state: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE'): ChatVaultEntry => ({
  id, name: id.toUpperCase(), slug: `slug-${id}`, type: 'DEV', state, chronicleCount: 0,
});

const setWeights = () => window.mnemo.vault.setWeights as unknown as ReturnType<typeof vi.fn>;

/** Drives the hook with a scope that actually persists between renders. */
function mount(initial: { vaultList: ChatVaultEntry[]; weights?: Record<string, number>; scope?: string[] }) {
  const box = { scope: initial.scope ?? [] };
  const setScope = (next: string[] | ((prev: string[]) => string[])) => {
    box.scope = typeof next === 'function' ? next(box.scope) : next;
  };
  const view = renderHook(
    ({ vaultList, weights }: { vaultList: ChatVaultEntry[]; weights: Record<string, number> }) =>
      useScopeAttention({ vaultList, weights, scope: box.scope, setScope }),
    { initialProps: { vaultList: initial.vaultList, weights: initial.weights ?? {} } },
  );
  return { box, view };
}

describe('useScopeAttention — the pad reaches the chat', () => {
  beforeEach(() => { setWeights().mockClear(); });

  it('a solo in the pad becomes the chat scope', () => {
    const { box } = mount({ vaultList: [v('a'), v('b', 'SUSPENDED'), v('c', 'SUSPENDED')] });
    expect(box.scope).toEqual(['a']);
  });

  it('follows a LATER attention change, not only the first render', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')] });
    expect(box.scope).toEqual([]);           // everything answers = federated
    act(() => { view.rerender({ vaultList: [v('a'), v('b', 'SUSPENDED')], weights: {} }); });
    expect(box.scope).toEqual(['a']);
  });

  it('a vault list that has not arrived never blanks the scope', () => {
    const { box } = mount({ vaultList: [], scope: ['a'] });
    expect(box.scope).toEqual(['a']);
  });

  it('memory OFF survives an attention change', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], scope: [SCOPE_OFF] });
    act(() => { view.rerender({ vaultList: [v('a'), v('b', 'SUSPENDED')], weights: {} }); });
    expect(box.scope).toEqual([SCOPE_OFF]);
  });
});

describe('useScopeAttention — the chat reaches the pad', () => {
  beforeEach(() => { setWeights().mockClear(); });

  it('a scope chosen in the chat is written to the attention, whole map', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b'), v('c')], weights: { a: 70, b: 30, c: 100 } });
    act(() => { view.result.current.applyScope(['a', 'b']); });
    expect(box.scope).toEqual(['a', 'b']);
    // The mix inside the scope survives; everything outside it goes silent; and
    // every vault is named because vault:setWeights REPLACES the stored file.
    expect(setWeights()).toHaveBeenCalledWith({ a: 70, b: 30, c: 0 });
  });

  it('broadcasts by display name too — the neural map matches on it', () => {
    const seen: Array<{ byId: Record<string, number>; byName: Record<string, number> }> = [];
    const onEvent = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:vaultWeightsChanged', onEvent);
    try {
      const { view } = mount({ vaultList: [v('a'), v('b')], weights: {} });
      act(() => { view.result.current.applyScope(['a']); });
      expect(seen.at(-1)?.byName).toEqual({ 'slug-a': 100, 'slug-b': 0 });
    } finally {
      window.removeEventListener('mnemo:vaultWeightsChanged', onEvent);
    }
  });

  it('turning memory OFF silences no vault', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], weights: {} });
    act(() => { view.result.current.applyScope([SCOPE_OFF]); });
    expect(box.scope).toEqual([SCOPE_OFF]);
    expect(setWeights()).not.toHaveBeenCalled();
  });

  it('writes nothing while the vault list is still empty', () => {
    // A map that mentions no vault would REPLACE the stored file with {}.
    const { view } = mount({ vaultList: [], weights: {} });
    act(() => { view.result.current.applyScope(['a']); });
    expect(setWeights()).not.toHaveBeenCalled();
  });

  it('does not revert the human pick while the vault list is still the old one', () => {
    // The attention lands on the broadcast; the list is rebuilt by an async
    // scan. In between, the list still says both vaults answer — and the
    // projection must read the WEIGHT, not that stale copy of it.
    const { box, view } = mount({ vaultList: [v('a'), v('b')], weights: {} });
    act(() => { view.result.current.applyScope(['a']); });
    act(() => { view.rerender({ vaultList: [v('a'), v('b')], weights: { a: 100, b: 0 } }); });
    expect(box.scope).toEqual(['a']);
    // …and once the refreshed list lands, both say the same thing anyway.
    act(() => { view.rerender({ vaultList: [v('a'), v('b', 'SUSPENDED')], weights: { a: 100, b: 0 } }); });
    expect(box.scope).toEqual(['a']);
  });

  it('a pad change still wins after a pick made here', () => {
    // The other half of the same window: the weight map is the fact, so a LATER
    // mute from the Vaults pad must move the pill even though the last thing
    // the chat did was choose something else.
    const { box, view } = mount({ vaultList: [v('a'), v('b'), v('c')], weights: {} });
    act(() => { view.result.current.applyScope(['a']); });
    act(() => { view.rerender({ vaultList: [v('a'), v('b'), v('c')], weights: { a: 0, b: 0, c: 100 } }); });
    expect(box.scope).toEqual(['c']);
  });
});

describe('useScopeAttention — reopening a conversation', () => {
  beforeEach(() => { setWeights().mockClear(); });

  it('does not re-apply a saved subset over the current attention', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], weights: {} });
    act(() => { view.result.current.setScopeFromConversation(['b']); });
    // Everything answers right now, and reading an old conversation is not a
    // human edit of that — it must not go and mute A.
    expect(box.scope).toEqual([]);
    expect(setWeights()).not.toHaveBeenCalled();
  });

  it('restores memory OFF, which no attention can express', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], weights: {} });
    act(() => { view.result.current.setScopeFromConversation([SCOPE_OFF]); });
    expect(box.scope).toEqual([SCOPE_OFF]);
  });

  it('leaves OFF behind when the next conversation is not off', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b', 'SUSPENDED')], scope: [SCOPE_OFF] });
    act(() => { view.result.current.setScopeFromConversation([]); });
    expect(box.scope).toEqual(['a']);
  });

  // The list's `state` is a copy of the weight, one rescan behind. Reopening a
  // conversation in that window projected from the stale copy and showed a
  // vault the human had just muted as answering (verification pass, doc 77).
  it('reopening a conversation projects from the WEIGHTS, not from a stale state', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], weights: { a: 100, b: 0 }, scope: [SCOPE_OFF] });
    act(() => { view.result.current.setScopeFromConversation([]); });
    expect(box.scope).toEqual(['a']);
  });
});

describe('useScopeAttention — AUTO is a conversation mode', () => {
  beforeEach(() => { setWeights().mockClear(); });

  it('survives an attention change, like OFF', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], scope: [SCOPE_AUTO] });
    act(() => { view.rerender({ vaultList: [v('a'), v('b', 'SUSPENDED')], weights: { a: 100, b: 0 } }); });
    expect(box.scope).toEqual([SCOPE_AUTO]);
  });

  it('choosing it silences no vault', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], weights: {} });
    act(() => { view.result.current.applyScope([SCOPE_AUTO]); });
    expect(box.scope).toEqual([SCOPE_AUTO]);
    expect(setWeights()).not.toHaveBeenCalled();
  });

  it('is restored when the conversation reopens', () => {
    const { box, view } = mount({ vaultList: [v('a'), v('b')], weights: {} });
    act(() => { view.result.current.setScopeFromConversation([SCOPE_AUTO]); });
    expect(box.scope).toEqual([SCOPE_AUTO]);
  });
});
