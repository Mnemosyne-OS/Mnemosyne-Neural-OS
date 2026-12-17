// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Found by the cold logic review of 2026-11-06 (doc 152 §21.6), kept as the test of its fix.
 *
 * The doc says: locked, « le clic, la voix et le badge ne désarment plus :
 * main refuse (LOCKED) ». Main does refuse. But the renderer's one disarm
 * lever (requestDisarm) runs the engine's flush BEFORE asking main: it
 * cancels the photos not yet taken, ends the clip, and reports the incident
 * still capturing. So a spoken « désarme Sentinel » on the locked screen
 * (or a relayed disarm from a window the lock does not hold) costs the
 * incident its second photo and its last seconds, even though nothing is
 * disarmed. Fixed in requestDisarm: locked, a disarm main will refuse never
 * flushes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';

const handlers: { onSamples: (s: Float32Array) => void; onEnded: () => void }[] = [];
vi.mock('../../../lib/guard/guardCapture', async (orig) => ({
  ...(await orig<typeof import('../../../lib/guard/guardCapture')>()),
  startGuardCapture: vi.fn(async (h: { onSamples: (s: Float32Array) => void; onEnded: () => void }) => {
    handlers.push(h);
    return { deviceLabel: 'Test mic', stop: vi.fn() };
  }),
}));
const takeGuardPhoto = vi.fn(async () => ({ ok: true as const, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 1]) }));
vi.mock('../../../lib/guard/guardPhoto', () => ({ takeGuardPhoto: () => takeGuardPhoto() }));
const speak = vi.fn();
vi.mock('../../widgets/chat/useTextToSpeech', () => ({
  useTextToSpeech: () => ({ speak, activeKey: null, loadingKey: null, stop: vi.fn() }),
}));
vi.mock('../../widgets/chat/ttsAudio', () => ({ getTtsLevel: () => 0 }));
vi.mock('../../../lib/shellWindow', () => ({ isPrimaryShellWindow: () => true }));
vi.mock('../../widgets/cartridgeAgentClients', () => ({
  callLocalAgentClient: vi.fn(async () => ({ ok: false, error: 'NOT_SERVED: test' })),
}));
vi.mock('../../widgets/chat/avatarVoice', () => ({
  withAvatarVoice: (_a: unknown, fn: () => unknown) => fn(),
}));
vi.mock('../../../lib/guard/guardSiren', () => ({ startSiren: () => ({ stop: vi.fn() }) }));
const eyes = { finish: vi.fn(), stop: vi.fn() };
vi.mock('../../../lib/guard/guardVideo', () => ({
  startVideoWatch: async () => ({
    stream: {} as MediaStream, stop: eyes.stop, finishClip: eyes.finish,
    recordClip: (ms: number) => new Promise(resolve => {
      const id = setTimeout(() => resolve({ bytes: new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 1]), mime: 'video/mp4' }), ms);
      eyes.finish.mockImplementation(() => { clearTimeout(id); resolve({ bytes: new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 1]), mime: 'video/mp4' }); });
    }),
  }),
  VideoWatchFailed: class extends Error { code = 'CAMERA_FAILED'; },
}));

class SilentChannel {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage(): void {}
  close(): void {}
}

import GuardEngine from './GuardEngine';
import { requestDisarm, resetGuardStateForTests, guardSnapshot } from '../../../lib/guard/guardState';
import { resetGuardReactionForTests } from '../../../lib/guard/guardReaction';

const SETTINGS: GuardSettings = {
  calibration: { floorDb: -60, peakDb: -55, at: '2026-10-14T00:00:00Z', device: null },
  marginDb: 15, minAboveMs: 200, exitDelayS: 30,
  announce: false, announcePreset: 'serious', announceText: '',
  alertModal: true, alertPreset: 'serious', alertTitle: '', alertText: '',
  retentionDays: 7,
  avatarId: null, screen: true, effect: 'pulse', expression: 'anger', siren: false,
  lock: true, entryDelayS: 30, video: true, motionSensitivity: 'medium', videoClipS: 10, allScreens: true,
};
const LOCKED: GuardState = {
  phase: 'armed', rehearsal: false, since: '2026-11-06T22:00:00Z', exitEndsAt: null,
  telegram: 'ready', cameraAllowed: true, lastSend: null, incidents: 0, appAudible: false,
  locked: true, earless: false, unlockBlockedUntil: null,
};
let push: ((s: GuardState) => void) | null = null;

function chunk(seconds: number, amp: number): void {
  for (let i = 0; i < seconds * 10; i++) {
    const c = new Float32Array(1600);
    for (let j = 0; j < c.length; j++) c[j] = amp * (j % 2 ? 1 : -1);
    handlers.at(-1)?.onSamples(c);
  }
}

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', SilentChannel);
  vi.useFakeTimers();
  resetGuardStateForTests();
  resetGuardReactionForTests();
  handlers.length = 0;
  takeGuardPhoto.mockClear();
  eyes.finish.mockClear();
  vi.mocked(window.mnemo.guard.incident).mockClear();
});
afterEach(() => {
  resetGuardStateForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a refused disarm on the locked screen', () => {
  it('main refuses LOCKED, and the incident keeps its 2nd photo, its whole clip and its 15 s', async () => {
    const api = window.mnemo.guard;
    vi.mocked(api.onStateChanged).mockImplementation(cb => { push = cb; return () => {}; });
    vi.mocked(api.getState).mockResolvedValue({ success: true, data: LOCKED });
    vi.mocked(api.getSettings).mockResolvedValue({ success: true, data: SETTINGS });
    vi.mocked(api.incident).mockResolvedValue({ success: true });
    // Main, locked: the disarm is refused and the state stays armed + locked (§21.6).
    vi.mocked(api.disarm).mockResolvedValue({ success: false, error: 'LOCKED', data: LOCKED });

    const view = render(<GuardEngine />);
    await act(async () => { push?.(LOCKED); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });

    // A noise opens an incident: photos at +1 s and +8 s, a 10 s clip, the report at +15 s.
    await act(async () => { chunk(1, 0.5); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(takeGuardPhoto).toHaveBeenCalledTimes(1);
    expect(api.incident).not.toHaveBeenCalled();

    // The intruder says « désarme Sentinel » (cmd.guardDisarm → requestDisarm('voice')).
    let ok: boolean | null = null;
    await act(async () => {
      const p = requestDisarm('voice');
      await vi.advanceTimersByTimeAsync(4_000);
      ok = await p;
    });
    expect(ok).toBe(false);                       // main refused, as the doc says
    expect(guardSnapshot()?.locked).toBe(true);   // still locked
    expect(guardSnapshot()?.phase).toBe('armed'); // still armed

    // …and the engine's flush did NOT run before main said no:
    const reportedEarly = vi.mocked(api.incident).mock.calls.length;   // the incident left at +2..6 s, not +15 s
    const clipCut = eyes.finish.mock.calls.length;                     // the clip was finished at +2 s
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    const photosTaken = takeGuardPhoto.mock.calls.length;               // the +8 s photo never happens
    expect({ reportedEarly, clipCut, photosTaken }).toEqual({ reportedEarly: 0, clipCut: 0, photosTaken: 2 });
    view.unmount();
  });
});
