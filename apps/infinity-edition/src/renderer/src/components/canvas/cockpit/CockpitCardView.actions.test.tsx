// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitCardView.actions.test.tsx — the buttons on a card (doc 110 §16),
 * mounted and pressed.
 *
 * Until the verifier pass on 2026-09-26 no test mounted an ActionRow: the
 * five rules below were held by nothing. The click carries {session,
 * actionId} to main; one answer per question; the countdown runs on its own
 * 1 s clock; past the deadline the buttons go and the line says the other
 * side decided alone; a refusal keeps the buttons and names itself.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import CockpitCardView from './CockpitCardView';
import { sanitizeCard } from './cockpitModel';
import { resetCockpitFieldsForTests } from './useCockpitFields';
import { resetCockpitPaletteForTests } from './useCockpitPalette';
import { mockMnemo } from '../../../../../test/setup';

const NOW = new Date('2026-09-23T05:00:00.000Z').getTime();

function card(deadlineInMs: number | null, id = 'hermes-run:run_1') {
  return sanitizeCard({
    id, title: 'range mes fichiers', state: 'waiting', tone: 'alert',
    seenAt: new Date(NOW).toISOString(),
    actions: [{ id: 'once', tone: 'primary' }, { id: 'deny', tone: 'danger' }, { id: 'session' }],
    ...(deadlineInMs === null ? {} : { deadlineAt: new Date(NOW + deadlineInMs).toISOString() }),
  })!;
}

beforeEach(() => {
  resetCockpitFieldsForTests();
  resetCockpitPaletteForTests();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  (mockMnemo.cockpit.cardAction as unknown) = vi.fn().mockResolvedValue({ success: true });
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('the buttons on a card', () => {
  it('a press sends {session, actionId} to main and, once taken, the buttons go and the line says which', async () => {
    render(<CockpitCardView card={card(60_000)} publishedAt={NOW} now={NOW} />);
    await act(async () => { fireEvent.click(screen.getByText('Allow once')); });
    expect(mockMnemo.cockpit.cardAction).toHaveBeenCalledWith({ session: 'hermes-run:run_1', actionId: 'once' });
    expect(screen.queryByText('Allow once')).toBeNull();
    expect(screen.getByText('Answer sent: Allow once')).toBeTruthy();
  });

  it('two presses in one frame are ONE answer', async () => {
    render(<CockpitCardView card={card(60_000)} publishedAt={NOW} now={NOW} />);
    await act(async () => {
      fireEvent.click(screen.getByText('Allow once'));
      fireEvent.click(screen.getByText('Deny'));
    });
    expect(mockMnemo.cockpit.cardAction).toHaveBeenCalledTimes(1);
  });

  it('counts down every second on its own clock, and past zero the buttons go and the line says the other side decided alone', () => {
    render(<CockpitCardView card={card(3_000)} publishedAt={NOW} now={NOW} />);
    expect(screen.getByText('the agent decides alone in 3 s')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(screen.getByText('the agent decides alone in 2 s')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(2_100); });
    expect(screen.getByText('the deadline passed: the agent decided alone')).toBeTruthy();
    expect(screen.queryByText('Allow once')).toBeNull();
    expect(screen.queryByText('Deny')).toBeNull();
    expect(screen.queryByText('Allow for this session')).toBeNull();
  });

  it('a deadline that only closes an OFFER never says the agent decided (data-widget, herdr, a relayed herdr card)', () => {
    for (const id of ['data-widget:p1', 'herdr:local:w1:p1', 'machine:peer:herdr:local:w1:p1']) {
      vi.setSystemTime(new Date(NOW));
      const { unmount } = render(<CockpitCardView card={card(3_000, id)} publishedAt={NOW} now={NOW} />);
      expect(screen.getByText('the buttons close in 3 s')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(3_100); });
      expect(screen.getByText('the buttons closed: nothing was done')).toBeTruthy();
      expect(screen.queryByText(/decided alone/)).toBeNull();
      unmount();
    }
  });

  it('a deadline that arrives already past shows no button, not even for a frame', () => {
    render(<CockpitCardView card={card(-1_000)} publishedAt={NOW} now={NOW} />);
    expect(screen.queryByText('Allow once')).toBeNull();
    expect(screen.getByText('the deadline passed: the agent decided alone')).toBeTruthy();
  });

  it('a refused press keeps the buttons and names the refusal', async () => {
    (mockMnemo.cockpit.cardAction as unknown) = vi.fn().mockResolvedValue({ success: false, error: 'NOT_PENDING' });
    render(<CockpitCardView card={card(60_000)} publishedAt={NOW} now={NOW} />);
    await act(async () => { fireEvent.click(screen.getByText('Deny')); });
    expect(screen.getByText('NOT_PENDING')).toBeTruthy();
    expect(screen.getByText('Allow once')).toBeTruthy();
  });

  it('a card without a deadline offers its buttons with no countdown', () => {
    render(<CockpitCardView card={card(null)} publishedAt={NOW} now={NOW} />);
    expect(screen.getByText('Allow once')).toBeTruthy();
    expect(screen.queryByText(/decides alone/)).toBeNull();
  });
});
