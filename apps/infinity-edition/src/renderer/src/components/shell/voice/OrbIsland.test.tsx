// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbIsland: opens on a wait that lasts, says « cold » for a pending start,
 * comes back on the next turn, never flashes on a short wait, and folds back
 * into the orb before leaving the DOM.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { publishVoiceStep, resetVoiceStatusForTests, trackWarmup } from '../../../lib/voiceTurnStatus';
import { OrbIsland, ORB_ISLAND_CLOSE_MS, ORB_ISLAND_OPEN_DELAY_MS } from './OrbIsland';

const t = (key: string, p?: Record<string, string | number>) => (p?.name ? `${key}(${p.name})` : key);

afterEach(() => { act(() => resetVoiceStatusForTests()); vi.useRealTimers(); });

const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('OrbIsland', () => {
  it('shows nothing while she does not wait', () => {
    render(<OrbIsland t={t} orbPx={120} />);
    expect(screen.queryByTestId('orb-island')).toBeNull();
  });

  it('a pending start opens a cold pill; its end folds it back, then it goes', async () => {
    vi.useFakeTimers();
    let done: (v: unknown) => void = () => {};
    const warm = new Promise(r => { done = r; });
    render(<OrbIsland t={t} orbPx={120} />);
    act(() => {
      trackWarmup('stt', 'whisper', 'Whisper', warm);
      publishVoiceStep('orb', { kind: 'waking', engine: 'stt', id: 'whisper', name: 'Whisper' });
    });
    expect(screen.queryByTestId('orb-island')).toBeNull(); // not before the delay
    wait(ORB_ISLAND_OPEN_DELAY_MS + 10);
    const pill = screen.getByTestId('orb-island');
    expect(pill.dataset.cold).toBe('true');
    expect(pill.textContent).toContain('voiceAgent.island.cold');
    expect(pill.textContent).toContain('Whisper');

    await act(async () => { done({ success: true }); await Promise.resolve(); });
    act(() => publishVoiceStep('orb', { kind: 'listening' }));
    expect(screen.getByTestId('orb-island').dataset.closing).toBe('true');

    wait(ORB_ISLAND_CLOSE_MS + 10);
    expect(screen.queryByTestId('orb-island')).toBeNull();
  });

  // Field 2026-11-19: it appeared once, then never again.
  it('comes back on the next turn, engines warm: the answer being made is said', () => {
    vi.useFakeTimers();
    render(<OrbIsland t={t} orbPx={120} />);
    for (let turn = 0; turn < 3; turn++) {
      act(() => publishVoiceStep('orb', { kind: 'listening' }));
      wait(ORB_ISLAND_CLOSE_MS + 10);
      expect(screen.queryByTestId('orb-island')).toBeNull();
      act(() => publishVoiceStep('orb', { kind: 'thinking', stage: `stage-${turn}` }));
      wait(ORB_ISLAND_OPEN_DELAY_MS + 10);
      const pill = screen.getByTestId('orb-island');
      expect(pill.dataset.cold).toBe('false');
      expect(pill.dataset.closing).toBe('false');
    }
  });

  it('a wait shorter than the delay never opens it', () => {
    vi.useFakeTimers();
    render(<OrbIsland t={t} orbPx={120} />);
    act(() => publishVoiceStep('orb', { kind: 'waking', engine: 'stt', id: 'whisper', name: 'Whisper' }));
    wait(ORB_ISLAND_OPEN_DELAY_MS / 2);
    act(() => publishVoiceStep('orb', { kind: 'listening' }));
    wait(ORB_ISLAND_OPEN_DELAY_MS * 2);
    expect(screen.queryByTestId('orb-island')).toBeNull();
  });
});
