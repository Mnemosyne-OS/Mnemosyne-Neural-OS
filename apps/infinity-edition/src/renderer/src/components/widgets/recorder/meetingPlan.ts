// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingPlan — after a meeting: the tasks and the follow-up appointments the
 * conversation decided, read out of its transcript (doc 153 §5, doc 112 lot 3).
 *
 * The model reads the thread through `toModelText`, the ONE renderer of a
 * transcript, so every line keeps its speaker track (« You » / « Them ») and a
 * task can be attributed by what was said, never by a name the model made up.
 *
 * 🚨 Nothing here writes. The tasks go to the To-do's own TaskPlanDialog, the
 * appointments to AppointmentPlanDialog; each writes only on the human's click.
 *
 * 🚨 Relative dates are resolved against the day the conversation TOOK PLACE,
 * not the day somebody reads it: « mardi prochain » said on the 12th is the
 * 20th even when the transcript is planned a week later.
 *
 * Every appointment's date is read by `parseExternalDate`, the agenda door's
 * own reader; one it cannot read is REFUSED and COUNTED, never guessed.
 *
 * The SAME call reads the promises (doc 154 lot 2): who promised what, to whom,
 * by when, both ways. The owner is told apart by their TRACK (and by their
 * enrolled voice on a one-track import), never by a name; a promise whose
 * promiser cannot be told apart is left out. 🎭 No deadline said = no
 * deadline: `dueAt` stays absent, and a deadline the reader cannot place is
 * COUNTED (`unreadDue`), never turned into « no deadline » in silence.
 *
 * @module widgets/recorder/meetingPlan
 */
import { extractJson, parseTaskPlan, type TaskPlanDraft } from '../chat/taskPlan';
import { parseExternalDate } from '../agenda/agendaDateInput';
import { foldText } from '@mnemosyne-workspace/widget-docs/todo/todoPeople';
import type { ThreadTurn, VoiceLabels } from './transcriptModel';

/** What the model reads of a conversation: the last part, when it is long. */
export const MEETING_PLAN_MAX_CHARS = 40_000;
export const MAX_APPOINTMENTS = 20;
export const MAX_PROMISES = 20;
const MAX_TITLE = 200;

export interface AppointmentDraft {
  title: string;
  startAt: number;
  endAt?: number;
  allDay: boolean;
  location?: string;
}

export interface MeetingPlanDraft {
  tasks: TaskPlanDraft;
  appointments: AppointmentDraft[];
  /** Appointments the model gave that could not be placed in time. */
  refused: number;
  promises: PromiseDraft[];
  /** Promises left out: no direction, or nothing promised. */
  refusedPromises: number;
  /** Promises past {@link MAX_PROMISES}, never read: COUNTED, so the cut is said. */
  overflowPromises: number;
  /** Appointments past {@link MAX_APPOINTMENTS}, never read: counted and said the same way. */
  overflowAppointments: number;
  /** Promises kept whose deadline could not be read (filed with none, and said). */
  unreadDue: number;
}

/** One promise as the conversation said it, before the human has looked. */
export interface PromiseDraft {
  /** `mine` = the owner promised; `theirs` = somebody promised the owner. */
  direction: 'mine' | 'theirs';
  /** The other side, as SPOKEN. Absent = nobody identifiable (« somebody »). */
  person?: string;
  /** What was promised, one line. */
  what: string;
  /** Epoch ms of the deadline that was said. Absent = none was said. */
  dueAt?: number;
  /** The deadline was said as a DAY, no time: `dueAt` is that day's midnight. */
  allDay?: true;
}

/** The after-meeting chain's dialogs, in the order they open. */
export type FollowUpStage = 'idle' | 'tasks' | 'promises' | 'appointments';

/**
 * The next dialog with something to show after `from`: tasks, then promises,
 * then appointments, then `idle`. A dialog with nothing in it is skipped — but
 * a list of refused items is something to show (the count is said there).
 *
 * 🚨 `done` = the dialogs already filed from this same analysis (doc 112
 * §17.3): skipped, because filing again writes a second copy of every item.
 */
export function followUpStageAfter(
  from: FollowUpStage, d: MeetingPlanDraft, done: ReadonlySet<FollowUpStage> = new Set(),
): FollowUpStage {
  const order: FollowUpStage[] = ['tasks', 'promises', 'appointments'];
  const has: Record<Exclude<FollowUpStage, 'idle'>, boolean> = {
    tasks: d.tasks.steps.length > 0,
    promises: d.promises.length > 0 || d.refusedPromises > 0 || d.overflowPromises > 0,
    appointments: d.appointments.length > 0 || d.refused > 0 || d.overflowAppointments > 0,
  };
  const startAt = from === 'idle' ? 0 : order.indexOf(from) + 1;
  for (const stage of order.slice(startAt)) {
    if (has[stage as Exclude<FollowUpStage, 'idle'>] && !done.has(stage)) return stage;
  }
  return 'idle';
}

/** How the owner shows up in the transcript lines (the labels `toModelText` wrote). */
export interface OwnerMarks {
  /** The owner's track label (« Toi » / « You »). */
  track: string;
  /** The enrolled-voice verdict label (« ta voix enrôlée »), when voices are measured. */
  voice?: string;
}

/**
 * The transcript the model reads, trimmed from the FRONT: the decisions of a
 * meeting are usually at its end, and that is what must survive the cap.
 */
export function transcriptForMeetingPlan(modelText: string): string {
  return modelText.length > MEETING_PLAN_MAX_CHARS ? modelText.slice(modelText.length - MEETING_PLAN_MAX_CHARS) : modelText;
}

/**
 * Whether `transcriptForMeetingPlan` drops the start of this thread.
 *
 * ⚖️ The cut is SAID, to the model (`cut` in the prompt) and to the person
 * (the follow-up line): a plan that silently never saw the first hour reads as
 * « nothing was decided » about it.
 */
export function isTranscriptCut(modelText: string): boolean {
  return modelText.length > MEETING_PLAN_MAX_CHARS;
}

/** `YYYY-MM-DD (weekday)` of a local day, for the prompt. */
function dayLine(at: number): string {
  const d = new Date(at);
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${key} (${d.toLocaleDateString('en-US', { weekday: 'long' })})`;
}

/**
 * The instruction. English on purpose: the model reads it, the person reads
 * what comes back, which is in the conversation's own language.
 */
export function buildMeetingPlanPrompt(args: {
  transcript: string;
  uiLanguage: string;
  /** When the conversation took place, epoch ms. */
  heldAt: number;
  /** The calendar appointment it was recorded during, if any. Background only. */
  meetingTitle?: string;
  /** The transcript given is only the END of a longer conversation. */
  cut?: boolean;
  /** How the owner's lines are labelled. Without it no promise can be given a direction. */
  owner?: OwnerMarks;
}): { systemPrompt: string; prompt: string } {
  const systemPrompt = [
    'You read the transcript of a recorded conversation and extract what it DECIDED. You answer with ONE JSON object and nothing else: no prose, no markdown fences.',
    'Shape: {"suggestedList": string, "steps": [{"title": string, "tasks": [string]}], "appointments": [{"title": string, "start": string, "end": string | null, "allDay": boolean, "location": string | null}], "promises": [{"direction": "mine" | "theirs", "person": string | null, "what": string, "due": string | null}]}',
    '- Each transcript line is "[timecode] SPEAKER: text". SPEAKER is a recording track label, not a person\'s name. Never give anyone a name that was not spoken.',
    '- steps/tasks: the things somebody agreed or was asked to do, concrete, one line each, in order. One step when there are no phases.',
    '- appointments: only the follow-up meetings, calls or deadlines the conversation actually fixed (a day was said). Never invent one.',
    `- The conversation took place on ${dayLine(args.heldAt)}. Resolve every relative date ("tomorrow", "next Tuesday", "mardi prochain", "dans deux semaines") against THAT day.`,
    '- start/end: local date-time "YYYY-MM-DDTHH:mm" without an offset; when no time was said, "YYYY-MM-DD" and allDay true. If the day cannot be resolved, leave the appointment out.',
    `- Write in the language of the conversation (the interface language is "${args.uiLanguage}").`,
    '- suggestedList: a short name for the list the tasks belong to (the project or the meeting), or "".',
    ...promiseRules(args.owner),
    '- Nothing decided: {"suggestedList": "", "steps": [], "appointments": [], "promises": []}.',
  ].join('\n');
  const background = args.meetingTitle ? `MEETING (from the calendar, background only): ${args.meetingTitle}\n\n` : '';
  const cutNote = args.cut
    ? `NOTE: the conversation is longer than this; only its last ${MEETING_PLAN_MAX_CHARS} characters are given. Do not guess what came before.\n\n`
    : '';
  const prompt = `${background}${cutNote}TRANSCRIPT:\n\n${args.transcript}\n\nJSON:`;
  return { systemPrompt, prompt };
}

/** The prompt's promise rules: who the owner is, which way a promise goes, and what is never made up. */
function promiseRules(owner: OwnerMarks | undefined): string[] {
  const ownerLine = owner
    ? `- The OWNER is the person using this app. Their lines are the ones whose SPEAKER begins with "${owner.track}"${owner.voice ? ` or carries "(${owner.voice})"` : ''}. Every other SPEAKER is somebody else.`
    : '- Who the owner of this recording is cannot be told from the transcript: give "promises": [].';
  return [
    ownerLine,
    '- promises: a commitment to do something for somebody ("I\'ll send you the quote on Friday"). "direction": "mine" when the OWNER promised it, "theirs" when somebody else promised it TO the owner. Leave out a promise between two other people, and one whose promiser you cannot tell apart.',
    '- promises.person: the other side\'s name ONLY if it was spoken in the conversation, else null. Never a SPEAKER label, never a guess.',
    '- promises.what: what was promised, one short line, in the conversation\'s words.',
    '- promises.due: the deadline that was SAID, in the same format as start; null when none was said. Never invent a deadline.',
    '- A promise goes in "promises" only, not again in "steps".',
  ];
}

/**
 * How the owner shows up in THIS thread, or undefined when no line is theirs:
 * nothing on the `me` track and no line whose voice was measured as the
 * owner's (a one-track import with no enrolled voice). Undefined makes the
 * prompt ask for no promise at all — a direction nobody can read is a guess.
 */
export function ownerMarksFor(
  thread: readonly Pick<ThreadTurn, 'track' | 'speaker'>[],
  labels: { me: string },
  voices?: VoiceLabels,
): OwnerMarks | undefined {
  const onMe = thread.some(turn => turn.track === 'me');
  const measured = !!voices && thread.some(turn => turn.speaker === 'owner');
  if (!onMe && !measured) return undefined;
  return { track: labels.me, ...(measured && voices ? { voice: voices.owner } : {}) };
}

/**
 * Every speaker label `toModelText` can write for this transcript: the three
 * tracks, the two voice verdicts, and each track with each verdict
 * (« Eux (une autre voix) »). None of them is ever a person's name.
 */
export function speakerLabelsOf(labels: { me: string; them: string; solo: string }, voices?: VoiceLabels): string[] {
  const tracks = [labels.me, labels.them, labels.solo];
  if (!voices) return tracks;
  const verdicts = [voices.owner, voices.other];
  return [...tracks, ...verdicts, ...tracks.flatMap(tr => verdicts.map(v => `${tr} (${v})`))];
}

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';

/** One appointment as the model wrote it → a draft, or null when it has no title or no readable start. */
export function toAppointment(raw: unknown): AppointmentDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title, MAX_TITLE);
  if (!title) return null;
  const start = typeof r.start === 'string' || typeof r.start === 'number' ? r.start : null;
  const startAt = parseExternalDate(start);
  if (startAt === null) return null;
  const dateOnly = typeof r.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.start.trim());
  const allDay = r.allDay === true || dateOnly;
  const endRaw = typeof r.end === 'string' || typeof r.end === 'number' ? r.end : null;
  const endAt = endRaw === null ? null : parseExternalDate(endRaw);
  const location = str(r.location, MAX_TITLE);
  return {
    title,
    startAt,
    allDay,
    ...(endAt !== null && endAt > startAt ? { endAt } : {}),
    ...(location ? { location } : {}),
  };
}

/**
 * One promise as the model wrote it → a draft, or null when it has no direction
 * or nothing promised. `dueUnread` is set when a deadline was given but could
 * not be placed in time: the promise is kept without one, and the count says so.
 *
 * 🎭 A « person » that is only a track label (« Eux », « You ») names nobody:
 * the model was told not to, and a label filed as a name is the made-up
 * attribution doc 112 §8 exists to prevent.
 */
export function toPromise(raw: unknown, trackLabels: readonly string[] = []): { draft: PromiseDraft; dueUnread: boolean } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.direction !== 'mine' && r.direction !== 'theirs') return null;
  const what = str(r.what, MAX_TITLE);
  if (!what) return null;
  const spoken = str(r.person, MAX_TITLE);
  const labels = new Set(trackLabels.map(foldText).filter(Boolean));
  const person = spoken && !labels.has(foldText(spoken)) ? spoken : '';
  const dueRaw = typeof r.due === 'string' || typeof r.due === 'number' ? r.due : null;
  const given = dueRaw !== null && String(dueRaw).trim() !== '';
  const dueAt = given ? parseExternalDate(dueRaw) : null;
  // A day without a time is a DAY (the appointments' rule): due at its end, never at midnight.
  const allDay = dueAt !== null && typeof dueRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueRaw.trim());
  return {
    draft: {
      direction: r.direction, what,
      ...(person ? { person } : {}),
      ...(dueAt !== null ? { dueAt } : {}),
      ...(allDay ? { allDay: true as const } : {}),
    },
    dueUnread: given && dueAt === null,
  };
}

/**
 * The draft, or null when the answer carries no plan at all. An answer with
 * nothing in it is a valid « nothing was decided », and comes back empty.
 *
 * @param trackLabels - the speaker labels of the transcript, never accepted as a person's name.
 */
export function parseMeetingPlan(text: string, trackLabels: readonly string[] = []): MeetingPlanDraft | null {
  const json = extractJson(text);
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const obj = json as Record<string, unknown>;
  const hasTasks = Array.isArray(obj.steps) || Array.isArray(obj.tasks);
  const hasAppointments = Array.isArray(obj.appointments);
  const hasPromises = Array.isArray(obj.promises);
  if (!hasTasks && !hasAppointments && !hasPromises) return null;
  const tasks = (hasTasks ? parseTaskPlan(text) : null) ?? { suggestedList: null, steps: [] };
  const allAppointments = hasAppointments ? (obj.appointments as unknown[]) : [];
  const rawAppointments = allAppointments.slice(0, MAX_APPOINTMENTS);
  const appointments: AppointmentDraft[] = [];
  for (const raw of rawAppointments) {
    const a = toAppointment(raw);
    if (a) appointments.push(a);
  }
  const allPromises = hasPromises ? (obj.promises as unknown[]) : [];
  const rawPromises = allPromises.slice(0, MAX_PROMISES);
  const promises: PromiseDraft[] = [];
  let unreadDue = 0;
  for (const raw of rawPromises) {
    const p = toPromise(raw, trackLabels);
    if (!p) continue;
    promises.push(p.draft);
    if (p.dueUnread) unreadDue += 1;
  }
  return {
    tasks, appointments, refused: rawAppointments.length - appointments.length,
    promises, refusedPromises: rawPromises.length - promises.length, unreadDue,
    overflowPromises: allPromises.length - rawPromises.length,
    overflowAppointments: allAppointments.length - rawAppointments.length,
  };
}
