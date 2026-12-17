// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhysicsPlayButton.test.tsx — the button beside the hand: shown only with
 * the physics layer, reachable by the gesture hit-test, never mute.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import PhysicsPlayButton from './PhysicsPlayButton';
import {
  isPhysicsPlaying, setPhysicsPlaying, markPhysicsBackdropMounted, togglePhysicsPlaying, PHYSICS_PLAY_NAV_ITEM,
} from './physicsPlay';

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  localStorage.setItem('mnemo_perf_mode', 'off');
});
afterEach(() => {
  cleanup();
  setPhysicsPlaying(false);
  localStorage.removeItem('mnemo_background');
  localStorage.removeItem('mnemo_perf_mode');
});

describe('physics play button', () => {
  it('is absent while the physics layer is not chosen', () => {
    localStorage.setItem('mnemo_background', JSON.stringify(['grid']));
    render(<PhysicsPlayButton size={48} />);
    expect(screen.queryByTestId('physics-play-button')).toBeNull();
  });

  it('🚨 carries the id the gesture hit-test reads, so a held pinch presses it', () => {
    localStorage.setItem('mnemo_background', JSON.stringify(['physics']));
    render(<PhysicsPlayButton size={48} />);
    expect(screen.getByTestId('physics-play-button').getAttribute('data-nav-item')).toBe(PHYSICS_PLAY_NAV_ITEM);
  });

  it('toggles play mode in and out when a scene is on screen', () => {
    localStorage.setItem('mnemo_background', JSON.stringify(['physics']));
    const unmark = markPhysicsBackdropMounted();
    try {
      render(<PhysicsPlayButton size={48} />);
      fireEvent.click(screen.getByTestId('physics-play-button'));
      expect(isPhysicsPlaying()).toBe(true);
      expect(screen.getByTestId('physics-play-button').getAttribute('aria-checked')).toBe('true');
      fireEvent.click(screen.getByTestId('physics-play-button'));
      expect(isPhysicsPlaying()).toBe(false);
    } finally {
      unmark();
    }
  });

  it('🚨 says why when there is no scene, for a click AND for the gesture path', () => {
    localStorage.setItem('mnemo_background', JSON.stringify(['physics']));
    render(<PhysicsPlayButton size={48} />);
    fireEvent.click(screen.getByTestId('physics-play-button'));
    expect(screen.getByTestId('physics-play-refused').textContent).toMatch(/not on screen/);
    cleanup();
    render(<PhysicsPlayButton size={48} />);
    act(() => { togglePhysicsPlaying(); });
    expect(screen.getByTestId('physics-play-refused')).toBeTruthy();
  });

  it('names the light mode when that is what strips the scene', () => {
    localStorage.setItem('mnemo_background', JSON.stringify(['physics']));
    localStorage.setItem('mnemo_perf_mode', 'on');
    render(<PhysicsPlayButton size={48} />);
    fireEvent.click(screen.getByTestId('physics-play-button'));
    expect(screen.getByTestId('physics-play-refused').textContent).toMatch(/Light mode/);
  });
});
