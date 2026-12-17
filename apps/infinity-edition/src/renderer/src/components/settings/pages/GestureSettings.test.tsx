// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureSettings.test.tsx — the wiring, not the model.
 *
 * gestureSettings.test.ts already holds what a stored value means. What is
 * exercised here is what a real click does — and above all the one nobody
 * would press: a REFUSED save must put the selector back, because this control
 * IS the camera permission, and "allowed" on screen over a disk that says
 * "denied" is the app lying about who can see you.
 *
 * The camera control is a two-position radiogroup rather than a checkbox
 * (SegmentedChoice.tsx says why), so both positions are asserted BY NAME: a
 * tick that is merely absent is not the same statement as "blocked".
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import GestureSettings from './GestureSettings';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';
import { setGestureEngineStatus, GESTURE_RETRY_EVENT } from '../../canvas/gesture/gestureEngineStatus';

type Fn = ReturnType<typeof vi.fn>;
const gesture = () =>
  (window as unknown as { mnemo: { gesture: { get: Fn; set: Fn } } }).mnemo.gesture;

const ASSIGNMENTS = { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' } as const;
const OFF = { enabled: false, cameraId: null, sensitivity: 1, assignments: ASSIGNMENTS };

/** Cameras the machine reports. Overridden per test. */
function setDevices(devices: Array<Partial<MediaDeviceInfo>> | Error) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: vi.fn().mockImplementation(async () => {
        if (devices instanceof Error) throw devices;
        return devices;
      }),
      getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error('no'), { name: 'NotFoundError' })),
    },
  });
}

beforeEach(() => {
  setLang('en');
  vi.clearAllMocks();
  gesture().get.mockResolvedValue({ success: true, data: { ...OFF } });
  gesture().set.mockImplementation(async (s: unknown) => ({ success: true, data: s }));
  setDevices([{ kind: 'videoinput', deviceId: 'cam-1', label: 'Front camera' }]);
  // The engine status is a module singleton (gestureEngineStatus.ts) — reset
  // it so one test's status never leaks into the next.
  setGestureEngineStatus({ kind: 'idle' });
});

/** The camera permission's two positions, by name. */
const allowOption = () => screen.getByRole('radio', { name: en.gestures.camera.stateOn });
const blockOption = () => screen.getByRole('radio', { name: en.gestures.camera.stateOff });
/** What the screen currently SAYS is in force. */
const cameraAllowed = () => allowOption().getAttribute('aria-checked') === 'true';

/** Render and wait for the settings to have landed. */
async function page() {
  render(<GestureSettings />);
  await waitFor(() => expect(allowOption()).toBeTruthy());
}

describe('the selector is the permission', () => {
  it('starts blocked, which is what a machine nobody has asked answers', async () => {
    await page();
    expect(cameraAllowed()).toBe(false);
    // 🎭 And it SAYS blocked, rather than leaving it to be read off an absent
    // tick — the whole reason this is a selector and not a checkbox.
    expect(blockOption().getAttribute('aria-checked')).toBe('true');
  });

  it('writes enabled:true through the one channel that opens the camera', async () => {
    await page();
    fireEvent.click(allowOption());
    await waitFor(() => expect(gesture().set).toHaveBeenCalledTimes(1));
    expect(gesture().set.mock.calls[0]?.[0]).toMatchObject({ enabled: true });
  });

  it('writes nothing when the position already in force is pressed again', async () => {
    await page();
    fireEvent.click(blockOption());
    expect(gesture().set).not.toHaveBeenCalled();
  });

  it('puts the selector BACK when the save is refused', async () => {
    gesture().set.mockResolvedValue({ success: false, error: 'DISK_FULL' });
    await page();
    fireEvent.click(allowOption());
    // It may flip optimistically; what matters is where it ends up.
    await waitFor(() => expect(cameraAllowed()).toBe(false));
    expect(screen.getByText(/DISK_FULL/)).toBeTruthy();
  });

  it('shows the state IN FORCE after a failed switch-off, not the old one', async () => {
    // Main closes the camera before it tries to persist, so a disk error still
    // leaves it shut. Reverting blindly would put "allowed" back on screen over
    // a camera that is really off — the app lying about who can see you.
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    gesture().set.mockResolvedValue({
      success: false,
      error: 'DISK_FULL',
      data: { enabled: false, cameraId: null, sensitivity: 1, assignments: ASSIGNMENTS },
    });
    await page();
    expect(cameraAllowed()).toBe(true);
    fireEvent.click(blockOption());
    await waitFor(() => expect(screen.getByText(/DISK_FULL/)).toBeTruthy());
    expect(cameraAllowed()).toBe(false);
  });

  it('honours what main sends back rather than what was asked for', async () => {
    // Main normalises; if it clamps or refuses a field, the page must show
    // what was actually stored.
    gesture().set.mockResolvedValue({
      success: true,
      data: { enabled: true, cameraId: null, sensitivity: 2.5, assignments: ASSIGNMENTS },
    });
    await page();
    fireEvent.click(allowOption());
    await waitFor(() => expect(screen.getByText('2.5×')).toBeTruthy());
  });
});

describe('the sensitivity slider', () => {
  it('does not write once per pixel of the drag', async () => {
    await page();
    const slider = screen.getByRole('slider', { name: en.gestures.sensitivity.title, hidden: true });
    fireEvent.change(slider, { target: { value: '1.4' } });
    fireEvent.change(slider, { target: { value: '1.8' } });
    fireEvent.change(slider, { target: { value: '2.1' } });
    // The handle has moved on screen; nothing has been persisted.
    expect(screen.getByText('2.1×')).toBeTruthy();
    expect(gesture().set).not.toHaveBeenCalled();
  });

  it('commits once, when the drag ends', async () => {
    await page();
    const slider = screen.getByRole('slider', { name: en.gestures.sensitivity.title, hidden: true });
    fireEvent.change(slider, { target: { value: '1.4' } });
    fireEvent.change(slider, { target: { value: '2.1' } });
    fireEvent.pointerUp(slider);
    await waitFor(() => expect(gesture().set).toHaveBeenCalledTimes(1));
    expect(gesture().set.mock.calls[0]?.[0]).toMatchObject({ sensitivity: 2.1 });
  });

  it('writes nothing when the value came back where it started', async () => {
    await page();
    const slider = screen.getByRole('slider', { name: en.gestures.sensitivity.title, hidden: true });
    fireEvent.change(slider, { target: { value: '2.1' } });
    fireEvent.change(slider, { target: { value: '1' } });
    fireEvent.pointerUp(slider);
    expect(gesture().set).not.toHaveBeenCalled();
  });

  it('commits for a keyboard user, who never produces a pointer-up', async () => {
    await page();
    const slider = screen.getByRole('slider', { name: en.gestures.sensitivity.title, hidden: true });
    fireEvent.change(slider, { target: { value: '1.3' } });
    fireEvent.keyUp(slider, { key: 'ArrowRight' });
    await waitFor(() => expect(gesture().set).toHaveBeenCalledTimes(1));
  });
});

describe('the camera test proves the switch does something', () => {
  it('cannot be pressed while the switch is off', async () => {
    await page();
    const btn = screen.getByRole('button', { name: en.gestures.camera.test }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(en.gestures.camera.offHint)).toBeTruthy();
  });

  it('becomes pressable once the camera is allowed', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    await page();
    const btn = screen.getByRole('button', { name: en.gestures.camera.test }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });

  it('names WHICH refusal, so the next step is the right one', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    await page();
    fireEvent.click(screen.getByRole('button', { name: en.gestures.camera.test }));
    // The stub throws NotFoundError: the machine has no camera. It must NOT
    // read as "the system refused", which sends people to OS settings that
    // cannot help them.
    await waitFor(() => expect(screen.getByText(en.gestures.camera.errNotFound)).toBeTruthy());
    expect(screen.queryByText(en.gestures.camera.errDenied)).toBeNull();
  });
});

describe('a live preview belongs to the camera it was opened with', () => {
  it('stops the stream when another camera is picked', async () => {
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'videoinput', deviceId: 'cam-1', label: 'Front' },
          { kind: 'videoinput', deviceId: 'cam-2', label: 'Back' },
        ]),
        getUserMedia: vi.fn().mockResolvedValue(stream),
      },
    });
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    await page();

    fireEvent.click(screen.getByRole('button', { name: en.gestures.camera.test }));
    await waitFor(() => expect(screen.getByRole('button', { name: en.gestures.camera.stop })).toBeTruthy());

    // Leaving it running under a changed selection shows device A while the
    // control says B — a picture of the wrong thing is worse than no picture.
    fireEvent.change(screen.getByRole('combobox', { name: en.gestures.camera.device }), { target: { value: 'cam-2' } });
    await waitFor(() => expect(stop).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: en.gestures.camera.test })).toBeTruthy();
  });
});

describe('playback trouble is not camera trouble', () => {
  it('keeps the preview when autoplay is refused, and reports no camera error', async () => {
    // A real browser can refuse autoplay while the stream is perfectly open.
    // Letting that fall into the camera catch would print "the camera could
    // not be opened" over a camera that is working.
    // 🪤 jsdom's own play() neither rejects nor returns a promise, so this has
    // to be stubbed: without it the branch cannot be exercised at all, and a
    // mutation removing its guard survives.
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValue(Object.assign(new Error('gesture required'), { name: 'NotAllowedError' }));
    try {
      const stop = vi.fn();
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          enumerateDevices: vi.fn().mockResolvedValue([{ kind: 'videoinput', deviceId: 'cam-1', label: 'Front' }]),
          getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] } as unknown as MediaStream),
        },
      });
      gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
      await page();

      fireEvent.click(screen.getByRole('button', { name: en.gestures.camera.test }));
      // Still live: the button offers to stop, and nothing was torn down.
      await waitFor(() => expect(screen.getByRole('button', { name: en.gestures.camera.stop })).toBeTruthy());
      expect(stop).not.toHaveBeenCalled();
      // 🚨 And above all: the refusal name is NotAllowedError, which is the
      // very code that means "the system denied the camera". It must not be
      // reported here — the camera was granted.
      expect(screen.queryByText(en.gestures.camera.errDenied)).toBeNull();
      expect(screen.queryByText(en.gestures.camera.errOther)).toBeNull();
    } finally {
      play.mockRestore();
    }
  });
});

describe('the camera must not outlive the page', () => {
  it('stops a stream that arrives after the page is gone', async () => {
    // getUserMedia takes as long as the OS takes. Leaving Settings during it
    // ran the cleanup BEFORE the stream existed, and the camera light stayed
    // on until the app quit.
    const stop = vi.fn();
    let handOver: (s: MediaStream) => void = () => {};
    const pending = new Promise<MediaStream>(res => { handOver = res; });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([{ kind: 'videoinput', deviceId: 'cam-1', label: 'Front' }]),
        getUserMedia: vi.fn().mockReturnValue(pending),
      },
    });
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });

    const { unmount } = render(<GestureSettings />);
    await waitFor(() => expect(allowOption()).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: en.gestures.camera.test }));

    unmount();                                   // the human leaves the page
    handOver({ getTracks: () => [{ stop }] } as unknown as MediaStream);
    await waitFor(() => expect(stop).toHaveBeenCalled());
  });
});

describe('absent is not zero', () => {
  it('says there is no camera only after actually enumerating', async () => {
    setDevices([]);
    await page();
    await waitFor(() => expect(screen.getByText(en.gestures.camera.noneFound)).toBeTruthy());
  });

  it('says it could not ASK when enumeration fails, never that there are none', async () => {
    setDevices(new Error('device enumeration blew up'));
    await page();
    await waitFor(() => expect(screen.getByText(en.gestures.camera.listFailed)).toBeTruthy());
    expect(screen.queryByText(en.gestures.camera.noneFound)).toBeNull();
  });
});

describe('the engine line reflects what is actually running, never the switch alone', () => {
  it('says off when the switch is off, whatever the engine last reported', async () => {
    // A stale 'tracking' status from a just-finished stop() must not outrun
    // the switch it belongs to.
    setGestureEngineStatus({ kind: 'tracking' });
    await page();
    expect(screen.getByText(en.gestures.engine.off)).toBeTruthy();
  });

  // 🎭 Idle is NOT loading. The engine host lives in the primary window only
  // (App.tsx), so in a second window this status never moves: "starting the
  // camera…" over it was a spinner that would never end.
  it('says the engine is not running here while it is idle, never "loading"', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { enabled: true, cameraId: null, sensitivity: 1, assignments: ASSIGNMENTS } });
    await page();
    expect(screen.getByText(en.gestures.engine.idle)).toBeTruthy();
    expect(screen.queryByText(en.gestures.engine.loading)).toBeNull();
  });

  it('reflects the live status once the switch is on', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { enabled: true, cameraId: null, sensitivity: 1, assignments: ASSIGNMENTS } });
    await page();
    act(() => setGestureEngineStatus({ kind: 'loading' }));
    await waitFor(() => expect(screen.getByText(en.gestures.engine.loading)).toBeTruthy());
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    await waitFor(() => expect(screen.getByText(en.gestures.engine.ready)).toBeTruthy());
    act(() => setGestureEngineStatus({ kind: 'grabbing' }));
    await waitFor(() => expect(screen.getByText(en.gestures.engine.grabbingStatus)).toBeTruthy());
    act(() => setGestureEngineStatus({ kind: 'zooming' }));
    await waitFor(() => expect(screen.getByText(en.gestures.engine.zoomingStatus)).toBeTruthy());
  });

  it('names a camera failure with its own sentence, not a generic one', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { enabled: true, cameraId: null, sensitivity: 1, assignments: ASSIGNMENTS } });
    await page();
    act(() => setGestureEngineStatus({ kind: 'camera-error', message: 'gestures.camera.errBusy' }));
    await waitFor(() => expect(screen.getByText(en.gestures.engine.cameraError)).toBeTruthy());
    expect(screen.getByText(en.gestures.camera.errBusy)).toBeTruthy();
  });

  it('no longer carries the BETA badge (out of beta in 1.8.0)', async () => {
    await page();
    expect(screen.queryByText(en.common.beta)).toBeNull();
  });
});

describe('when the settings cannot be read at all', () => {
  it('says so instead of showing a control nobody can trust', async () => {
    gesture().get.mockResolvedValue({ success: false, error: 'BROKEN' });
    render(<GestureSettings />);
    await waitFor(() => expect(screen.getByText(en.gestures.loadFailed)).toBeTruthy());
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});

describe('a locked canvas is said, with its switch (doc 106 §28.3)', () => {
  afterEach(() => { localStorage.removeItem('mnemo_canvas_unlocked'); });

  it('shows the card while the camera is allowed and the canvas locked, and unlocks it', async () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'off');
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    await page();
    expect(screen.getByTestId('gesture-canvas-locked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.gestures.canvasLocked.unlock }));
    expect(localStorage.getItem('mnemo_canvas_unlocked')).toBe('on');
    await waitFor(() => expect(screen.queryByTestId('gesture-canvas-locked')).toBeNull());
  });

  it('says nothing while the camera is blocked, or the canvas already endless', async () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'off');
    await page();
    expect(screen.queryByTestId('gesture-canvas-locked')).toBeNull();
    cleanup();
    localStorage.setItem('mnemo_canvas_unlocked', 'on');
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    await page();
    expect(screen.queryByTestId('gesture-canvas-locked')).toBeNull();
  });
});

describe('a failed camera can be retried from the page', () => {
  it('offers Try again on a failure, and it asks the host', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    await page();
    expect(screen.queryByRole('button', { name: new RegExp(en.gestures.engine.retry) })).toBeNull();
    act(() => setGestureEngineStatus({ kind: 'camera-error', message: 'gestures.camera.errEnded' }));
    const asked = vi.fn();
    window.addEventListener(GESTURE_RETRY_EVENT, asked);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(en.gestures.engine.retry) }));
    window.removeEventListener(GESTURE_RETRY_EVENT, asked);
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe('no Try again over a blocked camera (verifier probe, promoted)', () => {
  it('withholds it while the switch is OFF even if the engine last said camera-error', async () => {
    await page();
    act(() => setGestureEngineStatus({ kind: 'camera-error', message: 'gestures.camera.errEnded' }));
    expect(screen.queryByRole('button', { name: new RegExp(en.gestures.engine.retry) })).toBeNull();
  });
});

describe('the engine line names the scroll', () => {
  it('says the content is scrolling while it is', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true } });
    await page();
    act(() => setGestureEngineStatus({ kind: 'scrolling' }));
    expect(screen.getByText(en.gestures.engine.scrollingStatus)).toBeTruthy();
  });
});

describe('a change made outside the page reaches it (quick button, cheat-sheet cross)', () => {
  type Push = (s: unknown) => void;
  const onChanged = () => (window as unknown as { mnemo: { gesture: { onSettingsChanged: Fn } } }).mnemo.gesture.onSettingsChanged;
  let pushed: Push | null = null;
  beforeEach(() => {
    onChanged().mockImplementation((cb: Push) => { pushed = cb; return () => { pushed = null; }; });
  });
  afterEach(() => { onChanged().mockReturnValue(() => {}); pushed = null; });

  it('shows the camera the quick button just allowed', async () => {
    await page();
    expect(cameraAllowed()).toBe(false);
    act(() => pushed?.({ ...OFF, enabled: true }));
    expect(cameraAllowed()).toBe(true);
  });

  it('the next save from the page keeps what came from outside, never the stale copy', async () => {
    await page();
    act(() => pushed?.({ ...OFF, enabled: true, quickButton: true, hud: false }));
    fireEvent.click(screen.getByTestId('gesture-hud-toggle').querySelector('button') as HTMLElement);
    await waitFor(() => expect(gesture().set).toHaveBeenCalled());
    expect(gesture().set.mock.calls[0]?.[0]).toMatchObject({ enabled: true, quickButton: true, hud: true });
  });

  it('stops listening when the page goes', async () => {
    const { unmount } = render(<GestureSettings />);
    await waitFor(() => expect(allowOption()).toBeTruthy());
    unmount();
    expect(pushed).toBeNull();
  });
});

describe('the hands drawn over the board (2026-10-01)', () => {
  it('a switch turns them on, and the opacity slider appears and saves once', async () => {
    await page();
    expect(screen.queryByTestId('gesture-hands-opacity')).toBeNull();
    fireEvent.click(screen.getByTestId('gesture-hands-toggle').querySelector('button') as HTMLElement);
    await waitFor(() => expect(gesture().set).toHaveBeenCalledTimes(1));
    expect(gesture().set.mock.calls[0]?.[0]).toMatchObject({ handOverlay: true });
    const slider = await screen.findByTestId('gesture-hands-opacity');
    fireEvent.change(slider, { target: { value: '0.5' } });
    fireEvent.change(slider, { target: { value: '0.6' } });
    expect(gesture().set).toHaveBeenCalledTimes(1);
    expect(screen.getByText('60 %')).toBeTruthy();
    fireEvent.pointerUp(slider);
    await waitFor(() => expect(gesture().set).toHaveBeenCalledTimes(2));
    expect(gesture().set.mock.calls[1]?.[0]).toMatchObject({ handOverlay: true, handOverlayOpacity: 0.6 });
  });
});

describe('the size of the hands drawn over the board', () => {
  it('its slider appears with the hands, and saves once when the drag ends', async () => {
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, handOverlay: true, handOverlayOpacity: 0.35, handOverlayScale: 1 } });
    await page();
    const slider = await screen.findByTestId('gesture-hands-scale');
    fireEvent.change(slider, { target: { value: '1.5' } });
    fireEvent.change(slider, { target: { value: '2' } });
    expect(gesture().set).not.toHaveBeenCalled();
    expect(screen.getByText('2.0×')).toBeTruthy();
    fireEvent.pointerUp(slider);
    await waitFor(() => expect(gesture().set).toHaveBeenCalledTimes(1));
    expect(gesture().set.mock.calls[0]?.[0]).toMatchObject({ handOverlayScale: 2 });
  });
});

describe('a taught pose the settings refuse to write (verifier pass, 2026-10-01)', () => {
  it('stays on screen as refused, never as saved', async () => {
    const v = (x: number) => new Array(12).fill(x);
    const close = { space: 'shape-v1', samples: [v(1), v(1), v(1)], center: v(1), radius: 0, createdAt: null };
    gesture().get.mockResolvedValue({ success: true, data: { ...OFF, enabled: true, learned: { close } } });
    gesture().set.mockResolvedValue({ success: false, error: 'disk full' });
    await page();
    fireEvent.click(await screen.findByTestId('gesture-practice-learn'));
    await act(async () => { fireEvent.click(await screen.findByTestId('gesture-learn-forget-close')); });
    expect((await screen.findByTestId('gesture-learn-error')).textContent).toContain(en.gestures.learn.saveRefused);
    expect(screen.queryByTestId('gesture-learn-flash')).toBeNull();
  });
});


describe('reset to a first launch (field report 2026-10-01: « reset complet du module »)', () => {
  it('asks twice, then writes the fresh settings: camera off, no calibration, no taught pose', async () => {
    const v = (x: number) => new Array(12).fill(x);
    const close = { space: 'shape-v1', samples: [v(1), v(1), v(1)], center: v(1), radius: 0, createdAt: null };
    gesture().get.mockResolvedValue({ success: true, data: {
      ...OFF, enabled: true, sensitivity: 2.2, calibration: { pinchClose: 0.03, pinchOpen: 0.06 }, learned: { close },
      assignments: { recenter: 'oneHand', desktopSwitch: 'oneHand', select: 'openHand' },
    } });
    window.localStorage.setItem('mnemo:gesture-quick-button-pos', JSON.stringify({ x: 10, y: 20 }));
    await page();
    fireEvent.click(screen.getByTestId('gesture-reset-button'));
    // The first press only arms.
    expect(gesture().set).not.toHaveBeenCalled();
    expect(screen.getByTestId('gesture-reset-button').textContent).toBe(en.gestures.reset.confirm);
    await act(async () => { fireEvent.click(screen.getByTestId('gesture-reset-button')); });
    await waitFor(() => expect(gesture().set).toHaveBeenCalledTimes(1));
    expect(gesture().set.mock.calls[0]?.[0]).toMatchObject({
      enabled: false, sensitivity: 1, calibration: null, learned: {}, quickButton: false,
      assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
    });
    expect(window.localStorage.getItem('mnemo:gesture-quick-button-pos')).toBeNull();
    expect(await screen.findByTestId('gesture-reset-done')).toBeTruthy();
    expect(cameraAllowed()).toBe(false);
  });

  it('a refused write says it was not reset', async () => {
    gesture().set.mockResolvedValue({ success: false, error: 'DISK_FULL' });
    await page();
    fireEvent.click(screen.getByTestId('gesture-reset-button'));
    await act(async () => { fireEvent.click(screen.getByTestId('gesture-reset-button')); });
    expect(await screen.findByTestId('gesture-reset-failed')).toBeTruthy();
    expect(screen.queryByTestId('gesture-reset-done')).toBeNull();
  });

  it('the remap and the gesture list are gone from the page', async () => {
    await page();
    expect(screen.queryByText(en.gestures.hud.pan)).toBeNull();
    expect(screen.queryByRole('radio', { name: /open hand/i })).toBeNull();
  });
});

describe('the two tabs (2026-10-23)', () => {
  afterEach(() => { cleanup(); localStorage.clear(); });

  it('a link with a tab opens that tab, over the one last picked', async () => {
    const { openSettingsAt } = await import('../../../lib/settingsDeepLink');
    localStorage.setItem('mnemo:gesture_settings_tab', 'board');
    openSettingsAt({ page: 'gestures', tab: 'camera' });
    await page();
    expect(document.getElementById('gestures-panel-camera')).not.toHaveAttribute('hidden');
    expect(document.getElementById('gestures-panel-board')).toHaveAttribute('hidden');
  });

  it('a link that arrives while the page is open switches the tab', async () => {
    const { openSettingsAt } = await import('../../../lib/settingsDeepLink');
    localStorage.setItem('mnemo:gesture_settings_tab', 'camera');
    await page();
    act(() => { openSettingsAt({ page: 'gestures', tab: 'board' }); });
    expect(document.getElementById('gestures-panel-board')).not.toHaveAttribute('hidden');
  });
});
