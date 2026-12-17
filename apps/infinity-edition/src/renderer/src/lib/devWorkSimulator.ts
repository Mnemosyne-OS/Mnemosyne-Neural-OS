// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devWorkSimulator.ts — a backlog of any size, without one existing.
 *
 * The work card only appears when the machine is genuinely busy, and building a
 * real backlog big enough to watch means writing thousands of files and waiting
 * for them ("pas assez de volume"). This feeds the card directly instead.
 *
 * 🚨 **Every task it produces is flagged `simulated`, and the card says so.**
 * This app's central rule is that a number on screen was measured by something;
 * a simulator that pushed indistinguishable events would put invented counts
 * and invented remaining times in the one place built to be trusted about
 * exactly that. The flag is not decoration, it is the price of admission.
 *
 * ⚠️ Renderer-local on purpose. It emits on its own EventTarget rather than
 * through IPC, so no main-process channel exists that could be reached from a
 * packaged build, and nothing here can touch a vault: the simulated wave has no
 * vault behind it at all.
 */
import type { WorkTask } from '../components/shell/shellWorkModel';

/** One event carries the whole simulated list, replacing the previous one. */
export const DEV_WORK_EVENT = 'mnemo:dev-work';

export interface DevSimulationOptions {
  /** Documents in the pretend census. */
  files: number;
  /** Seconds of pretend work per file, which drives the remaining time. */
  secondsPerFile: number;
  /** Add an image-index row with no census, to exercise the sweep and the "≥". */
  withIndexPass: boolean;
}

export const DEFAULT_SIMULATION: DevSimulationOptions = {
  files: 4000,
  secondsPerFile: 0.6,
  withIndexPass: true,
};

const bus = new EventTarget();
let timer: ReturnType<typeof setInterval> | null = null;
let processed = 0;
/** [INGEST-HOLD] The person's pause is on: the pretend wave stops advancing. */
let held = false;
let opts: DevSimulationOptions = { ...DEFAULT_SIMULATION };

export function onDevWork(cb: (tasks: WorkTask[]) => void): () => void {
  const handler = (e: Event): void => cb((e as CustomEvent<WorkTask[]>).detail);
  bus.addEventListener(DEV_WORK_EVENT, handler);
  return () => bus.removeEventListener(DEV_WORK_EVENT, handler);
}

function emit(tasks: WorkTask[]): void {
  bus.dispatchEvent(new CustomEvent(DEV_WORK_EVENT, { detail: tasks }));
}

function snapshot(): WorkTask[] {
  const remaining = Math.max(0, opts.files - processed);
  const tasks: WorkTask[] = [{
    id: 'dev-sim-wave',
    kind: 'ingest',
    subject: 'Simulation',
    done: processed,
    total: opts.files,
    // The one number the real wave measures, computed the same way: remaining
    // work times the observed pace.
    etaSeconds: Math.round(remaining * opts.secondsPerFile),
    simulated: true,
  }];
  if (opts.withIndexPass) {
    // No census and no rate, exactly like the real index pass before it has
    // pre-counted its debt: this is what makes the total a floor.
    tasks.push({
      id: 'dev-sim-index',
      kind: 'imageIndex',
      subject: 'Simulation',
      done: processed * 3,
      total: null,
      etaSeconds: null,
      simulated: true,
    });
  }
  return tasks;
}

export function isSimulating(): boolean {
  return timer !== null;
}

/**
 * Start (or restart) a simulated backlog.
 *
 * The tick is wall-clock steady and the pace is a parameter, so a 4000-file run
 * shows a 40-minute estimate immediately without anyone waiting 40 minutes.
 */
export function startSimulation(options: Partial<DevSimulationOptions> = {}): void {
  stopSimulation();
  opts = { ...DEFAULT_SIMULATION, ...options };
  processed = 0;
  emit(snapshot());
  timer = setInterval(() => {
    // Held by the person's pause: the pretend wave waits, as the real line
    // does (core `holdIngest`), and resumes where it stopped.
    if (held) return;
    // Advance by a slice of the census per tick, so the bar visibly moves on a
    // big run instead of creeping one file at a time.
    processed = Math.min(opts.files, processed + Math.max(1, Math.round(opts.files / 200)));
    emit(snapshot());
    if (processed >= opts.files) stopSimulation();
  }, 500);
}

/**
 * [INGEST-HOLD] Follows the person's pause (useShellWork feeds it), so the
 * title bar's ⏸ can be tried on a simulated backlog. Re-emits so the card
 * redraws at once instead of on the next tick.
 */
export function setSimulationHeld(next: boolean): void {
  if (held === next) return;
  held = next;
  if (timer !== null) emit(snapshot());
}

/** Stop, and clear the rows: a simulation that outlives its switch is a lie. */
export function stopSimulation(): void {
  // Nothing was running, so there is nothing to clear. Emitting an empty list
  // anyway made `start` announce a disappearance before its first snapshot,
  // which is a flash of nothing on the card and, in a test, a first frame that
  // says the opposite of what just happened.
  if (timer === null) return;
  clearInterval(timer);
  timer = null;
  processed = 0;
  emit([]);
}
