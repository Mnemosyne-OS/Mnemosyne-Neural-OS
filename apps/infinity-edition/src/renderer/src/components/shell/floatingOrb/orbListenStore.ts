// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbListenStore — the orb's continuous listen, as one fact for the window
 * (doc 31 §14).
 *
 * Tony, 2026-10-15: an icon under the ring that listens, records and
 * transcribes on its own, without stopping, until the person turns it off, and
 * the words land in a note of their own.
 *
 * The icon only flips this store. The listening itself runs in
 * OrbListenEngine, mounted on the board whatever window or desktop is shown
 * (GuardEngine's pattern): the called orb is unmounted as soon as the board has
 * a window, and the note this listen opens IS a window, so an engine inside
 * the orb would die the instant its note appeared.
 *
 * - `starting`: asked for, the microphone is not live yet.
 * - `listening`: the microphone is live, each sentence is added to the note.
 * - `failed`: it stopped on its own, and `error` says why. It stays on screen
 *   until the person presses the icon (which puts it away) or a conversation opens.
 *
 * Module state and not React state: the orb and the engine are two separate
 * trees. Per window, like the microphone registry it stands next to.
 *
 * @module shell/floatingOrb/orbListenStore
 */
import { useSyncExternalStore } from 'react';

export type OrbListenPhase = 'off' | 'starting' | 'listening' | 'failed';

/** Why it stopped on its own: a key under `voice.listenNote.error`, and its values. */
export interface OrbListenError { key: string; params?: Record<string, string> }

export interface OrbListenState {
  phase: OrbListenPhase;
  /** The note being written, once it exists. */
  notePath: string | null;
  /** Sentences written into it. */
  lines: number;
  error: OrbListenError | null;
  /**
   * Main says new vectorisations are held while the listen runs (doc 31
   * §14.6). Main's word, never the engine's request: a pause that was asked
   * for and refused is not said.
   */
  backgroundPaused: boolean;
  /** What is listened to (doc 31 §14.7): written into the note, null for none. */
  source: OrbListenSource | null;
}

/** A source as the note carries it: its name and its icon key. */
export interface OrbListenSource { name: string; icon: string }

/**
 * Who turned it off: the person, a conversation that took the microphone, the
 * title bar's cut, or another window that took the sidecar's one stream (doc 31 §14.14).
 */
export type OrbListenStopReason = 'person' | 'conversation' | 'micCut' | 'otherWindow';

const OFF: OrbListenState = { phase: 'off', notePath: null, lines: 0, error: null, backgroundPaused: false, source: null };

let state: OrbListenState = OFF;
const listeners = new Set<() => void>();
/** Told each time a listen is asked for: the edge into `starting`, never the phase. */
const requestedListeners = new Set<() => void>();

/**
 * How long « starting » may last before it is said lost: the engine is a lazy
 * chunk, and one that never loads (or dies loading) would leave the icon on
 * « L'écoute démarre… » for ever, the store waiting on nobody.
 */
export const LISTEN_STARTING_CEILING_MS = 90_000;
let startingTimer: ReturnType<typeof setTimeout> | null = null;
function clearStarting(): void {
  if (startingTimer !== null) { clearTimeout(startingTimer); startingTimer = null; }
}

/**
 * One line in main's journal (`main-<day>.log`). A renderer console line never
 * reaches it (doc 31), and the night of 2026-10-16 the journal could not say
 * who had stopped a listen: every start, stop and stop-on-its-own goes there.
 */
export function journalOrbListen(line: string): void {
  try {
    window.mnemo?.logs?.note?.(`[orb-listen] ${line}`);
  } catch (err) {
    console.warn('[orb-listen] journal line lost:', line, err instanceof Error ? err.message : err);
  }
}

function set(next: OrbListenState): void {
  if (next.phase !== 'starting') clearStarting();
  state = next;
  for (const cb of listeners) cb();
}

/** The current state: the same object until something changes (useSyncExternalStore). */
export function orbListenState(): OrbListenState {
  return state;
}

export function subscribeOrbListen(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/**
 * Calls `cb` each time a listen is ASKED for, from whatever row (doc 31
 * §14.14). A conversation ends on this edge, never on the phase: `starting`
 * lasts until the microphone is live (the note is made first), and a
 * conversation opened in those seconds read « a listen is starting », ended
 * itself, and the press that opened it did nothing at all.
 */
export function onOrbListenRequested(cb: () => void): () => void {
  requestedListeners.add(cb);
  return () => { requestedListeners.delete(cb); };
}

/**
 * Asks for the listen, of `source` when one is chosen. A failed one is retried;
 * one already asked for is left alone. A new request tells every
 * `onOrbListenRequested` subscriber, synchronously, once the state is set.
 */
export function requestOrbListen(source: OrbListenSource | null = null): void {
  if (state.phase === 'starting' || state.phase === 'listening') return;
  journalOrbListen(source ? `asked for (source: ${source.name})` : 'asked for');
  set({ ...OFF, phase: 'starting', source });
  clearStarting();
  startingTimer = setTimeout(() => {
    startingTimer = null;
    if (state.phase === 'starting') failOrbListen({ key: 'lost' });
  }, LISTEN_STARTING_CEILING_MS);
  // One subscriber that throws must not skip the next one: each is a
  // conversation to end, and a skipped one keeps its microphone.
  for (const cb of [...requestedListeners]) {
    try {
      cb();
    } catch (err) {
      console.error('[orb-listen] a conversation could not be told a listen was asked for:', err instanceof Error ? err.message : err);
    }
  }
}

/** Changes what the running listen hears: the note is rewritten with it. Off, it does nothing. */
export function setOrbListenSource(source: OrbListenSource | null): void {
  if (state.phase !== 'starting' && state.phase !== 'listening') return;
  if (state.source?.name === source?.name && state.source?.icon === source?.icon) return;
  journalOrbListen(`source: ${source ? source.name : 'none'}`);
  set({ ...state, source });
}

/** Turns it off; on a failed listen it puts the error away. Already off, it changes nothing. */
export function stopOrbListen(reason: OrbListenStopReason): void {
  if (state.phase === 'off') return;
  journalOrbListen(state.phase === 'failed'
    ? `error put away (${reason}): ${state.error?.key ?? '?'}`
    : `stopped (${reason}) after ${state.lines} sentence(s), ${state.phase}`);
  set(OFF);
}

/**
 * The icon's press: on when off (of `source`), off when on. On a failed listen it puts the
 * error away (it was read, the icon was pressed under it); the next press
 * tries again. A retry on the same press would hide why it stopped behind a
 * second attempt that fails for the same reason.
 */
export function toggleOrbListen(source: OrbListenSource | null = null): void {
  if (state.phase === 'off') requestOrbListen(source);
  else stopOrbListen('person');
}

/** The engine reports: the microphone is live, the note exists, N sentences are in it. */
export function reportOrbListen(patch: Partial<Pick<OrbListenState, 'notePath' | 'lines' | 'backgroundPaused'>> & { live?: boolean }): void {
  // A report that lands after a stop must not turn the listen back on.
  if (state.phase !== 'starting' && state.phase !== 'listening') return;
  const { live, ...rest } = patch;
  if (rest.backgroundPaused !== undefined && rest.backgroundPaused !== state.backgroundPaused) {
    journalOrbListen(rest.backgroundPaused ? 'vectorisation held by main' : 'vectorisation no longer held');
  }
  set({ ...state, ...rest, phase: live ? 'listening' : state.phase });
}

/** The engine stopped on its own, and says why. Ignored once the person turned it off. */
export function failOrbListen(error: OrbListenError): void {
  if (state.phase !== 'starting' && state.phase !== 'listening') return;
  journalOrbListen(`stopped on its own: ${error.key}${error.params ? ` ${JSON.stringify(error.params)}` : ''} after ${state.lines} sentence(s)`);
  set({ ...state, phase: 'failed', error });
}

/**
 * Whether the listen is on, starting or failed: one boolean, re-rendered only
 * when it flips (the board, the called orb and the orb fixed on the screen read this).
 */
export function useOrbListenActive(): boolean {
  return useSyncExternalStore(subscribeOrbListen, () => state.phase !== 'off', () => state.phase !== 'off');
}

/** The listen, followed live. */
export function useOrbListen(): OrbListenState {
  return useSyncExternalStore(subscribeOrbListen, orbListenState, orbListenState);
}

/** For tests: back to off, without telling anyone. */
export function resetOrbListenForTests(): void {
  clearStarting();
  state = OFF;
}
