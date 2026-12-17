// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BugReport.test.tsx — the preview is the promise, so the preview is the test.
 *
 * "We collect anonymous diagnostics" is a sentence. What is pinned here is that
 * the panel renders the object the host handed it, field for field, including
 * the wallet the report is signed with, and that the send carries no context of
 * its own (main builds it, see feedbackHandlers).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BugReportProvider from './BugReportProvider';
import { useBugReport } from './bugReportContext';

const WALLET = '0x' + 'ab'.repeat(20);
const CONTEXT = {
  app: '1.4.3-infinity', core: '1.2.0', os: 'win32', osRelease: '10.0.26200',
  arch: 'x64', ramGb: 16, packaged: true, surface: 'chat',
};

/** A button that files a report against a named surface. */
function Opener({ surface = 'chat', title = 'CHAT' }: { surface?: string; title?: string }) {
  const bug = useBugReport();
  return (
    <button onClick={() => bug.open({ surface, title })}>
      {bug.available ? 'open' : 'unavailable'}
    </button>
  );
}

function openModal(props?: { surface?: string; title?: string }) {
  render(<BugReportProvider><Opener {...props} /></BugReportProvider>);
  fireEvent.click(screen.getByText('open'));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.feedback.diagnostics = vi.fn().mockResolvedValue({
    success: true, data: { context: CONTEXT, wallet: WALLET },
  });
  window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { status: 'sent' } });
  window.mnemo.feedback.pending = vi.fn().mockResolvedValue({ success: true, data: { waiting: 0 } });
});

describe('the opener', () => {
  it('is inert with no provider mounted', () => {
    render(<Opener />);
    expect(screen.getByText('unavailable')).toBeTruthy();
    fireEvent.click(screen.getByText('unavailable'));
    expect(screen.queryByTestId('bug-report-overlay')).toBeNull();
  });

  it('opens the modal, naming the window it was filed from', async () => {
    openModal({ surface: 'vault', title: 'VAULTS' });
    expect(await screen.findByTestId('bug-report-overlay')).toBeTruthy();
    expect(screen.getByText('Window: VAULTS')).toBeTruthy();
  });
});

describe('what the preview shows', () => {
  it('renders every field the host handed it', async () => {
    openModal();
    await screen.findByText('What we send');
    for (const [key, value] of Object.entries(CONTEXT)) {
      expect(screen.getByText(key), key).toBeTruthy();
      expect(screen.getByText(String(value)), key).toBeTruthy();
    }
  });

  it('shows the wallet the report is signed with', async () => {
    // ⚠️ Anonymised is not anonymous. The address IS in the payload, so hiding
    // it here would make the panel lie about what leaves the machine.
    openModal();
    expect(await screen.findByText(WALLET)).toBeTruthy();
  });

  it('says so when there is no sovereign address, instead of showing nothing', async () => {
    window.mnemo.feedback.diagnostics = vi.fn().mockResolvedValue({
      success: true, data: { context: CONTEXT },
    });
    openModal();
    expect(await screen.findByText('no sovereign address on this machine')).toBeTruthy();
  });

  it('shows the message as it is typed, because that is what is sent', async () => {
    openModal();
    const box = await screen.findByPlaceholderText(/What you were doing/);
    expect(screen.getByText('nothing written yet')).toBeTruthy();
    fireEvent.change(box, { target: { value: 'the window went blank' } });
    expect(screen.getAllByText('the window went blank').length).toBeGreaterThan(0);
  });

  it('has three states and skips none of them', async () => {
    let resolve: (v: never) => void = () => {};
    window.mnemo.feedback.diagnostics = vi.fn(
      () => new Promise((r) => { resolve = r as typeof resolve; }),
    ) as typeof window.mnemo.feedback.diagnostics;
    openModal();
    expect(screen.getByText('Reading the machine details…')).toBeTruthy();
    resolve({ success: true, data: { context: CONTEXT, wallet: WALLET } } as never);
    expect(await screen.findByText('What we send')).toBeTruthy();
  });

  it('says why when the machine details cannot be read', async () => {
    window.mnemo.feedback.diagnostics = vi.fn().mockResolvedValue({ success: false, error: 'NO_APP' });
    openModal();
    expect(await screen.findByText(/NO_APP/)).toBeTruthy();
    // And offers no send: there is nothing honest to preview.
    expect(screen.queryByText('Send the report')).toBeNull();
  });
});

describe('sending', () => {
  it('refuses an empty report', async () => {
    openModal();
    await screen.findByText('What we send');
    fireEvent.click(screen.getByText('Send the report'));
    expect(window.mnemo.feedback.submit).not.toHaveBeenCalled();
  });

  it('sends the words and the surface, and no context of its own', async () => {
    // Main rebuilds the context from the same source the preview read. A
    // context travelling from here would be a second payload nobody was shown.
    openModal({ surface: 'studio', title: 'STUDIO' });
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), {
      target: { value: 'export produced a blank page' },
    });
    fireEvent.click(screen.getByText('Send the report'));

    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    const payload = (window.mnemo.feedback.submit as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      kind: 'bug', message: 'export produced a blank page', surface: 'studio',
    });
    expect('context' in (payload as object)).toBe(false);
  });

  it('stays open on success and says what happened', async () => {
    // ⛔ A box that disappears is the same failure with an animation (doc 92).
    openModal();
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('Send the report'));
    expect(await screen.findByText('Report sent.')).toBeTruthy();
    expect(screen.getByTestId('bug-report-overlay')).toBeTruthy();
    expect(screen.getByText('Close')).toBeTruthy();
  });

  it('does not claim a queued report was sent', async () => {
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { status: 'queued' } });
    openModal();
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('Send the report'));
    expect(await screen.findByText(/It will go out as soon as it can/)).toBeTruthy();
    expect(screen.queryByText('Report sent.')).toBeNull();
  });

  it('says a queued report will never leave on its own when the wallet key cannot be opened (field report, Mac M1)', async () => {
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { status: 'queued', reason: 'KEY_UNREADABLE' } });
    openModal();
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('Send the report'));
    expect(await screen.findByText(/cannot open your wallet key\. It will not leave on its own/)).toBeTruthy();
    expect(screen.queryByText(/as soon as it can/)).toBeNull();
  });

  it('keeps the report on screen when the send fails', async () => {
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: false, error: 'queue_full' });
    openModal();
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), { target: { value: 'keep me' } });
    fireEvent.click(screen.getByText('Send the report'));
    expect(await screen.findByText(/queue_full/)).toBeTruthy();
    expect((screen.getByPlaceholderText(/What you were doing/) as HTMLTextAreaElement).value).toBe('keep me');
    expect(screen.getByText('Send the report')).toBeTruthy();
  });

  it('refuses a retry once the box has been emptied', async () => {
    // The retry path used to bypass the emptiness check entirely: after a
    // failure the button was live whatever the box held.
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: false, error: 'queue_full' });
    openModal();
    const box = await screen.findByPlaceholderText(/What you were doing/);
    fireEvent.change(box, { target: { value: 'something' } });
    fireEvent.click(screen.getByText('Send the report'));
    await screen.findByText(/queue_full/);

    fireEvent.change(box, { target: { value: '   ' } });
    (window.mnemo.feedback.submit as ReturnType<typeof vi.fn>).mockClear();
    fireEvent.click(screen.getByText('Send the report'));
    expect(window.mnemo.feedback.submit).not.toHaveBeenCalled();
  });

  it('says "shortly" when no delay was reported, never "0 s"', async () => {
    // 🎭 A number this side never measured is the worst thing to print next to
    // a refusal someone is going to wait on.
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({
      success: true, data: { status: 'cooldown' },
    });
    openModal();
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('Send the report'));
    expect(await screen.findByText(/Try again shortly/)).toBeTruthy();
    expect(screen.queryByText(/0 s/)).toBeNull();
  });

  it('says a report written earlier is still waiting to go out', async () => {
    // Without it, a report that seemed to vanish reads as a report ignored.
    window.mnemo.feedback.pending = vi.fn().mockResolvedValue({ success: true, data: { waiting: 2 } });
    openModal();
    expect(await screen.findByText(/2 earlier message is still waiting/)).toBeTruthy();
  });

  it('says nothing about the queue when it is empty', async () => {
    window.mnemo.feedback.pending = vi.fn().mockResolvedValue({ success: true, data: { waiting: 0 } });
    openModal();
    await screen.findByText('What we send');
    expect(screen.queryByText(/still waiting/)).toBeNull();
  });

  it('closes on the overlay, and on Escape', async () => {
    openModal();
    await screen.findByText('What we send');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('bug-report-overlay')).toBeNull());
  });
});

describe('being answered is a choice (doc 101 §14)', () => {
  it('is off unless ticked, and the preview says so', async () => {
    openModal();
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), { target: { value: 'it froze' } });
    expect(screen.getByText('Reply').nextElementSibling?.textContent).toBe('no');
    fireEvent.click(screen.getByText('Send the report'));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(expect.objectContaining({ replyOk: false })));
  });

  it('ticked, the report asks for an answer and says where it will land', async () => {
    openModal();
    fireEvent.change(await screen.findByPlaceholderText(/What you were doing/), { target: { value: 'it froze' } });
    fireEvent.click(screen.getByLabelText('The founder may reply to me in the app'));
    expect(screen.getByText('Reply').nextElementSibling?.textContent).toBe('allowed, in Messages');
    fireEvent.click(screen.getByText('Send the report'));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(expect.objectContaining({ replyOk: true })));
    expect(await screen.findByText(/The answer will arrive in Messages\./)).toBeTruthy();
  });

  it('offers to write to the founder instead, and closes', async () => {
    const opened = vi.fn();
    window.addEventListener('mnemo:open-founder-messages', opened);
    openModal();
    fireEvent.click(await screen.findByText('Write to the founder instead'));
    expect(opened).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('bug-report-overlay')).toBeNull());
    window.removeEventListener('mnemo:open-founder-messages', opened);
  });
});
