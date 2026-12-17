// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CallCostsPanel.latency.test.tsx — the latency the journal measures on every
 * call is SHOWN (sweep A5), and a row without one shows a dash, never "0 ms".
 *
 * `CallRow.ms` travelled the whole chain — journal → IPC → this panel's own
 * row type — and was read by nobody. Tony chose the column over deleting the
 * field.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { CallCostsPanel } from './CallCostsPanel';
import { fmtMs } from './callCostsFormat';

const WAIT = { timeout: 8000 };
const SUMMARY = { calls: 3, tokensIn: 30, tokensOut: 10, knownCostUsd: 0, unpricedCalls: 3 };

function row(over: Record<string, unknown>) {
  return { ts: 1_800_000_000_000, provider: 'openai', model: 'gpt-4o', route: 'byok', ok: true, costUsd: null, ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
});

describe('fmtMs', () => {
  it('reads sub-second calls in ms and longer ones in seconds', () => {
    expect(fmtMs(842)).toBe('842 ms');
    expect(fmtMs(842.6)).toBe('843 ms');
    expect(fmtMs(12345)).toBe('12.3 s');
  });

  it('renders a dash for anything nobody measured — never "0 ms"', () => {
    expect(fmtMs(undefined)).toBe('—');
    expect(fmtMs(null)).toBe('—');
    expect(fmtMs(NaN)).toBe('—');
    expect(fmtMs(-1)).toBe('—');
    expect(fmtMs('842')).toBe('—');
  });

  it('keeps a real zero as a measurement', () => {
    expect(fmtMs(0)).toBe('0 ms');
  });
});

describe('the latency column', () => {
  it('shows each call\'s latency next to its cost, and a dash on a row that has none', async () => {
    window.mnemo.model.getCallLog = vi.fn().mockResolvedValue({
      success: true,
      data: { entries: [row({ ms: 842 }), row({ ms: 12345 }), row({ ms: undefined })], summary: SUMMARY, rates: {} },
    });
    render(<CallCostsPanel />);
    await waitFor(() => expect(screen.getAllByTestId('call-latency')).toHaveLength(3), WAIT);
    const cells = screen.getAllByTestId('call-latency').map(td => td.textContent);
    expect(cells).toEqual(['842 ms', '12.3 s', '—']);
    expect(screen.getByText('Latency')).toBeTruthy();
  });
});
