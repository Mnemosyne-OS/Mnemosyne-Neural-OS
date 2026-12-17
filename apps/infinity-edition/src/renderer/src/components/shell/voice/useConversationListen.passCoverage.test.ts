// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Verification probes for doc 31 §12.14 (pass 2026-10-27).
 *
 * Two cases the suite never feeds the hook:
 *  1. the pass whose answer carries the coverage is a STALE one (the person
 *     spoke again, a newer pass is still running at the end): the gate must
 *     read the stale pass's `coveredTo` and end the turn at the budget, not
 *     wait for the grace;
 *  2. a pass's answer lands AFTER a partial that read further (the invoke
 *     reply and the partial event travel on two channels): the gate must not
 *     move back.
 * Same harness as useConversationListen.test.ts (streaming path, GPU model).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConversationListen } from './useConversationListen';
import * as pcmCaptureModule from '../../widgets/chat/pcmCapture';

vi.mock('../../widgets/chat/pcmCapture', () => ({ startPcmCapture: vi.fn() }));

describe('[verif §12.14] the coverage a pass brings', () => {
  const GPU_MODEL = 'faster-whisper-medium';
  const FRAME_MS = 256;
  const ended = vi.fn();
  const stopped = () => ended.mock.calls.length > 0;
  type PeekReply = Awaited<ReturnType<typeof window.mnemo.stt.streamPeek>>;
  let peeks: Array<{ id: string; answer: (r: PeekReply) => void }> = [];

  beforeEach(() => {
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    peeks = [];
    vi.mocked(window.mnemo.stt.streamPeek).mockReset();
    vi.mocked(window.mnemo.stt.streamPeek).mockImplementation((id: string) => new Promise<PeekReply>((answer) => { peeks.push({ id, answer }); }));
    vi.mocked(window.mnemo.stt.streamChunk).mockClear();
    vi.mocked(window.mnemo.stt.streamStop).mockReset();
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'je me demandais', final: 'peek', ms: 3 });
    vi.mocked(window.mnemo.logs.note).mockClear();
    ended.mockClear();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('mnemo:stt_model');
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReset();
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReturnValue(() => {});
    vi.mocked(window.mnemo.stt.streamPeek).mockReset();
    vi.mocked(window.mnemo.stt.streamPeek).mockResolvedValue({ success: true, held: false, skipped: 'cpu' });
    vi.mocked(window.mnemo.stt.streamStop).mockReset();
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: '' });
  });

  async function session() {
    let onRms!: (rms: number) => void;
    let onChunk!: (pcm: Float32Array) => void;
    let partial: ((p: { committed: string; partial: string; coveredTo?: number }) => void) | null = null;
    const flush = vi.fn(() => onChunk(new Float32Array(4096)));
    vi.mocked(window.mnemo.stt.onStreamPartial).mockImplementation((cb) => { partial = cb as typeof partial; return () => {}; });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (chunk, _ms, rms) => {
      onRms = rms as (r: number) => void;
      onChunk = chunk;
      return { stop: vi.fn().mockResolvedValue(undefined), flush } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const { result } = renderHook(() => useConversationListen());
    await act(async () => { await result.current.start('fr', vi.fn(), vi.fn(), ended, vi.fn(), false, vi.fn()); });
    const settle = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };
    return {
      words: (text: string, read: { coveredTo?: number } = {}) => partial!({ committed: '', partial: text, ...read }),
      frames: (rms: number, n: number) => { for (let i = 0; i < n && !stopped(); i++) { vi.advanceTimersByTime(FRAME_MS); onRms(rms); } },
      settle,
      answer: async (k: number, r: PeekReply) => { peeks[k]!.answer(r); await settle(); },
    };
  }

  it('M01: the stale pass answered, the newer one still running at the end: its coverage ends the turn at the budget, and the stop asks for the newer one', async () => {
    const s = await session();
    s.words('je me demandais', { coveredTo: 0.256 }); // the last partial read only the start
    s.frames(0.5, 3);            // voice: 3 × 4096 samples
    s.frames(0, 2);              // the pause: pass 1 asked
    s.frames(0.5, 2);            // the person speaks again: pass 1 is stale; last loud frame at 7 × 4096 = 28 672 samples
    s.frames(0, 2);              // a new pause: pass 2 asked at once
    expect(peeks).toHaveLength(2);
    // Pass 1 had started before pass 2 arrived: it ran, and read 2.0 s (≥ 28 672 samples).
    await s.answer(0, { success: true, held: true, text: 'Je me demandais', ms: 600, queuedMs: 0, coveredTo: 2.0 });
    // Pass 2 is still running. An open sentence waits 2 000 ms: 2 + 7 frames = 2 304 ms of silence.
    s.frames(0, 7);
    expect(stopped(), 'the gate had the stale pass\'s coverage: the turn ends at the budget, not at the grace').toBe(true);
    await s.settle();
    expect(window.mnemo.stt.streamStop).toHaveBeenCalledWith({ reuse: peeks[1]!.id });
  });

  it('M01 control: without any coverage, the same turn waits for the grace', async () => {
    const s = await session();
    s.words('je me demandais', { coveredTo: 0.256 });
    s.frames(0.5, 3);
    s.frames(0, 2);
    s.frames(0.5, 2);
    s.frames(0, 2);
    await s.answer(0, { success: true, held: true, text: 'Je me demandais', ms: 600, queuedMs: 0 }); // says nothing of what it read
    s.frames(0, 7);
    expect(stopped()).toBe(false);
  });

  it('M02: a pass answer landing after a partial that read further does not move the gate back', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 5);            // last loud frame at 5 × 4096 = 20 480 samples (1.28 s)
    s.frames(0, 2);              // the pause: the pass is asked
    s.words('je me demandais si', { coveredTo: 2.0 }); // a partial after it, read up to 2.0 s
    await s.answer(0, { success: true, held: true, text: 'Je me demandais si', ms: 600, queuedMs: 900, coveredTo: 1.0 }); // the pass's answer, late, read less
    s.frames(0, 9);              // 2 304 ms after the late partial moved the silence clock
    expect(stopped(), 'coverage 2.0 s from the partial stands; the pass\'s 1.0 s must not replace it').toBe(true);
  });
});
