// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { markdownToHtml, domToMarkdown, sanitizeEditorHtml } from './NoteWysiwygParser';

/** What reopening a note does: markdown → editor DOM → markdown. */
function reopen(md: string): string {
  const el = document.createElement('div');
  el.innerHTML = sanitizeEditorHtml(markdownToHtml(md));
  return domToMarkdown(el);
}

describe('a list keeps its spacing across a reopen', () => {
  it.each([
    ['bullets', '- one\n- two\n- three'],
    ['numbered', '1. one\n1. two\n1. three'],
    ['checklist', '- [ ] one\n- [x] two'],
    ['text then bullets', 'Intro\n\n- one\n- two\n\nAfter'],
  ])('%s', (_name, md) => {
    expect(reopen(md)).toBe(md);
    expect(reopen(reopen(md))).toBe(md);
  });
});
