// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * scenarioRun — where a scenario stands, as pure data (doc 164 §3).
 *
 * The panel owns no rule: it shows the current step and hands the person's
 * answer to one of the functions below, which return the NEXT state or the
 * same one when the answer does not fit the step. A routine step (desktop,
 * open…) is run by lib/routineRun's `runStep` and its outcome comes back here;
 * a refusal stops the scenario at that step, named, like a routine (doc 154).
 *
 * 🚨 The plan is hers: `submitPlan` REFUSES (state unchanged) a plan naming a
 * subject she did not give in the question it reads, or whose rows are not
 * exactly her files, so a validated plan never holds a subject nobody typed
 * or a file nobody sees.
 *
 * @module lib/scenarios/scenarioRun
 */
import { isRoutineStep, type DropAccept, type Scenario, type ScenarioStep } from './scenarioModel';
import { foldTopic, MAX_TOPICS } from './topics';
import { placeFile, type PlacedBy } from './filingPlan';
import { hasReadableText } from './scenarioFiles';
import type { FileJobResult } from './fileJob';

export interface DroppedFile {
  path: string;
  name: string;
  /** null = no family the app knows: shown as refused, never kept. */
  family: DropAccept | null;
}

/** Why a file stayed unplaced: the next gesture differs for each. */
export type PlanReason = 'no-match' | 'no-text' | 'read-failed' | 'not-read';

/**
 * What happened to a file's text before its row was proposed: read, failed to
 * read, left unread because she stopped the reading, or never asked for (the
 * name decided, or the file has no text the app reads).
 */
export type TextRead = 'read' | 'failed' | 'stopped' | 'none';

export interface PlanRow {
  path: string;
  name: string;
  topic: string | null;
  /** Who decided: the name rule, the text rule, or the person's own correction. */
  by: PlacedBy | 'person' | null;
  reason?: PlanReason;
}

export interface RunState {
  scenario: Scenario;
  index: number;
  /** The labels each question received, by question id. */
  answers: Record<string, string[]>;
  files: DroppedFile[];
  /** The plan she validated; null until then. */
  plan: PlanRow[] | null;
  /** A routine step that refused: the scenario stops there and says it. */
  stopped: { index: number; code: string } | null;
  /** What the `file` job did with the plan: the receipt and every file it left. */
  filed: FileJobResult | null;
}

/** A scenario at its first step, with nothing answered, dropped or planned. */
export function startRun(scenario: Scenario): RunState {
  return { scenario, index: 0, answers: {}, files: [], plan: null, stopped: null, filed: null };
}

/** The step on screen, or null when the scenario finished or stopped. */
export function currentStep(state: RunState): ScenarioStep | null {
  if (state.stopped) return null;
  return state.scenario.steps[state.index] ?? null;
}

/** Every step went through; a stopped scenario is not finished, it is stopped. */
export function isFinished(state: RunState): boolean {
  return !state.stopped && state.index >= state.scenario.steps.length;
}

/**
 * The outcome of a routine step the executor ran: the next step, or a stop
 * named by the refusal's code. Ignored (state unchanged) when the step on
 * screen is not a routine step, so a late answer cannot skip a question.
 */
export function completeRoutineStep(state: RunState, outcome: { ok: boolean; code?: string }): RunState {
  const step = currentStep(state);
  if (!step || !isRoutineStep(step)) return state;
  if (!outcome.ok) return { ...state, stopped: { index: state.index, code: outcome.code ?? 'FAILED' } };
  return { ...state, index: state.index + 1 };
}

/** The files the current `drop` accepts, out of what she dropped. */
export function acceptedFiles(step: ScenarioStep | null, files: readonly DroppedFile[]): DroppedFile[] {
  if (!step || step.kind !== 'drop') return [];
  return files.filter(f => f.family !== null && step.accept.includes(f.family));
}

/** Her files, once. Nothing accepted = the step waits (an empty evening is not a plan). */
export function submitDrop(state: RunState, files: readonly DroppedFile[]): RunState {
  const step = currentStep(state);
  const kept = acceptedFiles(step, files);
  if (!kept.length) return state;
  const seen = new Set<string>();
  const unique = kept.filter(f => (seen.has(f.path) ? false : (seen.add(f.path), true)));
  return { ...state, files: unique, index: state.index + 1 };
}

/** Her labels for the current question. None = the step waits. */
export function submitAsk(state: RunState, topics: readonly string[]): RunState {
  const step = currentStep(state);
  if (!step || step.kind !== 'ask') return state;
  const clean = topics.map(t => t.trim()).filter(Boolean).slice(0, MAX_TOPICS);
  if (!clean.length) return state;
  return { ...state, answers: { ...state.answers, [step.id]: clean }, index: state.index + 1 };
}

/** The subjects the current plan files into: the answer of the question it names. */
export function planTopics(state: RunState): string[] {
  const step = currentStep(state);
  if (!step || step.kind !== 'plan') return [];
  return state.answers[step.topicsFrom] ?? [];
}

/**
 * One proposed row. `text` is the file's text when it was read. 🎭 An unplaced
 * file says which of four it was: nothing matched, no text the app reads,
 * reading failed, reading stopped. « Nothing matched » is only ever said of a
 * text that WAS read.
 */
export function proposeRow(file: DroppedFile, text: string | null, read: TextRead, topics: readonly string[]): PlanRow {
  const placed = placeFile(file.name, read === 'read' ? text : null, topics);
  if (placed.topic) return { path: file.path, name: file.name, topic: placed.topic, by: placed.by };
  const reason: PlanReason = read === 'failed' ? 'read-failed'
    : read === 'read' ? 'no-match'
      : hasReadableText(file.name) ? 'not-read' : 'no-text';
  return { path: file.path, name: file.name, topic: null, by: null, reason };
}

/** True when the name alone cannot place the file and its text is worth reading. */
export function needsText(file: DroppedFile, topics: readonly string[]): boolean {
  return hasReadableText(file.name) && placeFile(file.name, null, topics).topic === null;
}

/** She moves one row to another subject (or to « not placed »). */
export function correctRow(rows: readonly PlanRow[], path: string, topic: string | null): PlanRow[] {
  return rows.map(r => (r.path === path
    ? (topic === null
      ? { path: r.path, name: r.name, topic: null, by: 'person' as const }
      : { path: r.path, name: r.name, topic, by: 'person' as const })
    : r));
}

/**
 * The plan she validated. Refused (state unchanged) when a row names a subject
 * she never gave, or when the rows and her files differ.
 */
export function submitPlan(state: RunState, rows: readonly PlanRow[]): RunState {
  const step = currentStep(state);
  if (!step || step.kind !== 'plan') return state;
  const topics = planTopics(state);
  const allowed = new Set(topics.map(foldTopic));
  if (rows.some(r => r.topic !== null && !allowed.has(foldTopic(r.topic)))) return state;
  const files = new Set(state.files.map(f => f.path));
  const rowPaths = new Set(rows.map(r => r.path));
  if (rowPaths.size !== rows.length || rowPaths.size !== files.size || [...rowPaths].some(p => !files.has(p))) return state;
  return { ...state, plan: rows.map(r => ({ ...r })), index: state.index + 1 };
}

/**
 * The `file` job's outcome: kept for the closing card (the receipt to undo),
 * and the scenario moves on. Ignored unless the step on screen is that job.
 */
export function completeFileJob(state: RunState, result: FileJobResult): RunState {
  const step = currentStep(state);
  if (!step || step.kind !== 'job' || !step.run.includes('file')) return state;
  return { ...state, filed: result, index: state.index + 1 };
}

/** What the validated plan holds, for the closing card. */
export function planSummary(plan: readonly PlanRow[]): { files: number; subjects: number; unplaced: number } {
  const subjects = new Set(plan.filter(r => r.topic !== null).map(r => foldTopic(r.topic as string)));
  return { files: plan.length, subjects: subjects.size, unplaced: plan.filter(r => r.topic === null).length };
}
