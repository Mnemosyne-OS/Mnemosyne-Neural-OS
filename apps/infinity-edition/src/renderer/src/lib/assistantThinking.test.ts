// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * assistantThinking.test.ts — an answer being written is a count (doc 180 §28):
 * two chats writing at once stay « thinking » until both are done, and a
 * release called twice takes one off only once.
 */
import { describe, it, expect } from 'vitest';
import { assistantThought, beginThinking, isAssistantThinking } from './assistantThinking';

describe('assistantThinking', () => {
  it('counts the answers being written, each released once', () => {
    expect(isAssistantThinking()).toBe(false);
    const a = beginThinking(), b = beginThinking();
    expect(isAssistantThinking()).toBe(true);
    a(); a();
    expect(isAssistantThinking()).toBe(true);
    b();
    expect(isAssistantThinking()).toBe(false);
  });

  it('a spoken answer awaited is a recall (§44), and wins over a chat writing at the same time', () => {
    expect(assistantThought()).toBe(false);
    const chat = beginThinking();
    expect(assistantThought()).toBe(true);
    const orb = beginThinking('recall');
    expect(assistantThought()).toBe('recall');
    expect(isAssistantThinking()).toBe(true);
    orb(); orb();
    expect(assistantThought()).toBe(true);
    chat();
    expect(assistantThought()).toBe(false);
    expect(isAssistantThinking()).toBe(false);
  });
});
