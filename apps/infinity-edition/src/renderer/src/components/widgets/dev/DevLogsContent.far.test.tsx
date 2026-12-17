// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevLogsContent.far.test.tsx — from across the board, the window says how
 * many errors and WHOSE, and its frame only claims what is recent.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';
import DevLogsContent from './DevLogsContent';
import { setLang, translate } from '../../../i18n/useI18n';
import { mockMnemo } from '../../../../../test/setup';
import { forgetClearMark } from '../../../lib/logTower/clearMark';
import {
  REVIEW_DUPLICATE_KEY, EXPLORER_DUPLICATE_KEY, EMBED_GPU_IDLE, VOICE_RENDER_FAILED, VAULT_MOUNT_FAILED,
} from '../../../lib/logTower/logFixtures';

type Level = 'log' | 'warn' | 'error';
type Entry = { ts: number; level: Level; text: string };
const at = (ago: number, level: Level, text: string): Entry => ({ ts: Date.now() - ago, level, text });

describe('DevLogsContent — from afar', () => {
  beforeEach(() => {
    setLang('en');
    mockMnemo.logs.onEntry.mockReturnValue(() => {});
  });
  afterEach(cleanup);

  it('names the apps behind the count, the worst first', async () => {
    mockMnemo.logs.getRecent.mockResolvedValue({
      success: true,
      data: [
        at(900_000, 'error', EXPLORER_DUPLICATE_KEY),
        at(800_000, 'error', REVIEW_DUPLICATE_KEY),
        at(700_000, 'error', REVIEW_DUPLICATE_KEY),
        at(600_000, 'log', EMBED_GPU_IDLE),
      ],
    });
    render(<DevLogsContent far />);
    const row = await screen.findByTestId('logs-far-offenders');
    // The names, with their counts; the engine that only talked is not named.
    expect([...row.children].map(c => c.getAttribute('title'))).toEqual(['Review', 'Explorer']);
    expect(row.textContent).toContain('Review2');
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('puts the frame out when the two minutes end, with no new line to say so', async () => {
    vi.useFakeTimers();
    try {
      const onActivity = vi.fn();
      mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(1_000, 'error', REVIEW_DUPLICATE_KEY)] });
      render(<DevLogsContent far onActivity={onActivity} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(onActivity).toHaveBeenLastCalledWith('error');
      // A silent journal: nothing renders the window again. One error used to
      // leave the frame red until the view was cleared.
      await act(async () => { await vi.advanceTimersByTimeAsync(118_000); });
      expect(onActivity).toHaveBeenLastCalledWith('error');
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(onActivity).toHaveBeenLastCalledWith('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws the map in a window large enough, and only then asks what is running', async () => {
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(600_000, 'log', EMBED_GPU_IDLE)] });
    mockMnemo.runtime.list.mockResolvedValue({
      success: true,
      data: { runtimes: [{ id: 'llm', kind: 'llm', detail: null, busy: false, approxBytes: null, device: null }], cloudCalls: [] },
    });
    const sized = (w: number, h: number) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(h);
    };
    try {
      // Too small for the map: the words alone, and the machine is asked nothing.
      sized(420, 400);
      mockMnemo.runtime.list.mockClear();
      const small = render(<DevLogsContent far />);
      await screen.findByText(translate('devLogs.far.noError'));
      expect(document.querySelector('.lt-map')).toBeNull();
      expect(mockMnemo.runtime.list).not.toHaveBeenCalled();
      small.unmount();

      sized(1100, 760);
      render(<DevLogsContent far />);
      // The map itself, enlarged, with the engine the sampler read.
      await waitFor(() => expect(document.querySelector('.lt-model')?.textContent).toBe('LLM'));
      expect(screen.getByTestId('logs-far').getAttribute('data-map')).toBe('side');
      expect(document.querySelector('.lt-panel[data-far] .lt-map')).not.toBeNull();
      expect(document.querySelector('.lt-panel-head')).toBeNull();
    } finally {
      vi.restoreAllMocks();
      mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [], cloudCalls: [] } });
    }
  });

  it('empties the counts from across the board, and they stay empty in a window opened again', async () => {
    mockMnemo.logs.getRecent.mockResolvedValue({
      success: true,
      data: [at(900_000, 'error', EXPLORER_DUPLICATE_KEY), at(800_000, 'error', REVIEW_DUPLICATE_KEY)],
    });
    try {
      const first = render(<DevLogsContent far />);
      fireEvent.click(await screen.findByTestId('logs-far-reset'));
      expect(screen.getByText(translate('devLogs.far.noError'))).toBeTruthy();
      expect(screen.queryByTestId('logs-far-offenders')).toBeNull();
      // Nothing left to empty: the control goes with the count.
      expect(screen.queryByTestId('logs-far-reset')).toBeNull();
      first.unmount();

      // Main's ring still holds the two errors.
      render(<DevLogsContent far />);
      await screen.findByText(translate('devLogs.far.noError'));
      expect(screen.queryByTestId('logs-far-offenders')).toBeNull();
    } finally {
      forgetClearMark();
    }
  });

  it('copies the errors alone from across the board, in the journal\'s own format', async () => {
    mockMnemo.logs.getRecent.mockResolvedValue({
      success: true,
      data: [
        at(900_000, 'error', VOICE_RENDER_FAILED),
        at(800_000, 'warn', '[RAG] slow'),
        at(700_000, 'error', VAULT_MOUNT_FAILED),
      ],
    });
    render(<DevLogsContent far />);
    mockMnemo.dialog.copyText.mockClear();
    fireEvent.click(await screen.findByTestId('logs-far-copy-error'));
    const copied = mockMnemo.dialog.copyText.mock.calls[0]?.[0] as string;
    // Two errors, the latest first, and the warning between them left out.
    expect(copied.split('\n\n')).toHaveLength(2);
    expect(copied).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z \[ERROR\] /);
    expect(copied).not.toContain('[RAG] slow');
    fireEvent.click(screen.getByTestId('logs-far-copy-warn'));
    expect(mockMnemo.dialog.copyText.mock.calls[1]?.[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z \[WARN\] \[RAG\] slow$/);
  });

  it('says « copied » on the distant button once the text is in the clipboard', async () => {
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(900_000, 'error', VOICE_RENDER_FAILED)] });
    // The host's answer, said here: the mark depends on it (setup's default too).
    mockMnemo.dialog.copyText.mockResolvedValue({ success: true });
    render(<DevLogsContent far />);
    const button = await screen.findByTestId('logs-far-copy-error');
    expect(button.getAttribute('aria-label')).toBe(translate('devLogs.copyErrorsTitle'));
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId('logs-far-copy-error').getAttribute('aria-label')).toBe(translate('devLogs.copied')));
  });

  it('claims no count while the journal has not answered', () => {
    mockMnemo.logs.getRecent.mockReturnValue(new Promise(() => {}));
    render(<DevLogsContent far />);
    // BOTH counters are a dash: an unanswered read knows nothing about either.
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByTestId('logs-far-offenders')).toBeNull();
  });

  it('colours the frame for a recent error only', async () => {
    const onActivity = vi.fn();
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(900_000, 'error', REVIEW_DUPLICATE_KEY)] });
    const { unmount } = render(<DevLogsContent far onActivity={onActivity} />);
    await screen.findByTestId('logs-far-offenders');
    expect(onActivity).not.toHaveBeenCalledWith('error');
    unmount();

    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(2_000, 'error', REVIEW_DUPLICATE_KEY)] });
    render(<DevLogsContent far onActivity={onActivity} />);
    await waitFor(() => expect(onActivity).toHaveBeenCalledWith('error'));
  });

  it('names three apps at most, however many are failing', async () => {
    mockMnemo.logs.getRecent.mockResolvedValue({
      success: true,
      data: [
        at(900_000, 'error', EXPLORER_DUPLICATE_KEY),
        at(800_000, 'error', REVIEW_DUPLICATE_KEY),
        at(700_000, 'error', VOICE_RENDER_FAILED),
        at(600_000, 'error', VAULT_MOUNT_FAILED),
      ],
    });
    render(<DevLogsContent far />);
    const row = await screen.findByTestId('logs-far-offenders');
    // Four apps have errors; past three it is a list again, and this is the far view.
    expect(row.children).toHaveLength(3);
    expect(screen.getByText('4')).toBeTruthy();
  });

  it('keeps the frame on until two minutes after the LAST error, not the first', async () => {
    vi.useFakeTimers();
    try {
      let push: (e: Entry) => void = () => {};
      const onActivity = vi.fn();
      mockMnemo.logs.onEntry.mockImplementation((cb: (e: Entry) => void) => { push = cb; return () => {}; });
      mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(1_000, 'error', '[voice] sidecar died')] });
      render(<DevLogsContent far onActivity={onActivity} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(onActivity).toHaveBeenLastCalledWith('error');
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      act(() => { push(at(0, 'error', '[voice] sidecar died again')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      // 119.7 s after the first error, 59.7 s after the second: still an error.
      // The timer of the first one, left armed, put the frame out here.
      await act(async () => { await vi.advanceTimersByTimeAsync(59_500); });
      expect(onActivity).toHaveBeenLastCalledWith('error');
      await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
      expect(onActivity).toHaveBeenLastCalledWith('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why the journal could not be read, instead of « waiting for output »', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockMnemo.logs.getRecent.mockRejectedValue(new Error('main is frozen'));
    render(<DevLogsContent far />);
    expect((await screen.findByRole('alert')).textContent).toContain('main is frozen');
    expect(screen.queryByText(translate('devLogs.far.waiting'))).toBeNull();
    // Still no count: a failed read measured nothing.
    expect(screen.getAllByText('—')).toHaveLength(2);
    vi.restoreAllMocks();
  });
});

describe('DevLogsContent — what it holds for the screen it swaps in and out', () => {
  beforeEach(() => { localStorage.clear(); setLang('en'); });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it('keeps what was typed in the filter across the board zooming out and back in', async () => {
    mockMnemo.logs.onEntry.mockReturnValue(() => {});
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(3_600_000, 'log', '[RAG] 12 chunks')] });
    const filterBox = () => screen.getByPlaceholderText(translate('devLogs.filterPlaceholder')) as HTMLInputElement;
    const { rerender } = render(<DevLogsContent far={false} />);
    await waitFor(() => expect(document.querySelector('.lt-row')).toBeTruthy());
    fireEvent.change(filterBox(), { target: { value: 'RAG' } });
    // From afar the tower is unmounted; the viewer before this one kept the filter.
    rerender(<DevLogsContent far />);
    expect(screen.queryByPlaceholderText(translate('devLogs.filterPlaceholder'))).toBeNull();
    rerender(<DevLogsContent far={false} />);
    expect(filterBox().value).toBe('RAG');
  });

  describe('a line is given to its cartridge whenever the installed list lands', () => {
    // Outside the two house scopes: only the installed list says it is a cartridge.
    const EXITED = '[PLUGIN-MANAGER] Dev server for @tony/release-tracker exited with code 1';
    const installed = { success: true, plugins: [{ id: '@tony/release-tracker', manifest: { displayName: 'Release Tracker' } }] };
    let push: (e: Entry) => void = () => {};
    const tile = (name: string) => [...document.querySelectorAll('.lt-tile')].find(b => b.querySelector('.lt-tile-name')?.textContent === name);
    const errorsOn = (name: string) => tile(name)?.querySelector('.lt-badge[data-level="error"]')?.textContent;

    beforeEach(() => {
      vi.useFakeTimers();
      mockMnemo.logs.onEntry.mockImplementation((cb: (e: Entry) => void) => { push = cb; return () => {}; });
      mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [at(3_600_000, 'error', EXITED)] });
    });

    it('the list lands BEFORE the ring buffer: one tile holds both failures', async () => {
      let giveRing: (v: unknown) => void = () => {};
      mockMnemo.plugins.getInstalled.mockResolvedValue(installed);
      mockMnemo.logs.getRecent.mockReturnValue(new Promise(resolve => { giveRing = resolve; }));
      render(<DevLogsContent far={false} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { giveRing({ success: true, data: [at(3_600_000, 'error', EXITED)] }); await vi.advanceTimersByTimeAsync(0); });
      act(() => { push(at(1_000, 'error', EXITED)); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(errorsOn('Release Tracker')).toBe('2');
      expect(tile('Cartridges')).toBeUndefined();
    });

    it('the list lands AFTER the ring buffer: still one tile for that cartridge', async () => {
      let giveList: (v: unknown) => void = () => {};
      mockMnemo.plugins.getInstalled.mockReturnValue(new Promise(resolve => { giveList = resolve; }));
      render(<DevLogsContent far={false} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      // Read without the list: the line could only be the host's.
      expect(errorsOn('Cartridges')).toBe('1');
      await act(async () => { giveList(installed); await vi.advanceTimersByTimeAsync(0); });
      act(() => { push(at(1_000, 'error', EXITED)); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(errorsOn('Release Tracker')).toBe('2');
      expect(tile('Cartridges')).toBeUndefined();
    });
  });
});
