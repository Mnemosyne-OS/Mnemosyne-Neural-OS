// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * scenarioModel — a scenario is a routine that talks (doc 164 §3).
 *
 * It keeps the routine's closed list of steps (desktop, open, board, program,
 * playlist, close: run by the SAME executor, `runStep` in lib/routineRun) and
 * adds five that wait for the person:
 * - `ask`: a written question whose answer becomes LABELS (the subjects of the
 *   day), never free text kept as it is;
 * - `drop`: the files of the day, by drag or by picker;
 * - `plan`: where each file goes, proposed, corrected and validated by her;
 * - `job`: background work (OCR, transcription, ingest, dream) — parsed, not
 *   run by this build;
 * - `offer`: the next scenario (« réviser maintenant ? ») — parsed, not run.
 *
 * 🚨 A scenario is DATA, never code (doc 164 §10.2): it travels between
 * strangers in a pack, so the worst a bad one can do is fail to parse. It is
 * re-normalised at every read, and ONE unreadable step sets it aside whole
 * (the rule of a routine and of a declared board, doc 143).
 * 🚨 A scenario never names a place on the disk: the person picks her folders.
 * ⛔ No model composes or runs a scenario (scenariosNoModel.drift.test.ts).
 *
 * @module lib/scenarios/scenarioModel
 */
import { normalizeStep, ROUTINE_STEP_KINDS, type RoutineStep, type RoutineStepKind } from '../routines';

/** What a drop accepts, by family. Read from the file's extension (scenarioFiles). */
export type DropAccept = 'pdf' | 'doc' | 'text' | 'image' | 'audio';
export const DROP_ACCEPTS: readonly DropAccept[] = ['pdf', 'doc', 'text', 'image', 'audio'];

/**
 * The background work a `job` step may ask for (doc 164 §7). `file` moves the
 * validated plan's files into their subject folders (§5.1, lot 2).
 */
export type JobRun = 'file' | 'ocr' | 'transcribe' | 'ingest' | 'dream';
export const JOB_RUNS: readonly JobRun[] = ['file', 'ocr', 'transcribe', 'ingest', 'dream'];

/** The job works THIS build runs. A job asking for any other is not runnable. */
export const RUNNABLE_JOBS: ReadonlySet<JobRun> = new Set<JobRun>(['file']);

/**
 * A text shown to the person: a locale key for a scenario the app ships, plain
 * text for one a person wrote (a pack, doc 164 §10.4).
 */
export type ScenarioText = { key: string } | { text: string };

export type ScenarioStep =
  | RoutineStep
  | { kind: 'ask'; id: string; question: ScenarioText; answer: 'topics' }
  | { kind: 'drop'; accept: DropAccept[] }
  | { kind: 'plan'; topicsFrom: string }
  | { kind: 'job'; run: JobRun[] }
  | { kind: 'offer'; scenario: string };

export type ScenarioStepKind = ScenarioStep['kind'];

export interface Scenario {
  id: string;
  name: ScenarioText;
  steps: ScenarioStep[];
}

/**
 * The kinds THIS build can run. A scenario carrying any other kind is set
 * aside whole, with the kind named (`unrunnableKind`), never run with a hole.
 */
export const RUNNABLE_KINDS: ReadonlySet<ScenarioStepKind> = new Set<ScenarioStepKind>([
  ...ROUTINE_STEP_KINDS, 'ask', 'drop', 'plan', 'job',
]);

export const MAX_SCENARIO_STEPS = 16;
const MAX_TEXT = 200;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const KEY_RE = /^[a-z][a-zA-Z0-9_.-]{0,95}$/;

const isRoutineKind = (k: unknown): k is RoutineStepKind =>
  typeof k === 'string' && (ROUTINE_STEP_KINDS as readonly string[]).includes(k);

/** True for a step the routine executor runs (no question, no wait on the person). */
export function isRoutineStep(step: ScenarioStep): step is RoutineStep {
  return isRoutineKind(step.kind);
}

/** One stored text, or null. A key wins when both are given (a shipped scenario). */
export function normalizeScenarioText(raw: unknown): ScenarioText | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key === 'string' && KEY_RE.test(r.key)) return { key: r.key };
  if (typeof r.text === 'string') {
    const text = r.text.trim().slice(0, MAX_TEXT);
    return text ? { text } : null;
  }
  return null;
}

/** A list where every entry must be known: one unknown entry makes the whole list unreadable. */
function closedList<T extends string>(raw: unknown, allowed: readonly T[]): T[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: T[] = [];
  for (const v of raw) {
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) return null;
    if (!out.includes(v as T)) out.push(v as T);
  }
  return out;
}

/** One stored step, or null when it cannot be trusted. */
export function normalizeScenarioStep(raw: unknown): ScenarioStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (isRoutineKind(r.kind)) return normalizeStep(raw);
  switch (r.kind) {
    case 'ask': {
      const id = typeof r.id === 'string' && ID_RE.test(r.id) ? r.id : null;
      const question = normalizeScenarioText(r.question);
      // One answer shape today: the person's words become labels.
      if (!id || !question || r.answer !== 'topics') return null;
      return { kind: 'ask', id, question, answer: 'topics' };
    }
    case 'drop': {
      const accept = closedList(r.accept, DROP_ACCEPTS);
      return accept ? { kind: 'drop', accept } : null;
    }
    case 'plan': {
      const from = typeof r.topicsFrom === 'string' && ID_RE.test(r.topicsFrom) ? r.topicsFrom : null;
      return from ? { kind: 'plan', topicsFrom: from } : null;
    }
    case 'job': {
      const run = closedList(r.run, JOB_RUNS);
      return run ? { kind: 'job', run } : null;
    }
    case 'offer': {
      const id = typeof r.scenario === 'string' && ID_RE.test(r.scenario) ? r.scenario : null;
      return id ? { kind: 'offer', scenario: id } : null;
    }
    default:
      return null;
  }
}

/**
 * One stored scenario, or null. Beyond each step, the whole must hold
 * together: a `plan` reads labels from an `ask` that comes BEFORE it, two
 * questions never share an id, a plan has files to place (a `drop` before
 * it), and a `file` job has a validated plan to carry out (a `plan` before it).
 * A scenario that breaks one of these would stop halfway with nothing to say,
 * so it is refused at the door.
 */
export function normalizeScenario(raw: unknown): Scenario | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && ID_RE.test(r.id) ? r.id : null;
  const name = normalizeScenarioText(r.name);
  if (!id || !name || !Array.isArray(r.steps) || r.steps.length === 0 || r.steps.length > MAX_SCENARIO_STEPS) return null;
  const steps: ScenarioStep[] = [];
  const asked = new Set<string>();
  let dropped = false;
  let planned = false;
  for (const s of r.steps) {
    const step = normalizeScenarioStep(s);
    if (!step) return null;
    if (step.kind === 'ask') {
      if (asked.has(step.id)) return null;
      asked.add(step.id);
    }
    if (step.kind === 'drop') dropped = true;
    if (step.kind === 'plan' && (!asked.has(step.topicsFrom) || !dropped)) return null;
    if (step.kind === 'plan') planned = true;
    if (step.kind === 'job' && step.run.includes('file') && !planned) return null;
    steps.push(step);
  }
  return { id, name, steps };
}

/** The first kind of this scenario the build cannot run, or null when every step can. */
export function unrunnableKind(s: Scenario): ScenarioStepKind | null {
  for (const step of s.steps) {
    if (!RUNNABLE_KINDS.has(step.kind)) return step.kind;
    // A job runs only when this build runs every work it asks for.
    if (step.kind === 'job' && !step.run.every(w => RUNNABLE_JOBS.has(w))) return step.kind;
  }
  return null;
}

/** A scenario text in words. */
export function scenarioText(text: ScenarioText, t: (key: string) => string): string {
  return 'key' in text ? t(text.key) : text.text;
}
