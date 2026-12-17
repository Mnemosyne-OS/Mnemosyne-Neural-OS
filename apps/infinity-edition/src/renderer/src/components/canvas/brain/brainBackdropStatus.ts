// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brainBackdropStatus — what the brain backdrop is actually doing right now.
 *
 * The backdrop writes, Settings › Appearance reads. Without it the quality
 * control would show what was ASKED (auto) and never what runs (lite, because
 * the GPU is integrated; or nothing, because WebGL is missing) — a control
 * with no observable effect reads as dead.
 *
 * Imported only by the lazy backdrop and the lazy settings page: never from
 * the boot graph.
 *
 * @module components/canvas/brain/brainBackdropStatus
 */
import type { BrainBackdropStatus } from '@mnemosyne_os/avatar/brainBackdropModel';

let current: BrainBackdropStatus = { state: 'off' };
const listeners = new Set<() => void>();

/** The last status the backdrop wrote (a stable object, for useSyncExternalStore). */
export function getBrainBackdropStatus(): BrainBackdropStatus {
  return current;
}

/** Written by the backdrop only. Every write wakes every reader. */
export function setBrainBackdropStatus(next: BrainBackdropStatus): void {
  current = next;
  for (const fn of listeners) fn();
}

/** Returns the unsubscribe. */
export function subscribeBrainBackdropStatus(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/**
 * The settings line, as locale keys: the sentence, and the keys of the tier
 * and of the reason it names. A frame rate appears only once one was measured.
 */
export interface StatusLine {
  key: string;
  tierKey?: string;
  reasonKey?: string;
  fps?: number;
}

/** The status line for a status: still and paused are said before any rate. */
export function describeStatus(s: BrainBackdropStatus): StatusLine {
  if (s.state === 'off') return { key: 'appearance.brain.statusOff' };
  if (s.state === 'no-webgl') return { key: 'appearance.brain.statusNoWebgl' };
  const tierKey = s.tier === 'full' ? 'appearance.brain.tierFull' : 'appearance.brain.tierLite';
  const reasonKey = `appearance.brain.reason.${s.reason}`;
  if (s.still) return { key: 'appearance.brain.statusStill', tierKey, reasonKey };
  if (s.paused) return { key: 'appearance.brain.statusPaused', tierKey, reasonKey };
  if (s.fps === null) return { key: 'appearance.brain.statusMeasuring', tierKey, reasonKey };
  return { key: 'appearance.brain.statusRunning', tierKey, reasonKey, fps: Math.round(s.fps) };
}
