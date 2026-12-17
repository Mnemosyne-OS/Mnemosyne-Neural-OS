// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WakeHost.test.tsx — the host listens after a StrictMode remount (review,
 * 2026-10-22). A listener kept across mounts was disposed by the first cleanup
 * and never listened again in dev; one listener per mount listens.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StrictMode } from 'react';
import { render, act, cleanup } from '@testing-library/react';
import { mockMnemo } from '../../../../../test/setup';

const capture = { opened: 0, stopped: 0, audio: [] as unknown[] };
vi.mock('../../../lib/guard/guardCapture', () => ({
  startGuardCapture: async (_h: unknown, o: { audio: unknown }) => { capture.opened += 1; capture.audio.push(o.audio); return { deviceLabel: '', stop: () => { capture.stopped += 1; } }; },
}));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'local' }));

import WakeHost from './WakeHost';
import { useWakeListenerState, WAKE_REFRESH_EVENT } from '../../../lib/wake/wakeStateStore';
import { MICS_CUT_EVENT, MIC_DEVICE_KEY } from '../../widgets/chat/micDevice';

let seen: ReturnType<typeof useWakeListenerState> = null;
function Probe() { seen = useWakeListenerState(); return null; }

const flush = async () => { for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); }); };

beforeEach(() => {
  vi.clearAllMocks();
  capture.opened = 0;
  capture.stopped = 0;
  capture.audio = [];
  localStorage.removeItem(MIC_DEVICE_KEY);
  seen = null;
  mockMnemo.wake.get.mockResolvedValue({
    success: true,
    data: {
      settings: { enabled: true, spokenAs: '' }, installed: true, installing: false, running: false,
      configured: null, name: 'Irina', locked: false, lastError: null,
      today: { day: '2026-10-22', wakes: 0, confirmed: 0, falseWakes: 0 },
    },
  });
  mockMnemo.wake.start.mockResolvedValue({ success: true, data: { names: ['irina'], missing: [] } });
});
afterEach(() => { cleanup(); });

describe('WakeHost', () => {
  it('🚨 under StrictMode it still opens ONE microphone and listens', async () => {
    render(<StrictMode><WakeHost /><Probe /></StrictMode>);
    await flush();
    expect(mockMnemo.wake.start).toHaveBeenCalled();
    expect(seen?.phase).toBe('listening');
    // The first mount's capture (if any) was stopped: one open microphone left.
    expect(capture.opened - capture.stopped).toBe(1);
  });

  it('🚨 listens on the microphone picked in Settings, not the Windows default (Bluetooth headset, 2026-12-11)', async () => {
    localStorage.setItem(MIC_DEVICE_KEY, 'pc-mic');
    render(<WakeHost />);
    await flush();
    expect(capture.audio.at(-1)).toMatchObject({ echoCancellation: true, deviceId: { ideal: 'pc-mic' } });
  });

  it('with no microphone picked it keeps the default input', async () => {
    render(<WakeHost />);
    await flush();
    expect(capture.audio.at(-1)).not.toHaveProperty('deviceId');
  });

  it('the panic lever next to the title-bar light turns the wake word off and writes it', async () => {
    render(<WakeHost />);
    await flush();
    await act(async () => { window.dispatchEvent(new Event(MICS_CUT_EVENT)); });
    expect(mockMnemo.wake.set).toHaveBeenCalledWith({ enabled: false, spokenAs: '' });
    expect(capture.opened - capture.stopped).toBe(0);
  });

  it('a refresh reads main again (after an install, a retry)', async () => {
    render(<WakeHost />);
    await flush();
    const before = mockMnemo.wake.get.mock.calls.length;
    await act(async () => { window.dispatchEvent(new Event(WAKE_REFRESH_EVENT)); });
    expect(mockMnemo.wake.get.mock.calls.length).toBe(before + 1);
  });

  it('a window that opens during a live dub reads the hold from main and does not listen (doc 217 §9.4)', async () => {
    const r = await mockMnemo.wake.get();
    mockMnemo.wake.get.mockResolvedValue({ ...r, data: { ...r.data, held: 'live-dub' } });
    render(<><WakeHost /><Probe /></>);
    await flush();
    expect(mockMnemo.wake.start).not.toHaveBeenCalled();
    expect(seen?.block).toBe('held');
  });

  it('a hold pushed by main stops the listening, its end lets it listen again', async () => {
    let push: (s: { locked: boolean; held?: string | null }) => void = () => undefined;
    mockMnemo.wake.onSystem.mockImplementation((cb: typeof push) => { push = cb; return () => undefined; });
    render(<><WakeHost /><Probe /></>);
    await flush();
    expect(seen?.phase).toBe('listening');
    await act(async () => { push({ locked: false, held: 'live-dub' }); });
    await flush();
    expect(seen?.block).toBe('held');
    await act(async () => { push({ locked: false, held: null }); });
    await flush();
    expect(seen?.block).toBeNull();
  });

  it('unmounting shuts the microphone and releases the engine', async () => {
    const { unmount } = render(<WakeHost />);
    await flush();
    unmount();
    expect(capture.opened - capture.stopped).toBe(0);
    expect(mockMnemo.wake.stop).toHaveBeenCalled();
  });
});
