// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * plannerDeepLink — "take me to my backlog" / "take me to my calendar", raised
 * from outside the canvas.
 *
 * Same shape as `mnemo:open-hub` and `mnemo:open-settings`: the sender knows
 * neither where the window is parked nor whether it is open, so the canvas
 * reveals it and brings it INTO THE CURRENT VIEW (`openWidget`, not
 * `toggleWidget` — the view must not travel off to a window the human did not
 * park).
 *
 * 🚨 IT EXISTS BECAUSE THE ARRIVAL CARD HAD NO DESTINATION. `TodoArrivalCard`
 * carried a written refusal to grow an "open it" control: there was no generic
 * open-a-widget event, and `requestWidgetFocus` only moves the camera to a
 * window already on the plateau — so the control would have done nothing in
 * exactly the case the card exists for, the one where the window is closed.
 * These two events are that missing half; the refusal in the card is now the
 * wiring below.
 *
 * Constants rather than strings typed twice, for the reason `hubDeepLink`
 * gives: a mistyped event name is a button that silently does nothing, which
 * is the failure this whole path is trying to end.
 *
 * @module lib/plannerDeepLink
 */

export const OPEN_TODO_EVENT = 'mnemo:open-todo';
export const OPEN_AGENDA_EVENT = 'mnemo:open-agenda';

/** Where in the backlog the sender means. At least one of the two is set. */
export interface TodoDeepLink {
  /** The list an agent wrote into — the project to open on arrival. */
  listKey?: string;
  /** A view of the backlog (doc 170): the voice's « what is to triage ». */
  view?: TodoLinkView;
}

/** `history` = the archive, where a ticked-and-tidied task is put back from. */
export type TodoLinkView = 'today' | 'triage' | 'history';

function linkOf(listKey: unknown, view: unknown): TodoDeepLink | null {
  const key = typeof listKey === 'string' ? listKey.trim() : '';
  const v = view === 'today' || view === 'triage' || view === 'history' ? view : undefined;
  if (!key && !v) return null;
  return { ...(key ? { listKey: key } : {}), ...(v ? { view: v } : {}) };
}

/**
 * Stashed module-side, like the Settings deep link and for the same reason:
 * the To-do tree may not be mounted when the event fires. The widget consumes
 * it on MOUNT (the window was closed) and on the EVENT (it was already open),
 * and neither path alone is enough.
 */
let pendingTodo: TodoDeepLink | null = null;

/**
 * Ask the canvas to reveal the To-do window, bring it into view, and — when
 * the caller knows one — open it on the LIST it is talking about.
 *
 * `view` opens the backlog on one of its views instead (doc 170: the voice's
 * « what is to triage »); a list, when both are given, wins.
 *
 * 🚨 A call with no list and no view CLEARS the stash. Field report, Tony, 2026-09-11:
 * "open backlog fonctionne mais n'affiche pas où se trouve la task". Carrying
 * a destination forward would fix that by creating a worse one — an unrelated
 * "open the backlog" jumping to a list somebody was pointed at ten minutes
 * ago, with nothing on screen to explain the move.
 */
export function openTodoWidget(listKey?: string, view?: TodoLinkView): void {
  const link = linkOf(listKey, view);
  pendingTodo = link;
  /**
   * 🚨 The destination rides the EVENT as well as the stash, and the event is
   * the one that matters for a window already open.
   *
   * Module state is the wrong place to keep something two modules must agree
   * on while Vite is swapping them underneath: after an HMR reload the card
   * can hold one instance of this module and the widget another, so the card
   * writes into a stash nobody reads. Tony, 2026-09-11: « ça centre mais ça
   * change pas d'onglet, au début ça fonctionnait » — the camera is a pure
   * event and kept working, the tab was the half that went through state.
   *
   * So the stash now only answers the case the event cannot: a widget that was
   * NOT mounted to hear it, and which reads it on mount — one module, one
   * load, no second instance to disagree with.
   */
  window.dispatchEvent(new CustomEvent(OPEN_TODO_EVENT, { detail: link }));
}

/** The destination carried by an OPEN_TODO_EVENT, when it has one. */
export function todoLinkFromEvent(e: Event): TodoDeepLink | null {
  const d = (e as CustomEvent).detail as { listKey?: unknown; view?: unknown } | null | undefined;
  return linkOf(d?.listKey, d?.view);
}

/** Read AND clear the destination — the widget, once it has moved. */
export function consumeTodoDeepLink(): TodoDeepLink | null {
  const link = pendingTodo;
  pendingTodo = null;
  return link;
}

/**
 * Where in the calendar the sender means (doc 168 §12, the voice): a view, the
 * day it opens on, or one appointment whose card opens. Every field optional.
 */
export interface AgendaDeepLink {
  view?: AgendaLinkView;
  /** YYYY-MM-DD: the day the week or day view opens on, the month it shows. */
  dayKey?: string;
  /** An appointment whose card (the edit dialog) opens on arrival. */
  eventId?: string;
}

export type AgendaLinkView = 'month' | 'week' | 'day';

const DAY_KEY_LINK = /^\d{4}-\d{2}-\d{2}$/;

function agendaLinkOf(raw: unknown): AgendaDeepLink | null {
  const d = (raw ?? {}) as { view?: unknown; dayKey?: unknown; eventId?: unknown };
  const view = d.view === 'month' || d.view === 'week' || d.view === 'day' ? d.view : undefined;
  const dayKey = typeof d.dayKey === 'string' && DAY_KEY_LINK.test(d.dayKey) ? d.dayKey : undefined;
  const eventId = typeof d.eventId === 'string' && d.eventId.trim() ? d.eventId.trim() : undefined;
  if (!view && !dayKey && !eventId) return null;
  return { ...(view ? { view } : {}), ...(dayKey ? { dayKey } : {}), ...(eventId ? { eventId } : {}) };
}

/** Same stash-and-event pair as the To-do's, for the same two cases. */
let pendingAgenda: AgendaDeepLink | null = null;

/**
 * Ask the canvas to reveal the Agenda window and bring it into view, and —
 * when the caller knows one — open it on a view, a day, or an appointment's
 * card. A call with no destination clears the stash (the To-do's rule).
 */
export function openAgendaWidget(link?: AgendaDeepLink): void {
  const l = agendaLinkOf(link);
  pendingAgenda = l;
  window.dispatchEvent(new CustomEvent(OPEN_AGENDA_EVENT, { detail: l }));
}

/** The destination carried by an OPEN_AGENDA_EVENT, when it has one. */
export function agendaLinkFromEvent(e: Event): AgendaDeepLink | null {
  return agendaLinkOf((e as CustomEvent).detail);
}

/** Read AND clear the destination — the widget, once it has moved. */
export function consumeAgendaDeepLink(): AgendaDeepLink | null {
  const link = pendingAgenda;
  pendingAgenda = null;
  return link;
}

// ── One day of the calendar, in a window of its own ──────────────────────────
//
// Field 2026-09-26: « si je clique sur le jour … je préfère juste que ce soit
// un widget avec uniquement la journée, je réuse ça plus tard autre part ».
// The day is NOT a mode of the Agenda window (a modal over it, a tab in it): it
// is a window of its own, so it can be parked anywhere, left open on another
// desktop, and opened from anything that knows a date — today the far view,
// later whatever else. Same idiom as a detached note (notes/detachedNotes):
// an event to the canvas, one window per day, re-fronted when asked twice.

export const OPEN_AGENDA_DAY_EVENT = 'mnemo:open-agenda-day';

/** Prefix of a day window's canvas id; the rest is the day key. */
export const AGENDA_DAY_WIDGET_PREFIX = 'agendaday-';

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The canvas id of the window for this day — DETERMINISTIC, which is what
 * makes "one window per day" free: asking twice yields the same id, and the
 * layout file keeps it across boots.
 */
export function agendaDayWidgetId(dayKey: string): string {
  return `${AGENDA_DAY_WIDGET_PREFIX}${dayKey}`;
}

/**
 * The day a window id names, or `null` when the id is not a well-formed day
 * window — a layout row edited by hand renders NOTHING rather than a window
 * on an invented date.
 */
export function dayKeyOfAgendaDayWidget(id: string): string | null {
  if (!id.startsWith(AGENDA_DAY_WIDGET_PREFIX)) return null;
  const key = id.slice(AGENDA_DAY_WIDGET_PREFIX.length);
  return DAY_KEY.test(key) ? key : null;
}

/** Ask the canvas to open (or re-front) the window holding this day. */
export function openAgendaDay(dayKey: string): void {
  if (!DAY_KEY.test(dayKey)) return;
  window.dispatchEvent(new CustomEvent(OPEN_AGENDA_DAY_EVENT, { detail: { dayKey } }));
}

/** The day an OPEN_AGENDA_DAY_EVENT carries, or `null` if it carries nonsense. */
export function agendaDayFromEvent(e: Event): string | null {
  const d = (e as CustomEvent).detail as { dayKey?: unknown } | null | undefined;
  const key = typeof d?.dayKey === 'string' ? d.dayKey : '';
  return DAY_KEY.test(key) ? key : null;
}

// ── My Day (doc 282 lot 1) ──────────────────────────────────────────────────
// Here rather than in a file of its own: the canvas reads it from the first
// render (SpatialCanvas routes the dock id), and a new eager file would raise
// the boot graph's ceiling (bootImportsDrift) for two constants.

/** Fired on `window` to open the My Day screen. No payload. Heard by MyDayHost. */
export const OPEN_MY_DAY_EVENT = 'mnemo:open-my-day';

/** The dock id of the My Day button (lib/dockConfig): a full view, not a widget. */
export const MY_DAY_DOCK_ID = 'my-day';

/** Asks the canvas to open the My Day screen, wherever it is called from. */
export function openMyDay(): void {
  window.dispatchEvent(new CustomEvent(OPEN_MY_DAY_EVENT));
}

/**
 * The number on the My Day dock button (doc 282 §9), published by MyDayHost
 * (a lazy chunk) and read by the dock (eager): the count lives here so the
 * dock never imports the screen.
 */
let myDayBadge = 0;
const badgeListeners = new Set<() => void>();

export function setMyDayBadge(n: number): void {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  if (v === myDayBadge) return;
  myDayBadge = v;
  for (const l of badgeListeners) l();
}

export function readMyDayBadge(): number {
  return myDayBadge;
}

export function subscribeMyDayBadge(l: () => void): () => void {
  badgeListeners.add(l);
  return () => { badgeListeners.delete(l); };
}
