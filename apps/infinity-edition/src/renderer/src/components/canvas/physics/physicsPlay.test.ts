// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * physicsPlay.test.ts — play mode, and the background taking the gestures
 * only while it is on and only when no window is fullscreen.
 */
import { describe, it, expect, afterEach, vi, onTestFinished } from 'vitest';
import { isPhysicsPlaying, setPhysicsPlaying, subscribePhysicsPlay, markPhysicsBackdropMounted } from './physicsPlay';
import {
  registerGestureClient, setBackgroundGestureSurface, frontGestureClient, sendGesture,
} from '../gesture/gestureClients';

afterEach(() => {
  setPhysicsPlaying(false);
  setBackgroundGestureSurface(null);
});

describe('play mode switch', () => {
  it('is off until asked for', () => {
    expect(isPhysicsPlaying()).toBe(false);
  });

  it('🚨 refuses to play with no scene on screen, and SAYS so (false)', () => {
    const cb = vi.fn();
    const off = subscribePhysicsPlay(cb);
    expect(setPhysicsPlaying(true)).toBe(false);
    expect(isPhysicsPlaying()).toBe(false);
    off();
    expect(cb).not.toHaveBeenCalled();
  });

  it('a scene that leaves the screen takes the permission with it', () => {
    const unmark = markPhysicsBackdropMounted();
    unmark();
    expect(setPhysicsPlaying(true)).toBe(false);
  });

  it('announces a change once, and never a repeat', () => {
    const unmark = markPhysicsBackdropMounted();
    onTestFinished(unmark);
    const cb = vi.fn();
    const off = subscribePhysicsPlay(cb);
    setPhysicsPlaying(true);
    setPhysicsPlaying(true);
    setPhysicsPlaying(false);
    off();
    setPhysicsPlaying(true);
    expect(cb.mock.calls).toEqual([[true], [false]]);
  });
});

describe('the background as gesture client', () => {
  it('🚨 takes the gestures only while it is named the surface', () => {
    const receive = vi.fn(() => true);
    const off = registerGestureClient('background:physics', { takes: ['zoom'], receive });
    try {
      // Registered but not in front: the board keeps the gesture.
      expect(sendGesture({ kind: 'zoom', factor: 2 })).toBeNull();
      setBackgroundGestureSurface('background:physics');
      expect(sendGesture({ kind: 'zoom', factor: 2 })).toBe(true);
      setBackgroundGestureSurface(null);
      expect(frontGestureClient()).toBeNull();
    } finally {
      off();
    }
    expect(receive).toHaveBeenCalledTimes(1);
  });
});
