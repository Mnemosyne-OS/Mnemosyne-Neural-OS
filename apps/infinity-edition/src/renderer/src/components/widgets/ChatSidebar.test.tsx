// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatSidebar.test.tsx — which row's delete control goes quiet while a reply
 * streams: the ACTIVE conversation's, and only that one. And the three halves
 * of the history: a conversation spoken to the orb is in the voice timeline
 * under its day, a session of commands in the command history, and neither in
 * the written list.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ChatSidebar from './ChatSidebar';
import { HISTORY_VIEW_KEY } from './chat/historyTimeline';

const conv = (id: string): ConversationMeta => ({
  id, title: `Conversation ${id}`, createdAt: '2026-09-08T10:00:00Z', updatedAt: '2026-09-08T10:00:00Z',
  messageCount: 2, vectorizationMode: 'disabled',
});

function sidebar(over: { isStreaming?: boolean } = {}) {
  return render(
    <ChatSidebar
      convList={[conv('a'), conv('b')]}
      convId="a"
      onLoadConversation={vi.fn()}
      onDeleteConversation={vi.fn()}
      onRenameConversation={vi.fn()}
      onSetColor={vi.fn()}
      onTogglePin={vi.fn()}
      {...over}
    />,
  );
}

describe('ChatSidebar — delete while the active conversation streams', () => {
  it('leaves every delete control live when nothing is streaming', () => {
    sidebar();
    const dels = screen.getAllByLabelText('Delete');
    expect(dels).toHaveLength(2);
    for (const d of dels) expect(d.getAttribute('aria-disabled')).toBe('false');
  });

  it('switches off the ACTIVE row only while streaming', () => {
    sidebar({ isStreaming: true });
    // The active row's control now carries the reason as its name.
    const off = screen.getAllByLabelText(/Wait for the reply to finish/);
    expect(off).toHaveLength(1);
    expect(off[0]!.getAttribute('aria-disabled')).toBe('true');
    // The other conversation can still be deleted.
    const live = screen.getAllByLabelText('Delete');
    expect(live).toHaveLength(1);
    expect(live[0]!.getAttribute('aria-disabled')).toBe('false');
  });
});

describe('ChatSidebar — written list, voice timeline, command history', () => {
  beforeEach(() => { localStorage.removeItem(HISTORY_VIEW_KEY); });

  const local = (d: number, h: number, min = 0) => new Date(2026, 9, d, h, min).toISOString();
  const list: ConversationMeta[] = [
    { ...conv('typed'), title: 'Une question écrite', kind: 'text' },
    { ...conv('spoken-1'), title: 'Irina, ouvre Atlas', kind: 'voice', createdAt: local(13, 19, 39), updatedAt: local(13, 19, 56) },
    { ...conv('spoken-2'), title: 'Est-ce que tu m’entends ?', kind: 'voice', createdAt: local(14, 4, 45), updatedAt: local(14, 4, 59) },
    { ...conv('cmd-1'), title: 'ferme toutes les fenêtres.', kind: 'commands', createdAt: local(14, 1, 35), updatedAt: local(14, 1, 35) },
  ];
  const mount = () => render(
    <ChatSidebar
      convList={list}
      convId="typed"
      onLoadConversation={vi.fn()}
      onDeleteConversation={vi.fn()}
      onRenameConversation={vi.fn()}
      onSetColor={vi.fn()}
      onTogglePin={vi.fn()}
    />,
  );

  it('the written list does not show what was said to the orb', () => {
    mount();
    expect(screen.getByText('Une question écrite')).toBeTruthy();
    expect(screen.queryByText('Irina, ouvre Atlas')).toBeNull();
    expect(screen.queryByText('Est-ce que tu m’entends ?')).toBeNull();
    expect(screen.queryByText('ferme toutes les fenêtres.')).toBeNull();
    // Each half says how many it holds, before it is opened.
    expect(screen.getByRole('button', { name: /Written/ }).textContent).toContain('1');
    expect(screen.getByRole('button', { name: /Voice/ }).textContent).toContain('2');
    expect(screen.getByRole('button', { name: /Commands/ }).textContent).toContain('1');
  });

  it('the command history holds the sessions that only did things, and nothing else', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Commands/ }));
    expect(screen.getByText('ferme toutes les fenêtres.')).toBeTruthy();
    expect(screen.queryByText('Irina, ouvre Atlas')).toBeNull();
    expect(screen.queryByText('Une question écrite')).toBeNull();
    expect(screen.getAllByRole('region')).toHaveLength(1);
  });

  it('the voice timeline shows each exchange under the day it started, and the written one nowhere', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Voice/ }));
    expect(screen.queryByText('Une question écrite')).toBeNull();
    const days = screen.getAllByRole('region');
    expect(days).toHaveLength(2);
    // Latest day first; the row carries the start time, the day is its header.
    expect(screen.queryByText('ferme toutes les fenêtres.')).toBeNull();
    expect(within(days[0]!).getByText('Est-ce que tu m’entends ?')).toBeTruthy();
    expect(within(days[0]!).getByText(/04:45/)).toBeTruthy();
    expect(within(days[1]!).getByText('Irina, ouvre Atlas')).toBeTruthy();
    expect(within(days[1]!).getByText(/07:39 PM|19:39/)).toBeTruthy();
  });

  it('remembers the half that was chosen', () => {
    const first = mount();
    fireEvent.click(screen.getByRole('button', { name: /Voice/ }));
    first.unmount();
    mount();
    expect(screen.getByRole('button', { name: /Voice/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Une question écrite')).toBeNull();
  });

  it('an empty timeline says where spoken exchanges and commands will land', () => {
    render(
      <ChatSidebar
        convList={[{ ...conv('typed'), kind: 'text' }]}
        convId="typed"
        onLoadConversation={vi.fn()}
        onDeleteConversation={vi.fn()}
        onRenameConversation={vi.fn()}
        onSetColor={vi.fn()}
        onTogglePin={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Voice/ }));
    expect(screen.getByText(/What you say to the orb lands here/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Commands/ }));
    expect(screen.getByText(/What you ask the orb to do/)).toBeTruthy();
  });
});
