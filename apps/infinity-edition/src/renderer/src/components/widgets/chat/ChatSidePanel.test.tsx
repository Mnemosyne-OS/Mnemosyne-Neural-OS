// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The full-screen side panel: which answer it describes, and that it never
 * shows proof under text that did not produce it.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ChatSidePanel } from './ChatSidePanel';
import { sideAnswerIndex, displayedSourcesOf, type Message, type MessageVerification } from './chatTypes';

const t = (key: string, vars?: Record<string, string | number>) =>
  vars ? `${key}:${Object.values(vars).join(',')}` : key;

const greeting: Message = { role: 'mnemosyne', content: 'Bonjour' };
const q1: Message = { role: 'user', content: 'Question un' };
const a1: Message = { role: 'mnemosyne', content: 'Réponse un', ragSources: [{ vault: 'NOTES', text: 'passage un' }] };
const q2: Message = { role: 'user', content: 'Question deux' };
const a2: Message = { role: 'mnemosyne', content: 'Réponse deux' };

const pending: MessageVerification = { status: 'pending', startedAt: Date.now() };

describe('sideAnswerIndex', () => {
  it('describes the latest answer to a question, never the greeting', () => {
    expect(sideAnswerIndex([greeting], null)).toBeNull();
    expect(sideAnswerIndex([greeting, q1, a1, q2, a2], null)).toBe(4);
  });

  it('keeps the answer the reader picked', () => {
    expect(sideAnswerIndex([greeting, q1, a1, q2, a2], 2)).toBe(2);
  });

  it('drops a pick that is not an answer of this conversation', () => {
    const msgs = [greeting, q1, a1];
    expect(sideAnswerIndex(msgs, 0)).toBe(2); // the greeting
    expect(sideAnswerIndex(msgs, 1)).toBe(2); // a question
    expect(sideAnswerIndex(msgs, 9)).toBe(2); // gone after a conversation switch
  });
});

describe('displayedSourcesOf', () => {
  it('follows the tab the reader is on', () => {
    const m: Message = {
      role: 'mnemosyne', content: 'x', ragScope: { vaultId: 'notes-id' },
      ragSources: [{ vault: 'N', text: 'notes' }], altRagSources: [{ vault: 'G', text: 'global' }],
    };
    expect(displayedSourcesOf(m, 'notes-id')?.[0]?.text).toBe('notes');
    expect(displayedSourcesOf({ ...m, activeTab: 'alt' }, 'notes-id')?.[0]?.text).toBe('global');
  });
});

describe('ChatSidePanel', () => {
  it('lays the memory sources open for the answer it describes', () => {
    render(<ChatSidePanel messages={[greeting, q1, a1]} index={2} vaultList={[]} t={t} />);
    expect(screen.getByText('chat.side.memory')).toBeTruthy();
    expect(screen.getByText(/passage un/)).toBeTruthy();
  });

  it('shows the verification pass when it ran', () => {
    render(<ChatSidePanel messages={[greeting, q1, { ...a1, verification: pending }]} index={2} vaultList={[]} t={t} />);
    expect(screen.getByText('chat.side.verification')).toBeTruthy();
  });

  it('never puts a verdict under the alternative tab, which it did not read', () => {
    const alt: Message = { ...a1, verification: pending, activeTab: 'alt', ragScope: { vaultId: 'x' } };
    render(<ChatSidePanel messages={[greeting, q1, alt]} index={2} vaultList={[]} t={t} />);
    expect(screen.queryByText('chat.side.verification')).toBeNull();
  });

  it('says an answer read nothing, instead of an empty column', () => {
    render(<ChatSidePanel messages={[greeting, q1, a2]} index={2} vaultList={[]} t={t} />);
    expect(screen.getByText('chat.side.none')).toBeTruthy();
  });

  it('says where sources will appear before any answer', () => {
    render(<ChatSidePanel messages={[greeting]} index={null} vaultList={[]} t={t} />);
    expect(screen.getByText('chat.side.empty')).toBeTruthy();
  });
});
