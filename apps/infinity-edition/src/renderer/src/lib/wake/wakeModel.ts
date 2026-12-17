// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * wakeModel — the wake listener's decisions, pure (doc 165 §6-7).
 *
 * Whether the listener may hold the microphone right now, and in which words
 * to say why not. The listener (`wakeListener.ts`) reads the facts; this file
 * only decides, so every rule is testable without a microphone.
 *
 * @module lib/wake/wakeModel
 */

/** The label the wake listener opens its microphone with (`openMic`, the title-bar light). */
export const WAKE_MIC = 'wake';

/**
 * Why the listener is not holding the microphone. One reason, the first that
 * applies, in the order a person can do something about it.
 *
 * - `off`: the switch in Settings is off.
 * - `notInstalled`: the engine is not on this machine yet.
 * - `failed`: the engine is installed and did not start; its code is shown.
 * - `noStt`: no transcription engine, so the name could never be confirmed.
 * - `cloudStt`: the orb transcribes on the cloud. 🚨 Rule 2: the confirmation
 *   would send the sentence to a provider before the name is checked.
 * - `noName`: the engine knows none of the name's spellings (doc 165 §12, test 1).
 * - `locked`: the machine is locked or asleep (doc 165 §6).
 * - `yielded`: another owner holds the microphone (doc 165 §7, point 1).
 */
export type WakeBlock =
  | 'off' | 'notInstalled' | 'failed' | 'noStt' | 'cloudStt' | 'noName' | 'locked' | 'held' | 'yielded';

/**
 * What the listener knows. One window holds it: WakeHost is mounted in the
 * primary window only, and main refuses a second owner (NOT_OWNER).
 */
export interface WakeFacts {
  enabled: boolean;
  /** null = not asked yet: the listener waits, it does not refuse. */
  installed: boolean | null;
  failed: boolean;
  /** The orb's transcription engine, as `resolveEngine()` answers; undefined = not asked yet. */
  stt: 'stream' | 'local' | 'cloud' | null | undefined;
  /** The phrases the engine said it listens for. null = not configured yet. */
  names: readonly string[] | null;
  locked: boolean;
  /** The app holds the wake word off itself (a live dub, doc 217 §9.4). */
  held: boolean;
  /** Labels of every microphone open in this window, the wake listener's own included. */
  openMics: readonly string[];
}

/**
 * The reason the listener must not hold the microphone, `null` when it may,
 * or `'pending'` while a fact is still being asked (installed, stt). 🎭
 * Pending is not a refusal: a page that says « not installed » before it has
 * asked is the app inventing a missing engine.
 */
export function wakeBlock(f: WakeFacts): WakeBlock | 'pending' | null {
  if (!f.enabled) return 'off';
  if (f.installed === null) return 'pending';
  if (!f.installed) return 'notInstalled';
  if (f.failed) return 'failed';
  if (f.stt === undefined) return 'pending';
  if (f.stt === null) return 'noStt';
  if (f.stt === 'cloud') return 'cloudStt';
  if (f.names !== null && f.names.length === 0) return 'noName';
  if (f.locked) return 'locked';
  if (f.held) return 'held';
  if (otherMicOwners(f.openMics).length > 0) return 'yielded';
  return null;
}

/** The microphones held by someone other than the wake listener. */
export function otherMicOwners(labels: readonly string[]): string[] {
  return labels.filter(l => l !== WAKE_MIC);
}

/** What the orb's own transcription says about a wake (doc 165 §4, stage 3). */
export type WakeVerdict =
  /**
   * The name opens the sentence: `rest` is what follows it ('' = the name alone),
   * `sentence` what the orb receives (the name written right, then `rest`).
   */
  | { kind: 'confirmed'; rest: string; sentence: string }
  /** Something was said, and it does not open with the name: a false wake. */
  | { kind: 'notFirst' }
  /** The transcription came back empty: nothing to confirm, a false wake too. */
  | { kind: 'empty' };

/**
 * Turns the orb's transcript of the woken sentence into a verdict, with a
 * tolerant reading of the name (`opening`, wakeNameMatch). The sentence handed
 * on writes the name RIGHT, so the router reads it exactly as if the person had
 * opened the orb and said it (doc 165 §5).
 */
export function wakeVerdict(
  transcript: string,
  opening: (text: string) => { rest: string; sentence?: string } | null,
): WakeVerdict {
  const text = transcript.trim();
  if (!text) return { kind: 'empty' };
  const hit = opening(text);
  return hit ? { kind: 'confirmed', rest: hit.rest.trim(), sentence: hit.sentence ?? text } : { kind: 'notFirst' };
}
