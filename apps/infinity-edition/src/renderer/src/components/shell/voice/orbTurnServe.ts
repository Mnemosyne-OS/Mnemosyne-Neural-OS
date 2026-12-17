// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbTurnServe — the orb's half of its agent door (doc 149 §18): `interpret`
 * shows the route a sentence would take, `say` runs the real turn with it and
 * times everything the orb does until the turn is over.
 *
 * Out of OrbTurnSink.tsx so that file exports only a component (Fast Refresh).
 *
 * @module components/shell/voice/orbTurnServe
 */
import type { AgentCallResult } from '../../widgets/cartridgeAgentClients';
import type { VoiceResult } from './voiceCommands';
import { isMeaningful } from './voiceTurnText';
import { beginOrbSim, endOrbSim, onOrbSimEnd, orbSilent, orbSimulated, setOrbQuiet, ORB_DRAIN_EVENT, ORB_ROUTED_EVENT, ORB_SAID_EVENT } from './orbSimState';
import { SAY_WAIT_MAX_MS } from '../../../../../shared/plugins/orbAgentActions';

/** What the orb hands its door: its router and its turn, as they run for a heard sentence. */
export interface OrbTurnDeps {
  interpret: (text: string) => VoiceResult;
  /** The sentence would take the fast path (orbDriveRoute): one model call. */
  wouldDrive?: (text: string, routed: VoiceResult) => boolean;
  handle: (text: string) => void | Promise<void>;
  /** Speaking, thinking or closing: a sentence now would be dropped. */
  isBusy: () => boolean;
  /** Cancels a listen in progress (nothing half-heard becomes a turn). */
  stopMic: () => void;
  now?: () => number;
}

export const SAY_WAIT_DEFAULT_MS = 30_000;

/** One simulated turn, as the door reports it. Times are ms from the sentence. */
export interface OrbTrace {
  heard: string;
  routed: VoiceResult | null;
  said: Array<{ ms: number; text: string }>;
  firstLineMs: number | null;
  /** How the turn ended: the orb's own drain; the door's deadline; a tap or the orb closing first; a failure. */
  ended: 'listen' | 'close' | 'none' | 'deadline' | 'interrupted' | 'error';
  totalMs: number;
  /** Measured when the turn started: no voice and no microphone. */
  silent: boolean;
  error?: string;
}

/** The routes that reach the model: an answer, or the question after an opened window. */
export function needsModel(r: VoiceResult): boolean {
  return r.kind === 'ask' || (r.kind === 'action' && !!r.alsoAsk);
}

const fail = (error: string): AgentCallResult => ({ ok: false, error });
const done = (result: unknown): AgentCallResult => ({ ok: true, result });

/** The orb's actions on the door: interpret (read) and say (the real turn). */
export async function serveOrbTurn(action: string, args: Record<string, unknown>, deps: OrbTurnDeps): Promise<AgentCallResult> {
  const text = typeof args.text === 'string' ? args.text.trim() : '';
  if (action !== 'interpret' && action !== 'say') return fail(`NO_ACTION: the orb has no action "${action}"`);
  if (!text) return fail('BAD_ARG: "text" is empty');
  const routed = deps.interpret(text);
  const drives = deps.wouldDrive?.(text, routed) === true;
  if (action === 'interpret') return done({ heard: text, routed, wouldDrive: drives, needsModel: drives || needsModel(routed) });
  if (!isMeaningful(text)) return fail('NOT_MEANINGFUL: the orb drops this sentence as noise');
  if (orbSimulated() || deps.isBusy()) return fail('BUSY: the orb is speaking or thinking; call again when its turn is over');
  // 🚨 An answer from the model costs the person credits: only on request.
  if (args.allowModel !== true && (drives || needsModel(routed))) {
    return fail(`MODEL_NOT_ALLOWED: the orb would ${drives ? 'plan this app gesture' : 'answer this'} with the model (route ${JSON.stringify(routed)}), which costs credits; pass allowModel: true`);
  }
  const wait = typeof args.waitMs === 'number' && Number.isFinite(args.waitMs) ? args.waitMs : SAY_WAIT_DEFAULT_MS;
  return done(await runSimulatedTurn(text, args.speak !== true, Math.min(SAY_WAIT_MAX_MS, Math.max(1000, wait)), deps));
}

/**
 * Hands the sentence to the orb and collects what it does until its turn
 * drains, or until `waitMs`. Past the deadline the turn keeps running, still
 * silent: the simulation ends with the orb's own drain, or when something
 * else ends it (a tap, the orb closing) — reported as `interrupted`.
 *
 * `speak: true` is the person being there: an orb an agent opened quietly
 * gets its voice and its microphone back for this turn and after it, and the
 * trace says what was MEASURED, never what was asked.
 */
export function runSimulatedTurn(text: string, silent: boolean, waitMs: number, deps: OrbTurnDeps): Promise<OrbTrace> {
  const now = deps.now ?? Date.now;
  const t0 = now();
  if (!silent) setOrbQuiet(false);
  const trace: OrbTrace = { heard: text, routed: null, said: [], firstLineMs: null, ended: 'deadline', totalMs: 0, silent };
  return new Promise((resolve) => {
    let finished = false;
    const onSaid = (e: Event) => {
      const said = (e as CustomEvent<{ text?: unknown }>).detail?.text;
      if (typeof said !== 'string' || !said) return;
      const ms = now() - t0;
      trace.said.push({ ms, text: said });
      if (trace.firstLineMs === null) trace.firstLineMs = ms;
    };
    const onRouted = (e: Event) => { if (!trace.routed) trace.routed = (e as CustomEvent<VoiceResult>).detail ?? null; };
    const finish = (ended: OrbTrace['ended']) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      window.removeEventListener(ORB_SAID_EVENT, onSaid);
      window.removeEventListener(ORB_ROUTED_EVENT, onRouted);
      trace.ended = ended;
      trace.totalMs = now() - t0;
      resolve(trace);
    };
    // The turn's own end: reported first, then the simulation ends (which runs the hook below, a no-op by then).
    const onDrain = (e: Event) => {
      const action = (e as CustomEvent<{ action?: unknown }>).detail?.action;
      finish(action === 'listen' || action === 'close' || action === 'none' ? action : 'none');
      endOrbSim();
    };
    window.addEventListener(ORB_SAID_EVENT, onSaid);
    window.addEventListener(ORB_ROUTED_EVENT, onRouted);
    window.addEventListener(ORB_DRAIN_EVENT, onDrain);
    const timer = window.setTimeout(() => finish('deadline'), waitMs);
    beginOrbSim(silent);
    trace.silent = orbSilent();
    // However the simulation ends, its drain listener goes with it (rule 10); ended by
    // something else than its drain (a tap, the orb closing), the turn was interrupted.
    onOrbSimEnd(() => {
      window.removeEventListener(ORB_DRAIN_EVENT, onDrain);
      finish('interrupted');
    });
    deps.stopMic();
    Promise.resolve()
      .then(() => deps.handle(text))
      .catch((err: unknown) => {
        trace.error = err instanceof Error ? err.message : String(err);
        finish('error');
        endOrbSim();
      });
  });
}
