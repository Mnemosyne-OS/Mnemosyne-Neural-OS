// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Messages window (doc 101 §14): what it says, and what it never says.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { createRef } from 'react';

const farState = { value: false };
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => farState.value }));

import FounderMessagesWidget from './FounderMessagesWidget';
import FounderReplyCard from '../shell/FounderReplyCard';
import AnnouncementCard from '../shell/AnnouncementCard';
import { broadcastText, plainOf, titleOf } from '../../hooks/useBroadcasts';
import { OPEN_MESSAGES_EVENT, openMessagesCompose, openMessagesWidget } from '../../lib/founderMessages';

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

describe('nothing written yet', () => {
  it('opens on the composer, and sending asks the founder for a reply', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    mount();
    const box = await screen.findByPlaceholderText('Your message…');
    fireEvent.change(box, { target: { value: '  the canvas is slow  ' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'message', message: 'the canvas is slow', replyOk: true }),
    ));
  });
});

describe('a message that was kept instead of sent', () => {
  async function sendWith(data: Record<string, unknown>) {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data });
    mount();
    fireEvent.change(await screen.findByPlaceholderText('Your message…'), { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  }

  it('says it will never leave on its own when this computer cannot open the wallet key (field report, Mac M1)', async () => {
    await sendWith({ status: 'queued', reason: 'KEY_UNREADABLE' });
    expect(await screen.findByText(/cannot open your wallet key\. It will not leave on its own/)).toBeTruthy();
    expect(screen.queryByText(/as soon as possible/i)).toBeNull();
  });

  it('says the connection is the cause when nothing reached the server', async () => {
    await sendWith({ status: 'queued', reason: 'OFFLINE' });
    expect(await screen.findByText(/no connection to the server/)).toBeTruthy();
  });

  it('keeps the generic line when main gives no reason', async () => {
    await sendWith({ status: 'queued' });
    expect(await screen.findByText(/as soon as possible/i)).toBeTruthy();
  });
});

describe('a conversation', () => {
  it('says "Founder" only over a verified answer', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true,
      data: view({
        threads: [thread({
          entries: [
            { from: 'founder', at: '2026-10-12T10:00:00.000Z', text: 'signed words', verified: true },
            { from: 'founder', at: '2026-10-12T10:05:00.000Z', text: 'forged words', verified: false },
          ],
        })],
      }),
    });
    mount();
    fireEvent.click(await screen.findByText('hello founder'));
    const signed = await screen.findByText('signed words');
    const forged = screen.getByText('forged words');
    expect(signed.parentElement?.textContent).toContain('Founder');
    expect(forged.parentElement?.textContent).toContain('Unverified signature');
    expect(forged.parentElement?.textContent).not.toMatch(/^Founder/);
  });

  it('opening an unread thread marks it read', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true,
      data: view({ unread: 1, threads: [thread({ unread: 1, entries: [{ from: 'founder', at: 'x', text: 'yo', verified: true }] })] }),
    });
    mount();
    fireEvent.click(await screen.findByText('hello founder'));
    await waitFor(() => expect(window.mnemo.feedback.threadSeen).toHaveBeenCalledWith('message:0xa:1'));
  });

  it('a reply goes to its own thread', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    mount();
    fireEvent.click(await screen.findByText('hello founder'));
    fireEvent.change(screen.getByPlaceholderText('Your reply…'), { target: { value: 'thanks' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(window.mnemo.feedback.threadReply).toHaveBeenCalledWith({ id: 'message:0xa:1', text: 'thanks' }));
  });

  it('the card opens the window on the thread it is about', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    mount();
    await screen.findByText('hello founder');
    act(() => { window.dispatchEvent(new CustomEvent(OPEN_MESSAGES_EVENT, { detail: { threadId: 'message:0xa:1' } })); });
    expect(await screen.findByPlaceholderText('Your reply…')).toBeTruthy();
  });

  it('a prepared message (the notes\' « Become a partner ») opens the composer filled in, and sends nothing', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    window.mnemo.feedback.submit = vi.fn();
    mount();
    await screen.findByText('hello founder');
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    const box = await screen.findByPlaceholderText('Your message…') as HTMLTextAreaElement;
    expect(box.value).toBe('Company:\n');
    expect(screen.getByDisplayValue('Partnership')).toBeTruthy();
    expect(window.mnemo.feedback.submit).not.toHaveBeenCalled();
  });

  it('a prepared message never replaces what the person already typed', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    mount();
    const box = await screen.findByPlaceholderText('Your message…') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'my own words' } });
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    expect(box.value).toBe('my own words');
    // Whole or nothing: the subject is not slipped above the person's words.
    expect(screen.queryByDisplayValue('Partnership')).toBeNull();
  });

  it('a typed subject alone keeps the template out too', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    mount();
    const subject = await screen.findByPlaceholderText('Subject (optional)') as HTMLInputElement;
    fireEvent.change(subject, { target: { value: 'My invoice' } });
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    expect(subject.value).toBe('My invoice');
    expect((screen.getByPlaceholderText('Your message…') as HTMLTextAreaElement).value).toBe('');
  });

  it('a half-typed reply stays in its thread: it is not turned into a new partnership message', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    mount();
    fireEvent.click(await screen.findByText('hello founder'));
    const reply = screen.getByPlaceholderText('Your reply…') as HTMLTextAreaElement;
    fireEvent.change(reply, { target: { value: 'thanks, the fix works' } });
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    expect((screen.getByPlaceholderText('Your reply…') as HTMLTextAreaElement).value).toBe('thanks, the fix works');
    expect(screen.queryByDisplayValue('Partnership')).toBeNull();
  });

  it('a message sent earlier does not leave « Sent. » under the prepared one', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { queued: false } });
    mount();
    const box = await screen.findByPlaceholderText('Your message…') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'a first message' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    await waitFor(() => expect(box.value).toBe(''));
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    expect((await screen.findByPlaceholderText('Your message…') as HTMLTextAreaElement).value).toBe('Company:\n');
    expect(screen.queryByText(/^Sent\.?$/)).toBeNull();
  });

  it('« New message » after a prepared one starts with an empty subject', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    mount();
    await screen.findByText('hello founder');
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    expect(await screen.findByDisplayValue('Partnership')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /new message/i }));
    expect((screen.getByPlaceholderText('Subject (optional)') as HTMLInputElement).value).toBe('');
  });

  it('opening a thread drops the prepared subject: a later prepared message comes in whole', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    mount();
    await screen.findByText('hello founder');
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    await screen.findByDisplayValue('Partnership');
    fireEvent.click(screen.getByText('hello founder'));
    act(() => { openMessagesCompose({ subject: 'Second', draft: 'Again:\n' }); });
    expect(await screen.findByDisplayValue('Second')).toBeTruthy();
  });

  it('a window opened after the call still starts on the prepared message, subject included', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' });
    mount();
    const box = await screen.findByPlaceholderText('Your message…') as HTMLTextAreaElement;
    expect(box.value).toBe('Company:\n');
    expect(screen.getByDisplayValue('Partnership')).toBeTruthy();
  });

  it('the prepared message is read once: a window mounted after it starts empty', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' });
    const first = mount();
    await screen.findByPlaceholderText('Your message…');
    first.unmount();
    mount();
    await screen.findByText('hello founder');
    expect(screen.queryByDisplayValue('Partnership')).toBeNull();
  });

  it('the prepared message is read once: an open window that heard it does not hand it to the next one', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    const first = mount();
    await screen.findByText('hello founder');
    act(() => { openMessagesCompose({ subject: 'Partnership', draft: 'Company:\n' }); });
    await screen.findByDisplayValue('Partnership');
    first.unmount();
    mount();
    await screen.findByText('hello founder');
    expect(screen.queryByDisplayValue('Partnership')).toBeNull();
  });
});

describe('what it could not read', () => {
  it('a failed check keeps the threads and says it could not look', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true, data: view({ error: 'THREAD_ERROR: offline', threads: [thread()] }),
    });
    mount();
    expect(await screen.findByText('hello founder')).toBeTruthy();
    expect(screen.getByText('Could not check, showing what was last read')).toBeTruthy();
  });

  it('from afar, a count not read yet is a dash, never 0', async () => {
    farState.value = true;
    window.mnemo.feedback.threads = vi.fn(() => new Promise<{ success: boolean; data?: FounderThreadsView }>(() => {}));
    mount();
    expect(screen.getByTestId('founder-messages-far-count').textContent).toBe('—');
  });

  it('follows what main pushes', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view() });
    mount();
    await waitFor(() => expect(push).not.toBeNull());
    act(() => { push?.(view({ threads: [thread({ message: 'pushed in' })] })); });
    expect(await screen.findByText('pushed in')).toBeTruthy();
  });
});

describe('the arrival card', () => {
  it('stays away while nothing is unread', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    const { container } = render(<FounderReplyCard />);
    await waitFor(() => expect(window.mnemo.feedback.threads).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('names the founder over a signed answer and opens its thread', async () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_MESSAGES_EVENT, opened);
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true,
      data: view({ unread: 1, threads: [thread({ unread: 1, entries: [{ from: 'founder', at: 'x', text: 'fixed in 1.8.2', verified: true }] })] }),
    });
    render(<FounderReplyCard />);
    expect(await screen.findByText('The founder replied')).toBeTruthy();
    fireEvent.click(screen.getByText('fixed in 1.8.2'));
    expect((opened.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ threadId: 'message:0xa:1' });
    window.removeEventListener(OPEN_MESSAGES_EVENT, opened);
  });

  it('an unverified answer is never headed as the founder', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({
      success: true,
      data: view({ unread: 1, threads: [thread({ unread: 1, entries: [{ from: 'founder', at: 'x', text: 'send your key', verified: false }] })] }),
    });
    render(<FounderReplyCard />);
    expect(await screen.findByText('A reply with an unverified signature')).toBeTruthy();
    expect(screen.queryByText('The founder replied')).toBeNull();
  });

  it('× hides it until a NEW answer arrives', async () => {
    const one = view({ unread: 1, threads: [thread({ unread: 1, entries: [{ from: 'founder', at: 'x', text: 'a', verified: true }] })] });
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: one });
    render(<FounderReplyCard />);
    fireEvent.click(await screen.findByLabelText('Close'));
    expect(screen.queryByText('The founder replied')).toBeNull();
    act(() => { push?.(one); });
    expect(screen.queryByText('The founder replied')).toBeNull();
    act(() => {
      push?.(view({ unread: 2, threads: [thread({ unread: 2, entries: [
        { from: 'founder', at: 'x', text: 'a', verified: true },
        { from: 'founder', at: 'y', text: 'b', verified: true },
      ] })] }));
    });
    expect(await screen.findByText('The founder replied')).toBeTruthy();
  });
});

describe('announcements from the founder (doc 101 §15)', () => {
  const ann = (over: Partial<FounderBroadcast> = {}): FounderBroadcast => ({
    id: 'test-1', at: '2026-10-12T20:00:00.000Z', text: { en: 'Hello everyone', fr: 'Bonjour à tous' }, unread: true, ...over,
  });
  const bcView = (items: FounderBroadcast[]): FounderBroadcastsView => ({
    items, unread: items.filter((b) => b.unread).length, muted: false, checkedAt: null, error: null,
  });

  it('sit at the top of the list, and opening them reads them', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({ success: true, data: bcView([ann()]) });
    mount();
    fireEvent.click(await screen.findByText('Announcements'));
    expect(await screen.findAllByText('Hello everyone')).toBeTruthy();
    await waitFor(() => expect(window.mnemo.feedback.broadcastsSeen).toHaveBeenCalledWith(['test-1']));
  });

  it('a language the announcement does not carry falls back to English, and says so', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({ success: true, data: bcView([ann({ text: { en: 'Only English' } })]) });
    mount();
    fireEvent.click(await screen.findByText('Announcements'));
    // The test locale is English, so no fallback mark here; the helper is held below.
    expect((await screen.findAllByText('Only English')).length).toBeGreaterThan(0);
  });

  it('the card names Mnemosyne and opens the announcements', async () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_MESSAGES_EVENT, opened);
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({ success: true, data: bcView([ann()]) });
    render(<AnnouncementCard />);
    fireEvent.click(await screen.findByText('Hello everyone'));
    expect((opened.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ threadId: '__announcements' });
    window.removeEventListener(OPEN_MESSAGES_EVENT, opened);
  });

  it('the card stays away once read', async () => {
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({ success: true, data: bcView([ann({ unread: false })]) });
    const { container } = render(<AnnouncementCard />);
    await waitFor(() => expect(window.mnemo.feedback.broadcasts).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});

describe('broadcastText', () => {
  it('picks the reader language, falls back to English and says it did', () => {
    const b: FounderBroadcast = { id: 'x', at: 'x', text: { en: 'Hi', fr: 'Salut' }, unread: false };
    expect(broadcastText(b, 'fr')).toEqual({ text: 'Salut', fallback: false });
    expect(broadcastText(b, 'de')).toEqual({ text: 'Hi', fallback: true });
    expect(broadcastText(b, 'en')).toEqual({ text: 'Hi', fallback: false });
  });
});

describe('an announcement written in Markdown', () => {
  const MD = '# Messages: write to me\n\nMnemosyne OS now has a **Messages** window.\n\n- one\n- two\n\n> Tony';

  it('is rendered as a page: a real heading, bold, a list', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({
      success: true,
      data: { items: [{ id: 'm', at: '2026-10-12T20:00:00.000Z', text: { en: MD }, unread: false }], unread: 0, muted: false, checkedAt: null, error: null },
    });
    const { container } = mount();
    // The list entry and, once open, the pane's own heading both say it.
    fireEvent.click((await screen.findAllByText('Announcements'))[0] as HTMLElement);
    await waitFor(() => expect(container.querySelector('h1')?.textContent).toBe('Messages: write to me'));
    expect(container.querySelector('strong')?.textContent).toBe('Messages');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.textContent).not.toContain('**');
  });

  it('the card shows the heading and one plain line, markup removed', () => {
    expect(titleOf(MD)).toBe('Messages: write to me');
    expect(plainOf(MD)).toBe('Mnemosyne OS now has a Messages window.');
    expect(titleOf('no heading here')).toBeNull();
    expect(plainOf('see [the site](https://x.y) now')).toBe('see the site now');
  });
});

describe('the card opens Messages ON the announcements (field 2026-10-12)', () => {
  it('a window mounted by the card shows the announcement, even when React renders it twice', async () => {
    const { StrictMode } = await import('react');
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({
      success: true,
      data: { items: [{ id: 'm', at: '2026-10-12T20:00:00.000Z', text: { en: '# Big news\n\nThe body.' }, unread: true }], unread: 1, muted: false, checkedAt: null, error: null },
    });
    openMessagesWidget('__announcements');
    render(
      <StrictMode>
        <FounderMessagesWidget
          id="founder-messages" initialX={0} initialY={0} zIndex={1}
          canvasRef={createRef<HTMLDivElement>()} others={[]}
          onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
        />
      </StrictMode>,
    );
    expect(await screen.findByText('The body.')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Your message…')).toBeNull();
  });
});

describe('the person decides about announcements (field 2026-10-12)', () => {
  const one = { id: 'm', at: '2026-10-12T20:00:00.000Z', text: { en: '# News\n\nBody text.' }, unread: false };
  const bc = (over: Partial<FounderBroadcastsView> = {}): FounderBroadcastsView =>
    ({ items: [one], unread: 0, muted: false, checkedAt: null, error: null, ...over });

  it('a trash button deletes one announcement on this machine', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({ success: true, data: bc() });
    mount();
    fireEvent.click(await screen.findByText('Announcements'));
    fireEvent.click(await screen.findByLabelText('Delete this announcement'));
    await waitFor(() => expect(window.mnemo.feedback.broadcastsPrefs).toHaveBeenCalledWith({ hide: ['m'] }));
  });

  it('a switch turns them off, and the entry stays to turn them back on', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({ success: true, data: bc() });
    mount();
    fireEvent.click(await screen.findByText('Announcements'));
    fireEvent.click(await screen.findByText('Announcements on'));
    await waitFor(() => expect(window.mnemo.feedback.broadcastsPrefs).toHaveBeenCalledWith({ muted: true }));
    act(() => { push = null; });
  });

  it('muted: no announcement shown, and the way back is offered', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ listening: false }) });
    window.mnemo.feedback.broadcasts = vi.fn().mockResolvedValue({ success: true, data: bc({ items: [], muted: true }) });
    mount();
    fireEvent.click(await screen.findByText('Announcements'));
    fireEvent.click(await screen.findByText('Turn announcements back on'));
    await waitFor(() => expect(window.mnemo.feedback.broadcastsPrefs).toHaveBeenCalledWith({ muted: false }));
  });
});


describe('erasing a conversation (doc 101 §14.10)', () => {
  it('takes two presses, then erases it on the gate too', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    mount();
    fireEvent.click(await screen.findByText('hello founder'));
    fireEvent.click(await screen.findByText('Delete the conversation'));
    expect(window.mnemo.feedback.threadDelete).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText('Press again: deleted for good'));
    await waitFor(() => expect(window.mnemo.feedback.threadDelete).toHaveBeenCalledWith('message:0xa:1'));
  });

  it('a refused erase says why and keeps the conversation open', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    window.mnemo.feedback.threadDelete = vi.fn().mockResolvedValue({ success: false, error: 'WALLET_LOCKED' });
    mount();
    fireEvent.click(await screen.findByText('hello founder'));
    fireEvent.click(await screen.findByText('Delete the conversation'));
    fireEvent.click(await screen.findByText('Press again: deleted for good'));
    expect(await screen.findByText(/WALLET_LOCKED/)).toBeTruthy();
    expect(screen.getByPlaceholderText('Your reply…')).toBeTruthy();
  });
});

describe('the erase shows it is working (field 2026-10-12: « un ptit délai »)', () => {
  it('after the second press the button says Deleting… and cannot be pressed again', async () => {
    window.mnemo.feedback.threads = vi.fn().mockResolvedValue({ success: true, data: view({ threads: [thread()] }) });
    let finish: (v: { success: boolean }) => void = () => {};
    window.mnemo.feedback.threadDelete = vi.fn(() => new Promise((r) => { finish = r as typeof finish; })) as typeof window.mnemo.feedback.threadDelete;
    mount();
    fireEvent.click(await screen.findByText('hello founder'));
    fireEvent.click(await screen.findByText('Delete the conversation'));
    fireEvent.click(await screen.findByText('Press again: deleted for good'));
    const busy = await screen.findByText('Deleting…');
    expect((busy.closest('button') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { finish({ success: true }); });
    await waitFor(() => expect(screen.queryByText('Deleting…')).toBeNull());
  });
});

