// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatSidebarRow.test.tsx — the delete control of the ACTIVE conversation while
 * it is still streaming.
 *
 * `deleteConversation` refuses that deletion (the stream would otherwise write
 * its reply into whatever conversation replaced the deleted one). The refusal
 * was silent and came AFTER the confirmation: the human answered "Delete" and
 * nothing happened, which reads as a broken button. The row now says so before
 * the question is asked, by switching the control off for exactly that row.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ChatSidebarRow, { type ChatSidebarRowProps } from './ChatSidebarRow';

const meta: ConversationMeta = {
  id: 'c1', title: 'Active one', createdAt: '2026-09-08T10:00:00Z', updatedAt: '2026-09-08T10:00:00Z',
  messageCount: 3, vectorizationMode: 'disabled',
};

function rowProps(over: Partial<ChatSidebarRowProps> = {}): ChatSidebarRowProps {
  return {
    c: meta,
    isActive: true,
    editingId: null,
    setEditingId: vi.fn(),
    editTitle: '',
    setEditTitle: vi.fn(),
    colorPickerId: null,
    setColorPickerId: vi.fn(),
    setConfirmDeleteId: vi.fn(),
    setDeleteForgetMemory: vi.fn(),
    onLoadConversation: vi.fn(),
    onRenameConversation: vi.fn(),
    onSetColor: vi.fn(),
    onTogglePin: vi.fn(),
    tip: { show: vi.fn(), hide: vi.fn() } as unknown as ChatSidebarRowProps['tip'],
    t: (key: string) => key,
    ...over,
  };
}

describe('ChatSidebarRow — the delete control while the active conversation streams', () => {
  it('opens the confirmation on an ordinary row', () => {
    const props = rowProps();
    render(<ChatSidebarRow {...props} />);
    const del = screen.getByLabelText('chat.delete');
    expect((del as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(del);
    expect(props.setConfirmDeleteId).toHaveBeenCalledWith('c1');
    expect(props.setDeleteForgetMemory).toHaveBeenCalledWith(false);
  });

  it('is switched OFF, and says why, when told the row is streaming', () => {
    const props = rowProps({ deleteDisabled: true });
    render(<ChatSidebarRow {...props} />);
    const del = screen.getByLabelText('chat.deleteWhileStreaming');
    // Off through aria-disabled and the handler, NOT the native attribute:
    // React drops every mouse event on a natively disabled button, which
    // would hide the tip that says why, and let the click fall through to
    // the row and open the conversation instead.
    expect((del as HTMLButtonElement).disabled).toBe(false);
    expect(del.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(del);
    expect(props.setConfirmDeleteId).not.toHaveBeenCalled();
    // The hover tip names the reason, not "Delete".
    fireEvent.mouseEnter(del);
    expect(props.tip.show).toHaveBeenCalledWith(expect.anything(), 'chat.deleteWhileStreaming');
  });

  it('the click does not select the row underneath either way', () => {
    const props = rowProps({ deleteDisabled: true });
    render(<ChatSidebarRow {...props} />);
    fireEvent.click(screen.getByLabelText('chat.deleteWhileStreaming'));
    expect(props.onLoadConversation).not.toHaveBeenCalled();
  });
});
