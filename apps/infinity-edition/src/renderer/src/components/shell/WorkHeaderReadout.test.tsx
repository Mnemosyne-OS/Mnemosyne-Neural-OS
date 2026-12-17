// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WorkHeaderReadout — the readout once the human docked it in the chrome.
 *
 * Two things are worth a test rather than a reviewer's memory, and both are
 * about what the readout REFUSES to do: it must not draw a bar over a set of
 * jobs it only half measured, and it must not become a one-way door.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

vi.mock('../widgets/todo/todoChime', () => ({ playCheerChime: vi.fn(() => true) }));
vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

import WorkHeaderReadout from './WorkHeaderReadout';
import { WORK_PREFS_KEY } from './workCardModel';
import { reloadWorkPrefs, getWorkPrefs } from './workCardPrefsStore';

type Cb = (e: Record<string, unknown>) => void;
let wave: Cb;
let index: Cb;
/** How many channels this render actually subscribed to. */
let subscriptions = 0;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  reloadWorkPrefs();
  subscriptions = 0;
  const track = <T,>(v: T): T => { subscriptions++; return v; };
  (window as unknown as { mnemo: unknown }).mnemo = {
    docwatch: { onWave: (cb: Cb) => track(((wave = cb), vi.fn())) },
    theia: { onIndexProgress: (cb: Cb) => track(((index = cb), vi.fn())) },
    ocr: { onProgress: () => track(vi.fn()) },
    activity: { on: () => track(vi.fn()) },
  };
});
afterEach(() => { vi.useRealTimers(); });

const anchored = () => {
  localStorage.setItem(WORK_PREFS_KEY, JSON.stringify({ anchored: true }));
  reloadWorkPrefs();
};

const runningWave = (over: Record<string, unknown> = {}) => ({
  kind: 'progress', vaultId: 'v1', vaultName: 'Cours', status: 'running',
  fileCount: 100, processed: 40, errors: 0, etaSeconds: 600, ...over,
});

describe('WorkHeaderReadout — while the orb is in a conversation (Tony, 2026-11-24)', () => {
  it('docked, it says the work waits for the end of the conversation', () => {
    let push: (s: { holders?: string[] }) => void = () => {};
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.model = {
      onEmbedState: (cb: (s: { holders?: string[] }) => void) => { push = cb; return vi.fn(); },
      embedState: async () => ({ success: true, data: { holders: [] } }),
    };
    anchored();
    render(<WorkHeaderReadout />);
    act(() => { wave(runningWave()); });
    act(() => { push({ holders: ['voice'] }); });
    expect(screen.getByTestId('work-voice-wait')).toBeTruthy();
    expect(screen.getByTestId('work-header-readout').getAttribute('title')).toBe('work.voiceWaitTitle');
  });

  it('floating, it does not even listen for the conversation', () => {
    const onEmbedState = vi.fn(() => vi.fn());
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.model = { onEmbedState, embedState: async () => ({ success: false }) };
    render(<WorkHeaderReadout />);
    expect(onEmbedState).not.toHaveBeenCalled();
  });
});

describe('WorkHeaderReadout', () => {
  it('renders nothing, and subscribes to nothing, while the card is floating', () => {
    render(<WorkHeaderReadout />);

    expect(screen.queryByTestId('work-header-readout')).toBeNull();
    expect(screen.queryByTestId('work-header-idle')).toBeNull();
    // 🚨 The half that a `return null` alone would not have given: hooks run
    // before a component may decide to render nothing, so an unguarded
    // subscription here would do the whole wave's work twice.
    expect(subscriptions).toBe(0);
  });

  it('shows the count and the measured remaining time once docked', () => {
    anchored();
    render(<WorkHeaderReadout />);
    act(() => { wave(runningWave()); });

    const readout = screen.getByTestId('work-header-readout');
    expect(readout.textContent).toContain('work.tasks');
    // Measured, so a tilde and a duration — never "estimating".
    expect(readout.textContent).toContain('~');
  });

  it('draws the measured bar when every job has a census', () => {
    anchored();
    render(<WorkHeaderReadout />);
    act(() => { wave(runningWave()); });

    expect(screen.getByTestId('bar')).toBeTruthy();
    expect(screen.queryByTestId('sweep')).toBeNull();
  });

  /**
   * 🚨 The refusal this readout exists to keep. One unmeasured job among the
   * running ones and the aggregate stops being a statement about "3 tâches" —
   * so it goes back to the sweep rather than drawing a bar that is right about
   * a subset it does not name.
   */
  it('falls back to the sweep as soon as one job has no census', () => {
    anchored();
    render(<WorkHeaderReadout />);
    act(() => { wave(runningWave()); });
    // The Theia pass drains until dry: `total: 0` means "not measured".
    act(() => { index({ vaultName: 'CERAMIK', derived: 1, failed: 0, done: 3, total: 0 }); });

    expect(screen.getByTestId('sweep')).toBeTruthy();
    expect(screen.queryByTestId('bar')).toBeNull();
  });

  /**
   * The un-anchor control lives ON the readout, so a readout that disappeared
   * whenever the machine is idle would make anchoring a door only a wave could
   * reopen. The idle glyph says where the readout went — and says nothing at
   * all about work.
   */
  it('leaves a way back when nothing is running', () => {
    anchored();
    render(<WorkHeaderReadout />);

    const glyph = screen.getByTestId('work-header-idle');
    expect(screen.queryByTestId('work-header-readout')).toBeNull();

    fireEvent.click(glyph);
    expect(getWorkPrefs().anchored).toBe(false);
  });

  it('un-anchors from the readout itself', () => {
    anchored();
    render(<WorkHeaderReadout />);
    act(() => { wave(runningWave()); });

    fireEvent.click(screen.getByTestId('work-unanchor'));

    expect(getWorkPrefs().anchored).toBe(false);
    expect(JSON.parse(localStorage.getItem(WORK_PREFS_KEY) as string).anchored).toBe(false);
  });
});
