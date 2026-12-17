// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CorrectionsSection.test.tsx — Settings › Models › « Corrections »: the three
 * states and a retry, adding a rule (a hidden example is not sent), refusals
 * in words, pausing, an erase a double-click cannot make, the example shown.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CorrectionsSection, { type CorrectionsStateView } from './CorrectionsSection';

type Entry = CorrectionsStateView['entries'][number];
const entry = (over: Partial<Entry> = {}): Entry => ({
  id: 'a', at: '2026-12-01T10:00:00.000Z', rule: 'Never list past days', rejected: null, corrected: null,
  model: 'lfm25-8b-a1b-q4', active: true, injected: true, notSent: null, ...over,
});
const ok = (entries: Entry[], over: Partial<CorrectionsStateView> = {}) =>
  ({ success: true, data: { entries, maxInjected: 8, maxRuleChars: 200, brainIsLocal: true, ...over } });

beforeEach(() => {
  vi.mocked(window.mnemo.corrections.list).mockResolvedValue(ok([]));
});
afterEach(() => { vi.useRealTimers(); });

describe('CorrectionsSection', () => {
  it('says the journal is empty, and the count when the brain is local', async () => {
    render(<CorrectionsSection />);
    expect(await screen.findByText('No correction yet.')).toBeTruthy();
    expect(screen.getByText('0 / 8 rules in use')).toBeTruthy();
  });

  it('says nothing is sent when the assistant uses a cloud model', async () => {
    vi.mocked(window.mnemo.corrections.list).mockResolvedValueOnce(ok([entry()], { brainIsLocal: false }));
    render(<CorrectionsSection />);
    expect(await screen.findByText(/Not sent: the assistant uses a cloud model/)).toBeTruthy();
  });

  it('a failed first load offers a retry that works', async () => {
    vi.mocked(window.mnemo.corrections.list).mockResolvedValueOnce({ success: false, error: 'BOOM' });
    render(<CorrectionsSection />);
    expect((await screen.findByRole('alert')).textContent).toContain('Corrections unavailable: BOOM');
    fireEvent.click(screen.getByText('Retry'));
    expect(await screen.findByText('No correction yet.')).toBeTruthy();
  });

  it('adds a rule with its visible example, then clears the form', async () => {
    vi.mocked(window.mnemo.corrections.add).mockResolvedValueOnce(ok([entry({ corrected: 'Thursday 4' })]));
    render(<CorrectionsSection />);
    fireEvent.change(await screen.findByLabelText('Rule'), { target: { value: 'Never list past days' } });
    fireEvent.click(screen.getByText('Add an example'));
    fireEvent.change(screen.getByLabelText('What was expected'), { target: { value: 'Thursday 4' } });
    fireEvent.click(screen.getByText('Add'));
    await waitFor(() => expect(window.mnemo.corrections.add).toHaveBeenCalledWith({ rule: 'Never list past days', corrected: 'Thursday 4' }));
    expect(await screen.findAllByTestId('correction-row')).toHaveLength(1);
    expect((screen.getByLabelText('Rule') as HTMLInputElement).value).toBe('');
    // The example is shown under its rule.
    expect(screen.getByText('Expected: Thursday 4')).toBeTruthy();
  });

  it('a hidden example is not sent', async () => {
    vi.mocked(window.mnemo.corrections.add).mockResolvedValueOnce(ok([entry()]));
    render(<CorrectionsSection />);
    fireEvent.change(await screen.findByLabelText('Rule'), { target: { value: 'R' } });
    fireEvent.click(screen.getByText('Add an example'));
    fireEvent.change(screen.getByLabelText('What the model answered'), { target: { value: 'typed then hidden' } });
    fireEvent.click(screen.getByText('Hide the example'));
    fireEvent.click(screen.getByText('Add'));
    await waitFor(() => expect(window.mnemo.corrections.add).toHaveBeenCalledWith({ rule: 'R' }));
  });

  it('a refusal says what to change, never « unavailable »', async () => {
    vi.mocked(window.mnemo.corrections.add).mockResolvedValueOnce({ success: false, error: 'RULE_TOO_LONG' });
    render(<CorrectionsSection />);
    fireEvent.change(await screen.findByLabelText('Rule'), { target: { value: 'long' } });
    fireEvent.click(screen.getByText('Add'));
    expect((await screen.findByRole('alert')).textContent).toBe('A rule is one sentence: 200 characters at most.');
  });

  it('a rule gone from the journal reloads the list', async () => {
    vi.mocked(window.mnemo.corrections.list).mockResolvedValueOnce(ok([entry()])).mockResolvedValueOnce(ok([]));
    vi.mocked(window.mnemo.corrections.setActive).mockResolvedValueOnce({ success: false, error: 'NOT_FOUND' });
    render(<CorrectionsSection />);
    fireEvent.click(await screen.findByLabelText('In use: Never list past days'));
    expect(await screen.findByText('No correction yet.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('no longer exists');
  });

  it('says why an active rule is not sent', async () => {
    vi.mocked(window.mnemo.corrections.list).mockResolvedValueOnce(ok([
      entry(), entry({ id: 'b', rule: 'never list past days.', injected: false, notSent: 'duplicate' }),
      entry({ id: 'c', rule: 'Old rule', injected: false, notSent: 'limit' }),
    ]));
    render(<CorrectionsSection />);
    expect(await screen.findByText('not sent: the same rule is newer')).toBeTruthy();
    expect(screen.getByText(/only the 8 most recent rules/)).toBeTruthy();
  });

  it('erases on a second, separate click only; a double-click does not erase', async () => {
    vi.mocked(window.mnemo.corrections.list).mockResolvedValueOnce(ok([entry()]));
    render(<CorrectionsSection />);
    const del = await screen.findByLabelText('Delete: Never list past days');
    vi.mocked(window.mnemo.corrections.remove).mockClear();
    let now = 1_000_000;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    fireEvent.click(del);
    now += 100; // the second half of a double-click
    fireEvent.click(screen.getByLabelText('Confirm deletion: Never list past days'));
    expect(window.mnemo.corrections.remove).not.toHaveBeenCalled();
    now += 1_000;
    await act(async () => { fireEvent.click(screen.getByLabelText('Confirm deletion: Never list past days')); });
    await waitFor(() => expect(window.mnemo.corrections.remove).toHaveBeenCalledWith({ id: 'a' }));
    spy.mockRestore();
  });

  it('an invalid date shows nothing rather than « Invalid Date »', async () => {
    vi.mocked(window.mnemo.corrections.list).mockResolvedValueOnce(ok([entry({ at: 'garbage' })]));
    render(<CorrectionsSection />);
    await screen.findAllByTestId('correction-row');
    expect(screen.queryByText('Invalid Date')).toBeNull();
  });
});
