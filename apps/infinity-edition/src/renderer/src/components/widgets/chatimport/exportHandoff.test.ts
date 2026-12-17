// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import {
  isExportCandidate, routeDroppedFile, offerChatImportPath, takePendingChatImportPath, OPEN_CHAT_IMPORT_EVENT,
} from './exportHandoff';

describe('isExportCandidate — only these are read before the capture', () => {
  it.each(['takeout-20260310.zip', 'conversations.json', 'Conversations-001.JSON', '_chat.txt', 'WhatsApp Chat with Alex.txt', 'conversation_c_abc_1712.txt'])('%s is asked about', n => {
    expect(isExportCandidate(n)).toBe(true);
  });
  it.each(['photo.png', 'notes.md', 'report.pdf', 'todo.txt', 'clip.mp4'])('%s goes straight to the capture', n => {
    expect(isExportCandidate(n)).toBe(false);
  });
});

describe('routeDroppedFile', () => {
  const answer = (r: { success: boolean; error?: string }) => () => Promise.resolve(r);

  it('an export main reads opens Conversations', async () => {
    expect(await routeDroppedFile('C:/a.zip', answer({ success: true }))).toBe('export');
  });

  it.each(['UNKNOWN_FORMAT', 'EMPTY_ZIP', 'BAD_ZIP', 'ZIP_TOO_LARGE'])('%s is not an export: the capture takes it', async code => {
    expect(await routeDroppedFile('C:/a.zip', answer({ success: false, error: code }))).toBe('capture');
  });

  it('an export main refuses (too large, too slow) still opens Conversations, which says why', async () => {
    expect(await routeDroppedFile('C:/a.zip', answer({ success: false, error: 'TOO_LARGE' }))).toBe('export');
    expect(await routeDroppedFile('C:/a.zip', answer({ success: false, error: 'TIMEOUT' }))).toBe('export');
  });

  it('🚨 failing to ASK sends the file to the capture, never nowhere', async () => {
    expect(await routeDroppedFile('C:/a.zip', () => Promise.reject(new Error('chatImport.inspect timed out')))).toBe('capture');
  });
});

describe('the hand-off to the window', () => {
  it('announces the path, and a window opening later takes it ONCE', () => {
    const seen = vi.fn();
    window.addEventListener(OPEN_CHAT_IMPORT_EVENT, seen);
    offerChatImportPath('C:/Downloads/export.zip');
    window.removeEventListener(OPEN_CHAT_IMPORT_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(takePendingChatImportPath()).toBe('C:/Downloads/export.zip');
    expect(takePendingChatImportPath()).toBeNull();
  });
});
