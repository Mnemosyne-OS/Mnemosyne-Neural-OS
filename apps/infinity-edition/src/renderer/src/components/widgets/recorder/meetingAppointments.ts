// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingAppointments — the appointments a meeting decided, filed on the
 * human's click (doc 153 §5): into the local Agenda always, and into Google
 * Calendar too when the person ticked « aussi dans Google Agenda ».
 *
 * 🚨 Google FIRST, then the local file: an appointment created in Google comes
 * back with its id, and the local copy carries it as `sourceId` — otherwise the
 * next sync would find the Google one, not recognise it, and file it twice.
 *
 * 🚨 A Google refusal for one appointment does not lose it: it is still filed
 * locally, and NAMED in the report with its code. The report never says « done »
 * for a part that did not happen.
 *
 * @module widgets/recorder/meetingAppointments
 */
import { importAgendaPlan, type ImportResult, type PlannedEvent } from '../agenda/agendaPlan';
import { loadAgenda, readAgendaState } from '../agenda/agendaStore';
import { googleSourceId } from '../agenda/agendaGoogleSync';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import type { AppointmentDraft } from './meetingPlan';
import type { AgendaAttendee } from '../agenda/agendaShared';

export interface FileReport {
  /** Filed in the local Agenda. */
  added: number;
  /** Also created in Google Calendar. */
  inGoogle: number;
  /** The ones Google refused, by title, with the code. */
  googleFailed: Array<{ title: string; code: string }>;
  /** Set when the local write did not happen at all. */
  localError: string | null;
}

export interface FileDeps {
  createInGoogle: (a: AppointmentDraft) => Promise<{ success: boolean; data?: CalendarEventDTO; error?: string }>;
  fileLocally: (events: PlannedEvent[]) => Promise<ImportResult>;
}

const realDeps: FileDeps = {
  createInGoogle: (a) => withDeadlineCode(window.mnemo.calendar.createEvent({
    title: a.title, startAt: a.startAt,
    ...(a.endAt !== undefined ? { endAt: a.endAt } : {}),
    ...(a.allDay ? { allDay: true } : {}),
    ...(a.location ? { location: a.location } : {}),
  }), 'TIMEOUT', 20_000),
  fileLocally: async (events) => {
    const status = readAgendaState().status;
    if (status === 'idle' || status === 'loading') await loadAgenda();
    return importAgendaPlan({ events });
  },
};

const toIso = (at: number): string => new Date(at).toISOString();

/**
 * Files the appointments the person kept: each into Google first when asked
 * (so the local copy carries its id), then all of them into the local Agenda
 * in ONE write. Returns what happened, part by part; never throws.
 */
export async function fileAppointments(
  items: readonly AppointmentDraft[],
  alsoGoogle: boolean,
  deps: FileDeps = realDeps,
): Promise<FileReport> {
  const planned: PlannedEvent[] = [];
  const googleFailed: FileReport['googleFailed'] = [];
  let inGoogle = 0;
  for (const a of items) {
    const event: PlannedEvent = {
      title: a.title,
      start: toIso(a.startAt),
      ...(a.endAt !== undefined ? { end: toIso(a.endAt) } : {}),
      ...(a.allDay ? { allDay: true } : {}),
      ...(a.location ? { location: a.location } : {}),
    };
    if (alsoGoogle) {
      try {
        const res = await deps.createInGoogle(a);
        if (res?.success && res.data) {
          inGoogle += 1;
          event.sourceId = googleSourceId(res.data.calendarId, res.data.id);
          if (res.data.htmlLink) event.sourceUrl = res.data.htmlLink;
          if (res.data.meetUrl) event.meetUrl = res.data.meetUrl;
        } else {
          googleFailed.push({ title: a.title, code: res?.error ?? 'NETWORK' });
        }
      } catch (err) {
        googleFailed.push({ title: a.title, code: err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK' });
      }
    }
    planned.push(event);
  }
  if (planned.length === 0) return { added: 0, inGoogle, googleFailed, localError: 'EMPTY_PLAN' };
  let local: ImportResult;
  try {
    local = await deps.fileLocally(planned);
  } catch (err) {
    console.error('[MeetingAppointments] local filing failed:', err);
    return { added: 0, inGoogle, googleFailed, localError: 'WRITE_FAILED' };
  }
  if (!local.ok) return { added: 0, inGoogle, googleFailed, localError: local.error };
  return { added: local.added, inGoogle, googleFailed, localError: null };
}

/** The participants of the appointment a recording belongs to, and whether the Agenda could be read. */
export interface LinkedAttendees {
  attendees: AgendaAttendee[];
  /** The Agenda answered with an error or has no vault: no email could be looked up (said on screen). */
  agendaUnread: boolean;
}

/**
 * Reads the participants of the LINKED appointment (doc 154 lot 2), never any
 * other one. An Agenda not read yet is read first (the same wait as
 * `fileLocally` above): opening the promises before the Agenda widget ever
 * mounted must not lose the emails in silence. An Agenda that cannot be read
 * is REPORTED (`agendaUnread`), never shown as « nobody matched ».
 */
export async function readLinkedAttendees(eventId: string | undefined): Promise<LinkedAttendees> {
  if (!eventId) return { attendees: [], agendaUnread: false };
  try {
    const before = readAgendaState().status;
    if (before === 'idle' || before === 'loading') await loadAgenda();
  } catch (err) {
    console.error('[MeetingAppointments] agenda read for the promises failed:', err);
  }
  const state = readAgendaState();
  if (state.status !== 'ready') return { attendees: [], agendaUnread: true };
  const event = state.data.events.find(e => e.id === eventId);
  return { attendees: event?.attendees ?? [], agendaUnread: false };
}
