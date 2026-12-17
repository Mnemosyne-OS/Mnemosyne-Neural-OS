// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelDownloadQueue.cancelFrees.test.ts — a cancel frees the line at once (doc 192, cold pass 946308da).
 *
 * A Whisper, reader or Theia download has no stop in main (cancelModel's own
 * comment): the row leaves the line and the download "finishes there". Measured
 * here: what the NEXT model in line does meanwhile. `pump` keeps `running` until
 * the cancelled run resolved, so the drawer said « waiting » with nothing
 * coming down. Fails without the fix.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { cancelModel, enqueueModel, resetModelQueue, useModelQueue } from './modelDownloadQueue';

const never = vi.fn(() => new Promise<{ success: boolean }>(() => { /* a 1.6 GB Whisper on a slow line */ }));
const download = vi.fn().mockResolvedValue({ success: true });

beforeEach(() => {
  resetModelQueue();
  never.mockClear();
  download.mockClear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: { download, cancelDownload: vi.fn(), onDownloadProgress: vi.fn(() => () => {}) },
      stt: {
        status: vi.fn().mockResolvedValue({ success: true, data: { gpuEngineReady: true } }),
        setupGpu: vi.fn(),
        downloadLocal: never,
        onDownloadProgress: vi.fn(() => () => {}),
        onSetupGpuProgress: vi.fn(() => () => {}),
      },
    },
  });
});

describe('a cancel on a download main cannot stop', () => {
  it('frees the line: the model waiting behind it starts', async () => {
    const { result } = renderHook(() => useModelQueue());
    act(() => {
      enqueueModel({ id: 'stt:Xenova/whisper-small', engine: 'Xenova/whisper-small', label: 'Whisper small', kind: 'stt' });
      enqueueModel({ id: 'qwen35-2b-q4', label: 'Qwen3.5 2B', kind: 'llm' });
    });
    await act(async () => { await Promise.resolve(); });
    expect(never).toHaveBeenCalledTimes(1);
    expect(result.current.find(r => r.id === 'qwen35-2b-q4')?.status).toBe('queued');

    act(() => { cancelModel('stt:Xenova/whisper-small'); });
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });

    // The rule: a cancelled row is out of the line, the next one is fetched.
    expect(result.current.map(r => r.id)).toEqual(['qwen35-2b-q4']);
    expect(download).toHaveBeenCalledTimes(1);
    expect(result.current.find(r => r.id === 'qwen35-2b-q4')?.status).not.toBe('queued');
  });
});
