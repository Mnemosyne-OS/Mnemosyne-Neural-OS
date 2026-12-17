// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaExternal — the first pass over what an EXTERNAL caller sends to the
 * calendar door (`sdk.agenda.add` / `sdk.agenda.apply`), before it reaches
 * the pure appliers. The mirror of `todoExternal`, same reason for living
 * here: the app and the headless daemon must run ONE gate, not two copies.
 *
 * The renderer's `normalizeEvent` is the real judge of an event — this only
 * stops a garbage payload from travelling.
 *
 * @module agenda/agendaExternal
 */
import { normalizeAttendees, type AgendaAttendee } from './agendaShared';

export const AGENDA_SCOPE = 'agenda:write';
export const AGENDA_INTENT = 'AGENDA_WRITE';
export const AGENDA_READ_SCOPE = 'agenda:read';
export const AGENDA_READ_INTENT = 'AGENDA_READ';
/** A plan is a handful of appointments; an agent sending more is sending a document. */
export const AGENDA_MAX_EVENTS = 50;
export const AGENDA_MAX_OPS = 50;
const MAX_TITLE = 300;
const MAX_TEXT = 4000;
const RECURRENCE_KINDS = new Set(['daily', 'weekly', 'monthly', 'yearly']);

export interface CleanEvent {
  title: string;
  start: string | number;
  end?: string | number;
  allDay?: boolean;
  location?: string;
  description?: string;
  recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  alarmMinutesBefore?: number;
  /** Who is in it (doc 154 lot 1), each entry already through `normalizeAttendee`. */
  attendees?: AgendaAttendee[];
}

/** The events as the door will carry them: trimmed, capped, unreadable entries dropped. */
export function cleanExternalEvents(raw: unknown): CleanEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: CleanEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = typeof r.title === 'string' ? r.title.trim().slice(0, MAX_TITLE) : '';
    const start = typeof r.start === 'string' ? r.start.trim() : typeof r.start === 'number' ? r.start : '';
    if (!title || !start) continue;
    const event: CleanEvent = { title, start };
    if (typeof r.end === 'string' && r.end.trim()) event.end = r.end.trim();
    else if (typeof r.end === 'number') event.end = r.end;
    if (r.allDay === true) event.allDay = true;
    if (typeof r.location === 'string' && r.location.trim()) event.location = r.location.trim().slice(0, MAX_TITLE);
    if (typeof r.description === 'string' && r.description.trim()) event.description = r.description.trim().slice(0, MAX_TEXT);
    if (typeof r.recurrence === 'string' && RECURRENCE_KINDS.has(r.recurrence)) {
      event.recurrence = r.recurrence as CleanEvent['recurrence'];
    }
    if (typeof r.alarmMinutesBefore === 'number' && Number.isFinite(r.alarmMinutesBefore)) {
      event.alarmMinutesBefore = Math.max(0, Math.min(10_080, Math.round(r.alarmMinutesBefore)));
    }
    const attendees = normalizeAttendees(r.attendees);
    if (attendees) event.attendees = attendees;
    out.push(event);
    if (out.length >= AGENDA_MAX_EVENTS) break;
  }
  return out;
}

/**
 * Shape gate only — `applyAgendaOps` is the one judge of what is possible.
 * Counted, not just cut: the slice that would vanish is a slice of REMOVALS
 * the caller believes it has made.
 */
export function cleanAgendaOps(raw: unknown): { ops: Array<Record<string, unknown>>; overflow: number } {
  if (!Array.isArray(raw)) return { ops: [], overflow: 0 };
  const ops: Array<Record<string, unknown>> = [];
  let overflow = 0;
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r['op'] !== 'string' || !r['op']) continue;
    if (typeof r['event'] !== 'string' || !r['event']) continue;
    if (ops.length >= AGENDA_MAX_OPS) { overflow += 1; continue; }
    ops.push(r);
  }
  return { ops, overflow };
}

/** The read options exactly as the app's `sdk.agenda.read` handler shapes them. */
export function cleanAgendaReadOptions(p: Record<string, unknown>):
  { from?: number; to?: number; includePast: boolean; limit?: number } {
  const num = (key: string): number | undefined => {
    const v = p[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  };
  const from = num('from');
  const to = num('to');
  const limit = num('limit');
  return {
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
    includePast: p['includePast'] === true,
    ...(limit !== undefined ? { limit: Math.max(1, Math.round(limit)) } : {}),
  };
}
