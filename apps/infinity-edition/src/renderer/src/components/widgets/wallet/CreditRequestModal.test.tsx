// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreditRequestModal.test.tsx — the free-credit ask form: it must not be
 * submittable twice for one click, it must not go through empty, and a
 * rejected or failed request must surface rather than vanish.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { CreditRequestModal } from './CreditRequestModal';
import { mockMnemo } from '../../../../../test/setup';

const SUBMIT = /Send the request/;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** The two required fields, found by role — one text input, one textarea. */
function fillForm(pseudo: string, reason: string) {
  const inputs = screen.getAllByRole('textbox');
  const textInput = inputs.find(el => el.tagName === 'INPUT') as HTMLElement;
  const textArea = inputs.find(el => el.tagName === 'TEXTAREA') as HTMLElement;
  fireEvent.change(textInput, { target: { value: pseudo } });
  fireEvent.change(textArea, { target: { value: reason } });
}

describe('the submit guard', () => {
  it('disables submit until both required fields are non-empty', () => {
    render(<CreditRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    const submit = screen.getByText(SUBMIT).closest('button') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fillForm('Ada', 'Building a demo');
    expect(submit.disabled).toBe(false);
  });

  it('never submits twice for one request in flight (the double-submit guard)', async () => {
    let resolve!: (v: unknown) => void;
    mockMnemo.credits.request.mockReturnValue(new Promise(r => { resolve = r; }));
    render(<CreditRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    fillForm('Ada', 'Building a demo');
    const submit = screen.getByText(SUBMIT).closest('button') as HTMLButtonElement;

    fireEvent.click(submit);
    // Now "sending" — a second click while in flight must be a no-op: the
    // button reads a different label AND `disabled` recomputes from
    // `canSubmit`, which folds in `state !== 'sending'`.
    fireEvent.click(submit);
    fireEvent.click(submit);

    await act(async () => { resolve({ success: true, data: { status: 'sent' } }); await Promise.resolve(); });
    expect(mockMnemo.credits.request).toHaveBeenCalledTimes(1);
  });
});

describe('composing the note', () => {
  it('sends pseudo and reason composed into one note, under the gate cap', async () => {
    render(<CreditRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    fillForm('Ada', 'Building a demo for the local meetup');
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    const call = mockMnemo.credits.request.mock.calls[0][0];
    expect(call.note).toContain('Pseudo: Ada');
    expect(call.note).toContain('Why: Building a demo for the local meetup');
    expect(call.note.length).toBeLessThanOrEqual(600);
  });
});

describe('surfacing the outcome', () => {
  it('bubbles a definitive "sent" up and shows the confirmation', async () => {
    const onSubmitted = vi.fn();
    mockMnemo.credits.request.mockResolvedValue({ success: true, data: { status: 'sent' } });
    render(<CreditRequestModal onClose={vi.fn()} onSubmitted={onSubmitted} />);
    fillForm('Ada', 'Building a demo');
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    expect(onSubmitted).toHaveBeenCalledWith('sent', undefined);
    expect(screen.getByText('Request sent ✓')).toBeTruthy();
  });

  it('shows the queued confirmation when offline, and bubbles queued', async () => {
    const onSubmitted = vi.fn();
    mockMnemo.credits.request.mockResolvedValue({ success: true, data: { status: 'queued' } });
    render(<CreditRequestModal onClose={vi.fn()} onSubmitted={onSubmitted} />);
    fillForm('Ada', 'Building a demo');
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    expect(onSubmitted).toHaveBeenCalledWith('queued', undefined);
    expect(screen.getByText('Queued (offline), will send')).toBeTruthy();
  });

  it('surfaces a REJECTED request as an error, not a silent nothing', async () => {
    mockMnemo.credits.request.mockResolvedValue({ success: false, error: 'daily_cap' });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CreditRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    fillForm('Ada', 'Building a demo');
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(/⚠️/)).toBeTruthy();
    expect(errSpy).toHaveBeenCalledWith('[CreditRequestModal] credit request rejected:', 'daily_cap');
    // And the form is usable again — not stuck on a spinner forever.
    const submit = screen.getByText(SUBMIT).closest('button') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
  });

  it('surfaces a THROWN request as an error, never swallowing it', async () => {
    mockMnemo.credits.request.mockRejectedValue(new Error('network down'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CreditRequestModal onClose={vi.fn()} onSubmitted={vi.fn()} />);
    fillForm('Ada', 'Building a demo');
    fireEvent.click(screen.getByText(SUBMIT));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(/⚠️/)).toBeTruthy();
    expect(errSpy).toHaveBeenCalledWith('[CreditRequestModal] credit request failed:', expect.any(Error));
  });
});
