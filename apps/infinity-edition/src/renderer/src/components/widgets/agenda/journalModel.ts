// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * journalModel — the pure half of the evening journal (doc 154 lot 6).
 *
 * A PROPOSAL assembled by code, never by a model: what the day left in
 * Mnemosyne, each line under its source. The person reads it, edits it, and
 * files it in a vault they choose; nothing here writes anything.
 *
 * Sections, in order:
 * - Agenda: today's appointments that have STARTED (held, or under way), with
 *   their people by name (never an address), journées entières included; one
 *   the owner declined is not « held »;
 * - To-do: tasks checked today (`completedAt` today; absent is never today),
 *   promises left to their own section;
 * - Promises: born today (`createdAt` today) and kept today (checked today),
 *   both directions;
 * - Recordings: the recordings started today, by title, with the first line
 *   of the note already written for them (doc 112 summaryStore) when there is one;
 * - Agents: the agent cards on the board that finished today.
 *
 * 🎭 What is empty is not said (no « 0 tasks »). A store that could not be
 * read gets its line « lecture impossible », never read as empty. When every
 * section is empty, the journal is ONE sentence: « Journée sans trace dans
 * Mnemosyne ».
 *
 * @module widgets/agenda/journalModel
 */
import { occurrencesInRange } from './agendaRecurrence';
import type { AgendaEvent } from './agendaShared';
import { CARD_LINE_MAX, sourcedLine } from './meetingPrep';
import { attendeeNames, type StoreRead } from './briefingModel';
import { allTasks, dayKey, type TodoData } from '@mnemosyne-workspace/widget-docs/todo/todoShared';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Every journal card publishes under its own module id that starts with this. */
export const JOURNAL_SOURCE_PREFIX = 'host:journal:';
/** Items per section; the rest is counted. */
export const JOURNAL_MAX_ITEMS = 30;

/** The cockpit module id of one day's journal card. */
export function journalSourceId(day: string): string {
  return `${JOURNAL_SOURCE_PREFIX}${day}`;
}

/** A recording of the day, as the journal reads it. */
export interface JournalRecording {
  id: string;
  /** ISO start. */
  startedAt: string;
  /** The name given, else the appointment's title, else absent. */
  title?: string;
  /** The first line of the note written for it, when one exists. */
  summary?: string;
}

export interface JournalInput {
  now: number;
  lang: string;
  agenda: StoreRead<readonly AgendaEvent[]>;
  todo: StoreRead<TodoData>;
  recordings: StoreRead<readonly JournalRecording[]>;
  /** The agent cards that finished today, by title. */
  agents: readonly string[];
}

type SectionKey = 'agenda' | 'todo' | 'promises' | 'recordings' | 'agents';

export interface JournalSection {
  key: SectionKey;
  source: string;
  items: string[];
  more: number;
}

export interface Journal {
  day: string;
  title: string;
  sections: JournalSection[];
  /** Nothing at all today: the journal is one sentence. */
  empty: boolean;
}

function startOfDay(at: number): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function startOfTomorrow(at: number): number {
  const d = new Date(at);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** True when the epoch ms falls in today's local day. Absent or unreadable is never today. */
function isToday(at: number | undefined, now: number): boolean {
  return typeof at === 'number' && Number.isFinite(at) && at >= startOfDay(now) && at < startOfTomorrow(now);
}

/** The first non-empty line of a Markdown note, its heading marks removed. */
export function firstLine(note: string | undefined): string | undefined {
  if (!note) return undefined;
  for (const raw of note.split('\n')) {
    const line = raw.replace(/^#+\s*/, '').replace(/^[-*]\s+/, '').trim();
    if (line) return line;
  }
  return undefined;
}

/** The sections of the day. Pure: the same input gives the same journal. */
export function buildJournal(input: JournalInput, t: T): Journal {
  const { now, lang } = input;
  const day = dayKey(now);
  const fmtTime = (at: number) => new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  const title = t('journal.title', { date: new Date(now).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' }) });
  const sections: JournalSection[] = [];
  const push = (key: SectionKey, source: string, items: string[]) => {
    if (items.length === 0) return;
    sections.push({ key, source, items: items.slice(0, JOURNAL_MAX_ITEMS), more: Math.max(0, items.length - JOURNAL_MAX_ITEMS) });
  };
  const unread = (key: SectionKey, source: string) => sections.push({ key, source, items: [t('briefing.unread')], more: 0 });
  const run: JournalRun = { now, t, fmtTime, push, unread };

  agendaSection(run, input.agenda);
  todoSections(run, input.todo);
  recordingsSection(run, input.recordings);

  // The agents that finished today, as their cards say.
  push('agents', t('briefing.src.agents'), input.agents.map((title) => t('journal.item.agentDone', { title })));

  return { day, title, sections, empty: sections.length === 0 };
}

/** What every section of one journal shares: the clock, the words, how a section is added. */
interface JournalRun {
  now: number;
  t: T;
  fmtTime: (at: number) => string;
  push: (key: SectionKey, source: string, items: string[]) => void;
  unread: (key: SectionKey, source: string) => void;
}

/** The Agenda: today's appointments that started, the owner's declined ones left out. */
function agendaSection(run: JournalRun, agenda: JournalInput['agenda']): void {
  const { now, t, fmtTime, push, unread } = run;
  const agendaSrc = t('briefing.src.agenda');
  if (agenda.status === 'unread') unread('agenda', agendaSrc);
  else if (agenda.status === 'ready') {
    const from = startOfDay(now);
    const held: Array<{ at: number; line: string }> = [];
    for (const event of agenda.data) {
      if ((event.attendees ?? []).some((a) => a.self && a.response === 'declined')) continue;
      for (const occ of occurrencesInRange(event, from, startOfTomorrow(now) - 1, 4)) {
        if (occ.start > now) continue;
        const who = attendeeNames(event, t);
        const when = event.allDay ? t('briefing.allDay') : fmtTime(occ.start);
        held.push({ at: occ.start, line: who ? t('briefing.item.meetingWith', { time: when, title: event.title, names: who }) : t('briefing.item.meeting', { time: when, title: event.title }) });
      }
    }
    push('agenda', agendaSrc, held.sort((a, b) => a.at - b.at).map((h) => h.line));
  }
}

/** The To-do: tasks checked today; promises born or kept today. */
function todoSections(run: JournalRun, todo: JournalInput['todo']): void {
  const { now, t, push, unread } = run;
  const todoSrc = t('briefing.src.todo');
  const promiseSrc = t('briefing.src.promises');
  if (todo.status === 'unread') unread('todo', todoSrc);
  else if (todo.status === 'ready') {
    const tasks = allTasks(todo.data);
    const done = tasks
      .filter(({ task }) => task.completed && !task.promise && isToday(task.completedAt, now))
      .sort((a, b) => (a.task.completedAt ?? 0) - (b.task.completedAt ?? 0))
      .map(({ task }) => task.text);
    push('todo', todoSrc, done);
    const promises: string[] = [];
    for (const { task } of tasks) {
      if (!task.promise) continue;
      const born = isToday(task.createdAt, now);
      const kept = task.completed && isToday(task.completedAt, now);
      if (born && kept) promises.push(t('journal.item.promiseBornKept', { text: task.text }));
      else if (born) promises.push(t('journal.item.promiseBorn', { text: task.text }));
      else if (kept) promises.push(t('journal.item.promiseKept', { text: task.text }));
    }
    push('promises', promiseSrc, promises);
  }
}

/** The recordings of today, with the first line of their note when one exists. */
function recordingsSection(run: JournalRun, recordings: JournalInput['recordings']): void {
  const { now, t, fmtTime, push, unread } = run;
  const recSrc = t('journal.src.recordings');
  if (recordings.status === 'unread') unread('recordings', recSrc);
  else if (recordings.status === 'ready') {
    const recs = recordings.data
      .map((r) => ({ r, at: Date.parse(r.startedAt) }))
      .filter(({ at }) => isToday(at, now))
      .sort((a, b) => a.at - b.at)
      .map(({ r, at }) => {
        const name = r.title?.trim() || t('journal.item.untitledRecording');
        const head = `${fmtTime(at)} ${name}`;
        return r.summary ? t('journal.item.recordingWithNote', { head, note: r.summary }) : head;
      });
    push('recordings', recSrc, recs);
  }
}

/** The lines a card shows (the cockpit draws at most four). */
export const JOURNAL_CARD_LINES = 4;

/**
 * The card's lines: one per section, source first, at most four. Five
 * sections do not fit: the last line then names what is left (« Et 2 autres :
 * Enregistrements, Agents »), never a section silently dropped.
 */
export function journalLines(j: Journal, t: T): string[] {
  if (j.empty) return [t('journal.empty')];
  const line = (s: JournalSection) => sourcedLine(s.source, s.items.join(' · '), CARD_LINE_MAX);
  if (j.sections.length <= JOURNAL_CARD_LINES) return j.sections.map(line);
  const shown = j.sections.slice(0, JOURNAL_CARD_LINES - 1);
  const rest = j.sections.slice(JOURNAL_CARD_LINES - 1);
  const more = t('journal.moreSections', { count: rest.length, sources: rest.map((s) => s.source).join(', ') });
  return [...shown.map(line), more.length > CARD_LINE_MAX ? more.slice(0, CARD_LINE_MAX - 1) + '…' : more];
}

/** The proposal the person edits: Markdown, each section under its source. */
export function journalMarkdown(j: Journal, t: T): string {
  const lines = [`# ${j.title}`, ''];
  if (j.empty) { lines.push(t('journal.empty'), ''); return lines.join('\n'); }
  for (const s of j.sections) {
    lines.push(`## ${s.source}`, '');
    for (const item of s.items) lines.push(`- ${item}`);
    if (s.more > 0) lines.push(`- ${t('briefing.more', { count: s.more })}`);
    lines.push('');
  }
  return lines.join('\n');
}

/** The ceiling of what the model may write back: a journal entry, not an essay. */
export const JOURNAL_MODEL_MAX_TOKENS = 900;

/**
 * The ONE call « Rédiger avec le modèle » makes (doc 154 lot 6): the proposal
 * as it stands in the editor, rewritten as a short entry. Memory is OFF for
 * that call (`disableRAG` at the call site): the facts are what is on screen,
 * nothing is searched, and the model is told to add nothing.
 */
export function journalPrompt(markdown: string, lang: string): { systemPrompt: string; prompt: string } {
  return {
    systemPrompt: [
      'You turn a list of facts from one day into a short personal journal entry, in the first person.',
      `Write in the language whose code is "${lang}".`,
      'Use ONLY the facts given. Add no event, no person, no feeling, no number that is not in them.',
      'Keep the name of each source (Agenda, To-do, Recordings…) visible, as a short heading or in the sentence.',
      'Return Markdown, starting with the same first-level title.',
    ].join(' '),
    prompt: markdown,
  };
}
