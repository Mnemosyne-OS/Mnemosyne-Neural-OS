// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The two hooks of the diagnostic port's screen (doc 284 §11.2, §12.4): the
 * journal is read again only while someone looks, a failed re-read keeps what
 * was read, and an unread switch is read again by itself.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useEgressJournal, EGRESS_REFRESH_MS } from './useEgressJournal';
import { useEgressPort, EGRESS_PORT_RETRY_MS } from './useEgressPort';
import { egressLine, egressScreen } from '../lib/egressFixtures';
import { mockMnemo } from '../../../test/setup';

const flush = async (): Promise<void> => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
}

beforeEach(() => { vi.useFakeTimers(); setVisibility('visible'); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); setVisibility('visible'); });

describe('useEgressJournal', () => {
  it('reads nothing while it is not enabled', async () => {
    renderHook(() => useEgressJournal(false));
    await flush();
    await act(async () => { vi.advanceTimersByTime(EGRESS_REFRESH_MS * 3); });
    expect(mockMnemo.egress.read).not.toHaveBeenCalled();
  });

  it('reads again while the document is visible, never while it is hidden', async () => {
    renderHook(() => useEgressJournal(true));
    await flush();
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(EGRESS_REFRESH_MS); });
    await flush();
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(2);

    setVisibility('hidden');
    await act(async () => { vi.advanceTimersByTime(EGRESS_REFRESH_MS * 4); });
    await flush();
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(2);
  });

  it('keeps what was read when the next read fails, with the error beside it', async () => {
    mockMnemo.egress.read
      .mockResolvedValueOnce({ success: true, data: egressScreen({ entries: [egressLine()] }) })
      .mockResolvedValueOnce({ success: false, error: 'EBUSY' });
    const { result } = renderHook(() => useEgressJournal(true));
    await flush();
    expect(result.current.state.kind).toBe('ready');

    act(() => { result.current.refresh(); });
    await flush();
    const state = result.current.state;
    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.staleError).toBe('EBUSY');
    expect(state.data.overview.entries).toHaveLength(1);
  });

  it('says an error when the first read fails: nothing was read, so nothing is shown as empty', async () => {
    mockMnemo.egress.read.mockRejectedValueOnce(new Error('bridge gone'));
    const { result } = renderHook(() => useEgressJournal(true));
    await flush();
    expect(result.current.state).toEqual({ kind: 'error', error: 'bridge gone' });
  });

  it('reads the new window, and shows no line of the old one under the new label', async () => {
    mockMnemo.egress.read.mockResolvedValueOnce({ success: true, data: egressScreen({ entries: [egressLine()] }) });
    const { result } = renderHook(() => useEgressJournal(true));
    await flush();
    expect(result.current.state.kind).toBe('ready');

    let release: (v: unknown) => void = () => {};
    mockMnemo.egress.read.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    act(() => { result.current.setMinutes(1440); });
    expect(result.current.state.kind).toBe('loading');
    expect(mockMnemo.egress.read).toHaveBeenLastCalledWith({ minutes: 1440 });
    release({ success: true, data: egressScreen() });
    await flush();
    expect(result.current.state.kind).toBe('ready');
  });
});

describe('useEgressJournal, the live pace', () => {
  it('reads again at the pace it is given, not the 30 s of Settings', async () => {
    renderHook(() => useEgressJournal(true, 3_000));
    await flush();
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(3_000); });
    await flush();
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(2);
  });

  it('waits for a read that is still out instead of cancelling it', async () => {
    let answer: ((v: unknown) => void) | null = null;
    mockMnemo.egress.read.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const { result } = renderHook(() => useEgressJournal(true, 3_000));
    await flush();
    await act(async () => { vi.advanceTimersByTime(9_000); });
    await flush();
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(1);
    await act(async () => { answer?.({ success: true, data: egressScreen({ entries: [egressLine()] }) }); });
    await flush();
    expect(result.current.state.kind).toBe('ready');
  });
});

describe('useEgressJournal, the window already chosen', () => {
  it('keeps what is on screen when the chosen window is asked for again', async () => {
    mockMnemo.egress.read.mockResolvedValueOnce({ success: true, data: egressScreen({ entries: [egressLine()] }) });
    const { result } = renderHook(() => useEgressJournal(true));
    await flush();
    expect(result.current.state.kind).toBe('ready');

    // It used to blank the view: the state went to « loading » and no read followed.
    act(() => { result.current.setMinutes(60); });
    await flush();
    expect(result.current.state.kind).toBe('ready');
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(1);

    // Going away and back is two reads, each of its own window.
    act(() => { result.current.setMinutes(1440); });
    await flush();
    act(() => { result.current.setMinutes(60); });
    await flush();
    expect(result.current.state.kind).toBe('ready');
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(3);
    expect(mockMnemo.egress.read).toHaveBeenLastCalledWith({ minutes: 60 });
  });
});

describe('useEgressPort', () => {
  it('reads an unread switch again by itself, and stops once it is read', async () => {
    mockMnemo.egress.portStatus
      .mockResolvedValueOnce({ success: false, error: 'EACCES' })
      .mockResolvedValueOnce({ success: true, data: { enabled: true, changedAt: '2026-12-07T10:00:00.000Z' } });
    const { result } = renderHook(() => useEgressPort());
    await flush();
    expect(result.current.reading).toEqual({ kind: 'error', error: 'EACCES' });

    await act(async () => { vi.advanceTimersByTime(EGRESS_PORT_RETRY_MS); });
    await flush();
    expect(result.current.reading).toEqual({ kind: 'read', state: { enabled: true, changedAt: '2026-12-07T10:00:00.000Z' } });
    expect(mockMnemo.egress.portStatus).toHaveBeenCalledTimes(2);

    await act(async () => { vi.advanceTimersByTime(EGRESS_PORT_RETRY_MS * 4); });
    await flush();
    expect(mockMnemo.egress.portStatus).toHaveBeenCalledTimes(2);
  });
});
