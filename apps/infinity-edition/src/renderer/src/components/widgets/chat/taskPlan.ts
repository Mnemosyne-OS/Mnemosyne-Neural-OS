// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * taskPlan — the conversation, read back as a list of things to do.
 *
 * The prompt asks the model for STRICT JSON: ordered steps, each with its
 * tasks, plus a suggested list name. The parser is the defensive half — models
 * wrap JSON in fences, prepend a sentence, or return a bare array — and it is
 * where every shape the dialog will trust is enforced: lengths capped, empties
 * dropped, order kept.
 *
 * 🚨 Nothing here writes. The draft goes to a dialog where the human reads it,
 * edits it, picks the list and presses Create (doc 96 §13). A model that "put
 * tasks in your backlog" on a sentence would be the automatic write memory must
 * never do behind the human's back — the same rule the fact extraction follows.
 *
 * Pure and testable without a model: the two functions take and return data.
 *
 * @module widgets/chat/taskPlan
 */
import type { Message } from './chatTypes';

export interface TaskPlanStep {
  title: string;
  tasks: string[];
}

export interface TaskPlanDraft {
  /** A list name the model thought fit the topic; the dialog offers it. */
  suggestedList: string | null;
  steps: TaskPlanStep[];
}

/** How much of the conversation the model reads: the last N turns, capped. */
export const PLAN_MAX_MESSAGES = 30;
export const PLAN_MAX_CHARS = 24_000;
export const PLAN_MAX_STEPS = 12;
export const PLAN_MAX_TASKS_PER_STEP = 30;
const MAX_TITLE = 80;
const MAX_TASK = 300;

/**
 * The transcript the model reads, newest last, trimmed from the FRONT so the
 * most recent decisions — the ones the person means by "what we said" — always
 * survive the cap.
 */
export function transcriptForPlan(messages: readonly Message[]): string {
  const recent = messages
    .filter(m => m.content && !m.error)
    .slice(-PLAN_MAX_MESSAGES)
    .map(m => `${m.role === 'user' ? 'USER' : 'MNEMOSYNE'}: ${m.content.trim()}`);
  let text = recent.join('\n\n');
  if (text.length > PLAN_MAX_CHARS) text = text.slice(text.length - PLAN_MAX_CHARS);
  return text;
}

/**
 * The instruction. English on purpose: it is read by the model, not the human,
 * and the tasks come back in the conversation's own language because the
 * transcript is in it and the prompt says so.
 */
export function buildTaskPlanPrompt(transcript: string, uiLanguage: string): { systemPrompt: string; prompt: string } {
  const systemPrompt = [
    'You turn a conversation into an ordered task plan. You answer with ONE JSON object and nothing else:',
    'no prose, no markdown fences, no comments.',
    'Shape: {"suggestedList": string, "steps": [{"title": string, "tasks": [string]}]}',
    '- steps: the phases of the work, in the order they must be done. One step when the work has no phases.',
    '- title: short (a few words). tasks: concrete, actionable, one line each, in execution order.',
    '- Only include things the conversation actually decided or asked to do. Never invent tasks.',
    '- suggestedList: a short name for the list these tasks belong to (the project or topic), in the language of the conversation.',
    `- Write titles and tasks in the language of the conversation (the interface language is "${uiLanguage}").`,
    '- If the conversation contains nothing to do, answer {"suggestedList": "", "steps": []}.',
  ].join('\n');
  const prompt = `CONVERSATION:\n\n${transcript}\n\nJSON:`;
  return { systemPrompt, prompt };
}

/** The first balanced JSON object or array in the text, or null.
 *  Exported: `chatOpsPlan` parses a model answer of the same family, and a
 *  second copy of this would drift away from the fences it has learned. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const starts = [cleaned.indexOf('{'), cleaned.indexOf('[')].filter(i => i >= 0);
  if (starts.length === 0) return null;
  const start = Math.min(...starts);
  const open = cleaned[start];
  const close = open === '{' ? '}' : ']';
  const end = cleaned.lastIndexOf(close);
  if (end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';

function toStep(raw: unknown, index: number): TaskPlanStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const rawTasks = Array.isArray(r.tasks) ? r.tasks : [];
  const tasks: string[] = [];
  for (const item of rawTasks) {
    // A task may come as a string or as {text} / {task} — models vary.
    const text = typeof item === 'string'
      ? str(item, MAX_TASK)
      : str((item as Record<string, unknown> | null)?.text ?? (item as Record<string, unknown> | null)?.task, MAX_TASK);
    if (text) tasks.push(text);
    if (tasks.length >= PLAN_MAX_TASKS_PER_STEP) break;
  }
  if (tasks.length === 0) return null;
  const title = str(r.title ?? r.name ?? r.step, MAX_TITLE) || `${index + 1}`;
  return { title, tasks };
}

/**
 * The draft, or null when the text carries no usable plan. An EMPTY plan
 * (`steps: []`) is a valid answer — "nothing to do here" — and comes back as a
 * draft with no steps, which the dialog states rather than treating as a crash.
 */
export function parseTaskPlan(text: string): TaskPlanDraft | null {
  const json = extractJson(text);
  if (json === null) return null;
  // A bare array is read as one step with no title.
  const obj: Record<string, unknown> = Array.isArray(json) ? { steps: [{ title: '', tasks: json }] } : (json as Record<string, unknown>);
  if (!obj || typeof obj !== 'object') return null;
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : Array.isArray(obj.tasks) ? [{ title: '', tasks: obj.tasks }] : null;
  if (!rawSteps) return null;
  const steps: TaskPlanStep[] = [];
  rawSteps.forEach((raw, i) => {
    const step = toStep(raw, i);
    if (step && steps.length < PLAN_MAX_STEPS) steps.push(step);
  });
  const suggested = str(obj.suggestedList ?? obj.list, MAX_TITLE);
  return { suggestedList: suggested || null, steps };
}

/** How many tasks a draft holds, for the button that names the count. */
export function countPlanTasks(draft: TaskPlanDraft): number {
  return draft.steps.reduce((n, s) => n + s.tasks.length, 0);
}
