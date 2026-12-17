// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingPromises — the promises a meeting made, between the model's draft and
 * the To-do (doc 154 lot 2). Pure: no store, no IPC.
 *
 * Three steps:
 *   1. `resolvePromisePeople`: a SPOKEN name meets the participants of the
 *      appointment the recording belongs to (doc 154 lot 1). A match gives the
 *      promise that participant's email, so the person's sheet finds it by the
 *      same identity the Agenda uses. 🚨 Only an unambiguous match: a first
 *      name shared by two participants gives nobody an email.
 *   2. the dialog edits the items (`PromiseItem`).
 *   3. `promisesToPlannedTasks`: each item becomes a To-do task carrying its
 *      promise, its deadline when one was said, and where it was heard.
 *
 * 🎭 A promise with nobody identified stays without a person: the task text
 * says « somebody » through `t()`, and the stored promise has NO `person`.
 *
 * @module widgets/recorder/meetingPromises
 */
import type { AgendaAttendee } from '../agenda/agendaShared';
import type { PlannedTask } from '../todo/todoPlanCore';
import type { PromiseSource, TaskPromise } from '../todo/todoShared';
import { foldText, samePerson } from '@mnemosyne-workspace/widget-docs/todo/todoPeople';
import type { PromiseDraft } from './meetingPlan';

/** One promise as the confirmation dialog edits it. */
export interface PromiseItem {
  direction: 'mine' | 'theirs';
  /** The other side's name, as spoken or typed; '' = somebody. */
  person: string;
  /** From the linked appointment's participant; valid only while `person` still names them. */
  email?: string;
  /** The name `email` was matched to. Retyping the name to somebody else drops the email. */
  emailFor?: string;
  what: string;
  /** Absent = no deadline. */
  dueAt?: number;
  /** The deadline is a DAY, no time (said as a day, or picked as one in the dialog). */
  allDay?: true;
}

/**
 * Where a promise read from this recording was heard. The title is the
 * appointment's, else the label somebody gave the recording, else NONE: a
 * recording with neither is titled by its date on screen, and the source line
 * already says the date (« Enregistrement 12 oct. — 12 oct. 2026 » said it twice).
 */
export function promiseSourceFor(rec: { id: string; startedAt: string; label?: string; meetingTitle?: string }): PromiseSource {
  const at = new Date(rec.startedAt).getTime();
  const title = (rec.meetingTitle ?? rec.label ?? '').trim();
  return {
    recordingId: rec.id,
    ...(Number.isFinite(at) ? { at } : {}),
    ...(title ? { title } : {}),
  };
}

/**
 * The participant a spoken name designates, or null. Exact (folded) full name
 * first; then a single spoken word equal to the FIRST name of exactly one
 * participant. The owner (`self`) is never the other side.
 */
export function matchAttendee(spoken: string, attendees: readonly AgendaAttendee[]): AgendaAttendee | null {
  const name = foldText(spoken);
  if (!name) return null;
  const others = attendees.filter(a => !a.self && a.name);
  const exact = others.filter(a => samePerson({ name: a.name }, { name: spoken }));
  if (exact.length === 1) return exact[0] ?? null;
  if (exact.length > 1 || name.includes(' ')) return null;
  const byFirst = others.filter(a => foldText(a.name ?? '').split(' ')[0] === name);
  return byFirst.length === 1 ? byFirst[0] ?? null : null;
}

/**
 * The model's drafts as dialog items, each spoken name matched against the
 * appointment's participants (none when the recording belongs to no meeting).
 * A match takes the participant's full name and email; the person sees both
 * before anything is written, and can change them.
 */
export function resolvePromisePeople(drafts: readonly PromiseDraft[], attendees: readonly AgendaAttendee[]): PromiseItem[] {
  return drafts.map((d) => {
    const spoken = d.person ?? '';
    const hit = spoken ? matchAttendee(spoken, attendees) : null;
    const person = hit?.name ?? spoken;
    return {
      direction: d.direction,
      person,
      what: d.what,
      ...(hit?.email ? { email: hit.email, emailFor: person } : {}),
      ...(d.dueAt !== undefined ? { dueAt: d.dueAt } : {}),
      ...(d.dueAt !== undefined && d.allDay ? { allDay: true as const } : {}),
    };
  });
}

/** The email an item may still carry: only while its name is the one it was matched to. */
export function itemEmail(item: PromiseItem): string | undefined {
  return item.email && item.emailFor !== undefined && foldText(item.emailFor) === foldText(item.person)
    ? item.email
    : undefined;
}

type T = (key: string, params?: Record<string, string | number>) => string;

/** The task line a promise reads as in the To-do: « … (for Léa) » or « Wait for Léa: … ». */
export function promiseTaskText(item: Pick<PromiseItem, 'direction' | 'person' | 'what'>, t: T): string {
  const person = item.person.trim() || t('promises.somebody');
  const what = item.what.trim();
  return item.direction === 'mine'
    ? t('promises.taskMine', { what, person })
    : t('promises.taskTheirs', { what, person });
}

/**
 * The items the human kept, as To-do tasks. An item with nothing promised is
 * left out (the dialog does not count it either).
 */
export function promisesToPlannedTasks(items: readonly PromiseItem[], source: PromiseSource | null, t: T): PlannedTask[] {
  const out: PlannedTask[] = [];
  for (const item of items) {
    if (!item.what.trim()) continue;
    const name = item.person.trim();
    const email = itemEmail(item);
    const hasDue = item.dueAt !== undefined && Number.isFinite(item.dueAt);
    const promise: TaskPromise = {
      direction: item.direction,
      ...(name || email ? { person: { ...(name ? { name } : {}), ...(email ? { email } : {}) } } : {}),
      ...(source ? { source } : {}),
      // A day flag with no day is nothing: it travels only with a deadline.
      ...(hasDue && item.allDay ? { allDay: true as const } : {}),
    };
    out.push({
      text: promiseTaskText(item, t),
      promise,
      ...(hasDue ? { dueAt: item.dueAt } : {}),
    });
  }
  return out;
}
