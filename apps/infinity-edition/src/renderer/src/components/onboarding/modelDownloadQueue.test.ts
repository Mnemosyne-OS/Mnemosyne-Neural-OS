// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelDownloadQueue.test.ts — the onboarding fetches one model at a time: the
 * intelligence step's model waits behind the embedder still downloading, then
 * starts on its own; a cancel takes a waiting model out of line.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { cancelModel, enqueueModel, resetModelQueue, useModelQueue } from './modelDownloadQueue';

let finish: Array<(v: { success: boolean }) => void> = [];
const download = vi.fn(() => new Promise<{ success: boolean }>(res => { finish.push(res); }));

beforeEach(() => {
  resetModelQueue();
  finish = [];
  download.mockClear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: { download, cancelDownload: vi.fn(), onDownloadProgress: vi.fn(() => () => {}) },
      tts: { localDownload: download, localCancel: vi.fn(), onLocalProgress: vi.fn(() => () => {}) },
      stt: {
        status: vi.fn().mockResolvedValue({ success: true, data: { gpuEngineReady: false } }),
        setupGpu: vi.fn().mockResolvedValue({ success: true }),
        downloadLocal: download,
        onDownloadProgress: vi.fn(() => () => {}),
        onSetupGpuProgress: vi.fn(() => () => {}),
      },
    },
  });
});

const statusOf = (rows: ReturnType<typeof useModelQueue>, id: string) => rows.find(r => r.id === id)?.status;

describe('modelDownloadQueue', () => {
  it('fetches one model at a time, the next waiting its turn', async () => {
    const { result } = renderHook(() => useModelQueue());
    act(() => {
      enqueueModel({ id: 'embedder', label: 'e5', kind: 'embedding' });
      enqueueModel({ id: 'llm', label: 'Qwen', kind: 'llm' });
    });
    expect(download).toHaveBeenCalledTimes(1);
    expect(statusOf(result.current, 'embedder')).toBe('downloading');
    expect(statusOf(result.current, 'llm')).toBe('queued');

    await act(async () => { finish[0]?.({ success: true }); });
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    expect(statusOf(result.current, 'embedder')).toBe('ready');
    expect(statusOf(result.current, 'llm')).toBe('downloading');
  });

  it('asks for a model once, however many times it is put in line', () => {
    act(() => {
      enqueueModel({ id: 'embedder', label: 'e5', kind: 'embedding' });
      enqueueModel({ id: 'embedder', label: 'e5', kind: 'embedding' });
    });
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('takes a waiting model out of line on cancel', () => {
    const { result } = renderHook(() => useModelQueue());
    act(() => {
      enqueueModel({ id: 'embedder', label: 'e5', kind: 'embedding' });
      enqueueModel({ id: 'llm', label: 'Qwen', kind: 'llm' });
      cancelModel('llm');
    });
    expect(result.current.map(r => r.id)).toEqual(['embedder']);
  });

  it('puts a voice in the same line: it waits behind the model being fetched', async () => {
    const { result } = renderHook(() => useModelQueue());
    act(() => {
      enqueueModel({ id: 'embedder', label: 'e5', kind: 'embedding' });
      enqueueModel({ id: 'voice:qwen3', engine: 'qwen3', label: 'Qwen3-TTS', kind: 'voice' });
    });
    expect(statusOf(result.current, 'voice:qwen3')).toBe('queued');
    await act(async () => { finish[0]?.({ success: true }); });
    await waitFor(() => expect(download).toHaveBeenLastCalledWith('qwen3'));
    expect(statusOf(result.current, 'voice:qwen3')).toBe('downloading');
  });

  it('a large listening model installs the GPU engine first, then itself, in the same line', async () => {
    const stt = (window as unknown as { mnemo: { stt: { setupGpu: ReturnType<typeof vi.fn> } } }).mnemo.stt;
    act(() => { enqueueModel({ id: 'stt:faster-whisper-large-v3-turbo', engine: 'faster-whisper-large-v3-turbo', label: 'Whisper Large v3 Turbo', kind: 'stt', gpu: true }); });
    await waitFor(() => expect(download).toHaveBeenCalledWith('faster-whisper-large-v3-turbo', 'Whisper Large v3 Turbo'));
    expect(stt.setupGpu).toHaveBeenCalledTimes(1);
  });
});
