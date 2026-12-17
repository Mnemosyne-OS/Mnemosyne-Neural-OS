// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * [DOC-214 D9] A routed document lands in exactly the chat it was routed to,
 * as an ordinary document attachment, and its draft goes to the composer.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useChatAttachments } from './useChatAttachments';
import { ATTACH_DOCUMENT_EVENT, chatDocumentFrom, CHAT_DOCUMENT_MAX_CHARS } from '../../../lib/chatDocumentDoor';

const routed = (targetId: string, draft?: string) =>
  new CustomEvent(ATTACH_DOCUMENT_EVENT, {
    detail: { document: { name: 'report.md', text: '# Report\n\nBody', truncated: false }, draft, targetId },
  });

describe('useChatAttachments — routed documents', () => {
  it('takes the document routed to its own id, and hands the draft over', () => {
    const onDraft = vi.fn();
    const { result } = renderHook(() => useChatAttachments('chat-1', onDraft));
    act(() => { window.dispatchEvent(routed('chat-1', 'Summarize it')); });
    expect(result.current.attachments).toEqual([{ kind: 'document', name: 'report.md', text: '# Report\n\nBody', truncated: false }]);
    expect(onDraft).toHaveBeenCalledWith('Summarize it');
  });

  it('ignores a document routed to another chat, or not routed yet', () => {
    const onDraft = vi.fn();
    const { result } = renderHook(() => useChatAttachments('chat-1', onDraft));
    act(() => {
      window.dispatchEvent(routed('chat-2', 'x'));
      window.dispatchEvent(new CustomEvent(ATTACH_DOCUMENT_EVENT, { detail: { document: { name: 'a', text: 'b', truncated: false } } }));
    });
    expect(result.current.attachments).toEqual([]);
    expect(onDraft).not.toHaveBeenCalled();
  });

  it('attaches without a draft when none came', () => {
    const onDraft = vi.fn();
    const { result } = renderHook(() => useChatAttachments('chat-1', onDraft));
    act(() => { window.dispatchEvent(routed('chat-1')); });
    expect(result.current.attachments).toHaveLength(1);
    expect(onDraft).not.toHaveBeenCalled();
  });
});

describe('chatDocumentFrom', () => {
  it('refuses a document with no name or no text', () => {
    expect(chatDocumentFrom('', 'text')).toBeNull();
    expect(chatDocumentFrom('a.md', '   ')).toBeNull();
    expect(chatDocumentFrom(42, 'text')).toBeNull();
  });
  it('cuts an over-long text and says so', () => {
    const d = chatDocumentFrom('a.md', 'x'.repeat(CHAT_DOCUMENT_MAX_CHARS + 10))!;
    expect(d.document.text).toHaveLength(CHAT_DOCUMENT_MAX_CHARS);
    expect(d.document.truncated).toBe(true);
  });
  it('keeps a short text whole and drops an empty draft', () => {
    expect(chatDocumentFrom('a.md', 'hi', '  ')).toEqual({ document: { name: 'a.md', text: 'hi', truncated: false } });
  });
});
