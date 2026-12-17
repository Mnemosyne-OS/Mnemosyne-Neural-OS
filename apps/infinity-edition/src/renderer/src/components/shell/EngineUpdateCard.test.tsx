// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EngineUpdateCard.test.tsx — the card outside Settings.
 *
 * Nothing to say renders nothing; a row opens the right Settings page; `×`
 * writes nothing; "don't tell me again" records each shown key and is absent
 * when an update is required.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import EngineUpdateCard from './EngineUpdateCard';
import { OPEN_SETTINGS_EVENT, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../lib/settingsDeepLink';

const MINERU: EngineUpdateItem = { engine: 'mineru', label: 'MinerU', page: 'ocr', level: 'proposed', key: 'mineru@a' };
const XTTS: EngineUpdateItem = { engine: 'xtts', label: 'XTTS', page: 'voice', level: 'proposed', key: 'xtts@b' };

function serve(items: EngineUpdateItem[]): void {
  window.mnemo.engineUpdates.status = vi.fn().mockResolvedValue({ success: true, data: { items } });
}

/** Mount, then let the deliberate boot-path delay elapse. */
async function mountAndWait(): Promise<void> {
  render(<EngineUpdateCard />);
  await act(async () => { vi.advanceTimersByTime(7_000); });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  window.mnemo.engineUpdates.dismiss = vi.fn().mockResolvedValue({ success: true, data: { dismissed: [] } });
  serve([]);
});

afterEach(() => { vi.useRealTimers(); });

describe('EngineUpdateCard', () => {
  it('renders nothing when no engine needs an update', async () => {
    await mountAndWait();
    expect(screen.queryByTestId('engine-update-card')).toBeNull();
  });

  it('lists each engine, and a row opens its Settings page', async () => {
    serve([MINERU, XTTS]);
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    await mountAndWait();
    expect((await screen.findAllByTestId('engine-update-row')).map(r => r.textContent)).toEqual([
      expect.stringContaining('MinerU'), expect.stringContaining('XTTS'),
    ]);
    fireEvent.click(screen.getAllByTestId('engine-update-open')[1]!);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(peekSettingsDeepLink()).toEqual({ page: 'voice' });
    expect(screen.queryByTestId('engine-update-card')).toBeNull();
    window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
  });

  it('hides on × without writing anything', async () => {
    serve([MINERU]);
    await mountAndWait();
    fireEvent.click(await screen.findByTestId('engine-update-hide'));
    expect(screen.queryByTestId('engine-update-card')).toBeNull();
    expect(window.mnemo.engineUpdates.dismiss).not.toHaveBeenCalled();
  });

  it('records every shown key on "don\'t tell me again"', async () => {
    serve([MINERU, XTTS]);
    await mountAndWait();
    fireEvent.click(await screen.findByTestId('engine-update-never'));
    expect(vi.mocked(window.mnemo.engineUpdates.dismiss).mock.calls.map(c => c[0])).toEqual(['mineru@a', 'xtts@b']);
  });

  it('offers no "don\'t tell me again" when an update is required', async () => {
    serve([MINERU, { ...XTTS, level: 'required' }]);
    await mountAndWait();
    expect((await screen.findByTestId('engine-update-card')).getAttribute('data-level')).toBe('required');
    expect(screen.queryByTestId('engine-update-never')).toBeNull();
  });
});
