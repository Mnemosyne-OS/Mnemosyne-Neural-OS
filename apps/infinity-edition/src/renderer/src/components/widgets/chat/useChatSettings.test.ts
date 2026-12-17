// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatSettings — the seam that makes the mirror exist.
 *
 * `mirrorRetrievalPrefs` and `retrievalRequestFields` are each pinned in their
 * own file, and both were green while NOTHING ever wrote the file: the hook is
 * the only caller, and a feature whose every piece is correct and whose wiring
 * nobody exercised is the failure this codebase has already paid for twice.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useChatSettings } from './useChatSettings';
import { RETRIEVAL_KEYS, writeThinkingMode } from './retrievalPrefs';
import { addAvatar, assignDesktop, readAvatarBook, writeAvatarBook } from '../../../theme/useAvatars';
import { publishActiveDesktop, __resetActiveDesktopForTests } from '../../../lib/activeDesktop';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';

const setPrefs = () =>
  (window as unknown as { mnemo: { retrieval: { setPrefs: ReturnType<typeof vi.fn> } } }).mnemo.retrieval.setPrefs;

describe('the retrieval settings reach main', () => {
  beforeEach(() => {
    localStorage.clear();
    setPrefs().mockClear();
  });

  it('mirrors once on mount — a window that never touches a knob still says what it uses', () => {
    localStorage.setItem(RETRIEVAL_KEYS.topK, '25');
    renderHook(() => useChatSettings());
    expect(setPrefs()).toHaveBeenCalledTimes(1);
    expect(setPrefs()).toHaveBeenCalledWith(expect.objectContaining({ topK: 25 }));
  });

  it('mirrors the new value when the human changes one', () => {
    const { result } = renderHook(() => useChatSettings());
    setPrefs().mockClear();
    act(() => { result.current.setTopK(50); });
    expect(setPrefs()).toHaveBeenCalledWith(expect.objectContaining({ topK: 50 }));
  });

  // [DOC-159 §15] The orb's ring writes the chat's key: an open chat follows.
  it('follows a thinking mode written from the orb\'s ring, lambda included', () => {
    const { result } = renderHook(() => useChatSettings());
    expect(result.current.thinkingMode).toBe('balanced');
    act(() => { writeThinkingMode('rigorous'); });
    expect(result.current.thinkingMode).toBe('rigorous');
    expect(result.current.lambda).toBe(0.85);
  });

  it('mirrors the RESOLVED strategy when the thinking mode changes — main never sees "auto"', () => {
    const { result } = renderHook(() => useChatSettings());
    setPrefs().mockClear();
    act(() => { result.current.setThinkingMode('visionary'); });
    expect(setPrefs()).toHaveBeenCalledWith(expect.objectContaining({ focusStrategy: 'phyllotaxis' }));
  });

  it('a pinned strategy is what travels, whatever the thinking mode says', () => {
    const { result } = renderHook(() => useChatSettings());
    act(() => { result.current.setThinkingMode('visionary'); });
    setPrefs().mockClear();
    act(() => { result.current.setRagStrategy('topk'); });
    expect(setPrefs()).toHaveBeenCalledWith(expect.objectContaining({ focusStrategy: 'topk' }));
  });
});

describe('useChatSettings › verified answers (doc 129, M73)', () => {
  beforeEach(() => { localStorage.clear(); });
  it('is OFF until the person switches it on, and remembers the choice', () => {
    const first = renderHook(() => useChatSettings());
    expect(first.result.current.verifyMode).toBe(false);
    act(() => { first.result.current.setVerifyMode(true); });
    first.unmount();
    expect(renderHook(() => useChatSettings()).result.current.verifyMode).toBe(true);
  });
  it('reads an unknown stored value as OFF', () => {
    localStorage.setItem('mnemo:chat_verify', 'yes');
    expect(renderHook(() => useChatSettings()).result.current.verifyMode).toBe(false);
  });
});

// Doc 181 §13.7: the rail's lens is the personality of the avatar the shown desktop wears.
describe('the lens is the shown avatar’s', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDesktopForTests();
    const justin = { id: 'avatar-justin', name: 'Justin', face: { ...DEFAULT_AI_FACE }, voice: null, lang: null, lens: 'ENTJ' as const };
    writeAvatarBook(assignDesktop(addAvatar(readAvatarBook(), justin), 'dev', justin.id));
  });

  it('reads the lens of the avatar on the desktop shown, and writes it there', () => {
    publishActiveDesktop({ id: 'dev', desktops: [{ id: 'main', name: '' }, { id: 'dev', name: 'Dev' }] });
    const { result } = renderHook(() => useChatSettings());
    expect(result.current.mbtiLens).toBe('ENTJ');
    act(() => result.current.setMbtiLens('INFP'));
    expect(result.current.mbtiLens).toBe('INFP');
    expect(readAvatarBook().avatars.find(a => a.id === 'avatar-justin')?.lens).toBe('INFP');
    // The principal assistant keeps her own.
    expect(readAvatarBook().avatars.find(a => a.id !== 'avatar-justin')?.lens).toBeUndefined();
  });

  it('on a desktop with no avatar of its own, the principal assistant’s lens', () => {
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }, { id: 'dev', name: 'Dev' }] });
    const { result } = renderHook(() => useChatSettings());
    expect(result.current.mbtiLens).toBe('off');
    act(() => result.current.setMbtiLens('ISTJ'));
    expect(readAvatarBook().avatars.find(a => a.id !== 'avatar-justin')?.lens).toBe('ISTJ');
    expect(readAvatarBook().avatars.find(a => a.id === 'avatar-justin')?.lens).toBe('ENTJ');
  });
});
