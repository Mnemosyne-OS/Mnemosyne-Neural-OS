// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The locked Sentinel screen (doc 152 §21.6): a touch opens the pad and is
 * watched, a watch that ends locked is a trigger, three wrong codes are an
 * intrusion, and nothing on the screen disarms without a verified unlock.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

vi.mock('../../widgets/avatarStudio/AvatarStage', () => ({ AvatarStage: () => <div data-testid="stage" /> }));

import SentinelLock from './SentinelLock';
import SentinelOverlay from './SentinelOverlay';
import SentinelScreen from './SentinelScreen';
import { screenShown } from '../../../lib/guard/guardScreenRule';
import { resetGuardStateForTests } from '../../../lib/guard/guardState';
import { registerTriggerSink, resetGuardReactionForTests } from '../../../lib/guard/guardReaction';
import { GuardSession } from '../../../lib/guard/guardSession';

const SETTINGS: GuardSettings = {
  calibration: { floorDb: -60, peakDb: -55, at: '2026-10-14T00:00:00Z', device: null },
  marginDb: 15, minAboveMs: 200, exitDelayS: 30,
  announce: true, announcePreset: 'serious', announceText: '',
  alertModal: true, alertPreset: 'serious', alertTitle: '', alertText: '',
  retentionDays: 7,
  avatarId: null, screen: true, effect: 'pulse', expression: 'anger', siren: false,
  lock: true, entryDelayS: 30, video: false, motionSensitivity: 'medium', videoClipS: 10, allScreens: true,
};
const LOCKED: GuardState = {
  phase: 'armed', rehearsal: false, since: '2026-11-06T22:00:00Z', exitEndsAt: null,
  telegram: 'ready', cameraAllowed: true, lastSend: null, incidents: 0, appAudible: false,
  locked: true, earless: false, unlockBlockedUntil: null,
};
const triggers: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  resetGuardReactionForTests();
  triggers.length = 0;
  registerTriggerSink(s => { triggers.push(s); });
  vi.mocked(window.mnemo.guard.lockInfo).mockResolvedValue({ success: true, data: { codeSet: true, biometric: 'windows-hello' } });
  vi.mocked(window.mnemo.guard.unlock).mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the locked screen', () => {
  it('locked, the screen shows whatever the settings, the fold and the ears say', () => {
    const base = { settings: { screen: false }, folded: true, previewUntil: 0, now: 1 };
    expect(screenShown({ ...base, phase: 'armed', locked: true })).toBe(true);
    expect(screenShown({ ...base, phase: 'disarmed', locked: true })).toBe(true);
    expect(screenShown({ ...base, phase: 'armed', locked: false })).toBe(false);
  });

  it("🚨 locked, the focus never leaves the screen: Tab cannot reach the board or the title bar's ×", () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    const view = render(<SentinelOverlay state={LOCKED} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
    act(() => { outside.focus(); });
    expect(view.getByTestId('sentinel-screen').contains(document.activeElement)).toBe(true);
    view.unmount();
    outside.remove();
  });

  it('nothing on it disarms: no Disarm, no Back to the board, only Unlock', () => {
    const view = render(<SentinelOverlay state={LOCKED} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
    expect(view.queryByTestId('sentinel-disarm')).toBeNull();
    expect(view.queryByTestId('sentinel-fold')).toBeNull();
    expect(view.getByTestId('sentinel-lock')).toBeTruthy();
    view.unmount();
  });

  it('the first touch is a trigger at once (the photos see the hand), and the pad says when it leaves', async () => {
    const view = render(<SentinelLock state={LOCKED} settings={SETTINGS} />);
    await act(async () => { await Promise.resolve(); });
    act(() => { fireEvent.keyDown(window, { key: 'a' }); });
    expect(triggers).toEqual(['touch']);
    expect(view.getByTestId('sentinel-code')).toBeTruthy();
    expect(view.getByTestId('sentinel-watch').textContent).toContain('30');
    // Typing the code: no new trigger for every key.
    act(() => { for (const k of '4711') fireEvent.keyDown(window, { key: k }); });
    expect(triggers).toEqual(['touch']);
    act(() => { vi.advanceTimersByTime(31_000); });
    expect(view.queryByTestId('sentinel-watch')).toBeNull();
    // The quiet is over: the next touch is a trigger again.
    act(() => { fireEvent.pointerDown(window); });
    expect(triggers).toEqual(['touch', 'touch']);
    view.unmount();
  });

  it('with no entry delay the touch still triggers once, and no countdown is shown', async () => {
    const view = render(<SentinelLock state={LOCKED} settings={{ ...SETTINGS, entryDelayS: 0 }} />);
    act(() => { fireEvent.keyDown(window, { key: 'a' }); fireEvent.keyDown(window, { key: 'b' }); });
    expect(triggers).toEqual(['touch']);
    expect(view.queryByTestId('sentinel-watch')).toBeNull();
    view.unmount();
  });

  it('after a lost microphone the screen says Sentinel watches without sound (M110)', () => {
    const view = render(<SentinelLock state={{ ...LOCKED, earless: true }} settings={SETTINGS} />);
    expect(view.getByTestId('sentinel-mic-lost')).toBeTruthy();
    view.unmount();
    const fine = render(<SentinelLock state={LOCKED} settings={SETTINGS} />);
    expect(fine.queryByTestId('sentinel-mic-lost')).toBeNull();
    fine.unmount();
  });

  it('during the exit delay a touch opens the pad but is never watched: it is the person leaving', async () => {
    const view = render(<SentinelLock state={{ ...LOCKED, phase: 'exit' }} settings={SETTINGS} />);
    act(() => { fireEvent.keyDown(window, { key: 'a' }); });
    expect(view.getByTestId('sentinel-code')).toBeTruthy();
    expect(view.queryByTestId('sentinel-watch')).toBeNull();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(triggers).toEqual([]);
    view.unmount();
  });

  it('the third wrong code is an intrusion: a trigger leaves', async () => {
    vi.mocked(window.mnemo.guard.unlock).mockResolvedValue({ success: false, error: 'WRONG_CODE', data: { state: LOCKED, intrusion: true, waitUntil: '2026-11-06T22:01:00Z' } });
    const view = render(<SentinelLock state={LOCKED} settings={SETTINGS} />);
    fireEvent.click(view.getByTestId('sentinel-unlock-open'));
    fireEvent.change(view.getByTestId('sentinel-code'), { target: { value: '0000' } });
    await act(async () => { fireEvent.submit(view.getByTestId('sentinel-code').closest('form')!); });
    expect(window.mnemo.guard.unlock).toHaveBeenCalledWith(expect.objectContaining({ method: 'code', code: '0000' }));
    expect(triggers).toContain('touch');
    view.unmount();
  });

  it('a wrong code that is not yet an intrusion says so and triggers nothing', async () => {
    vi.mocked(window.mnemo.guard.unlock).mockResolvedValue({ success: false, error: 'WRONG_CODE', data: { state: LOCKED, intrusion: false, waitUntil: null } });
    const view = render(<SentinelLock state={LOCKED} settings={SETTINGS} />);
    fireEvent.click(view.getByTestId('sentinel-unlock-open'));
    fireEvent.change(view.getByTestId('sentinel-code'), { target: { value: '0000' } });
    await act(async () => { fireEvent.submit(view.getByTestId('sentinel-code').closest('form')!); });
    expect(view.getByTestId('sentinel-lock-msg')).toBeTruthy();
    expect(triggers).toEqual([]);
    view.unmount();
  });

  it('the biometric button appears where the machine has one, and asks main', async () => {
    vi.mocked(window.mnemo.guard.unlock).mockResolvedValue({ success: true, data: { state: { ...LOCKED, locked: false, phase: 'disarmed' } } });
    const view = render(<SentinelLock state={LOCKED} settings={SETTINGS} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(view.getByTestId('sentinel-unlock-open'));
    await act(async () => { fireEvent.click(view.getByTestId('sentinel-biometric')); });
    expect(window.mnemo.guard.unlock).toHaveBeenCalledWith(expect.objectContaining({ method: 'biometric' }));
    view.unmount();
  });
});

describe('the locked screen whatever the settings file says', () => {
  it('🚨 settings unreadable: the lock still covers the window, drawn with the defaults', async () => {
    vi.useRealTimers();
    resetGuardStateForTests();
    let push: ((s: GuardState) => void) | null = null;
    vi.mocked(window.mnemo.guard.onStateChanged).mockImplementation(cb => { push = cb; return () => {}; });
    vi.mocked(window.mnemo.guard.getState).mockResolvedValue({ success: true, data: LOCKED });
    vi.mocked(window.mnemo.guard.getSettings).mockResolvedValue({ success: false, error: 'EIO' });
    const view = render(<SentinelScreen />);
    await act(async () => { push?.({ ...LOCKED, phase: 'disarmed' }); });
    expect(await view.findByTestId('sentinel-lock', {}, { timeout: 3_000 })).toBeTruthy();
    view.unmount();
    resetGuardStateForTests();
  });
});

describe('a trigger that is not the microphone', () => {
  function session(onOpen: (s: string) => void, reports: GuardIncidentInput[]) {
    let feed: ((s: Float32Array) => void) | null = null;
    const s = new GuardSession({
      startCapture: async h => { feed = h.onSamples; return { deviceLabel: 'mic', stop: () => {} }; },
      report: async i => { reports.push(i); },
      onMicLost: () => {},
      now: () => 1_000,
      caption: (_a, _p, _ab, source) => `caption:${source}`,
      photoNote: () => null,
      onIncidentOpen: onOpen,
    }, { thresholdDb: -10, minAboveMs: 200 });
    return { s, feed: (sec: number) => { for (let i = 0; i < sec * 10; i++) feed?.(new Float32Array(1600)); } };
  }

  it('counts only once armed, opens an incident, and the report says what opened it', async () => {
    const opened: string[] = [];
    const reports: GuardIncidentInput[] = [];
    const { s, feed } = session(src => opened.push(src), reports);
    await s.start();
    feed(1);
    expect(s.trigger('touch')).toBe(false); // the exit delay: nothing judges
    s.setArmed(true);
    feed(1);
    expect(s.trigger('touch')).toBe(true);
    expect(opened).toEqual(['touch']);
    expect(s.trigger('touch')).toBe(false); // within a second of the last
    feed(16);
    await s.flush();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ source: 'touch', caption: 'caption:touch' });
    expect(reports[0]!.peakDb).toBeGreaterThanOrEqual(-160);
    s.stop();
  });

  it('without a microphone the clock goes on: a touch still opens, reports and the clip has no sound', async () => {
    const opened: string[] = [];
    const reports: GuardIncidentInput[] = [];
    const { s, feed } = session(src => opened.push(src), reports);
    await s.start();
    s.setArmed(true);
    feed(2);
    s.continueWithoutSound();
    expect(s.earless).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_200); });
    expect(s.trigger('touch')).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(16_000); });
    expect(opened).toEqual(['touch']);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.pcm.length).toBe(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    s.stop();
    // Stopped, the clock of silence stops too: no timer left ticking.
    expect(vi.getTimerCount()).toBe(0);
  });
});
