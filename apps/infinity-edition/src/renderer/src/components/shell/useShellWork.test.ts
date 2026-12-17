// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useShellWork — the four channels, and how a row leaves.
 *
 * Driven by calling the captured callbacks directly, which is what the main
 * process does: the point under test is the mapping and the lifecycle, not
 * Electron's delivery.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useShellWork, OCR_IDLE_MS } from './useShellWork';

type WaveCb = (e: Record<string, unknown>) => void;
type IndexCb = (p: Record<string, unknown>) => void;
type OcrCb = (p: Record<string, unknown>) => void;
type ActivityCb = (e: Record<string, unknown>) => void;

let wave: WaveCb;
let index: IndexCb;
let ocr: OcrCb;
let activity: ActivityCb;
const stops = { wave: vi.fn(), index: vi.fn(), ocr: vi.fn(), activity: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  (window as unknown as { mnemo: unknown }).mnemo = {
    docwatch: { onWave: (cb: WaveCb) => { wave = cb; return stops.wave; } },
    theia: { onIndexProgress: (cb: IndexCb) => { index = cb; return stops.index; } },
    ocr: { onProgress: (cb: OcrCb) => { ocr = cb; return stops.ocr; } },
    activity: { on: (cb: ActivityCb) => { activity = cb; return stops.activity; } },
  };
});

afterEach(() => { vi.useRealTimers(); });

const waveEvent = (over: Record<string, unknown> = {}) => ({
  kind: 'progress', vaultId: 'v1', vaultName: 'Cours', status: 'running',
  fileCount: 100, processed: 10, errors: 0, ratePerMin: 12, etaSeconds: 450, ...over,
});

describe('useShellWork — the ingest wave', () => {
  it('carries the census and the measured remaining time', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { wave(waveEvent()); });

    expect(result.current.tasks).toHaveLength(1);
    expect(result.current.tasks[0]).toMatchObject({
      id: 'wave:v1', kind: 'ingest', subject: 'Cours', done: 10, total: 100, etaSeconds: 450,
    });
    expect(result.current.summary.etaSeconds).toBe(450);
  });

  /**
   * A wave awaiting the human's answer is the QUESTION, which IngestWavePrompt
   * owns. A row for it would count work that has not started as running, and
   * would put a remaining time on a decision nobody has taken.
   */
  it('ignores a wave that is still asking', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { wave(waveEvent({ kind: 'pending', status: 'pending' })); });
    act(() => { wave(waveEvent({ kind: 'progress', status: 'census' })); });

    expect(result.current.tasks).toHaveLength(0);
  });

  it('drops the row when the wave completes or is deferred', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { wave(waveEvent()); });
    act(() => { wave(waveEvent({ kind: 'completed', status: 'completed' })); });
    expect(result.current.tasks).toHaveLength(0);

    act(() => { wave(waveEvent()); });
    act(() => { wave(waveEvent({ kind: 'deferred', status: 'deferred' })); });
    expect(result.current.tasks).toHaveLength(0);
  });

  it('marks a wave the human sent to the slow lane', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { wave(waveEvent({ status: 'throttled' })); });

    expect(result.current.tasks[0]!.throttled).toBe(true);
  });

  it('keeps one row per vault however many events arrive', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { wave(waveEvent({ processed: 1 })); });
    act(() => { wave(waveEvent({ processed: 2 })); });
    act(() => { wave(waveEvent({ vaultId: 'v2', vaultName: 'Notes' })); });

    expect(result.current.tasks.map(t => t.id)).toEqual(['wave:v1', 'wave:v2']);
    expect(result.current.tasks[0]!.done).toBe(2);
  });
});

describe('useShellWork — the image index pass', () => {
  it('shows the pass with no remaining time, because it has none', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { index({ vaultName: 'CERAMIK', derived: 4, failed: 0, done: 4, total: 40 }); });

    expect(result.current.tasks[0]).toMatchObject({
      id: 'theia-index', kind: 'imageIndex', done: 4, total: 40, etaSeconds: null,
    });
    // Nothing measured a rate for it, so the summary says nothing rather than 0.
    expect(result.current.summary.etaSeconds).toBeNull();
    expect(result.current.summary.partial).toBe(true);
  });

  it('treats an uncounted debt as no total, never as zero', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { index({ vaultName: 'CERAMIK', derived: 0, failed: 0, done: 0, total: 0 }); });

    // total 0 means "the pass never counted one", and a 0-of-0 bar is a lie.
    expect(result.current.tasks[0]!.total).toBeNull();
  });

  it('drops the row when the pass closes it', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { index({ vaultName: 'CERAMIK', derived: 4, failed: 0, done: 4, total: 40 }); });
    act(() => { index({ vaultName: 'CERAMIK', derived: 4, failed: 0, done: 4, total: 40, finished: true }); });

    expect(result.current.tasks).toHaveLength(0);
  });
});

describe('useShellWork — OCR, the channel that never says it is done', () => {
  it('shows a queued document without inventing a page count', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { ocr({ filePath: 'C:/x/Cours.pdf', phase: 'queued', ahead: 2 }); });

    expect(result.current.tasks[0]).toMatchObject({
      kind: 'ocr', subject: 'Cours.pdf', done: null, total: null, detail: 'queue +2',
    });
  });

  it('follows the pages once it is reading', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { ocr({ filePath: 'C:/x/Cours.pdf', phase: 'reading', page: 3, of: 12 }); });

    expect(result.current.tasks[0]).toMatchObject({ done: 3, total: 12 });
  });

  it('drops the row on the last page', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { ocr({ filePath: 'C:/x/Cours.pdf', phase: 'reading', page: 12, of: 12 }); });

    expect(result.current.tasks).toHaveLength(0);
  });

  /**
   * OCR never reports an end, so silence is all there is. The row leaving is an
   * INFERENCE, which is why the wait is long: dropping it early would tell the
   * human a document finished when it is still being read.
   */
  it('drops a silent row only after a long wait', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { ocr({ filePath: 'C:/x/Cours.pdf', phase: 'reading', page: 3, of: 12 }); });

    act(() => { vi.advanceTimersByTime(OCR_IDLE_MS - 1000); });
    expect(result.current.tasks).toHaveLength(1);

    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.tasks).toHaveLength(0);
  });

  it('a document that keeps reporting never times out', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { ocr({ filePath: 'C:/x/Cours.pdf', phase: 'reading', page: 3, of: 12 }); });
    act(() => { vi.advanceTimersByTime(OCR_IDLE_MS - 1000); });
    act(() => { ocr({ filePath: 'C:/x/Cours.pdf', phase: 'reading', page: 4, of: 12 }); });
    act(() => { vi.advanceTimersByTime(OCR_IDLE_MS - 1000); });

    expect(result.current.tasks).toHaveLength(1);
  });
});

describe('useShellWork — downloads', () => {
  it('shows a download and drops it when it says it is done', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { activity({ type: 'download', label: 'SigLIP 2', progress: 40, speed: '2 MB/s' }); });

    expect(result.current.tasks[0]).toMatchObject({
      kind: 'download', subject: 'SigLIP 2', done: 40, total: 100, detail: '2 MB/s',
    });

    act(() => { activity({ type: 'download', label: 'SigLIP 2', done: true }); });
    expect(result.current.tasks).toHaveLength(0);
  });

  // Field, 2026-10-20: the GPU voice engine install wrote its percentage into
  // the label, and the card showed 134 rows for one install, none ever closed.
  it('one install whose label carries its percentage is ONE row, and its done closes it', () => {
    const { result } = renderHook(() => useShellWork());
    const name = 'Installation du moteur vocal GPU';
    for (const pct of [2, 5, 12, 61, 82]) {
      act(() => { activity({ type: 'download', label: `${name} — ${pct}%`, progress: pct }); });
    }
    expect(result.current.tasks).toHaveLength(1);
    expect(result.current.tasks[0]).toMatchObject({ subject: name, done: 82, total: 100 });

    act(() => { activity({ type: 'download', label: name, done: true }); });
    expect(result.current.tasks).toHaveLength(0);
  });

  // Field, 2026-10-30: a voice install wrote its stage into the label too
  // (« Chatterbox · torch… — 12% »), 13 rows for one install, with raw floats.
  it('one install through its stages is ONE row, the stage as its detail, whole percents', () => {
    const { result } = renderHook(() => useShellWork());
    for (const [pct, stage] of [[8, 'pip'], [12.0033541, 'torch'], [12.56330097, 'torch · 1.2 GB']] as const) {
      act(() => { activity({ type: 'download', label: `Chatterbox — ${Math.round(pct)}%`, progress: pct, stage }); });
    }
    expect(result.current.tasks).toHaveLength(1);
    expect(result.current.tasks[0]).toMatchObject({ subject: 'Chatterbox', done: 13, total: 100, detail: 'torch · 1.2 GB' });
  });

  it('leaves the other activity types to the header glyph', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { activity({ type: 'embed', label: 'Vectorisation' }); });
    act(() => { activity({ type: 'infer', label: 'Thinking' }); });

    expect(result.current.tasks).toHaveLength(0);
  });
});

describe('useShellWork — several at once', () => {
  it('holds concurrent jobs instead of overwriting them', () => {
    const { result } = renderHook(() => useShellWork());
    act(() => { wave(waveEvent({ etaSeconds: 120 })); });
    act(() => { index({ vaultName: 'CERAMIK', derived: 1, failed: 0, done: 1, total: 9 }); });
    act(() => { ocr({ filePath: 'C:/x/a.pdf', phase: 'reading', page: 1, of: 4 }); });
    act(() => { activity({ type: 'download', label: 'Whisper', progress: 10 }); });

    expect(result.current.tasks).toHaveLength(4);
    expect(result.current.summary.count).toBe(4);
    // One has a measured estimate, three do not: the total is a floor.
    expect(result.current.summary.etaSeconds).toBe(120);
    expect(result.current.summary.partial).toBe(true);
  });

  it('unsubscribes everything and clears its timers on unmount', () => {
    const { unmount } = renderHook(() => useShellWork());
    act(() => { ocr({ filePath: 'C:/x/a.pdf', phase: 'reading', page: 1, of: 4 }); });

    unmount();

    expect(stops.wave).toHaveBeenCalled();
    expect(stops.index).toHaveBeenCalled();
    expect(stops.ocr).toHaveBeenCalled();
    expect(stops.activity).toHaveBeenCalled();
    // Rule 10: a timer that outlives the component would setState on a dead one.
    expect(vi.getTimerCount()).toBe(0);
  });
});

// [INGEST-HOLD] The person's pause reaches the card: the wave row says paused
// and loses its remaining time, and lifting the pause gives both back.
describe('useShellWork — the pause', () => {
  it('a pause pushed by main marks the wave paused, and lifting it restores the ETA', async () => {
    let push: ((s: Record<string, unknown>) => void) | null = null;
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.model = {
      embedState: vi.fn(async () => ({ success: true, data: { busy: false, paused: false, hold: null } })),
      onEmbedState: (cb: (s: Record<string, unknown>) => void) => { push = cb; return () => {}; },
    };
    const { result } = renderHook(() => useShellWork());
    await act(async () => { wave(waveEvent()); });
    expect(result.current.tasks[0]!.paused).toBeUndefined();

    act(() => { push?.({ busy: false, paused: true, hold: { kind: 'restart' } }); });
    expect(result.current.tasks[0]).toMatchObject({ paused: true, etaSeconds: null });
    expect(result.current.summary.paused).toBe(true);

    act(() => { push?.({ busy: false, paused: false, hold: null }); });
    expect(result.current.tasks[0]).toMatchObject({ etaSeconds: 450 });
    expect(result.current.tasks[0]!.paused).toBeUndefined();
  });
});
