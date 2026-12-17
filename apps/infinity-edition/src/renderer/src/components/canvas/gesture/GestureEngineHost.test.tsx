// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureEngineHost.test.tsx — the bridge between the settings and the camera
 * loop (doc 106 §7). Promoted from the verifier pass of 2026-09-30.
 *
 * The host has no test of its own. It is the ONLY bridge between the settings
 * (gesture:get at boot, gesture:settingsChanged live) and the camera loop, so
 * these are the wires: boot read starts the engine when allowed; a same-camera
 * change applies live without a restart; a camera change restarts; a dead
 * engine (not live after a failure) is restarted on the next change; the
 * switch off stops it.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/react';

interface FakeEngine { live: boolean; readonly isLive: boolean }
const engine = {
  live: false,
  get isLive() { return this.live; },
  start: vi.fn(async function (this: FakeEngine, _settings: unknown) { this.live = true; }),
  stop: vi.fn(function (this: FakeEngine) { this.live = false; }),
  setSensitivity: vi.fn(),
  setAssignments: vi.fn(),
  setCalibration: vi.fn(),
  setPadHoldMs: vi.fn(),
  setAimScale: vi.fn(),
  setLearned: vi.fn(),
};
vi.mock('./gestureEngine', () => ({ GestureEngine: function () { return engine; } }));

import GestureEngineHost from './GestureEngineHost';
import { setGestureEngineStatus, requestGestureRetry } from './gestureEngineStatus';

type Fn = ReturnType<typeof vi.fn>;
const gesture = () => (window as unknown as { mnemo: { gesture: { get: Fn; onSettingsChanged: Fn } } }).mnemo.gesture;

const A = { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' } as const;
const ON = { enabled: true, cameraId: 'cam-1', sensitivity: 1, assignments: A, calibration: null };

let pushed: ((s: unknown) => void) | null = null;

beforeEach(() => {
  cleanup();
  engine.live = false;
  engine.start.mockClear(); engine.stop.mockClear();
  engine.setSensitivity.mockClear(); engine.setAssignments.mockClear(); engine.setCalibration.mockClear();
  engine.start.mockImplementation(async function (this: typeof engine) { this.live = true; });
  pushed = null;
  gesture().onSettingsChanged = vi.fn().mockImplementation((cb: (s: unknown) => void) => { pushed = cb; return () => { pushed = null; }; });
});

describe('the host is the only wire between the switch and the camera', () => {
  it('starts the engine at boot when the switch is on, and not when it is off', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { ...ON, enabled: false } });
    render(<GestureEngineHost />);
    await waitFor(() => expect(gesture().get).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    expect(engine.start).not.toHaveBeenCalled();
    cleanup();

    gesture().get.mockResolvedValue({ success: true, data: ON });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
    expect(engine.start.mock.calls[0]?.[0]).toMatchObject({ cameraId: 'cam-1', sensitivity: 1 });
  });

  it('applies sensitivity / remap / calibration LIVE on the same camera, without a restart', async () => {
    gesture().get.mockResolvedValue({ success: true, data: ON });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
    pushed!({ ...ON, sensitivity: 2.2, calibration: { pinchClose: 0.03, pinchOpen: 0.06, space: 'palm' } });
    expect(engine.setSensitivity).toHaveBeenCalledWith(2.2);
    expect(engine.setCalibration).toHaveBeenCalledWith({ pinchClose: 0.03, pinchOpen: 0.06, space: 'palm' });
    pushed!({ ...ON, padHoldMs: 2000 });
    expect(engine.setPadHoldMs).toHaveBeenCalledWith(2000);
    // The window grip aims where the drawn fingertip is: the drawing's size
    // while the hands are drawn, the camera's otherwise.
    pushed!({ ...ON, handOverlay: true, handOverlayScale: 1.8 });
    expect(engine.setAimScale).toHaveBeenLastCalledWith(1.8);
    pushed!({ ...ON, handOverlay: false, handOverlayScale: 1.8 });
    expect(engine.setAimScale).toHaveBeenLastCalledWith(1);
    expect(engine.stop).not.toHaveBeenCalled();
    expect(engine.start).toHaveBeenCalledTimes(1);
  });

  it('restarts the engine when the camera DEVICE changes', async () => {
    gesture().get.mockResolvedValue({ success: true, data: ON });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
    pushed!({ ...ON, cameraId: 'cam-2' });
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(engine.start).toHaveBeenCalledTimes(2);
    expect(engine.start.mock.calls[1]?.[0]).toMatchObject({ cameraId: 'cam-2' });
  });

  it('retries a DEAD engine (camera refused) on the next same-camera change instead of applying live to nothing', async () => {
    engine.start.mockImplementation(async function (this: typeof engine) { this.live = false; }); // failCurrent()
    gesture().get.mockResolvedValue({ success: true, data: ON });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
    pushed!({ ...ON, sensitivity: 1.5 });
    expect(engine.start).toHaveBeenCalledTimes(2);
  });

  it('stops the engine when the switch goes off', async () => {
    gesture().get.mockResolvedValue({ success: true, data: ON });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
    pushed!({ ...ON, enabled: false });
    expect(engine.stop).toHaveBeenCalledTimes(1);
  });
});

describe('a failed camera is retried when it can come back (doc 106 §28.2)', () => {
  let devices: EventTarget;
  beforeEach(() => {
    devices = new EventTarget();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: devices });
  });

  async function failedAtBoot(data = ON) {
    engine.start.mockImplementation(async function (this: FakeEngine) {
      this.live = false;
      setGestureEngineStatus({ kind: 'camera-error', message: 'gestures.camera.errEnded' });
    });
    gesture().get.mockResolvedValue({ success: true, data });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
  }

  it('restarts when a camera is plugged in', async () => {
    await failedAtBoot();
    devices.dispatchEvent(new Event('devicechange'));
    expect(engine.start).toHaveBeenCalledTimes(2);
    expect(engine.start.mock.calls[1]?.[0]).toMatchObject({ cameraId: 'cam-1' });
  });

  it('restarts when Settings asks', async () => {
    await failedAtBoot();
    requestGestureRetry();
    expect(engine.start).toHaveBeenCalledTimes(2);
  });

  it('never restarts a camera that works', async () => {
    gesture().get.mockResolvedValue({ success: true, data: ON });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
    setGestureEngineStatus({ kind: 'tracking' });
    devices.dispatchEvent(new Event('devicechange'));
    requestGestureRetry();
    expect(engine.start).toHaveBeenCalledTimes(1);
  });

  it('never opens a camera the switch does not allow', async () => {
    await failedAtBoot();
    pushed!({ ...ON, enabled: false });
    setGestureEngineStatus({ kind: 'camera-error', message: 'gestures.camera.errEnded' });
    devices.dispatchEvent(new Event('devicechange'));
    requestGestureRetry();
    expect(engine.start).toHaveBeenCalledTimes(1);
  });

  it('a dead engine that is not in error (still loading) is left alone', async () => {
    engine.start.mockImplementation(async function (this: FakeEngine) { this.live = false; });
    setGestureEngineStatus({ kind: 'loading' });
    gesture().get.mockResolvedValue({ success: true, data: ON });
    render(<GestureEngineHost />);
    await waitFor(() => expect(engine.start).toHaveBeenCalledTimes(1));
    devices.dispatchEvent(new Event('devicechange'));
    expect(engine.start).toHaveBeenCalledTimes(1);
  });

  it('stops listening once unmounted', async () => {
    await failedAtBoot();
    const removed = vi.spyOn(devices, 'removeEventListener');
    cleanup();
    // Rule 10: the listener itself goes, not only its effect (the alive guard
    // would hide a leaked one).
    expect(removed).toHaveBeenCalledWith('devicechange', expect.any(Function));
    devices.dispatchEvent(new Event('devicechange'));
    requestGestureRetry();
    expect(engine.start).toHaveBeenCalledTimes(1);
  });
});
