// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbAudioState — tells the cartridges on the board when the orb is using
 * the room's sound, so a cartridge that plays audio can lower it (field
 * 2026-10-13: MnemoPlayer's music reached the orb's microphone and Whisper
 * sent « Sous-titrage », « L'Anse L'Anse » and Portuguese to the chat).
 *
 * The orb CALLS this at its own transitions; nothing here is a hook, so no
 * component mounted while the app runs changes shape:
 *  - `orbAudioActive(owner)` when the microphone is about to open or the orb's
 *    spoken answer starts;
 *  - `orbAudioIdle(owner)` when a turn ends without listening again, when the
 *    orb closes, and when it unmounts.
 *
 * Each change is posted as `MNEMO_ORB_STATE { active }` to every cartridge
 * iframe of THIS document (the ones that carry `data-mnemo-cartridge`), read
 * at send time: a frame removed from the board is simply not found.
 *
 * Rules:
 *  - 🚨 a cartridge is never left lowered for ever: each `active` call (re)arms
 *    a safety timer that releases its owner after SAFETY_MS of silence from it.
 *  - `idle` is ALWAYS posted, even when nothing was active here: a redundant
 *    `false` is harmless and it heals a `true` a frame missed or kept.
 *  - several orbs (the overlay and the chat's inline one) each own their part;
 *    the board stays lowered while ANY of them is active.
 *
 * ⚠️ A cartridge detached into its own window is another document: it is not
 * reached from here.
 *
 * @module lib/orbAudioState
 */
import { getTargetOrigin } from '../hooks/usePluginBridge';

export const ORB_STATE_MESSAGE = 'MNEMO_ORB_STATE';
/** The attribute every cartridge iframe carries (PluginWidget, PluginStandaloneHost). */
export const CARTRIDGE_FRAME_ATTR = 'data-mnemo-cartridge';
/** Longest an owner keeps the board lowered without saying it again. */
export const SAFETY_MS = 120_000;

/** Owner → its safety timer. Non-empty = the board is lowered. */
const owners = new Map<string, ReturnType<typeof setTimeout>>();

function post(active: boolean): void {
  let frames: NodeListOf<HTMLIFrameElement>;
  try {
    frames = document.querySelectorAll<HTMLIFrameElement>(`iframe[${CARTRIDGE_FRAME_ATTR}]`);
  } catch (err) {
    console.warn('[orb-audio] cartridge frames could not be listed', err);
    return;
  }
  frames.forEach((frame) => {
    const win = frame.contentWindow;
    if (!win) return;
    try {
      win.postMessage({ type: ORB_STATE_MESSAGE, active }, getTargetOrigin(frame));
    } catch (err) {
      // One frame refusing (navigated away, origin changed) must not stop the others.
      console.warn('[orb-audio] a cartridge frame refused the orb state', err);
    }
  });
}

/** Is any orb using the sound right now? */
export function isOrbAudioActive(): boolean {
  return owners.size > 0;
}

/** The orb opens its microphone or starts speaking. Re-arms the owner's safety timer. */
export function orbAudioActive(owner: string): void {
  const prev = owners.get(owner);
  if (prev !== undefined) clearTimeout(prev);
  owners.set(owner, setTimeout(() => {
    console.warn(`[orb-audio] ${owner} stayed active ${SAFETY_MS / 1000}s without a word — the cartridges get their sound back`);
    orbAudioIdle(owner);
  }, SAFETY_MS));
  // Posted on every call, not only the first: a cartridge that loaded during
  // a long conversation is lowered at the next turn. A duplicate is harmless.
  post(true);
}

/** The orb is done with the sound (turn over, closed, unmounted). */
export function orbAudioIdle(owner: string): void {
  const prev = owners.get(owner);
  if (prev !== undefined) clearTimeout(prev);
  owners.delete(owner);
  // Another orb still listening keeps the board lowered; otherwise always say it.
  if (owners.size === 0) post(false);
}

/** Tests only. */
export function __resetOrbAudioForTests(): void {
  owners.forEach((timer) => clearTimeout(timer));
  owners.clear();
}
