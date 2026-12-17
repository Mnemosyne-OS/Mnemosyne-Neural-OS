// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The engine mounted for real (doc 152 §5): the three rules no pure test could
 * reach. A rehearsal never speaks nor shows; armed for real it does; a disarm
 * during the first seconds of an incident cancels the photos not yet taken,
 * so the camera never opens after the gesture.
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
const shell = vi.hoisted(() => ({ primary: true }));
vi.mock('../../../lib/shellWindow', () => ({ isPrimaryShellWindow: () => shell.primary }));
vi.mock('../../widgets/cartridgeAgentClients', () => ({
  callLocalAgentClient: vi.fn(async () => ({ ok: false, error: 'NOT_SERVED: test' })),
}));
const voiceOf: string[] = [];
vi.mock('../../widgets/chat/avatarVoice', () => ({
  withAvatarVoice: (a: { id: string }, fn: () => unknown) => { voiceOf.push(a.id); return fn(); },
}));
const siren = vi.fn(() => ({ stop: vi.fn() }));
vi.mock('../../../lib/guard/guardSiren', () => ({ startSiren: () => siren() }));
type Frame = { share: number; look: { x: number; y: number } | null; triggered: boolean };
const eyes: { onFrame: ((v: Frame) => void) | null; onEnded: (() => void) | null; stop: ReturnType<typeof vi.fn>; finish: ReturnType<typeof vi.fn>; clipMs: number[] } = { onFrame: null, onEnded: null, stop: vi.fn(), finish: vi.fn(), clipMs: [] };
const startVideoWatch = vi.fn(async (o: { onFrame: (v: Frame) => void; onEnded?: () => void }) => {
  eyes.onFrame = o.onFrame;
  eyes.onEnded = o.onEnded ?? null;
  return {
    stream: {} as MediaStream,
    stop: eyes.stop,
    finishClip: eyes.finish,
    // Like the real one: the clip lasts `ms`, unless finishClip ends it sooner.
    recordClip: (ms: number) => {
      eyes.clipMs.push(ms);
      const clip = { bytes: new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4, 5]), mime: 'video/mp4' as const };
      return new Promise<typeof clip>(resolve => {
        const id = setTimeout(() => resolve(clip), ms);
        eyes.finish.mockImplementation(() => { clearTimeout(id); resolve(clip); });
      });
    },
  };
});
vi.mock('../../../lib/guard/guardVideo', () => ({
  startVideoWatch: (o: { onFrame: (v: Frame) => void; onEnded?: () => void }) => startVideoWatch(o),
  VideoWatchFailed: class extends Error { code = 'CAMERA_FAILED'; },
}));

/** A channel that talks to nobody: BroadcastChannel crosses vitest's worker
 *  threads, so a real one would hear the disarms other test files post. */
class SilentChannel {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage(): void {}
  close(): void {}
}

import GuardEngine from './GuardEngine';
import { requestDisarm, resetGuardStateForTests } from '../../../lib/guard/guardState';
import { lookSnapshot, reactionSnapshot, resetGuardReactionForTests, videoSnapshot } from '../../../lib/guard/guardReaction';
import { MAIN_AVATAR_ID } from '../../../theme/useAvatars';

const SETTINGS: GuardSettings = {
  calibration: { floorDb: -60, peakDb: -55, at: '2026-10-14T00:00:00Z', device: null },
  marginDb: 15, minAboveMs: 200, exitDelayS: 30,
  announce: true, announcePreset: 'serious', announceText: '',
  alertModal: true, alertPreset: 'serious', alertTitle: '', alertText: '',
  retentionDays: 7,
  // The modal path (no Sentinel screen): the screen's own tests are below.
  avatarId: null, screen: false, effect: 'pulse', expression: 'anger', siren: false,
  lock: false, entryDelayS: 30, video: false, motionSensitivity: 'medium', videoClipS: 10, allScreens: true,
};
let settings: GuardSettings = SETTINGS;
const base: GuardState = {
  phase: 'armed', rehearsal: false, since: '2026-10-14T00:00:00Z', exitEndsAt: null,
  telegram: 'ready', cameraAllowed: true, lastSend: null, incidents: 0, appAudible: false,
  locked: false, earless: false, unlockBlockedUntil: null,
};
let push: ((s: GuardState) => void) | null = null;

function chunk(seconds: number, amp: number): void {
  for (let i = 0; i < seconds * 10; i++) {
    const c = new Float32Array(1600);
    for (let j = 0; j < c.length; j++) c[j] = amp * (j % 2 ? 1 : -1);
    handlers.at(-1)?.onSamples(c);
  }
}

async function mountArmed(rehearsal: boolean) {
  const api = window.mnemo.guard;
  vi.mocked(api.onStateChanged).mockImplementation(cb => { push = cb; return () => {}; });
  vi.mocked(api.getState).mockResolvedValue({ success: true, data: { ...base, rehearsal } });
  vi.mocked(api.getSettings).mockResolvedValue({ success: true, data: settings });
  vi.mocked(api.incident).mockResolvedValue({ success: true });
  vi.mocked(api.disarm).mockResolvedValue({ success: true, data: { ...base, phase: 'disarmed' } });
  const view = render(<GuardEngine />);
  await act(async () => { push?.({ ...base, rehearsal }); });
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  return view;
}

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', SilentChannel);
  vi.useFakeTimers();
  resetGuardStateForTests();
  resetGuardReactionForTests();
  handlers.length = 0;
  takeGuardPhoto.mockClear();
  speak.mockClear();
  siren.mockClear();
  startVideoWatch.mockClear();
  vi.mocked(window.mnemo.guard.incident).mockClear();
  eyes.onFrame = null;
  eyes.onEnded = null;
  eyes.stop.mockClear();
  eyes.finish.mockClear();
  eyes.clipMs.length = 0;
  voiceOf.length = 0;
  settings = SETTINGS;
  shell.primary = true;
});
afterEach(() => {
  resetGuardStateForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('GuardEngine', () => {
  it('a rehearsal takes the photos but never speaks nor shows the alert', async () => {
    const view = await mountArmed(true);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    await act(async () => { await vi.advanceTimersByTimeAsync(9_000); });
    expect(speak).not.toHaveBeenCalled();
    expect(view.queryByTestId('guard-alert')).toBeNull();
    expect(takeGuardPhoto).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('armed for real: it speaks the chosen sentence and shows the alert', async () => {
    const view = await mountArmed(false);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    expect(speak).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('guard-alert')).toBeTruthy();
    view.unmount();
  });

  it('while the app makes sound (chime, cartridge), a noise opens no incident', async () => {
    const view = await mountArmed(false);
    await act(async () => { push?.({ ...base, appAudible: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); }); // the level tick reads it
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); chunk(16, 0.0001); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(speak).not.toHaveBeenCalled();
    expect(window.mnemo.guard.incident).not.toHaveBeenCalled();
    view.unmount();
  });

  it("with the Sentinel screen, the alert is the screen's banner, never a modal over the face (§21.2)", async () => {
    settings = { ...SETTINGS, screen: true, effect: 'alarm', expression: 'surprise' };
    const view = await mountArmed(false);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    expect(view.queryByTestId('guard-alert')).toBeNull();
    const r = reactionSnapshot();
    expect(r?.kind).toBe('open');
    expect([r?.effect, r?.expression, r?.source]).toEqual(['alarm', 'surprise', 'sound']);
    expect(r?.alert?.title).toBeTruthy();
    view.unmount();
  });

  it("a rehearsal still plays the screen's reaction (it is how it is tuned), without its alert", async () => {
    settings = { ...SETTINGS, screen: true };
    const view = await mountArmed(true);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    expect(reactionSnapshot()?.kind).toBe('open');
    expect(reactionSnapshot()?.alert).toBeNull();
    view.unmount();
  });

  it('the siren sounds on a real trigger only, never in a rehearsal (§21.4)', async () => {
    settings = { ...SETTINGS, siren: true };
    const rehearsal = await mountArmed(true);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    expect(siren).not.toHaveBeenCalled();
    rehearsal.unmount();
    resetGuardStateForTests();
    handlers.length = 0;
    const real = await mountArmed(false);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    expect(siren).toHaveBeenCalledTimes(1);
    real.unmount();
  });

  it("the announcement speaks in the watching avatar's voice (§21.3)", async () => {
    settings = { ...SETTINGS, avatarId: MAIN_AVATAR_ID };
    const view = await mountArmed(false);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    expect(voiceOf).toEqual([MAIN_AVATAR_ID]);
    expect(speak).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('a later trigger of the same incident plays the reaction again', async () => {
    // No announcement: Sentinel is deaf while it speaks (§4.4), which would hide the 2nd trigger.
    settings = { ...SETTINGS, screen: true, announce: false };
    const view = await mountArmed(false);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    const first = reactionSnapshot()?.n ?? 0;
    await act(async () => { chunk(2, 0.0001); chunk(1, 0.5); });
    expect(reactionSnapshot()?.kind).toBe('again');
    expect(reactionSnapshot()?.n).toBeGreaterThan(first);
    view.unmount();
  });

  it('main saw the locked app left (Alt+Tab, a close): an incident opens, its source a touch', async () => {
    let escape: ((e: { why: string }) => void) | null = null;
    vi.mocked(window.mnemo.guard.onEscape).mockImplementation(cb => { escape = cb; return () => {}; });
    settings = { ...SETTINGS, screen: true, announce: false };
    const view = await mountArmed(false);
    await act(async () => { chunk(11, 0.0001); });
    expect(escape).not.toBeNull();
    await act(async () => { escape?.({ why: 'focus' }); });
    expect(reactionSnapshot()?.source).toBe('touch');
    expect(reactionSnapshot()?.kind).toBe('open');
    view.unmount();
  });

  it('with the camera: a movement opens an incident, the avatar looks there, the report carries the clip (§21.5)', async () => {
    settings = { ...SETTINGS, screen: true, announce: false, video: true, videoClipS: 10 };
    const view = await mountArmed(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(startVideoWatch).toHaveBeenCalledTimes(1);
    expect(videoSnapshot().state).toBe('on');
    await act(async () => { chunk(11, 0.0001); });
    await act(async () => { eyes.onFrame?.({ share: 0.08, look: { x: -0.6, y: 0.1 }, triggered: true }); });
    expect(reactionSnapshot()).toMatchObject({ kind: 'open', source: 'motion' });
    expect(lookSnapshot()).toEqual({ x: -0.6, y: 0.1 });
    expect(eyes.clipMs).toEqual([10_000]);
    await act(async () => { chunk(16, 0.0001); await vi.advanceTimersByTimeAsync(12_000); });
    const sent = vi.mocked(window.mnemo.guard.incident).mock.calls.at(-1)?.[0] as GuardIncidentInput | undefined;
    expect(sent?.source).toBe('motion');
    expect(sent?.video?.mime).toBe('video/mp4');
    view.unmount();
    expect(eyes.stop).toHaveBeenCalled();
  });

  it('the camera turned off in Settings while armed: the eyes close within 5 s, the ears stay', async () => {
    settings = { ...SETTINGS, video: true };
    const view = await mountArmed(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(videoSnapshot().state).toBe('on');
    vi.mocked(window.mnemo.guard.getState).mockResolvedValue({ success: true, data: { ...base, cameraAllowed: false } });
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(eyes.stop).toHaveBeenCalled();
    expect(videoSnapshot().state).toBe('refused');
    // The eyes closed: main is no longer asked about the camera every 5 s.
    const asked = vi.mocked(window.mnemo.guard.getState).mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(vi.mocked(window.mnemo.guard.getState).mock.calls.length).toBe(asked);
    view.unmount();
  });

  it('a camera track that ends on its own is said, never a watch reading nothing', async () => {
    settings = { ...SETTINGS, video: true };
    const view = await mountArmed(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { eyes.onEnded?.(); });
    expect(eyes.stop).toHaveBeenCalled();
    expect(videoSnapshot().state).toBe('failed');
    view.unmount();
  });

  it('a disarm while a clip records never waits for the rest of it', async () => {
    settings = { ...SETTINGS, video: true, videoClipS: 30, announce: false };
    const view = await mountArmed(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    expect(eyes.clipMs).toEqual([30_000]);
    vi.mocked(window.mnemo.guard.disarm).mockClear();
    void requestDisarm('click');
    // A tenth of a second: without the clip finished, the report would wait up to 35 s.
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(eyes.finish).toHaveBeenCalled();
    expect(window.mnemo.guard.disarm).toHaveBeenCalled();
    view.unmount();
  });

  it('the camera not allowed: Sentinel arms on sound alone and says so', async () => {
    settings = { ...SETTINGS, video: true };
    vi.mocked(window.mnemo.guard.getState).mockResolvedValue({ success: true, data: { ...base, cameraAllowed: false } });
    const api = window.mnemo.guard;
    vi.mocked(api.onStateChanged).mockImplementation(cb => { push = cb; return () => {}; });
    vi.mocked(api.getSettings).mockResolvedValue({ success: true, data: settings });
    const view = render(<GuardEngine />);
    await act(async () => { push?.({ ...base, cameraAllowed: false }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(startVideoWatch).not.toHaveBeenCalled();
    expect(videoSnapshot().state).toBe('refused');
    view.unmount();
  });

  it('locked, a lost microphone is no disarm: main is told, nothing is flushed, a touch still makes an incident (Tony, 06/11)', async () => {
    settings = { ...SETTINGS, lock: true, announce: false, screen: true };
    const api = window.mnemo.guard;
    let escape: ((e: { why: string }) => void) | null = null;
    vi.mocked(api.onEscape).mockImplementation(cb => { escape = cb; return () => {}; });
    vi.mocked(api.onStateChanged).mockImplementation(cb => { push = cb; return () => {}; });
    vi.mocked(api.getState).mockResolvedValue({ success: true, data: { ...base, locked: true } });
    vi.mocked(api.getSettings).mockResolvedValue({ success: true, data: settings });
    vi.mocked(api.incident).mockResolvedValue({ success: true });
    vi.mocked(api.disarm).mockClear();
    vi.mocked(api.disarm).mockResolvedValue({ success: true, data: { ...base, locked: true, earless: true } });
    const view = render(<GuardEngine />);
    await act(async () => { push?.({ ...base, locked: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { chunk(2, 0.0001); handlers.at(-1)?.onEnded(); });
    expect(api.disarm).toHaveBeenCalledWith(expect.objectContaining({ cause: 'mic' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
    await act(async () => { escape?.({ why: 'focus' }); });
    expect(reactionSnapshot()?.source).toBe('touch');
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    const inc = vi.mocked(api.incident).mock.calls.at(-1)?.[0] as GuardIncidentInput | undefined;
    expect(inc?.source).toBe('touch');
    expect(inc?.pcm.length).toBe(0);
    view.unmount();
  });

  it('a window that is not the primary one never opens a microphone or a camera (M90)', async () => {
    shell.primary = false;
    settings = { ...SETTINGS, video: true };
    const view = await mountArmed(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(handlers).toHaveLength(0);
    expect(startVideoWatch).not.toHaveBeenCalled();
    view.unmount();
  });

  it('a disarm 2 s into an incident: the camera never opens after the gesture', async () => {
    const view = await mountArmed(false);
    await act(async () => { chunk(11, 0.0001); chunk(1, 0.5); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_200); }); // the +1 s photo is taken
    const taken = takeGuardPhoto.mock.calls.length;
    await act(async () => { await requestDisarm('click'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(takeGuardPhoto).toHaveBeenCalledTimes(taken);
    expect(window.mnemo.guard.incident).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});
