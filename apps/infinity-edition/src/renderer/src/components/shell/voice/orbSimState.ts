// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbSimState — what a simulated sentence changes inside the orb (doc 149 §18).
 *
 * An agent hands the orb a sentence through the door (`@mnemosyne/orb` say).
 * Two things differ from a sentence the person said, and both live here as
 * module state, read by the orb at the few places that care — never as a new
 * hook in VoiceAssistant (a hook added to a mounted component breaks its order).
 *
 *   silent   nothing is synthesized or played and the microphone stays shut:
 *            a night of measurements makes no sound in the house.
 *   simulated the card that asks before the local agent starts a task always
 *            asks: a simulated sentence is not the person's voice.
 *
 * The orb reports what it does as window events, so the door can time them.
 *
 * ⚠️ Import-free: the canvas (boot graph) reads it to open the orb quietly.
 *
 * @module components/shell/voice/orbSimState
 */

/** A line the orb is about to say (detail: { text }). */
export const ORB_SAID_EVENT = 'mnemo:orb-said';
/** The route the orb gave the sentence (detail: the interpreted result). */
export const ORB_ROUTED_EVENT = 'mnemo:orb-routed';
/** The turn is over (detail: { action: 'listen' | 'close' | 'none' }). */
export const ORB_DRAIN_EVENT = 'mnemo:orb-drain';

let simTurn: { silent: boolean } | null = null;
/** What a simulation leaves behind (its drain listener), removed however it ends. */
let simEndHooks: Array<() => void> = [];
let quiet = false;
let sinkReady = false;

/** A simulated turn starts: silent unless the agent asked for the voice. */
export function beginOrbSim(silent: boolean): void { simTurn = { silent }; }
/** The simulated turn is over (drained, or the orb closed): its leftovers go with it. */
export function endOrbSim(): void {
  simTurn = null;
  const hooks = simEndHooks;
  simEndHooks = [];
  for (const hook of hooks) hook();
}
/** Runs when the current simulation ends, whichever way: a turn past its deadline and then closed left its listener on window. */
export function onOrbSimEnd(hook: () => void): void { simEndHooks.push(hook); }
/** True while the orb runs a sentence that came from the door. */
export function orbSimulated(): boolean { return simTurn !== null; }
/** No voice, no microphone: a silent simulated turn, or an orb opened quietly by an agent. */
export function orbSilent(): boolean { return simTurn?.silent === true || quiet; }
/** An agent opened the orb without its microphone (cleared by a tap or the orb closing). */
export function setOrbQuiet(value: boolean): void { quiet = value; }

/** The orb's own server is up: it takes sentences now. */
export function setOrbSinkReady(value: boolean): void { sinkReady = value; }

/** Waits until the orb takes sentences, at most `ms`. */
export function waitForOrbSink(ms: number, stepMs = 50): Promise<boolean> {
  if (sinkReady) return Promise.resolve(true);
  const until = Date.now() + ms;
  return new Promise((resolve) => {
    const tick = () => {
      if (sinkReady) { resolve(true); return; }
      if (Date.now() >= until) { resolve(false); return; }
      window.setTimeout(tick, stepMs);
    };
    window.setTimeout(tick, stepMs);
  });
}

/** Tells whoever times the orb what it just did. */
export function emitOrb(name: string, detail: unknown): void {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

/**
 * The speech stream of a silent simulated turn: each line is revealed as if it
 * had started playing, nothing is synthesized, and the end drains on the next
 * tick (`drain` decides whether this stream is still the turn's).
 */
export function silentSpeechStream(drain: () => void): { push: (text: string, onStart?: () => void) => void; end: () => void } {
  return {
    push: (_text, onStart) => { onStart?.(); },
    end: () => { window.setTimeout(drain, 0); },
  };
}

/** Whether an agent opened the orb now on screen: only then does an agent close it. */
let openedByAgent = false;

/** Opens the orb for an agent: quietly (no microphone) unless `listen` is true. */
export async function openOrbForAgent(
  args: Record<string, unknown>,
  deps: { isOpen: boolean; setOpen: (open: boolean) => void; waitMs?: number },
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const started = Date.now();
  if (deps.isOpen && sinkReady) return { ok: true, result: { open: true, alreadyOpen: true } };
  setOrbQuiet(args.listen !== true);
  openedByAgent = true;
  deps.setOpen(true);
  const waitMs = deps.waitMs ?? 15_000;
  const ready = await waitForOrbSink(waitMs);
  return ready
    ? { ok: true, result: { open: true, ms: Date.now() - started, microphone: args.listen === true } }
    : { ok: false, error: `TIMEOUT: the orb did not take sentences within ${Math.round(waitMs / 1000)} s` };
}

/**
 * Closes the orb an agent opened. 🚨 An orb the PERSON opened stays: an agent
 * that found it open (`alreadyOpen`) and « closes what it opened » must not
 * shut the person's conversation.
 */
export function closeOrbForAgent(deps: { isOpen: boolean; setOpen: (open: boolean) => void }): { ok: boolean; result?: unknown } {
  if (deps.isOpen && !openedByAgent) return { ok: true, result: { open: true, closed: false, reason: 'the person opened the orb: it stays open' } };
  orbClosed();
  deps.setOpen(false);
  return { ok: true, result: { open: false } };
}

/** The orb closed, whoever closed it: a quiet opening, a simulation and an agent's opening end with it. */
export function orbClosed(): void {
  setOrbQuiet(false);
  openedByAgent = false;
  endOrbSim();
}

/** Tests only. */
export function resetOrbSimForTests(): void {
  simTurn = null;
  simEndHooks = [];
  quiet = false;
  sinkReady = false;
  openedByAgent = false;
}
