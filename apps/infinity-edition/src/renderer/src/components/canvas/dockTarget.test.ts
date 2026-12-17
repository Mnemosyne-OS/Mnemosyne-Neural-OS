// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dockTarget.test.ts — the dock icon of an OPEN chat takes you to it, whatever
 * the conversation's id is (field 2026-09-05: with only `chat-<ts>` windows on
 * the board, the icon spawned a second chat).
 */
import { describe, it, expect } from 'vitest';
import { isChatWidgetId, resolveOpenWidget } from './dockTarget';

const w = (id: string, visible = true, zIndex = 1) => ({ id, visible, zIndex });

describe('isChatWidgetId', () => {
  it('accepts the catalogue chat and every spawned conversation window', () => {
    expect(isChatWidgetId('chat')).toBe(true);
    expect(isChatWidgetId('chat-1725500000000')).toBe(true);
  });
  it('refuses ids that merely start with the letters', () => {
    expect(isChatWidgetId('chatter')).toBe(false);
    expect(isChatWidgetId('notes')).toBe(false);
  });
});

describe('resolveOpenWidget', () => {
  it('🚨 `chat` resolves to a spawned `chat-<ts>` window when that is the only chat open', () => {
    expect(resolveOpenWidget([w('notes'), w('chat-1725500000000')], 'chat')).toBe('chat-1725500000000');
  });

  it('with several chats open, the topmost one is the answer', () => {
    const board = [w('chat', true, 3), w('chat-1', true, 9), w('chat-2', true, 5)];
    expect(resolveOpenWidget(board, 'chat')).toBe('chat-1');
  });

  it('a hidden chat is not an open one', () => {
    expect(resolveOpenWidget([w('chat-1', false)], 'chat')).toBeNull();
    expect(resolveOpenWidget([], 'chat')).toBeNull();
  });

  it('any other id must match exactly — there is no `notes-` family', () => {
    expect(resolveOpenWidget([w('notes')], 'notes')).toBe('notes');
    expect(resolveOpenWidget([w('notes-2')], 'notes')).toBeNull();
    expect(resolveOpenWidget([w('notes', false)], 'notes')).toBeNull();
  });

  it('a missing zIndex counts as the bottom, never as NaN', () => {
    const board = [{ id: 'chat-a', visible: true }, w('chat-b', true, 2)];
    expect(resolveOpenWidget(board, 'chat')).toBe('chat-b');
  });
});
