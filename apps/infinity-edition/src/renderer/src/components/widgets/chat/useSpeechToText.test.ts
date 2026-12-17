// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSpeechToText — had zero coverage despite orchestrating the exact
 * race-condition risk useMicRecorder.test.ts covers on its own hook: a second
 * toggle() firing while the first is still opening the LIVE streaming path
 * (sidecar + mic capture), and a ceiling timeout leaving a late-arriving mic
 * capture with no reference anywhere to stop it.
 *
 * Drives only the streaming (GPU sidecar) path, forced via localStorage +
 * window.mnemo.stt.status — the batch path delegates to useMicRecorder, which
 * has its own dedicated test file.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSpeechToText } from './useSpeechToText';
import * as pcmCaptureModule from './pcmCapture';

vi.mock('./pcmCapture', () => ({ startPcmCapture: vi.fn() }));

const GPU_MODEL = 'faster-whisper-medium';

function stubGpuReady() {
  vi.mocked(window.mnemo.stt.status).mockResolvedValue({
    success: true,
    data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
  });
}

beforeEach(() => {
  localStorage.setItem('mnemo:stt_model', GPU_MODEL);
  localStorage.setItem('mnemo:chat_stt_engine', 'local');
  vi.mocked(window.mnemo.stt.streamStart).mockClear();
  vi.mocked(window.mnemo.stt.streamStop).mockClear().mockResolvedValue({ success: true, text: '' });
  vi.mocked(window.mnemo.stt.onStreamPartial).mockClear().mockReturnValue(() => {});
});

afterEach(() => {
  localStorage.removeItem('mnemo:stt_model');
  localStorage.removeItem('mnemo:chat_stt_engine');
  vi.mocked(window.mnemo.stt.status).mockReset();
  vi.mocked(window.mnemo.stt.status).mockResolvedValue({
    success: true,
    data: { cloudReady: false, cloudProvider: '', localReady: false, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
  });
});

describe('🚨 a second toggle() firing while streaming is still starting', () => {
  it('does not open a second sidecar session or mic capture', async () => {
    stubGpuReady();
    let resolveStart!: (v: { success: boolean }) => void;
    vi.mocked(window.mnemo.stt.streamStart).mockReturnValue(new Promise((res) => { resolveStart = res; }));
    vi.mocked(pcmCaptureModule.startPcmCapture).mockResolvedValue({ stop: vi.fn().mockResolvedValue(undefined) } as never);

    const { result } = renderHook(() => useSpeechToText());
    // Let the mount-time refreshStatus() effect resolve before driving toggle() —
    // the hook reads `status` from state, which starts as the all-false default.
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const onPartial = vi.fn();

    let firstToggle!: Promise<void>;
    act(() => { firstToggle = result.current.toggle(undefined, vi.fn(), vi.fn(), onPartial); });
    // Second click while streamStart is still pending.
    await act(async () => { await result.current.toggle(undefined, vi.fn(), vi.fn(), onPartial); });

    expect(window.mnemo.stt.streamStart, 'a concurrent toggle() opened a second sidecar session').toHaveBeenCalledTimes(1);

    await act(async () => { resolveStart({ success: true }); await firstToggle; });
    expect(result.current.recording).toBe(true);
  });
});

describe('🚨 an unmount WHILE the streaming start is pending must not leave the mic open', () => {
  it('releases the mic capture and the sidecar session once they arrive', async () => {
    stubGpuReady();
    vi.mocked(window.mnemo.stt.streamStart).mockResolvedValue({ success: true });
    const capStop = vi.fn().mockResolvedValue(undefined);
    let resolveCapture!: (c: { stop: () => Promise<void> }) => void;
    vi.mocked(pcmCaptureModule.startPcmCapture).mockReturnValue(
      new Promise((res) => { resolveCapture = res; }),
    );

    const { result, unmount } = renderHook(() => useSpeechToText());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); }); // let mount-time refreshStatus() land
    let togglePromise!: Promise<void>;
    act(() => { togglePromise = result.current.toggle(undefined, vi.fn(), vi.fn(), vi.fn()); });

    // Let streamStart (already resolved) settle before unmounting mid capture-open.
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    unmount();
    await act(async () => { resolveCapture({ stop: capStop }); await togglePromise; });

    expect(capStop, 'the mic capture granted after unmount was never released').toHaveBeenCalled();
    expect(window.mnemo.stt.streamStop, 'the sidecar session outlived the component').toHaveBeenCalled();
  });
});

describe('🚨 the mic-open ceiling wins the race, then startPcmCapture resolves anyway', () => {
  it('stops the orphaned capture instead of leaving it live with no reference', async () => {
    stubGpuReady();
    vi.mocked(window.mnemo.stt.streamStart).mockResolvedValue({ success: true });
    const capStop = vi.fn().mockResolvedValue(undefined);
    let resolveCapture!: (c: { stop: () => Promise<void> }) => void;
    vi.mocked(pcmCaptureModule.startPcmCapture).mockReturnValue(
      new Promise((res) => { resolveCapture = res; }),
    );

    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useSpeechToText());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); }); // let mount-time refreshStatus() land
      let togglePromise!: Promise<void>;
      act(() => { togglePromise = result.current.toggle(undefined, vi.fn(), vi.fn(), vi.fn()); });

      // Let streamStart settle, then blow through the 15s MIC_CEILING_MS with the
      // capture (the real getUserMedia-backed piece) still pending.
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); await togglePromise; });

      expect(capStop, 'the ceiling fired but nothing later disposed of the capture').not.toHaveBeenCalled();
      // NOW the capture arrives, well after the ceiling already gave up on it.
      await act(async () => { resolveCapture({ stop: capStop }); });
      await vi.waitFor(() => expect(capStop).toHaveBeenCalled());
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the engine chosen in Settings after the chat opened is the one used', () => {
  it('reads the choice at the press, not at the mount', async () => {
    stubGpuReady();
    localStorage.setItem('mnemo:chat_stt_engine', 'cloud');
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: true, cloudProvider: 'gemini', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.mocked(window.mnemo.stt.streamStart).mockResolvedValue({ success: true });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockResolvedValue({ stop: vi.fn().mockResolvedValue(undefined) } as never);

    const { result } = renderHook(() => useSpeechToText());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    // The person switches to local in Settings › Voice while the chat is open.
    localStorage.setItem('mnemo:chat_stt_engine', 'local');
    await act(async () => { await result.current.toggle(undefined, vi.fn(), vi.fn(), vi.fn()); });

    expect(window.mnemo.stt.streamStart, 'the open chat kept the engine it read at mount').toHaveBeenCalledTimes(1);
  });
});

describe('a wait the person can cancel', () => {
  it('cancelling a pending start frees the button at once and closes the late session', async () => {
    stubGpuReady();
    let resolveStart!: (v: { success: boolean }) => void;
    vi.mocked(window.mnemo.stt.streamStart).mockReturnValue(new Promise((res) => { resolveStart = res; }));
    vi.mocked(pcmCaptureModule.startPcmCapture).mockClear();
    const onError = vi.fn();

    const { result } = renderHook(() => useSpeechToText());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.toggle(undefined, vi.fn(), onError, vi.fn()); });
    await act(async () => { await Promise.resolve(); });
    expect(result.current.starting).toBe(true);

    act(() => { result.current.abort(); });
    expect(result.current.starting, 'cancel did not end the wait').toBe(false);

    await act(async () => { resolveStart({ success: true }); await pending; });
    expect(window.mnemo.stt.streamStop, 'the session that arrived after the cancel was left open').toHaveBeenCalled();
    expect(pcmCaptureModule.startPcmCapture, 'a mic opened after the cancel').not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.recording).toBe(false);
  });

  it('cancelling a final transcription drops its late text', async () => {
    stubGpuReady();
    vi.mocked(window.mnemo.stt.streamStart).mockResolvedValue({ success: true });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockResolvedValue({ stop: vi.fn().mockResolvedValue(undefined) } as never);
    let resolveStop!: (v: { success: boolean; text: string }) => void;
    const onPartial = vi.fn();

    const { result } = renderHook(() => useSpeechToText());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { await result.current.toggle(undefined, vi.fn(), vi.fn(), onPartial); });
    expect(result.current.recording).toBe(true);

    vi.mocked(window.mnemo.stt.streamStop).mockReturnValue(new Promise((res) => { resolveStop = res; }));
    let finishing!: Promise<void>;
    act(() => { finishing = result.current.toggle(undefined, vi.fn(), vi.fn(), onPartial); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.transcribing).toBe(true);

    act(() => { result.current.abort(); });
    expect(result.current.transcribing, 'cancel did not end the wait').toBe(false);
    await act(async () => { resolveStop({ success: true, text: 'texte tardif' }); await finishing; });
    expect(onPartial, 'the cancelled transcription still filled the composer').not.toHaveBeenCalled();
  });
});
