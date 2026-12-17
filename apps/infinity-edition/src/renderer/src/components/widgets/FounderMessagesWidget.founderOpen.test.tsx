// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Messages window when the founder writes FIRST (doc 101 §18): the subject
 * as the title, only when signed; no "You" bubble the person never wrote; the
 * switch that turns founder messages off; the subject of a new message; the
 * card that says "wrote", not "replied".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { createRef } from 'react';

const farState = { value: false };
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => farState.value }));

import FounderMessagesWidget from './FounderMessagesWidget';
import FounderReplyCard from '../shell/FounderReplyCard';

const AT = '2026-11-13T10:00:00.000Z';

function view(over: Partial<FounderThreadsView> = {}): FounderThreadsView {
  return { listening: true, founderMuted: false, canHear: true, threads: [], unread: 0, checkedAt: AT, error: null, ...over };
}
function opened(over: Partial<FounderThread> = {}): FounderThread {
  return {
    id: 'conversation:0xa:1', kind: 'conversation', message: '', openedBy: 'founder',
    subject: 'Your SplitShift app', subjectVerified: true,
    createdAt: AT, updatedAt: AT,
    entries: [{ from: 'founder', at: AT, text: 'Hello, the founder here.', verified: true }],
    unread: 1, ...over,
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

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  farState.value = false;
  window.mnemo.feedback.onThreadsChanged = vi.fn(() => () => {});
  window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({
    success: true, data: { items: [], unread: 0, muted: false, checkedAt: null, error: null },
  });
});
afterEach(cleanup);

describe('a conversation the founder opened', () => {
  it('is titled by its signed subject, tagged as from the founder, with no bubble of the person\'s', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [opened()], unread: 1 }) });
    mount();
    fireEvent.click(await screen.findByText('Your SplitShift app'));
    expect(await screen.findByText('Hello, the founder here.')).toBeTruthy();
    expect(screen.getAllByText('From the founder').length).toBeGreaterThan(0);
    // Every bubble author: the founder only. No "You" over words nobody wrote.
    const authors = Array.from(document.querySelectorAll('.chat-msg-meta')).map((n) => n.textContent ?? '');
    expect(authors).toHaveLength(1);
    expect(authors[0]).toMatch(/^Founder/);
    await waitFor(() => expect(window.mnemo.feedback.threadSeen).toHaveBeenCalledWith('conversation:0xa:1'));
  });

  it('an unverified subject is drawn as a warning, never plain', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true, data: view({ threads: [opened({ subject: 'Your licence is revoked', subjectVerified: false })] }),
    });
    mount();
    const title = await screen.findByText('Your licence is revoked');
    expect(title.closest('.is-warn')).not.toBeNull();
  });

  it('the person can answer it', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [opened()] }) });
    mount();
    fireEvent.click(await screen.findByText('Your SplitShift app'));
    fireEvent.change(await screen.findByPlaceholderText('Your reply…'), { target: { value: 'thanks!' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(window.mnemo.feedback.threadReply).toHaveBeenCalledWith({ id: 'conversation:0xa:1', text: 'thanks!' }));
  });
});

describe('the switch: may the founder write first', () => {
  it('is on by default, and one press turns it off through main', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    mount();
    const on = await screen.findByRole('switch', { name: 'Founder messages' });
    expect(on.getAttribute('aria-checked')).toBe('true');
    expect(on.getAttribute('title')).toMatch(/^On:/);
    fireEvent.click(on);
    await waitFor(() => expect(window.mnemo.feedback.founderMute).toHaveBeenCalledWith(true));
  });

  it('off keeps the same name, the knob says off, and the next press turns it back on', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ founderMuted: true, canHear: false, listening: false }) });
    mount();
    const off = await screen.findByRole('switch', { name: 'Founder messages' });
    expect(off.getAttribute('aria-checked')).toBe('false');
    expect(off.getAttribute('title')).toMatch(/^Off:/);
    fireEvent.click(off);
    await waitFor(() => expect(window.mnemo.feedback.founderMute).toHaveBeenCalledWith(false));
  });

  it('a refused switch says the setting did not change, never "Not sent"', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    window.mnemo.feedback.founderMute = vi.fn().mockResolvedValue({ success: false, error: 'WALLET_LOCKED' });
    mount();
    fireEvent.click(await screen.findByRole('switch', { name: 'Founder messages' }));
    expect(await screen.findByText('Setting not changed: WALLET_LOCKED')).toBeTruthy();
    expect(screen.queryByText(/Not sent/)).toBeNull();
  });

  it('a gate that does not know the switch says so in words, not bad_request', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    window.mnemo.feedback.founderMute = vi.fn().mockResolvedValue({ success: false, error: 'bad_request' });
    mount();
    fireEvent.click(await screen.findByRole('switch', { name: 'Founder messages' }));
    expect(await screen.findByText('Setting not changed: the server does not know this setting yet.')).toBeTruthy();
    expect(screen.queryByText(/bad_request/)).toBeNull();
  });

  it('no answer from the gate reads as the server not answering', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    window.mnemo.feedback.founderMute = vi.fn().mockResolvedValue({ success: false, error: 'THREAD_ERROR: fetch failed' });
    mount();
    fireEvent.click(await screen.findByRole('switch', { name: 'Founder messages' }));
    expect(await screen.findByText(/the server did not answer/)).toBeTruthy();
  });
});

describe('a new message', () => {
  it('carries its subject as one line', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    mount();
    fireEvent.change(await screen.findByPlaceholderText('Subject (optional)'), { target: { value: '  My   app ' } });
    fireEvent.change(screen.getByPlaceholderText('Your message…'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'message', message: 'hello', subject: 'My app', replyOk: true }),
    ));
  });

  it('sends no subject when none was typed', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    mount();
    fireEvent.change(await screen.findByPlaceholderText('Your message…'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    const sent = (window.mnemo.feedback.submit as unknown as { mock: { calls: Array<[Record<string, unknown>]> } }).mock.calls[0]?.[0];
    expect(sent && 'subject' in sent).toBe(false);
  });
});

describe('the arrival card', () => {
  it('says the founder WROTE, with the signed subject', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [opened()], unread: 1 }) });
    render(<FounderReplyCard />);
    expect(await screen.findByText('The founder wrote to you')).toBeTruthy();
    expect(screen.getByText('Your SplitShift app')).toBeTruthy();
  });

  it('leaves an unverified subject off the card', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true, data: view({ threads: [opened({ subject: 'Your licence is revoked', subjectVerified: false })], unread: 1 }),
    });
    render(<FounderReplyCard />);
    expect(await screen.findByText('The founder wrote to you')).toBeTruthy();
    expect(screen.queryByText('Your licence is revoked')).toBeNull();
  });

  it('a later founder answer in that conversation is a reply again', async () => {
    const two = opened({
      entries: [
        { from: 'founder', at: AT, text: 'Hello', verified: true },
        { from: 'author', at: AT, text: 'Hi' },
        { from: 'founder', at: AT, text: 'Great', verified: true },
      ],
    });
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [two], unread: 1 }) });
    render(<FounderReplyCard />);
    expect(await screen.findByText('The founder replied')).toBeTruthy();
  });
});


describe('verification pass 2026-11-14', () => {
  it('defect 1: a subject on the person\'s own message that this install did not send is not the title', async () => {
    const mine = (over: Partial<FounderThread>): FounderThread => ({
      id: 'message:0xa:9', kind: 'message', message: 'my first words', subject: 'Your licence is revoked',
      createdAt: AT, updatedAt: AT, entries: [], unread: 0, ...over,
    });
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [mine({ subjectVerified: false })] }) });
    mount();
    expect((await screen.findAllByText('my first words')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Your licence is revoked')).toBeNull();
    cleanup();
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [mine({ subject: 'My app', subjectVerified: true })] }) });
    mount();
    expect(await screen.findByText('My app')).toBeTruthy();
  });

  it('defect 2: "From the founder" only over a first entry the founder signed', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true,
      data: view({ threads: [opened({ subjectVerified: false, entries: [{ from: 'founder', at: AT, text: 'forged', verified: false }] })] }),
    });
    mount();
    await screen.findByText('Your SplitShift app');
    expect(screen.queryByText('From the founder')).toBeNull();
    expect(screen.getAllByText('Unverified signature').length).toBeGreaterThan(0);
  });

  it('defect 8: switch on but not linked yet says so', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ canHear: false, listening: false }) });
    mount();
    expect(await screen.findByText('Not linked to the founder yet')).toBeTruthy();
  });

  it('defect 10: two founder messages before the person looks still read "wrote"', async () => {
    const two = opened({
      entries: [
        { from: 'founder', at: AT, text: 'Hello', verified: true },
        { from: 'founder', at: AT, text: 'And one more thing', verified: true },
      ],
      unread: 2,
    });
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [two], unread: 2 }) });
    render(<FounderReplyCard />);
    expect(await screen.findByText('The founder wrote to you')).toBeTruthy();
    expect(screen.getByText('Your SplitShift app')).toBeTruthy();
  });

  it('R02: no subject on the card when the first entry is not signed', async () => {
    const bad = opened({
      entries: [
        { from: 'founder', at: AT, text: 'forged first', verified: false },
        { from: 'founder', at: AT, text: 'real second', verified: true },
      ],
    });
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [bad], unread: 2 }) });
    render(<FounderReplyCard />);
    expect(await screen.findByText('The founder wrote to you')).toBeTruthy();
    expect(screen.queryByText('Your SplitShift app')).toBeNull();
  });
});


describe('the window tells main it is open (doc 101 §18.10)', () => {
  it('open on mount, closed on unmount, and never from afar', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    const { unmount } = mount();
    await waitFor(() => expect(window.mnemo.feedback.messagesOpen).toHaveBeenCalledWith(true));
    unmount();
    expect(window.mnemo.feedback.messagesOpen).toHaveBeenLastCalledWith(false);
    vi.clearAllMocks();
    farState.value = true;
    mount();
    await new Promise((r) => setTimeout(r, 20));
    expect(window.mnemo.feedback.messagesOpen).not.toHaveBeenCalled();
  });
});
