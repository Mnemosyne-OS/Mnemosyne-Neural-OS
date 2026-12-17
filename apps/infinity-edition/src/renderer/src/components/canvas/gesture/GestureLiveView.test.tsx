// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureLiveView.test.tsx — the preview shows the camera that arrives AFTER
 * the view mounted, and the one that comes back after a camera switch.
 *
 * The bug it pins: the `<video>` is only rendered once a stream exists, and
 * the stream used to be assigned to the element in the same tick that first
 * rendered it — so the element mounted with no `srcObject` and nothing ever
 * attached it: a black preview under "camera live".
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import GestureLiveView from './GestureLiveView';
import { publishGestureDebugStream, publishGestureDebugFrame } from './gestureDebugStatus';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

function fakeStream(): MediaStream {
  return { id: `s-${Math.random()}`, getTracks: () => [] } as unknown as MediaStream;
}

beforeEach(() => {
  publishGestureDebugStream(null);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
});

afterEach(() => {
  publishGestureDebugStream(null);
  vi.restoreAllMocks();
});

describe('GestureLiveView', () => {
  it('attaches a stream published after mount to the video it then renders', () => {
    const { container } = render(<GestureLiveView />);
    expect(container.querySelector('video')).toBeNull();
    const stream = fakeStream();
    act(() => { publishGestureDebugStream(stream); });
    const video = container.querySelector('video') as HTMLVideoElement | null;
    expect(video).not.toBeNull();
    expect(video!.srcObject).toBe(stream);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it('attaches the camera that comes back after a switch (stream → null → new stream)', () => {
    const first = fakeStream();
    publishGestureDebugStream(first);
    const { container } = render(<GestureLiveView />);
    expect((container.querySelector('video') as HTMLVideoElement).srcObject).toBe(first);

    act(() => { publishGestureDebugStream(null); });
    expect(container.querySelector('video')).toBeNull();

    const second = fakeStream();
    act(() => { publishGestureDebugStream(second); });
    expect((container.querySelector('video') as HTMLVideoElement).srcObject).toBe(second);
  });

  it('survives a play() that returns nothing (jsdom, older engines)', () => {
    (HTMLMediaElement.prototype.play as ReturnType<typeof vi.fn>).mockImplementation(() => undefined);
    const { container } = render(<GestureLiveView />);
    expect(() => act(() => { publishGestureDebugStream(fakeStream()); })).not.toThrow();
    expect(container.querySelector('video')).not.toBeNull();
  });
});

describe('the readout names the pose and the thumb-to-middle distance (2026-10-01)', () => {
  const hand = (over: Partial<import('./gestureIntent').HandSample>) =>
    ({ x: 0.5, y: 0.5, confidence: 0.9, pinch: 0.2, middlePinch: 0.031, ...over });
  const show = (over: Partial<import('./gestureIntent').HandSample>) => {
    act(() => { publishGestureDebugStream(fakeStream()); });
    act(() => { publishGestureDebugFrame({ t: 0, hands: [hand(over)], pinchClose: 0.045, pinchOpen: 0.075 }); });
  };
  beforeEach(() => setLang('en'));

  it('prints the thumb-to-middle distance the snap reads', () => {
    render(<GestureLiveView />);
    show({});
    expect(screen.getByText(new RegExp(`${en.gestures.test.middle} 0\.031`))).toBeTruthy();
  });

  it('three fingers, the V, none, and could not tell are four different words', () => {
    render(<GestureLiveView />);
    const pose = () => screen.getByTestId('gesture-live-pose').textContent;
    show({ threeFingers: true, twoFingers: false });
    expect(pose()).toBe(en.gestures.test.poseThree);
    show({ threeFingers: false, twoFingers: true });
    expect(pose()).toBe(en.gestures.test.poseV);
    show({ threeFingers: false, twoFingers: false });
    expect(pose()).toBe(en.gestures.test.poseNone);
    show({ threeFingers: null, twoFingers: false });
    expect(pose()).toBe(en.gestures.test.poseUnknown);
  });
});
