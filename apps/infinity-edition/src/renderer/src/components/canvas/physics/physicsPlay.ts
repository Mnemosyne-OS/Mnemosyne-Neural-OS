// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * physicsPlay — the "play with the background" switch (EXPERIMENTAL).
 *
 * The physics backdrop is a background layer like the grid: by default it
 * moves but takes nothing, so the board keeps every click and every gesture.
 * Play mode is the one state where the background takes the input instead:
 * the windows fade and let the pointer through, the mouse and the hand reach
 * the scene, and Escape gives the board back.
 *
 * 🚨 Asked for, never entered on its own. A layer that grabbed the pointer
 * because it happened to be on would steal the pan of the whole board.
 *
 * This module holds no React and imports nothing heavy: the settings page and
 * the plane menu flip the switch, the lazy backdrop chunk listens.
 *
 * @module components/canvas/physics/physicsPlay
 */

export const PHYSICS_PLAY_EVENT = 'mnemo:physics-play';

let playing = false;
/** How many physics backdrops are mounted (0 or 1 in practice). */
let mounted = 0;

/**
 * The backdrop says it is on screen. 🚨 Without it, play mode has no scene to
 * hand the input to: the light (performance) mode strips heavy layers, and a
 * play button that then did nothing read as a dead control (field 2026-10-03,
 * « rien ne se passe »). Returns the unmark function.
 */
export function markPhysicsBackdropMounted(): () => void {
  mounted += 1;
  return () => { mounted = Math.max(0, mounted - 1); };
}

/** Whether a physics scene is on screen to be played with. */
export function isPhysicsBackdropMounted(): boolean {
  return mounted > 0;
}

/** Whether the background currently takes the input. */
export function isPhysicsPlaying(): boolean {
  return playing;
}

/**
 * Enter or leave play mode. A no-op that repeats the current state does not
 * announce anything.
 * @returns false when asked to play while no scene is on screen (nothing
 *   changed, and the caller must SAY why), true otherwise.
 */
export function setPhysicsPlaying(on: boolean): boolean {
  if (on && mounted === 0) return false;
  if (playing === on) return true;
  playing = on;
  window.dispatchEvent(new CustomEvent(PHYSICS_PLAY_EVENT, { detail: { playing: on } }));
  return true;
}

/** Fired when a request to play was refused (no scene on screen). */
export const PHYSICS_PLAY_REFUSED_EVENT = 'mnemo:physics-play-refused';

/**
 * The `data-nav-item` id of the play button next to the gesture button. The
 * gesture engine's dock hit-test reads that attribute, so a pinch held on the
 * button toggles play mode like a click does (gestureEngine.confirmSelect).
 */
export const PHYSICS_PLAY_NAV_ITEM = 'physics:play';

/**
 * Flip play mode: the one path of the play button's click AND of the pinch
 * held on it. A refusal is announced (PHYSICS_PLAY_REFUSED_EVENT) so the
 * button can say why, whichever of the two asked.
 * @returns whether play mode is now on.
 */
export function togglePhysicsPlaying(): boolean {
  if (playing) { setPhysicsPlaying(false); return false; }
  if (!setPhysicsPlaying(true)) {
    window.dispatchEvent(new CustomEvent(PHYSICS_PLAY_REFUSED_EVENT));
    return false;
  }
  return true;
}

/** Subscribe to play-mode changes. Returns the unsubscribe. */
export function subscribePhysicsPlay(cb: (on: boolean) => void): () => void {
  const onEvent = () => cb(playing);
  window.addEventListener(PHYSICS_PLAY_EVENT, onEvent);
  return () => window.removeEventListener(PHYSICS_PLAY_EVENT, onEvent);
}
