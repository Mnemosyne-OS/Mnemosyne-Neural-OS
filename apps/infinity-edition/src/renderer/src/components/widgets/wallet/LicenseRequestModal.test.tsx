// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LicenseRequestModal.test.tsx — the free-license ask form. Same shape as
 * CreditRequestModal (double-submit guard, error surfacing) plus two things
 * this form alone has: an offline-queue status check on mount that must not
 * write state after the modal is gone, and the dev-mode "simulate unlicensed"
 * demo path, which must NEVER reach the gate.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { LicenseRequestModal } from './LicenseRequestModal';
import { mockMnemo } from '../../../../../test/setup';

const SUBMIT = /Send request/;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  // Restored explicitly each test: `vi.clearAllMocks()` below clears call
  // history but NOT a `mockResolvedValue` set by an earlier test in this file,
  // so a test that asks for 'queued' would otherwise leak into the next one.
  mockMnemo.licenseRequest.requestStatus.mockResolvedValue({ success: true, data: { status: 'idle' } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** Long enough to pass the 50-character floor on the intended use. */
const USAGE = 'Personal research notes for my thesis, and a memory of my reading';

function fillForm(pseudo: string, usage: string, profile: 'user' | 'developer' | 'business' | null = 'user') {
  const inputs = screen.getAllByRole('textbox');
  const textInput = inputs.find(el => el.tagName === 'INPUT') as HTMLElement;
  const textArea = inputs.find(el => el.tagName === 'TEXTAREA') as HTMLElement;
  fireEvent.change(textInput, { target: { value: pseudo } });
  fireEvent.change(textArea, { target: { value: usage } });
  if (profile) fireEvent.click(screen.getByTestId(`license-request-profile-${profile}`));
}

describe('the offline-queue check on mount', () => {
  it('opens straight into the queued confirmation when a prior request is still queued', async () => {
    mockMnemo.licenseRequest.requestStatus.mockResolvedValue({ success: true, data: { status: 'queued' } });
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    expect(await screen.findByText('Queued (offline), will send')).toBeTruthy();
  });

  it('logs, never throws, when the status check fails', async () => {
    mockMnemo.licenseRequest.requestStatus.mockRejectedValue(new Error('offline'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(errSpy).toHaveBeenCalledWith('[LicenseRequestModal] status check failed:', expect.any(Error));
    // The form is still usable — a failed status probe degrades to "idle", not a crash.
    expect(screen.getByText(SUBMIT)).toBeTruthy();
  });

  it('does not touch state after unmount, once the probe resolves late', async () => {
    // React 18 no longer warns on a state write after unmount, so a bare
    // "did it throw" assertion proves nothing (verified by mutation: removing
    // the `cancelled` guard entirely still leaves this green). What the guard
    // ACTUALLY changes is observable on the failure path: it also gates the
    // console.error in the catch block, so a rejection arriving after
    // teardown must stay silent — logging it would be about a screen nobody
    // can see any more.
    let reject!: (e: unknown) => void;
    mockMnemo.licenseRequest.requestStatus.mockReturnValue(new Promise((_, r) => { reject = r; }));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    unmount();
    await act(async () => {
      reject(new Error('too late'));
      await Promise.resolve();
    });
    expect(errSpy).not.toHaveBeenCalled();
  });
});

describe('the submit guard', () => {
  it('disables submit until both required fields are non-empty', async () => {
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    const submit = screen.getByText(SUBMIT).closest('button') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fillForm('Ada Lovelace', USAGE);
    expect(submit.disabled).toBe(false);
  });

  it('never submits twice for one request in flight', async () => {
    let resolve!: (v: unknown) => void;
    mockMnemo.licenseRequest.request.mockReturnValue(new Promise(r => { resolve = r; }));
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    fillForm('Ada Lovelace', USAGE);
    const submit = screen.getByText(SUBMIT).closest('button') as HTMLButtonElement;

    fireEvent.click(submit);
    fireEvent.click(submit);
    fireEvent.click(submit);

    await act(async () => { resolve({ success: true, data: { status: 'sent' } }); await Promise.resolve(); });
    expect(mockMnemo.licenseRequest.request).toHaveBeenCalledTimes(1);
  });
});

describe('surfacing the outcome', () => {
  it('bubbles a definitive "sent" up and shows the confirmation', async () => {
    const onSubmitted = vi.fn();
    mockMnemo.licenseRequest.request.mockResolvedValue({ success: true, data: { status: 'sent' } });
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={onSubmitted} />);
    await act(async () => { await Promise.resolve(); });
    fillForm('Ada Lovelace', USAGE);
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    expect(onSubmitted).toHaveBeenCalledWith('sent', undefined);
    expect(screen.getByText('Request sent ✓')).toBeTruthy();
  });

  it('surfaces a REJECTED request as an error, not a silent nothing', async () => {
    mockMnemo.licenseRequest.request.mockResolvedValue({ success: false, error: 'daily_cap' });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    fillForm('Ada Lovelace', USAGE);
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(/Request failed/)).toBeTruthy();
    expect(errSpy).toHaveBeenCalledWith('[LicenseRequestModal] request rejected:', 'daily_cap');
  });

  it('surfaces a THROWN request as an error, never swallowing it', async () => {
    mockMnemo.licenseRequest.request.mockRejectedValue(new Error('network down'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    fillForm('Ada Lovelace', USAGE);
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(/Request failed/)).toBeTruthy();
    expect(errSpy).toHaveBeenCalledWith('[LicenseRequestModal] request failed:', expect.any(Error));
  });
});

describe('the dev-mode demo path', () => {
  it('never touches the real gate when "simulate unlicensed" is on', async () => {
    localStorage.setItem('mnemo:dev_mode', '1');
    localStorage.setItem('mnemo:dev_force_unlicensed', '1');
    const onSubmitted = vi.fn();
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={onSubmitted} />);
    await act(async () => { await Promise.resolve(); });
    fillForm('Ada Lovelace', USAGE);
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await new Promise(r => setTimeout(r, 700)); });
    expect(mockMnemo.licenseRequest.request).not.toHaveBeenCalled();
    expect(onSubmitted).toHaveBeenCalledWith('sent');
    expect(screen.getByText('Request sent ✓')).toBeTruthy();
  });
});

describe('the wish and the follow-up contact', () => {
  const sentNote = (): string =>
    (mockMnemo.licenseRequest.request.mock.calls[0]![0] as { note: string }).note;

  async function open(): Promise<HTMLButtonElement> {
    mockMnemo.licenseRequest.request.mockResolvedValue({ success: true, data: { status: 'sent' } });
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} notePrefix="Source: early-tester (1.8.0)" />);
    await act(async () => { await Promise.resolve(); });
    fillForm('Ada Lovelace', USAGE);
    return screen.getByText(SUBMIT).closest('button') as HTMLButtonElement;
  }

  it('puts the contact line right after the source, before everything it could lose to truncation', async () => {
    const submit = await open();
    fireEvent.change(screen.getByTestId('license-request-wish'), { target: { value: 'Calendar sync' } });
    fireEvent.click(screen.getByTestId('license-request-contact-optin'));
    fireEvent.click(screen.getByTestId('license-request-channel-whatsapp'));
    fireEvent.change(screen.getByTestId('license-request-contact'), { target: { value: '+33 6 12 34 56 78' } });
    fireEvent.click(submit);
    await act(async () => { await Promise.resolve(); });
    expect(sentNote().split('\n')).toEqual([
      'Source: early-tester (1.8.0)',
      'Contact (WhatsApp): +33 6 12 34 56 78',
      'Profile: user',
      'Pseudo: Ada Lovelace',
      `Usage: ${USAGE}`,
      'Wish: Calendar sync',
    ]);
  });

  it('a ticked box blocks the send until there is a contact, and an email needs an @', async () => {
    const submit = await open();
    fireEvent.click(screen.getByTestId('license-request-contact-optin'));
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('license-request-contact'), { target: { value: 'ada.example.com' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('license-request-contact'), { target: { value: 'ada@example.com' } });
    expect(submit.disabled).toBe(false);
  });

  it('unticked, no contact is written even if one was typed', async () => {
    const submit = await open();
    fireEvent.click(screen.getByTestId('license-request-contact-optin'));
    fireEvent.change(screen.getByTestId('license-request-contact'), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByTestId('license-request-contact-optin'));
    fireEvent.click(submit);
    await act(async () => { await Promise.resolve(); });
    expect(sentNote()).not.toMatch(/Contact/);
    expect(sentNote()).not.toMatch(/ada@example\.com/);
  });

  it('a full form stays under what the gate stores', async () => {
    const submit = await open();
    const areas = screen.getAllByRole('textbox').filter(el => el.tagName === 'TEXTAREA');
    fireEvent.change(areas[0]!, { target: { value: 'u'.repeat(500) } });
    fireEvent.change(screen.getByTestId('license-request-wish'), { target: { value: 'w'.repeat(500) } });
    fireEvent.click(screen.getByTestId('license-request-contact-optin'));
    fireEvent.change(screen.getByTestId('license-request-contact'), { target: { value: `${'a'.repeat(70)}@x.io` } });
    fireEvent.click(submit);
    await act(async () => { await Promise.resolve(); });
    expect(sentNote().length).toBeLessThanOrEqual(1200);
    expect(sentNote().split('\n')[1]).toMatch(/^Contact \(Email\): a+@x\.io$/);
  });
});

describe('the anti-spam floors and the profile', () => {
  async function mount(): Promise<HTMLButtonElement> {
    render(<LicenseRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    return screen.getByText(SUBMIT).closest('button') as HTMLButtonElement;
  }

  it('a pseudonym under 4 characters blocks the send', async () => {
    const submit = await mount();
    fillForm('Ada', USAGE);
    expect(submit.disabled).toBe(true);
    fillForm('Adah', USAGE);
    expect(submit.disabled).toBe(false);
  });

  it('an intended use under 50 characters blocks the send, and the counter says how far', async () => {
    const submit = await mount();
    fillForm('Ada Lovelace', 'x'.repeat(49));
    expect(submit.disabled).toBe(true);
    expect(screen.getByText(/49\/50/)).toBeTruthy();
    fillForm('Ada Lovelace', 'x'.repeat(50));
    expect(submit.disabled).toBe(false);
  });

  it('no profile, no send; the chosen one is in the note', async () => {
    mockMnemo.licenseRequest.request.mockResolvedValue({ success: true, data: { status: 'sent' } });
    const submit = await mount();
    fillForm('Ada Lovelace', USAGE, null);
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByTestId('license-request-profile-business'));
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await act(async () => { await Promise.resolve(); });
    const note = (mockMnemo.licenseRequest.request.mock.calls[0]![0] as { note: string }).note;
    expect(note.split('\n')[0]).toBe('Profile: business');
  });
});
