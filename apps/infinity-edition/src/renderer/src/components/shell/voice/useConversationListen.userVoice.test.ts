// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConversationListen.userVoice.test.ts — the orb's listening tells the face
 * that the person is speaking (lib/userVoice, 2026-10-28): a loud frame of the
 * microphone marks a voice, a quiet one does not. The face reads it to listen
 * instead of yawning (faceHearing.test.ts). Same harness as
 * useConversationListen.verif.test.ts (the live path, through the PCM capture).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConversationListen } from './useConversationListen';
import * as pcmCaptureModule from '../../widgets/chat/pcmCapture';
import { isUserSpeaking, ROOM_LISTENER, userAddressing, __resetUserVoiceForTests } from '../../../lib/userVoice';

vi.mock('../../widgets/chat/pcmCapture', () => ({ startPcmCapture: vi.fn() }));

const GPU_MODEL = 'faster-whisper-medium';
const FRAME_MS = 256;

describe('the listening marks the person’s voice for the face', () => {
  beforeEach(() => {
    __resetUserVoiceForTests();
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('mnemo:stt_model');
  });

  async function listen(who?: string) {
    let onRms!: (rms: number, samples?: number) => void;
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (_chunk, _ms, rms) => {
      onRms = rms as typeof onRms;
      return { stop: vi.fn().mockResolvedValue(undefined), flush: vi.fn() } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const { result } = renderHook(() => useConversationListen(who));
    await act(async () => { await result.current.start('fr', vi.fn(), vi.fn(), vi.fn(), vi.fn(), false, vi.fn()); });
    return (rms: number, n: number) => { for (let i = 0; i < n; i++) { vi.advanceTimersByTime(FRAME_MS); onRms(rms, 4096); } };
  }

  it('a quiet microphone marks nothing', async () => {
    const frames = await listen();
    frames(0.005, 4);
    expect(isUserSpeaking()).toBe(false);
  });

  it('a voice above the speech threshold marks the person as speaking', async () => {
    const frames = await listen();
    frames(0.5, 2);
    expect(isUserSpeaking()).toBe(true);
  });

  it('the orb’s conversation is the person speaking to her; a room listened to is only someone there (doc 180 §46)', async () => {
    const talk = await listen();
    talk(0.5, 2);
    expect(userAddressing()).not.toBeNull();
    __resetUserVoiceForTests();
    const room = await listen(ROOM_LISTENER);
    room(0.5, 2);
    expect(isUserSpeaking()).toBe(true);
    expect(userAddressing()).toBeNull();
  });
});

describe('the batch path (no streaming engine) tells a room from a person speaking to her too', () => {
  /** A microphone that hears a loud voice on every read of the batch path's level meter. */
  function installLoudMic() {
    const stream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn().mockResolvedValue(stream) }, configurable: true });
    class LoudAnalyser {
      fftSize = 1024;
      getByteTimeDomainData(arr: Uint8Array) { for (let i = 0; i < arr.length; i++) arr[i] = i % 2 ? 228 : 28; }
    }
    class FakeAudioContext {
      close = vi.fn().mockResolvedValue(undefined);
      createAnalyser() { return new LoudAnalyser(); }
      createMediaStreamSource() { return { connect: vi.fn() }; }
    }
    class FakeMediaRecorder {
      state = 'inactive'; mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; this.onstop?.(); }
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('requestAnimationFrame', vi.fn().mockReturnValue(1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  }

  beforeEach(() => {
    __resetUserVoiceForTests();
    installLoudMic();
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); __resetUserVoiceForTests(); });

  async function hear(who?: string) {
    const { result } = renderHook(() => useConversationListen(who));
    await act(async () => { result.current.start(undefined, vi.fn(), vi.fn()); await Promise.resolve(); });
    act(() => { result.current.stop(); });
  }

  it('the orb’s conversation is an address; a room listened to is only someone there', async () => {
    await hear();
    expect(userAddressing()).not.toBeNull();
    __resetUserVoiceForTests();
    await hear(ROOM_LISTENER);
    expect(isUserSpeaking()).toBe(true);
    expect(userAddressing()).toBeNull();
  });
});
