// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * conversationSignature.test.ts — "did this conversation actually change?".
 *
 * Autosave fires on any `messages` change, and LOADING a conversation is such a change.
 * Saving stamps `updatedAt`, and the history list sorts on it — so merely clicking a
 * conversation used to jump it to the top of the list. The signature is what makes an
 * unchanged conversation a no-op, leaving the list where the user left it and keeping
 * pinning as the only deliberate way to promote one.
 */
import { describe, it, expect } from 'vitest';
import { conversationSignature, activeSignature } from './useConversationManager';

const msg = (role: string, content: string, streaming?: boolean) => ({ role, content, streaming });

describe('conversationSignature', () => {
  it('is stable for the same content — the whole point', () => {
    const a = [msg('user', 'salut'), msg('mnemosyne', 'bonjour')];
    const b = [msg('user', 'salut'), msg('mnemosyne', 'bonjour')];
    expect(conversationSignature(a)).toBe(conversationSignature(b));
  });

  it('changes when a message is added', () => {
    const before = [msg('user', 'salut')];
    const after = [...before, msg('mnemosyne', 'bonjour')];
    expect(conversationSignature(after)).not.toBe(conversationSignature(before));
  });

  it('changes when a message is edited', () => {
    expect(conversationSignature([msg('user', 'salut')]))
      .not.toBe(conversationSignature([msg('user', 'salut !')]));
  });

  it('distinguishes who said it — same words, different conversation', () => {
    expect(conversationSignature([msg('user', 'ok')]))
      .not.toBe(conversationSignature([msg('mnemosyne', 'ok')]));
  });

  it('ignores a message still streaming — it is not on disk yet', () => {
    const settled = [msg('user', 'salut')];
    expect(conversationSignature([...settled, msg('mnemosyne', 'partial…', true)]))
      .toBe(conversationSignature(settled));
  });

  it('ignores empty bodies, which the save filters out too', () => {
    expect(conversationSignature([msg('user', 'salut'), msg('mnemosyne', '')]))
      .toBe(conversationSignature([msg('user', 'salut')]));
  });

  it('cannot be fooled by concatenation across message boundaries', () => {
    // Without a separator no body can contain, ["ab"] and ["a","b"] would collide and a
    // real edit would look like no change at all.
    expect(conversationSignature([msg('user', 'ab')]))
      .not.toBe(conversationSignature([msg('user', 'a'), msg('user', 'b')]));
  });

  it('is empty for a fresh conversation with nothing settled', () => {
    expect(conversationSignature([])).toBe('');
    expect(conversationSignature([msg('mnemosyne', '', false)])).toBe('');
  });
});

describe('activeSignature', () => {
  it('changes when a verdict lands, so the displayed conversation saves it (field 2026-09-28)', () => {
    const pending = [msg('user', 'q'), { ...msg('mnemosyne', 'a'), verification: { status: 'pending' } }];
    const done = [msg('user', 'q'), { ...msg('mnemosyne', 'a'), verification: { status: 'done' } }];
    expect(activeSignature(pending, undefined)).not.toBe(activeSignature(done, undefined));
    expect(activeSignature(done, undefined)).toBe(activeSignature(done.map((m) => ({ ...m })), undefined));
  });
});
