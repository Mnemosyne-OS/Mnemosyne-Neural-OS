// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbConversationRecorder.test.ts — the pinned orb's conversation reaches the
 * conversation store and its memory mirror, as the chat's does (field
 * 2026-10-24: a 20-minute talk with the floating orb reached neither).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createOrbConversationRecorder, ORB_SAVE_DEBOUNCE_MS } from './orbConversationRecorder';

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('orbConversationRecorder', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(window.mnemo.conversation.save).mockClear().mockResolvedValue(true);
    vi.mocked(window.mnemo.conversation.vectorize).mockClear().mockResolvedValue({ success: true });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('writes the turns as a spoken conversation, then mirrors it into memory with no explicit target', async () => {
    const rec = createOrbConversationRecorder();
    rec.record({ role: 'user', content: '  Évidemment, mais c\'est vertigineux quand même.  ' });
    rec.record({ role: 'assistant', content: 'Ça l\'est.' });
    rec.record({ role: 'assistant', content: 'Désolé, on réessaie ?', aside: true });
    rec.record({ role: 'assistant', content: 'À bientôt !', command: true });
    expect(window.mnemo.conversation.save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
    await flush();
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
    const conv = vi.mocked(window.mnemo.conversation.save).mock.calls[0]![0];
    expect(conv).toMatchObject({
      id: rec.id,
      title: 'Évidemment, mais c\'est vertigineux quand même.',
      vectorizationMode: 'live',
      messages: [
        { role: 'user', content: 'Évidemment, mais c\'est vertigineux quand même.', spoken: true },
        { role: 'mnemosyne', content: 'Ça l\'est.', spoken: true },
        { role: 'mnemosyne', content: 'Désolé, on réessaie ?', spoken: true, aside: true },
        { role: 'mnemosyne', content: 'À bientôt !', spoken: true, command: true },
      ],
    });
    expect(conv.messages[1]).not.toHaveProperty('command');
    expect(conv.messages[1]).not.toHaveProperty('aside');
    expect(conv).not.toHaveProperty('targetVaultId');
    expect(window.mnemo.conversation.vectorize).toHaveBeenCalledWith(rec.id, '');
  });

  it('nothing is written before the human said something', async () => {
    const rec = createOrbConversationRecorder();
    rec.record({ role: 'assistant', content: 'Bonjour !' });
    rec.flush();
    vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
    await flush();
    expect(window.mnemo.conversation.save).not.toHaveBeenCalled();
  });

  it('flush writes the pending turns at once, and once', async () => {
    const rec = createOrbConversationRecorder();
    rec.record({ role: 'user', content: 'Je dois redémarrer.' });
    rec.flush();
    await flush();
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
    rec.flush();
    await flush();
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
  });

  it('a refused save is said and mirrors nothing; the next turn writes the whole file again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(window.mnemo.conversation.save).mockResolvedValueOnce(false);
    const rec = createOrbConversationRecorder();
    rec.record({ role: 'user', content: 'un' });
    vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
    await flush();
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/refused/), rec.id);
    expect(window.mnemo.conversation.vectorize).not.toHaveBeenCalled();
    rec.record({ role: 'user', content: 'deux' });
    vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
    await flush();
    const second = vi.mocked(window.mnemo.conversation.save).mock.calls[1]![0];
    expect(second.messages.map(m => m.content)).toEqual(['un', 'deux']);
    expect(window.mnemo.conversation.vectorize).toHaveBeenCalledTimes(1);
  });

  describe('the file and its mirror are two verdicts (field 2026-10-28, doc 178 §9)', () => {
    // A spy made again on an already-spied console keeps the earlier tests' calls.
    beforeEach(() => {
      for (const m of ['error', 'warn'] as const) {
        const f = console[m] as unknown as { mockRestore?: () => void };
        f.mockRestore?.();
      }
    });

    it('a mirror that times out never says the conversation is off disk, and the view hears « saved »', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      // The voice held the card: the mirror never answered within the deadline.
      vi.mocked(window.mnemo.conversation.vectorize).mockReturnValue(new Promise(() => {}));
      const onSaveState = vi.fn();
      const rec = createOrbConversationRecorder({ onSaveState });
      rec.record({ role: 'user', content: 'Bon, on a encore amélioré la rapidité.' });
      vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
      await flush();
      expect(onSaveState).toHaveBeenLastCalledWith(true);
      vi.advanceTimersByTime(15_000);
      await flush();
      expect(error).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/mirror not confirmed \(the conversation is on disk\)/), rec.id, 'ORB_CONV_VECTORIZE_TIMEOUT',
      );
      expect(onSaveState).not.toHaveBeenCalledWith(false);
    });

    it('a mirror deferred by main is quiet', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.mocked(window.mnemo.conversation.vectorize).mockResolvedValue({ success: true, deferred: true });
      const rec = createOrbConversationRecorder();
      rec.record({ role: 'user', content: 'un' });
      vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
      await flush();
      expect(error).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    it('a refused save tells the view « not saved », and the next good write clears it', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(window.mnemo.conversation.save).mockResolvedValueOnce(false);
      const onSaveState = vi.fn();
      const rec = createOrbConversationRecorder({ onSaveState });
      rec.record({ role: 'user', content: 'un' });
      vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
      await flush();
      expect(onSaveState).toHaveBeenLastCalledWith(false);
      rec.record({ role: 'user', content: 'deux' });
      vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
      await flush();
      expect(onSaveState).toHaveBeenLastCalledWith(true);
    });

    it('a save that never answers is said as unconfirmed and tells the view « not saved »', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(window.mnemo.conversation.save).mockReturnValueOnce(new Promise(() => {}));
      const onSaveState = vi.fn();
      const rec = createOrbConversationRecorder({ onSaveState });
      rec.record({ role: 'user', content: 'un' });
      vi.advanceTimersByTime(ORB_SAVE_DEBOUNCE_MS);
      await flush();
      vi.advanceTimersByTime(15_000);
      await flush();
      expect(error).toHaveBeenCalledWith(expect.stringMatching(/save not confirmed/), rec.id, 'ORB_CONV_SAVE_TIMEOUT');
      expect(onSaveState).toHaveBeenLastCalledWith(false);
      expect(window.mnemo.conversation.vectorize).not.toHaveBeenCalled();
    });
  });

  it('two conversations are two files', () => {
    expect(createOrbConversationRecorder().id).not.toBe(createOrbConversationRecorder().id);
  });
});
