// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Verification sondes (pass of 2026-10-15 on doc 31 §12.9 / §12.10, session
 * 95d5b0ec). Two rules the doc states that no test in the suite held: the
 * mutants P01 and P14 of docs/verifications/31_silence-pass-and-dated-words
 * survived the suite. Each sonde fails on its mutant and passes on HEAD.
 * Same harness as useConversationListen.test.ts (§12.9 / §12.10 describes).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConversationListen } from './useConversationListen';
import * as pcmCaptureModule from '../../widgets/chat/pcmCapture';

vi.mock('../../widgets/chat/pcmCapture', () => ({ startPcmCapture: vi.fn() }));

const GPU_MODEL = 'faster-whisper-medium';
const FRAME_MS = 256;
type Partial = { committed: string; partial: string; heardTo?: number; coveredTo?: number; stepMs?: number };
type PeekReply = Awaited<ReturnType<typeof window.mnemo.stt.streamPeek>>;

describe('sondes — rules of doc 31 §12.9 / §12.10 no suite test held', () => {
  const ended = vi.fn();
  const stopped = () => ended.mock.calls.length > 0;
  // The turn's journal: the end-of-speech note and the block notes after it, joined.
  const listenLine = () => {
    const notes = vi.mocked(window.mnemo.logs.note).mock.calls.map(c => String(c[0]))
      .filter(l => l.startsWith('[listen] ') && !l.startsWith('[listen] engine='));
    return notes.some(l => l.startsWith('[listen] end of speech')) ? notes.join(' · ') : undefined;
  };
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
    vi.mocked(window.mnemo.stt.streamStop).mockReset();
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'ok' });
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
    let onRms!: (rms: number, samples?: number) => void;
    let onChunk!: (pcm: Float32Array) => void;
    let partial: ((p: Partial) => void) | null = null;
    const flush = vi.fn(() => onChunk(new Float32Array(4096)));
    vi.mocked(window.mnemo.stt.onStreamPartial).mockImplementation((cb) => { partial = cb as typeof partial; return () => {}; });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (chunk, _ms, rms) => {
      onRms = rms as typeof onRms;
      onChunk = chunk;
      return { stop: vi.fn().mockResolvedValue(undefined), flush } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const { result } = renderHook(() => useConversationListen());
    await act(async () => { await result.current.start('fr', vi.fn(), vi.fn(), ended, vi.fn(), false, vi.fn()); });
    const settle = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };
    let frame = 0;
    return {
      frames: (rms: number, n: number) => { for (let i = 0; i < n && !stopped(); i++) { vi.advanceTimersByTime(FRAME_MS); frame += 1; onRms(rms, 4096); } },
      at: () => frame,
      words: (text: string, dated: Omit<Partial, 'committed' | 'partial'> = {}) => partial!({ committed: '', partial: text, ...dated }),
      settle,
      answer: async (k: number, r: PeekReply) => { peeks[k]!.answer(r); await settle(); },
    };
  }

  it('P01 [§12.9] a partial that REVISES earlier words, dated before the last loud frame, never moves the counted silence backwards', async () => {
    const s = await session();
    s.words('je me demandais si tu');
    s.frames(0.5, 3);            // loud until 768 ms
    s.frames(0, 3);              // 1 536 ms
    s.words('je me demandais si tu aimes', { heardTo: 1.4, coveredTo: 1.536 });
    s.frames(0.5, 2);            // the person speaks again: loud until 2 048 ms
    s.frames(0, 1);              // 2 304 ms, read by the sidecar
    // Whisper settles an earlier word (« demandais » → « demandait »); its last word is
    // still the one said at 1.4 s. The voice at 2 048 ms is what the wait must count from.
    s.words('je me demandait si tu aimes', { heardTo: 1.4, coveredTo: 2.304 });
    s.frames(0, 5);              // 3 584 ms: 1 536 ms after the last loud frame (open sentence waits 2 000)
    expect(stopped()).toBe(false); // the mutant (lastVoice = saidAt) ends here, 2 184 ms after the 1.4 s word
    s.frames(0, 2);              // 4 096 ms: 2 048 ms after the last loud frame
    expect(stopped()).toBe(true);
    expect(s.at()).toBe(16);
  });

  it('P14 [§12.10] a pass skipped as too short does not switch the pass off: the next pause asks again', async () => {
    const s = await session();
    s.words('oui');
    s.frames(0.5, 2);            // loud until 512 ms
    s.frames(0, 3);              // 1 280 ms: the pause at 1 024 asked pass 1
    expect(peeks).toHaveLength(1);
    await s.answer(0, { success: true, held: false, skipped: 'too short' });
    s.frames(0.5, 2);            // the person goes on: loud until 1 792 ms
    s.words('oui alors je voulais te demander');
    s.frames(0, 3);              // 2 560 ms: a new pause
    expect(peeks).toHaveLength(2); // the mutant (drop on any skip) never asks again
    await s.answer(1, { success: true, held: true, text: 'Oui alors je voulais te demander', ms: 700 });
    s.frames(0, 7);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).not.toContain('silence pass: off');
  });
});
