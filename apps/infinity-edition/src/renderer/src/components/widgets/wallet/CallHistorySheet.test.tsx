// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CallHistorySheet.test.tsx — the route filter narrows chart, days and total
 * together, and a day mixing routes says one total per route.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { CallHistorySheet } from './CallHistorySheet';
import { mockMnemo } from '../../../../../test/setup';

afterEach(() => cleanup());

const NOW = Date.now();
const entries = [
  { ts: NOW, model: 'gemini', route: 'sponsored', ok: true, costUsd: null, billedUsdMicro: 3_000 },
  { ts: NOW - 1_000, model: 'gpt', route: 'byok', ok: true, costUsd: 0.002 },
  { ts: NOW - 2_000, model: 'gpt', route: 'byok', ok: true, costUsd: 0.001 },
];

async function mount() {
  mockMnemo.model.getCallLog.mockResolvedValueOnce({ success: true, data: { entries } });
  render(<CallHistorySheet onClose={() => {}} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

describe('CallHistorySheet routes', () => {
  it('gives a mixed day one total per route', async () => {
    await mount();
    expect(screen.getByTestId('day-route-sponsored').textContent).toContain('$0.0030');
    expect(screen.getByTestId('day-route-byok').textContent).toContain('$0.0030');
  });

  it('filters the chart and the list to one route', async () => {
    await mount();
    expect(screen.getAllByTestId('bar')).toHaveLength(3);
    await act(async () => { fireEvent.click(screen.getByTestId('route-filter-byok')); });
    expect(screen.getAllByTestId('bar')).toHaveLength(2);
    expect(screen.queryByTestId('day-route-sponsored')).toBeNull();
    expect(screen.getByTestId('route-filter-byok').getAttribute('aria-pressed')).toBe('true');
  });
});
