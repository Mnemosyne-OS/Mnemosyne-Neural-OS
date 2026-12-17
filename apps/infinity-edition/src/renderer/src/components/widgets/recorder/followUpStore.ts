// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * followUpStore — the tasks-and-appointments analysis of a recording
 * (`recorder.followUp.open`), kept between two presses (doc 112 §17.3).
 *
 * ## Why this file exists
 *
 * The analysis lived in the hook's state and was dropped when the last dialog
 * closed, so every later press asked the model again instead of showing the
 * tasks it had already produced. Same failure, and same cure, as the summary
 * note (summaryStore): keep the draft per recording, show it again for free,
 * and make asking again a gesture of its own.
 *
 * 🚨 What has been FILED is kept too, per dialog. Filing writes into the To-do
 * or the Agenda and nothing there refuses a second copy, so a dialog whose
 * items were already filed is never opened again from the kept analysis: the
 * panel says where they went instead.
 *
 * ⚖️ localStorage, like the summary next to it. A wiped store (doc 194 §1.1)
 * costs one new analysis, which is what every press cost before this file.
 *
 * 🎭 Every read tolerates rubbish and returns null: a record from another
 * version, a half-written value, a storage that throws. None may open a
 * dialog with half a plan in it.
 *
 * @module widgets/recorder/followUpStore
 */
import type { AppointmentDraft, FollowUpStage, MeetingPlanDraft, PromiseDraft } from './meetingPlan';
import type { TaskPlanStep } from '../chat/taskPlan';

/** One dialog of the chain, the three that can be filed. */
export type FollowUpPart = Exclude<FollowUpStage, 'idle'>;

/** What one dialog filed, and where. */
export interface FiledPart {
  /** Epoch ms of the filing. */
  at: number;
  /** How many items went in. */
  count: number;
  /** The To-do list they went into (tasks and promises), to open it. */
  listKey?: string;
  /** That list's name, as the person reads it. */
  list?: string;
}

/** One recording's kept analysis. */
export interface KeptFollowUp {
  /** The plan as the model's parser produced it, the dialogs' input. */
  draft: MeetingPlanDraft;
  /** Epoch ms of the model call that produced it. */
  at: number;
  /** That call read only the END of a long conversation. */
  cut: boolean;
  /** Per dialog, what it filed: a dialog listed here is never opened again from this analysis. */
  filed: Partial<Record<FollowUpPart, FiledPart>>;
}

const PREFIX = 'mnemo:recorder_followup:';
const PARTS: readonly FollowUpPart[] = ['tasks', 'promises', 'appointments'];

/** The storage key of one recording's analysis: one key per recording, never shared. */
export function followUpKey(recordingId: string): string {
  return `${PREFIX}${recordingId}`;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const optString = (v: unknown): boolean => v === undefined || typeof v === 'string';

function isStep(v: unknown): v is TaskPlanStep {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.title === 'string' && Array.isArray(o.tasks) && o.tasks.every(x => typeof x === 'string');
}

function isAppointment(v: unknown): v is AppointmentDraft {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.title === 'string' && isTime(o.startAt) && (o.endAt === undefined || isTime(o.endAt))
    && typeof o.allDay === 'boolean' && optString(o.location);
}

function isPromise(v: unknown): v is PromiseDraft {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (o.direction === 'mine' || o.direction === 'theirs') && typeof o.what === 'string' && optString(o.person)
    && (o.dueAt === undefined || isTime(o.dueAt)) && (o.allDay === undefined || o.allDay === true);
}

/** The draft as the model's parser wrote it, or null: never half a plan. */
function parsePlan(v: unknown): MeetingPlanDraft | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const tasks = o.tasks as Record<string, unknown> | null | undefined;
  if (!tasks || typeof tasks !== 'object') return null;
  if (!(tasks.suggestedList === null || typeof tasks.suggestedList === 'string')) return null;
  if (!Array.isArray(tasks.steps) || !tasks.steps.every(isStep)) return null;
  if (!Array.isArray(o.appointments) || !o.appointments.every(isAppointment)) return null;
  if (!Array.isArray(o.promises) || !o.promises.every(isPromise)) return null;
  const counts = ['refused', 'refusedPromises', 'overflowPromises', 'overflowAppointments', 'unreadDue'] as const;
  if (!counts.every(k => isCount(o[k]))) return null;
  return {
    tasks: { suggestedList: tasks.suggestedList as string | null, steps: tasks.steps as TaskPlanStep[] },
    appointments: o.appointments as AppointmentDraft[],
    promises: o.promises as PromiseDraft[],
    refused: o.refused as number,
    refusedPromises: o.refusedPromises as number,
    overflowPromises: o.overflowPromises as number,
    overflowAppointments: o.overflowAppointments as number,
    unreadDue: o.unreadDue as number,
  };
}

function parseFiled(v: unknown): FiledPart | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isTime(o.at) || !isCount(o.count)) return null;
  return {
    at: o.at, count: o.count,
    ...(typeof o.listKey === 'string' && o.listKey ? { listKey: o.listKey } : {}),
    ...(typeof o.list === 'string' && o.list ? { list: o.list } : {}),
  };
}

/**
 * Coerce whatever is in storage into a kept analysis, or null.
 *
 * A filed part that does not read is DROPPED (the dialog is offered again),
 * never invented: a record saying « filed » that nobody can date would hide a
 * dialog the person still needs.
 */
export function parseFollowUp(raw: string | null): KeptFollowUp | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.warn('[recorder] kept follow-up unreadable, ignored:', err instanceof Error ? err.message : err);
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const o = parsed as Record<string, unknown>;
  const draft = parsePlan(o.draft);
  if (!draft || !isTime(o.at)) return null;
  const filed: KeptFollowUp['filed'] = {};
  const rawFiled = o.filed && typeof o.filed === 'object' ? o.filed as Record<string, unknown> : {};
  for (const part of PARTS) {
    const f = parseFiled(rawFiled[part]);
    if (f) filed[part] = f;
  }
  return { draft, at: o.at, cut: o.cut === true, filed };
}

/** This recording's kept analysis, or null, including on a machine where storage throws. */
export function readFollowUp(recordingId: string): KeptFollowUp | null {
  try {
    return parseFollowUp(window.localStorage.getItem(followUpKey(recordingId)));
  } catch (err) {
    console.warn('[recorder] kept follow-up not readable:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Keep this analysis for this recording. Returns whether storage accepted it. */
export function saveFollowUp(recordingId: string, kept: KeptFollowUp): boolean {
  try {
    window.localStorage.setItem(followUpKey(recordingId), JSON.stringify(kept));
    return true;
  } catch (err) {
    console.warn('[recorder] follow-up not kept:', err instanceof Error ? err.message : err);
    return false;
  }
}

/** The dialogs whose items were filed. */
export function filedParts(kept: KeptFollowUp | null): Set<FollowUpPart> {
  return new Set(kept ? PARTS.filter(p => kept.filed[p]) : []);
}

/**
 * Where the filed items can be seen: the To-do list of the tasks (or of the
 * promises), else the Agenda. Items filed in the To-do whose list is not
 * known (a record that lost it) still open the To-do: `listKey: ''` opens it
 * on its own view, never « nothing to do » over tasks that were filed.
 */
export function filedPlace(kept: KeptFollowUp): { listKey: string } | 'agenda' | null {
  const listKey = kept.filed.tasks?.listKey ?? kept.filed.promises?.listKey;
  if (listKey) return { listKey };
  if (kept.filed.tasks || kept.filed.promises) return { listKey: '' };
  return kept.filed.appointments ? 'agenda' : null;
}
