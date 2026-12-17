// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * routineRun — runs a routine's steps, in order, and stops at the first
 * refusal (doc 154 lot 5). No model: every step is a call the app already
 * makes for a hand on a control.
 *
 * - desktop → the board's `switchDesktop` (the pager's own call);
 * - open → the board's `openWindow` for a built-in, the dock's launcher for a
 *   cartridge (a person's launch, counted as one);
 * - board → `openDeclaredBoard`, the dock's right-click: a DECLARED board only.
 *   The person's phrase is their gesture in the SHELL, like the dock's menu, so
 *   the bridge's frame-focus rule (`NOT_FROM_A_GESTURE`) does not apply — that
 *   rule guards a cartridge asking from its iframe (doc 143 §2-3);
 * - program → `externalApps.launch`: main re-checks the id against the OS
 *   shelf at every launch (doc 121);
 * - playlist → `daily.playPlaylist`: MnemoPlayer's declared `playPlaylist`,
 *   through the agents' door in main (arguments checked against the installed
 *   manifest), journaled as the person's;
 * - close → `requestWindowOp('close', id)`, answered by the canvas; `all` asks
 *   the board for the open windows and closes each.
 *
 * 🚨 The routine says only what it SAW: each step answers done or a named
 * refusal, and the report names the step that stopped it (doc 121 §4).
 * 🪤 Between two steps the canvas gets a moment to commit: a desktop switch
 * replaces the window list on the NEXT render, and a close asked in the same
 * tick would read the desktop that was just left (doc 95).
 *
 * @module lib/routineRun
 */
import {
  actionsNeedingConfirm, markActionsConfirmed, markProgramsConfirmed, programsNeedingConfirm, readRoutines,
  type Routine, type RoutineActionStep, type RoutineStep,
} from './routines';
import { requestWindowOp, type WindowOpResult } from './keybindings';
import type { AgentCallResult } from '../components/widgets/cartridgeAgentClients';
import { ROUTINE_ACTION_WAIT_MS, ROUTINE_PLAYLIST_WAIT_MS } from '../../../shared/plugins/routinePlaylist';
import type { ConfirmOutcome, RoutineReport, RoutineStart, StepOutcome } from './routineWords';

// The report's shape and its sentences live in routineWords (read by the
// confirmation dialog, which this file loads); this one keeps their old address.
export {
  refusalText, reportSentence, startSentence, stepLabel,
  type ConfirmOutcome, type RoutineReport, type RoutineStart, type StepOutcome,
} from './routineWords';

type Answer = { success: boolean; error?: string; detail?: string };

/** What a step reaches for, as a seam so the tests drive it (nothing real is launched there). */
export interface RoutineDeps {
  /** The board's agent actions, served by the canvas of this window. */
  board: (action: string, args: Record<string, unknown>) => Promise<AgentCallResult>;
  launchCartridge: (appId: string) => Promise<Answer>;
  openBoard: (pluginId: string, boardId: string) => Promise<string>;
  launchProgram: (appId: string) => Promise<Answer>;
  playPlaylist: (name: string) => Promise<Answer>;
  /** An app action of an adopted routine file (doc 154 §5.2), through main's `daily:runAction`. */
  runAction: (step: { cartridgeId: string; action: string; args: Record<string, unknown> }) => Promise<Answer>;
  closeWindow: (target: string) => WindowOpResult;
  /** Lets the canvas commit between two steps. */
  settle: () => Promise<void>;
}

/** Between two steps: long enough for a render, short enough to feel immediate. */
export const STEP_SETTLE_MS = 150;
/** Rule 9. A local step answers in milliseconds; a cartridge opening takes seconds. */
export const STEP_TIMEOUT_MS = 15_000;
/**
 * The playlist waits for main's answer, which opens MnemoPlayer and waits for
 * it to serve: main's budget plus its one-call overrun (main/plugins/
 * routinePlaylist). Never shorter, or the routine would say « stopped » while
 * the call is still in flight and the music may yet start.
 */
export const PLAYLIST_TIMEOUT_MS = ROUTINE_PLAYLIST_WAIT_MS;
/** An app action waits the same way: main opens a closed app and waits for it (doc 154 §5.2). */
export const ACTION_TIMEOUT_MS = ROUTINE_ACTION_WAIT_MS;
/**
 * « Close every window » is bounded AS A WHOLE (rule 9): the board answers
 * each close synchronously, so this ceiling is only ever reached by a canvas
 * that stopped answering, and then the step is a refusal, never a hang.
 */
export const CLOSE_ALL_TIMEOUT_MS = 15_000;

/** The code of a refusal string « CODE: words » (the board's form), else the whole string. */
export function codeOf(error: string | undefined): string {
  const e = (error ?? '').trim();
  if (!e) return 'FAILED';
  const m = /^([A-Z][A-Z_]+)\b/.exec(e);
  return m?.[1] ?? e.slice(0, 60);
}

/** A promise bounded by `ms`: past it, a `TIMEOUT` refusal. The timer is always cleared. */
async function bounded<T>(p: Promise<T>, ms: number, onTimeout: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(onTimeout), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

const BOARD_TIMEOUT: AgentCallResult = { ok: false, error: 'TIMEOUT' };

export type StepResult = { ok: boolean; code?: string; detail?: string; already?: boolean };

/** Closes every window the board lists, one by one. */
async function closeAll(deps: RoutineDeps): Promise<StepResult> {
  const listed = await bounded(deps.board('windows', {}), STEP_TIMEOUT_MS, BOARD_TIMEOUT);
  if (!listed.ok) return { ok: false, code: codeOf(listed.error) };
  const windows = (listed.result as { windows?: Array<{ id?: unknown }> } | undefined)?.windows ?? [];
  const ids = windows.map((w) => w.id).filter((id): id is string => typeof id === 'string');
  if (ids.length === 0) return { ok: true, already: true };
  for (const id of ids) {
    const r = await bounded(deps.board('closeWindow', { id }), STEP_TIMEOUT_MS, BOARD_TIMEOUT);
    if (!r.ok) return { ok: false, code: codeOf(r.error) };
  }
  return { ok: true };
}

/** One routine step, run by the executor every routine and every scenario shares (doc 164 §3). Never throws on a refusal. */
export async function runStep(step: RoutineStep, deps: RoutineDeps): Promise<StepResult> {
  switch (step.kind) {
    case 'desktop': return desktopStep(step, deps);
    case 'open': return openStep(step, deps);
    case 'board': {
      const outcome = await bounded(deps.openBoard(step.pluginId, step.boardId), STEP_TIMEOUT_MS, 'TIMEOUT');
      return outcome === 'opened' ? { ok: true } : { ok: false, code: outcome.toUpperCase() };
    }
    case 'program': {
      const r = await bounded(deps.launchProgram(step.appId), STEP_TIMEOUT_MS, { success: false, error: 'TIMEOUT' });
      return r.success ? { ok: true } : { ok: false, code: r.error ?? 'FAILED' };
    }
    case 'playlist': return playlistStep(step, deps);
    case 'close': return closeStep(step, deps);
  }
}

/** Switches to the step's desktop, by id, then by name when the id is gone. */
async function desktopStep(step: Extract<RoutineStep, { kind: 'desktop' }>, deps: RoutineDeps): Promise<StepResult> {
  let r = await bounded(deps.board('switchDesktop', { desktop: step.id || step.name }), STEP_TIMEOUT_MS, BOARD_TIMEOUT);
  // A desktop re-created since the routine was written has a new id: its name still finds it.
  if (!r.ok && step.id && step.name && codeOf(r.error) === 'NO_DESKTOP') {
    r = await bounded(deps.board('switchDesktop', { desktop: step.name }), STEP_TIMEOUT_MS, BOARD_TIMEOUT);
  }
  if (!r.ok) return { ok: false, code: codeOf(r.error) };
  return { ok: true, already: (r.result as { already?: boolean } | undefined)?.already === true };
}

/** Opens a cartridge or a window of the board. */
async function openStep(step: Extract<RoutineStep, { kind: 'open' }>, deps: RoutineDeps): Promise<StepResult> {
  if (step.target.startsWith('cartridge:')) {
    const appId = step.target.slice('cartridge:'.length);
    const r = await bounded<Answer>(deps.launchCartridge(appId), STEP_TIMEOUT_MS, { success: false, error: 'TIMEOUT' });
    return r.success ? { ok: true } : { ok: false, code: r.error ?? 'FAILED' };
  }
  const r = await bounded(deps.board('openWindow', { id: step.target }), STEP_TIMEOUT_MS, BOARD_TIMEOUT);
  if (!r.ok) return { ok: false, code: codeOf(r.error) };
  return { ok: true, already: (r.result as { already?: boolean } | undefined)?.already === true };
}

/** Starts a playlist; a late answer is said as such, never as a stop. */
async function playlistStep(step: Extract<RoutineStep, { kind: 'playlist' }>, deps: RoutineDeps): Promise<StepResult> {
  // 🚨 A timeout here (main's own, or past main's budget) is not « stopped »:
  // MnemoPlayer may still start the music. Said as such (PLAYLIST_LATE).
  const r = await bounded<Answer>(deps.playPlaylist(step.name), PLAYLIST_TIMEOUT_MS, { success: false, error: 'PLAYLIST_LATE' });
  if (r.success) return { ok: true };
  const code = codeOf(r.error);
  return { ok: false, code: code === 'TIMEOUT' ? 'PLAYLIST_LATE' : code, ...(r.detail ? { detail: r.detail.slice(0, 300) } : {}) };
}

/** Closes one window, or all of them. */
async function closeStep(step: Extract<RoutineStep, { kind: 'close' }>, deps: RoutineDeps): Promise<StepResult> {
  if (step.target === 'all') return bounded(closeAll(deps), CLOSE_ALL_TIMEOUT_MS, { ok: false, code: 'TIMEOUT' });
  const r = deps.closeWindow(step.target);
  if (r.done) return { ok: true };
  // ⚖️ A window that is not open is already where the routine wants it:
  // closed. Nobody listening is a real refusal.
  if (r.reason === 'not-open') return { ok: true, already: true };
  return { ok: false, code: r.reason === 'no-listener' || r.reason === undefined ? 'NO_LISTENER' : r.reason.toUpperCase() };
}

/**
 * An app action of an adopted routine file (doc 154 §5.2). A timeout is
 * `ACTION_LATE`, never « stopped »: like the playlist, the app may still do it.
 */
export async function runActionStep(step: RoutineActionStep, deps: RoutineDeps): Promise<StepResult> {
  const r = await bounded<Answer>(deps.runAction({ cartridgeId: step.cartridgeId, action: step.action, args: step.args }), ACTION_TIMEOUT_MS, { success: false, error: 'ACTION_LATE' });
  if (r.success) return { ok: true };
  const code = codeOf(r.error);
  return { ok: false, code: code === 'TIMEOUT' ? 'ACTION_LATE' : code, ...(r.detail ? { detail: r.detail.slice(0, 300) } : {}) };
}

/**
 * Runs the steps in order and stops at the first refusal. Never throws: a
 * step that throws is a refusal with its message as the code.
 */
export async function runRoutine(r: Routine, deps: RoutineDeps): Promise<RoutineReport> {
  const outcomes: StepOutcome[] = [];
  for (const [i, step] of r.steps.entries()) {
    if (i > 0) await deps.settle();
    let res: StepResult;
    try {
      res = step.kind === 'action' ? await runActionStep(step, deps) : await runStep(step, deps);
    } catch (err) {
      res = { ok: false, code: codeOf(err instanceof Error ? err.message : String(err)) };
    }
    outcomes.push({ index: i, step, ok: res.ok, ...(res.code ? { code: res.code } : {}), ...(res.detail ? { detail: res.detail } : {}), ...(res.already ? { already: true } : {}) });
    if (!res.ok) return { routineId: r.id, name: r.name, total: r.steps.length, outcomes, stoppedAt: i };
  }
  return { routineId: r.id, name: r.name, total: r.steps.length, outcomes, stoppedAt: null };
}

/** The real deps, loaded on demand: the board client and the launchers stay out of the boot graph. */
export async function defaultRoutineDeps(): Promise<RoutineDeps> {
  const [{ callLocalAgentClient }, { BOARD_CARTRIDGE_ID }, { launchAppById }, { openDeclaredBoard }] = await Promise.all([
    import('../components/widgets/cartridgeAgentClients'),
    import('../../../shared/plugins/boardAgentActions'),
    import('../components/widgets/launchApp'),
    import('./cartridgeBoard'),
  ]);
  return {
    board: (action, args) => callLocalAgentClient(BOARD_CARTRIDGE_ID, action, args),
    launchCartridge: (appId) => launchAppById(appId),
    openBoard: async (pluginId, boardId) => String(await openDeclaredBoard(pluginId, boardId)),
    launchProgram: (appId) => window.mnemo.externalApps.launch(appId),
    playPlaylist: async (name) => {
      const r = await window.mnemo.daily.playPlaylist({ name });
      return r.success ? { success: true } : { success: false, error: r.error, ...(r.detail ? { detail: r.detail } : {}) };
    },
    runAction: async (step) => {
      const r = await window.mnemo.daily.runAction(step);
      return r.success ? { success: true } : { success: false, error: r.error, ...(r.detail ? { detail: r.detail } : {}) };
    },
    closeWindow: (target) => requestWindowOp('close', target),
    settle: () => new Promise((resolve) => { setTimeout(resolve, STEP_SETTLE_MS); }),
  };
}

/**
 * Opens the confirmation for a routine's programs and app actions; resolves
 * once it is ON SCREEN (never waits for the answer).
 */
export type ConfirmOpener = (r: Routine, programs: string[], run: () => Promise<ConfirmOutcome>, actions: string[]) => Promise<boolean>;

/**
 * Starts a routine, by id. 🚨 The first run of a routine that launches a
 * program not confirmed yet runs NOTHING: the confirmation opens on screen and
 * the click there runs it (the voice never waits on a human dialog, rule 9 vs
 * doc 119 §15). Adding a program to the routine asks again.
 */
export async function startRoutine(
  id: string,
  opts: { deps?: RoutineDeps; confirm?: ConfirmOpener; read?: () => Routine[] } = {},
): Promise<RoutineStart> {
  const routine = (opts.read ?? readRoutines)().find((r) => r.id === id);
  if (!routine) return { status: 'missing' };
  const needs = programsNeedingConfirm(routine);
  const acts = actionsNeedingConfirm(routine);
  const depsP = opts.deps ? Promise.resolve(opts.deps) : defaultRoutineDeps();
  if (needs.length > 0 || acts.length > 0) {
    const programs = needs.map((p) => p.label);
    const opener = opts.confirm ?? (await import('./routineConfirm')).openRoutineConfirm;
    const read = opts.read ?? readRoutines;
    // 🚨 The click confirms what the box SHOWED, nothing else; the routine run is
    // the one read AT the click. A program added, or a new version of the file
    // taken, while the box sat on screen was never shown: the box asks again,
    // and nothing runs (doc 154 §5.1, §5.2).
    let shown = needs.map((p) => p.appId);
    let shownHash = acts.length > 0 ? routine.source?.hash ?? null : null;
    const run = async (): Promise<ConfirmOutcome> => {
      if (shown.length > 0 && !markProgramsConfirmed(routine.id, shown)) console.warn('[routines] the confirmation could not be kept: it will be asked again');
      if (shownHash !== null && !markActionsConfirmed(routine.id, shownHash)) console.warn('[routines] the app actions shown are not this version any more: asked again');
      const fresh = read().find((r) => r.id === routine.id);
      if (!fresh) return { kind: 'missing' };
      const still = programsNeedingConfirm(fresh);
      const stillActs = actionsNeedingConfirm(fresh);
      if (still.length > 0 || stillActs.length > 0) {
        shown = still.map((p) => p.appId);
        shownHash = stillActs.length > 0 ? fresh.source?.hash ?? null : null;
        return { kind: 'reask', programs: still.map((p) => p.label), actions: stillActs };
      }
      return { kind: 'ran', report: await runRoutine(fresh, await depsP) };
    };
    try {
      return (await opener(routine, programs, run, acts)) ? { status: 'confirm', programs: [...programs, ...acts] } : { status: 'failed', code: 'CONFIRM_UNAVAILABLE' };
    } catch (err) {
      console.error('[routines] the confirmation could not be shown:', err);
      return { status: 'failed', code: 'CONFIRM_UNAVAILABLE' };
    }
  }
  const report = await runRoutine(routine, await depsP);
  console.info(`[routines] « ${routine.name} »: ${report.stoppedAt === null ? 'every step ran' : `stopped at step ${report.stoppedAt + 1} (${report.outcomes[report.stoppedAt]?.code ?? '?'})`}`);
  return { status: 'ran', report };
}
