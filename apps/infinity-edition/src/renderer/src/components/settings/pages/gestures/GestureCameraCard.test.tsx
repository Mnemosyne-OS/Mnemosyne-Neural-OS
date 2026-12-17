// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureCameraCard.test.tsx — a stream that arrives for a test that is over.
 *
 * `getUserMedia` takes as long as the OS takes, and `testing` only became true
 * AFTER it answered. So everything that ran `stopTest()` while it pended — a
 * second press, "Blocked", another device picked — stopped a stream that did
 * not exist yet, and the one that then arrived was kept: a live preview under
 * "Blocked", a picture of the wrong device, or two streams with the first
 * orphaned and the camera light on until the app quit. GestureSettings.test
 * already covers the page being LEFT during the wait; this file covers the
 * three exits that keep the card on screen.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import GestureCameraCard from './GestureCameraCard';
import { setLang } from '../../../../i18n/useI18n';
import en from '../../../../i18n/locales/en.json';

type Fn = ReturnType<typeof vi.fn>;

/** A camera the OS has not answered for yet, plus the hand that answers it. */
function pendingCamera() {
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
  let resolve!: (s: MediaStream) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<MediaStream>((res, rej) => { resolve = res; reject = rej; });
  return { stop, stream, promise, resolve, reject };
}

function setMediaDevices(getUserMedia: Fn) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: vi.fn().mockResolvedValue([
        { kind: 'videoinput', deviceId: 'cam-1', label: 'Front' },
        { kind: 'videoinput', deviceId: 'cam-2', label: 'Back' },
      ]),
      getUserMedia,
    },
  });
}

const testBtn = () => screen.getByRole('button', { name: en.gestures.camera.test });
const stopBtn = () => screen.queryByRole('button', { name: en.gestures.camera.stop });

function card(enabled = true, cameraId: string | null = null) {
  return (
    <GestureCameraCard
      enabled={enabled}
      cameraId={cameraId}
      onEnabledChange={vi.fn()}
      onCameraChange={vi.fn()}
      saveErr={null}
    />
  );
}

beforeEach(() => { setLang('en'); });
afterEach(() => { cleanup(); });

describe('a test that was stopped while the OS was still answering', () => {
  it('opens ONE stream on a double press, and holds the button meanwhile', async () => {
    const cam = pendingCamera();
    const getUserMedia = vi.fn().mockReturnValue(cam.promise);
    setMediaDevices(getUserMedia);
    render(card());
    await waitFor(() => expect(screen.getByRole('combobox')).toBeTruthy());

    // Both presses inside ONE act scope: React has not redrawn between them,
    // so the button is still enabled for the second — the case the ref guard
    // exists for. Two separate fireEvent.click calls would flush in between
    // and the `disabled` attribute alone would hold, proving nothing.
    act(() => { const b = testBtn(); b.click(); b.click(); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await waitFor(() => expect((testBtn() as HTMLButtonElement).disabled).toBe(true));

    await act(async () => { cam.resolve(cam.stream); });
    await waitFor(() => expect(stopBtn()).toBeTruthy());
    expect(cam.stop).not.toHaveBeenCalled();  // the one stream is the live preview
  });

  it('closes a stream that arrives after the camera was BLOCKED', async () => {
    const cam = pendingCamera();
    setMediaDevices(vi.fn().mockReturnValue(cam.promise));
    const view = render(card(true));
    await waitFor(() => expect(screen.getByRole('combobox')).toBeTruthy());
    fireEvent.click(testBtn());

    view.rerender(card(false));               // "Blocked" pressed during the wait
    await act(async () => { cam.resolve(cam.stream); });

    // 🎭 No preview under "Blocked": the late stream is stopped, not kept.
    await waitFor(() => expect(cam.stop).toHaveBeenCalled());
    expect(stopBtn()).toBeNull();
    expect((testBtn() as HTMLButtonElement).disabled).toBe(true);   // blocked, not pending
  });

  it('closes a stream that arrives after another device was picked', async () => {
    const cam = pendingCamera();
    setMediaDevices(vi.fn().mockReturnValue(cam.promise));
    render(card(true, 'cam-1'));
    await waitFor(() => expect(screen.getByRole('combobox')).toBeTruthy());
    fireEvent.click(testBtn());

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'cam-2' } });
    await act(async () => { cam.resolve(cam.stream); });

    // A picture of device A under a control that says B is worse than none.
    await waitFor(() => expect(cam.stop).toHaveBeenCalled());
    expect(stopBtn()).toBeNull();
    // And the button is free again for the device that was picked.
    await waitFor(() => expect((testBtn() as HTMLButtonElement).disabled).toBe(false));
  });

  it('does not let an abandoned refusal close the test that replaced it', async () => {
    const first = pendingCamera();
    const second = pendingCamera();
    const getUserMedia = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    setMediaDevices(getUserMedia);
    render(card(true, 'cam-1'));
    await waitFor(() => expect(screen.getByRole('combobox')).toBeTruthy());
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    fireEvent.click(testBtn());                                          // test 1 pends
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'cam-2' } }); // stopped
    await waitFor(() => expect((testBtn() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(testBtn());                                          // test 2 pends
    expect(getUserMedia).toHaveBeenCalledTimes(2);

    // The OS refuses test 1 late, then grants test 2.
    await act(async () => { first.reject(Object.assign(new Error('busy'), { name: 'NotReadableError' })); });
    await act(async () => { second.resolve(second.stream); });

    await waitFor(() => expect(stopBtn()).toBeTruthy());
    expect(second.stop).not.toHaveBeenCalled();
    // The stale refusal is not printed over a camera that is working.
    expect(screen.queryByText(en.gestures.camera.errBusy)).toBeNull();
  });
});

describe('a camera test the OS never answers', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('gives the button back with a timeout sentence, and stops a stream that arrives late', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const cam = pendingCamera();
    setMediaDevices(vi.fn().mockReturnValue(cam.promise));
    render(card());
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    act(() => { testBtn().click(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByText(en.gestures.camera.errTimeout)).toBeTruthy();
    expect((testBtn() as HTMLButtonElement).disabled).toBe(false);

    await act(async () => { cam.resolve(cam.stream); await vi.advanceTimersByTimeAsync(0); });
    expect(cam.stop).toHaveBeenCalled();
  });
});
