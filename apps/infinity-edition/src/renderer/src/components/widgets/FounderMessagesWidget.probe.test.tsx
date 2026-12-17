// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PROBE (verification pass 2026-10-12) — what the suite
 * never fed the Messages window: the FAR view with a thread selected while an
 * answer arrives, a cooldown on a send (the draft must stay), a newest-thread
 * pick after a send, an error code with no sentence.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { createRef } from 'react';

const farState = { value: false };
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => farState.value }));

import FounderMessagesWidget from './FounderMessagesWidget';
import { openMessagesWidget } from '../../lib/founderMessages';

function view(over: Partial<FounderThreadsView> = {}): FounderThreadsView {
  return { listening: true, founderMuted: false, canHear: false, threads: [], unread: 0, checkedAt: '2026-10-12T10:00:00.000Z', error: null, ...over };
}
function thread(over: Partial<FounderThread> = {}): FounderThread {
  return {
    id: 'message:0xa:1', kind: 'message', message: 'hello founder',
    createdAt: '2026-10-12T09:00:00.000Z', updatedAt: '2026-10-12T10:00:00.000Z',
    entries: [], unread: 0, ...over,
  };
}
function mount() {
  return render(
    <FounderMessagesWidget
      id="founder-messages" initialX={0} initialY={0} zIndex={1}
      canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
    />,
  );
}

let push: ((v: FounderThreadsView) => void) | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  farState.value = false;
  push = null;
  window.mnemo.feedback.onThreadsChanged = vi.fn((cb: (v: FounderThreadsView) => void) => { push = cb; return () => { push = null; }; });
});
afterEach(cleanup);

describe('the far view never marks an answer read (fixed 2026-10-12)', () => {
  it('a window left open from afar on a thread keeps the next answer unread', async () => {
    farState.value = true;
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    openMessagesWidget('message:0xa:1'); // the thread the window was opened on
    mount();
    await waitFor(() => expect(push).not.toBeNull());
    expect(screen.getByTestId('founder-messages-far-count').textContent).toBe('0');
    act(() => {
      push?.(view({ unread: 1, threads: [thread({ unread: 1, entries: [{ from: 'founder', at: 'x', text: 'the answer', verified: true }] })] }));
    });
    // The far view shows a count, never the words...
    expect(screen.queryByText('the answer')).toBeNull();
    // ...so nothing is marked read: the count says 1.
    await waitFor(() => expect(screen.getByTestId('founder-messages-far-count').textContent).toBe('1'));
    expect(window.mnemo.feedback.threadSeen).not.toHaveBeenCalled();
  });
});

describe('a send on cooldown keeps the words', () => {
  it('the draft stays and the line says to wait', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { status: 'cooldown' } });
    mount();
    const box = await screen.findByPlaceholderText('Your message…') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'second thought' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await screen.findByText('Wait a minute before the next one.');
    expect(box.value).toBe('second thought');
    expect(window.mnemo.feedback.threadsRefresh).not.toHaveBeenCalled();
  });

  it('a refused send with an unknown code shows the code raw, and keeps the words', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: false, error: 'WALLET_LOCKED' });
    mount();
    const box = await screen.findByPlaceholderText('Your message…') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'kept' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await screen.findByText(/WALLET_LOCKED/);
    expect(box.value).toBe('kept');
  });
});

describe('after a send that landed, the window opens the thread the gate lists FIRST', () => {
  it('picks threads[0] of the refreshed list (the gate sorts newest first)', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { status: 'sent' } });
    const refreshed = view({ threads: [
      thread({ id: 'message:0xa:2', message: 'just sent', updatedAt: '2026-10-12T12:00:00.000Z' }),
      thread({ id: 'praise:0xa', kind: 'praise', message: 'old avis', updatedAt: '2026-10-01T10:00:00.000Z' }),
    ] });
    // Main commits the refreshed file and PUSHES it; the IPC answer alone does
    // not feed the window's view (it only names the thread to open).
    window.mnemo.feedback.threadsRefresh = vi.fn(async () => { act(() => { push?.(refreshed); }); return { success: true, data: refreshed }; });
    mount();
    fireEvent.change(await screen.findByPlaceholderText('Your message…'), { target: { value: 'just sent' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(window.mnemo.feedback.threadsRefresh).toHaveBeenCalled());
    // The reply composer is the conversation view; it is on the thread sent.
    await screen.findByPlaceholderText('Your reply…');
    const current = document.querySelector('[aria-current="true"]');
    expect(current?.textContent).toContain('just sent');
  });
});
