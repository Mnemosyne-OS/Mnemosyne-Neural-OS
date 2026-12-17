// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CallCostsPanel.test.tsx — a zero here says the calls were free.
 *
 * This panel's own header states the rule: a cost that cannot be said renders
 * as a dash, never as 0. The totals row was rendering `summary?.calls ?? 0` and
 * `usd(summary?.knownCostUsd ?? 0)` ABOVE the loading gate, so an unread
 * journal and a failed read both printed "0 calls · $0.0000 known" — a
 * measurement nobody made, in the one panel about money.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { CallCostsPanel } from './CallCostsPanel';

/**
 * Every wait below carries an explicit budget. `waitFor` and `findBy*` default to
 * ONE second, which is a wall-clock number in a suite whose own config raised the
 * test budget to 15s precisely because "a green suite turned red on a busy
 * machine". Run alone these files pass in milliseconds; run inside the full suite,
 * against ~690 files and the main-process ones, the default expired and reported a
 * product bug that was not there.
 */
const WAIT = { timeout: 8000 };

const SUMMARY = { calls: 12, tokensIn: 3400, tokensOut: 1200, knownCostUsd: 0.0431, unpricedCalls: 2 };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
  window.mnemo.model.getCallLog = vi.fn().mockResolvedValue({
    success: true, data: { entries: [], summary: SUMMARY, rates: {} },
  });
});

describe('the totals row', () => {
  it('shows what the journal actually holds', async () => {
    render(<CallCostsPanel />);
    expect(await screen.findByText(/\$0\.0431/, undefined, WAIT)).toBeTruthy();
    expect(screen.getByText(/12\s+calls/)).toBeTruthy();
  });

  it('shows a dash while the journal has not been read', () => {
    // Never resolves: the panel is in its loading state for the whole test.
    window.mnemo.model.getCallLog = vi.fn(() => new Promise<never>(() => {}));
    render(<CallCostsPanel />);
    expect(screen.queryByText(/\$0\.0000/)).toBeNull();
    expect(screen.getByText(/—\s+calls/)).toBeTruthy();
    expect(screen.getByText(/—\s+known cost/)).toBeTruthy();
  });

  it('shows a dash when the read failed, never a zero total', async () => {
    window.mnemo.model.getCallLog = vi.fn().mockResolvedValue({ success: false, error: 'JOURNAL_UNREADABLE' });
    render(<CallCostsPanel />);
    await waitFor(() => expect(screen.getByText(/JOURNAL_UNREADABLE/)).toBeTruthy(), WAIT);
    // 🎭 An unreadable journal is not a journal of free calls.
    expect(screen.queryByText(/\$0\.0000/)).toBeNull();
    expect(screen.getByText(/—\s+calls/)).toBeTruthy();
  });

  it('still shows a real zero when the journal really is empty', async () => {
    // The mirror rule: a MEASURED zero is a fact and must not become a dash.
    window.mnemo.model.getCallLog = vi.fn().mockResolvedValue({
      success: true,
      data: { entries: [], summary: { calls: 0, tokensIn: 0, tokensOut: 0, knownCostUsd: 0, unpricedCalls: 0 }, rates: {} },
    });
    render(<CallCostsPanel />);
    expect(await screen.findByText(/\$0\.0000/, undefined, WAIT)).toBeTruthy();
  });
});

/**
 * The Clear button had the shape this whole sweep keeps finding: IPC handlers
 * answer `{ success, error }` and NEVER throw, so `await`-ing one inside a
 * try/catch and ignoring the result makes a refusal indistinguishable from a
 * success. The old body then reloaded, which redraws the same rows — the one
 * feedback a user would read as "it worked".
 */
describe('clearing the journal', () => {
  it('says so when the clear was refused, instead of redrawing the same rows', async () => {
    window.mnemo.model.clearCallLog = vi.fn().mockResolvedValue({ success: false, error: 'JOURNAL_LOCKED' });
    render(<CallCostsPanel />);
    await screen.findByText(/\$0\.0431/, undefined, WAIT);
    fireEvent.click(screen.getByText('Clear'));
    await waitFor(() => expect(screen.getByText(/JOURNAL_LOCKED/)).toBeTruthy(), WAIT);
  });

  it('treats a missing bridge as a refusal, not as a quiet success', async () => {
    (window.mnemo.model as Record<string, unknown>).clearCallLog = undefined;
    render(<CallCostsPanel />);
    await screen.findByText(/\$0\.0431/, undefined, WAIT);
    fireEvent.click(screen.getByText('Clear'));
    await waitFor(() => expect(screen.getByText(/could not be cleared/)).toBeTruthy(), WAIT);
  });

  it('re-reads the journal when the clear really happened', async () => {
    const clear = vi.fn().mockResolvedValue({ success: true, data: 12 });
    window.mnemo.model.clearCallLog = clear;
    render(<CallCostsPanel />);
    await screen.findByText(/\$0\.0431/, undefined, WAIT);
    fireEvent.click(screen.getByText('Clear'));
    await waitFor(() => expect(window.mnemo.model.getCallLog).toHaveBeenCalledTimes(2), WAIT);
    expect(screen.queryByText(/could not be cleared/)).toBeNull();
  });
});

describe('what a call was for', () => {
  it('[DOC-31 §12.13] a spoken answer started during the silence is named on its row', async () => {
    window.mnemo.model.getCallLog = vi.fn().mockResolvedValue({
      success: true,
      data: {
        entries: [
          { ts: 1, provider: 'mnemo', model: 'gemini-3.1-flash-lite', route: 'sponsored', ms: 900, ok: true, purpose: 'voice-early', costUsd: null },
          { ts: 2, provider: 'mnemo', model: 'gemini-3.1-flash-lite', route: 'sponsored', ms: 950, ok: true, costUsd: null },
        ],
        summary: SUMMARY, rates: {},
      },
    });
    render(<CallCostsPanel />);
    expect(await screen.findByText('Early voice answer', undefined, WAIT)).toBeTruthy();
    expect(screen.getAllByText('Early voice answer')).toHaveLength(1);
  });
});
