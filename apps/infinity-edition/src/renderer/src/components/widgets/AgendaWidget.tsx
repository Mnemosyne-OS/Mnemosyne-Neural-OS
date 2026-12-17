// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWidget — appointments, and the tasks due before them, seen by month,
 * week or day (doc 168).
 *
 * `agenda_widget.json` is read and written by agendaStore, the same shape as
 * todoStore: a module singleton, so the alarm engine mounted on the canvas
 * sees the events whether or not this window is open.
 *
 * The window also owns what feeds the file from outside while it is open: the
 * Google sync (doc 153, both ways since doc 168 lot 3) and the ICS / CalDAV
 * sources (lot 4). Every view draws `viewEvents`: the file with the hidden
 * layers left out and the calendar colours filled in (agendaLayers).
 *
 * The list merges two sources that stay two files: this widget's own events,
 * and any Todo task carrying a `dueAt` — read straight from todoStore, never
 * copied in. Checking a due task off here calls the SAME toggleComplete the
 * Todo widget uses, so the two surfaces can never disagree about what "done"
 * means.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { CalendarDays, ListChecks, RefreshCw, Settings } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useFarView } from '../../hooks/useFarView';
import AgendaAddForm, { type AgendaDraftFields } from './agenda/AgendaAddForm';
import AgendaEventRow from './agenda/AgendaEventRow';
import AgendaFar from './agenda/AgendaFar';
import AgendaMonthGrid, { type AgendaDayEntry } from './agenda/AgendaMonthGrid';
import AgendaSettingsPopover from './agenda/AgendaSettingsPopover';
import AgendaEntryPopover, { type AgendaPeekEntry } from './agenda/AgendaEntryPopover';
import { readAgenda, readAgendaState, useAgendaStore } from './agenda/agendaStore';
import { useAgendaRingingIds } from './agenda/useAgendaAlarms';
import {
  addEvent, deleteEvent, detachAndMove, editEvent, excludeOccurrence, moveWholeSeries, reattachOccurrence, restoreEvent,
  setOccurrenceDone,
} from './agenda/agendaActions';
import AgendaReviewPanel from './agenda/AgendaReviewPanel';
import { buildReview, type ReviewItem } from './agenda/agendaReviewModel';
import { nextFarEvent } from './agenda/agendaFarModel';
import { dayTitle, itemSort, itemsInDays, type AgendaListItem as ListItem } from './agenda/agendaDayModel';
import { defaultAlarm, dayKey, isOccurrenceDone, type AgendaEvent } from './agenda/agendaShared';
import { nextOccurrence, occurrencesInRange } from './agenda/agendaRecurrence';
import { addMonthsToView } from './agenda/agendaMonthModel';
import { readAgendaView, readDefaultAlarmMinutes, writeAgendaView, writeDefaultAlarmMinutes, type StoredAgendaView } from './agenda/agendaPrefs';
import AgendaViewSwitch from './agenda/AgendaViewSwitch';
import type { EventTimes } from './agenda/agendaWeekModel';
import { useExpandedHeight } from './agenda/useExpandedHeight';
import { googleErrorText, NEEDS_CONSENT, useGoogleCalendar } from './agenda/useGoogleCalendar';
import AgendaGoogleSection from './agenda/AgendaGoogleSection';
import { parseGoogleSourceId } from './agenda/agendaGoogleSync';
import { useCalendarSources } from './agenda/useCalendarSources';
import AgendaSourcesSection from './agenda/AgendaSourcesSection';
import AgendaAddSourceDialog from './agenda/AgendaAddSourceDialog';
import AgendaLayersSection from './agenda/AgendaLayersSection';
import { applyLayers, LOCAL_LAYER, type Layer } from './agenda/agendaLayers';
import { readHiddenLayers, SOURCE_PREFS_EVENT, writeHiddenLayers } from './agenda/agendaSourcePrefs';
import { deleteExternalUpstream, parseCaldavSourceId } from './agenda/agendaExternalSync';
import { sourceErrorText } from './agenda/agendaSourceErrors';
import { withDeadlineCode } from '../../lib/ipcTimeout';
import { useTodoStore } from './todo/todoStore';
import { toggleComplete } from './todo/todoActions';
import { allTasks, catLabel, findCategory, type Task } from './todo/todoShared';
import { useNowTick } from './todo/useTodoAlarms';
import { formatDelay } from './todo/todoAlarm';
import { OPEN_AGENDA_EVENT, agendaLinkFromEvent, consumeAgendaDeepLink, openAgendaDay, openTodoWidget } from '../../lib/plannerDeepLink';

// Portalled over the app and opened from the far view only — out of the
// widget's own chunk for the same reason the To-do's is.
const AgendaQuickAdd = lazyWithRetry(() => import('./agenda/AgendaQuickAdd'), { name: 'AgendaQuickAdd' });
// The week/day time grid (doc 168 lot 1): not on the month view's path.
const AgendaWeekGrid = lazyWithRetry(() => import('./agenda/AgendaWeekGrid'), { name: 'AgendaWeekGrid' });

/** Past this content height, the month grid switches from a compact picker
 *  (a dot per marked day) to an Apple/Google-style grid with appointments
 *  listed inside each cell (field 2026-09-03: "vue agrandie type Apple
 *  agenda, google agenda"). Measured, never assumed from `canMaximize`
 *  alone — a widget dragged tall by hand should get the same view a
 *  maximized one does. */
const EXPANDED_HEIGHT_PX = 520;
/** Set once the person said « don't offer again » to connecting their calendars. */
const CONNECT_INVITE_KEY = 'mnemo:agenda_connect_invite_dismissed';

type AgendaWidgetProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

/** How far ahead a one-off/next-occurrence search is allowed to look before
 *  an event simply does not appear in "upcoming" — a year is generous for a
 *  list view, and the month grid above it is where a further-out recurring
 *  event is actually found (it draws whatever month it is showing, however
 *  far away, and a day picked there reads its own window). */
const LOOKAHEAD_MS = 366 * 86_400_000;

/** A finished draft as a NEW appointment: an absent field is one that does
 *  not exist yet, which is exactly what `addEvent` already reads it as. */
function draftToNewFields(fields: AgendaDraftFields) {
  const { alarmMinutesBefore, ...rest } = fields;
  return {
    ...rest,
    ...(alarmMinutesBefore != null ? { alarm: defaultAlarm(alarmMinutesBefore) } : {}),
  };
}

/**
 * The same draft as an EDIT — and it has to be spelled out field by field.
 *
 * 🚨 `editEvent` reads an absent key as "leave this alone", while the draft
 * omits a key the person EMPTIED. Passing the draft through unchanged (what
 * this did) meant an end time, an all-day flag, a location, a note and a
 * repeat could each be cleared on screen, saved, reported saved — and still
 * be there on the next open. Every field this form owns is stated here; the
 * ones it does not own (colour, prep tasks, the series' exceptions) are absent
 * on purpose, so the edit leaves them untouched.
 */
function draftToEditFields(fields: AgendaDraftFields) {
  return {
    title: fields.title,
    startAt: fields.startAt,
    endAt: fields.endAt ?? null,
    allDay: fields.allDay === true,
    location: fields.location ?? '',
    description: fields.description ?? '',
    recurrence: fields.recurrence ?? null,
    // The form owns the whole series now (doc 168 lot 2): its rule and its end.
    rrule: fields.rrule ?? null,
    recurrenceUntil: fields.recurrenceUntil ?? null,
    alarmMinutesBefore: fields.alarmMinutesBefore,
  };
}

/**
 * The due date a task should be drawn on for the viewed month, or null.
 *
 * 🚨 ONE predicate, because the two readings below used to disagree by a
 * single line: the compact dot counted COMPLETED tasks and the expanded chips
 * did not. A day whose only item was a finished task therefore had a dot and
 * no chip — the calendar promising something the cell would not show, and the
 * promise only broken at one of the two sizes.
 *
 * ⚖️ Resolved towards the chips: a dot is the summary of what the expanded
 * cell contains, so it must not point at an empty one. The cost is real and
 * named — a past month whose tasks were all finished now shows no dot for
 * them. Making THAT visible again is a design question (a muted dot), not a
 * second predicate.
 */
function taskDueWithin(
  task: { completed?: boolean; dueAt?: number | null },
  from: number,
  to: number,
): number | null {
  return (!task.completed && task.dueAt != null && task.dueAt >= from && task.dueAt <= to)
    ? task.dueAt
    : null;
}

export default function AgendaWidget(props: AgendaWidgetProps) {
  const { t, lang } = useI18n();
  const { data, status, error, save, reload } = useAgendaStore();
  // The engine runs once, on the canvas; the rows only READ who is ringing.
  const ringingIds = useAgendaRingingIds();
  // Google Calendar (doc 153): read on open and every few minutes while open.
  const google = useGoogleCalendar(status, data.events);
  // The other calendars (doc 168 lot 4): ICS subscriptions and CalDAV accounts.
  const sources = useCalendarSources(status, data.events);
  const [addingSource, setAddingSource] = useState(false);

  // ── Layers: every calendar shown has a colour and an eye (doc 168 lot 4) ──
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(() => readHiddenLayers());
  useEffect(() => {
    const reread = () => setHiddenLayers(readHiddenLayers());
    window.addEventListener(SOURCE_PREFS_EVENT, reread);
    return () => window.removeEventListener(SOURCE_PREFS_EVENT, reread);
  }, []);
  const layerColors = useMemo(function layerColorsImpl() {
    const m = new Map<string, string>();
    for (const c of google.calendars ?? []) if (c.color) m.set(`google:${c.id}`, c.color);
    for (const src of sources.sources ?? []) m.set(`${src.kind}:${src.id}`, src.color);
    return m;
  }, [google.calendars, sources.sources]);
  // A calendar shared with the person to READ: Google refuses an edit there,
  // so its appointments do not move under a drag (doc 168 §6).
  const readOnlySources = useMemo(() => new Set(
    (google.calendars ?? []).filter(c => !c.writable).map(c => `google:${c.id}:`),
  ), [google.calendars]);
  const googleReads = google.account?.canRead === true;
  const layers = useMemo<Layer[]>(() => [
    { key: LOCAL_LAYER, name: null },
    ...(googleReads ? google.chosen.map((id): Layer => {
      const cal = google.calendars?.find(c => c.id === id);
      const color = cal?.color;
      // An unknown calendar never shows its id: for a shared one it is a stranger's email.
      return { key: `google:${id}`, name: id === 'primary' ? `Google · ${t('agenda.google.primary')}` : (cal?.name ?? t('agenda.google.title')), ...(color ? { color } : {}) };
    }) : []),
    ...(sources.sources ?? []).map((src): Layer => ({ key: `${src.kind}:${src.id}`, name: src.name, color: src.color })),
  ], [googleReads, google.chosen, google.calendars, sources.sources, t]);
  const toggleLayer = useCallback(function toggleLayerImpl(key: string) {
    const next = new Set(hiddenLayers);
    if (next.has(key)) next.delete(key); else next.add(key);
    writeHiddenLayers(next);
    setHiddenLayers(next);
  }, [hiddenLayers]);
  // What every view draws: hidden layers out, calendar colours filled in.
  const viewEvents = useMemo(() => applyLayers(data.events, hiddenLayers, layerColors), [data.events, hiddenLayers, layerColors]);
  const todo = useTodoStore();
  const [editing, setEditing] = useState<AgendaEvent | null>(null);

  const now0 = useMemo(() => new Date(), []);
  const [viewYear, setViewYear] = useState(now0.getFullYear());
  const [viewMonth, setViewMonth] = useState(now0.getMonth());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedRange, setSelectedRange] = useState<{ start: string; end: string } | null>(null);

  // 🪤 The ELEMENT in state, not a ref (TodoWidget's `listEl`): the measured
  // div is unmounted whenever the far view shows, and a `[]`-keyed observer
  // on a ref watched a div that no longer existed — see useExpandedHeight.
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const expanded = useExpandedHeight(rootEl, EXPANDED_HEIGHT_PX);

  const [settingsOpen, setSettingsOpen] = useState(false);
  // « Connect your calendars », offered until a calendar is connected or the
  // person says never again. Guarded reads: storage can refuse, and a refused
  // read shows the offer once more rather than hiding it for good.
  const [inviteDismissed, setInviteDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem(CONNECT_INVITE_KEY) === '1'; } catch (err) {
      console.warn('[Agenda] connect-invite flag unreadable:', err);
      return false;
    }
  });
  const dismissInvite = useCallback(function dismissInviteImpl() {
    setInviteDismissed(true);
    try { localStorage.setItem(CONNECT_INVITE_KEY, '1'); } catch (err) {
      console.warn('[Agenda] could not remember the dismissed connect invite:', err);
    }
  }, []);
  // The far view's add dialog. Closed by the widget coming back up close as
  // well (rendered only while `far`): the composer at the foot of the near
  // view is the same act, one step nearer.
  const [quickAdd, setQuickAdd] = useState(false);
  // The card a grid chip opens (AgendaEntryPopover): the entry and where it
  // was pressed. A press shows; the card's buttons act.
  const [peek, setPeek] = useState<{ entry: AgendaPeekEntry; anchor: DOMRect; dayKey: string } | null>(null);
  // The appointment the card's « Modifier » opened in the DIALOG — not the
  // composer at the foot of the window, which on a maximized grid is a
  // screen away from the card (field 2026-09-26, « modifier marche pas »:
  // it worked, nowhere near the eye).
  const [editDialog, setEditDialog] = useState<AgendaEvent | null>(null);
  // Month, week or day (doc 168 lot 1), remembered per machine. The week and
  // day views are built around `anchorKey`; a slot pressed on their grid opens
  // the add dialog through `slotDraft`.
  const [view, setView] = useState<StoredAgendaView>(() => readAgendaView());
  const [anchorKey, setAnchorKey] = useState(() => dayKey(Date.now()));
  const [slotDraft, setSlotDraft] = useState<{ startAt: number; endAt: number } | null>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const [defaultAlarmMinutes, setDefaultAlarmMinutes] = useState<number | null>(() => readDefaultAlarmMinutes());
  const handleChangeDefaultAlarm = useCallback((minutes: number | null) => {
    writeDefaultAlarmMinutes(minutes);
    setDefaultAlarmMinutes(minutes);
  }, []);

  const everyTask = useMemo(() => allTasks(todo.data), [todo.data]);

  // ── The distance view ────────────────────────────────────────────────────
  //
  // A second hand only while it is actually driving something on screen: the
  // far view showing, AND at least one event in the file for it to age past —
  // the same gate Todo's alarm countdown uses (useTodoAlarms' anyAlarm).
  const far = useFarView(props.id);
  const anyEvent = viewEvents.length > 0;
  const farNow = useNowTick(far && anyEvent);
  const nextFar = useMemo(
    () => (status === 'ready' ? nextFarEvent(viewEvents, farNow) : null),
    [status, viewEvents, farNow],
  );
  const nextFarIn = useMemo(() => (
    nextFar ? formatDelay(Math.max(0, nextFar.at - farNow), {
      d: t('agenda.far.unit.d'), h: t('agenda.far.unit.h'),
      m: t('agenda.far.unit.m'), s: t('agenda.far.unit.s'),
    }) : null
  ), [nextFar, farNow, t]);

  // 🪤 `Date.now()` read inside a memo keyed on the FILE only is a clock that
  // stops between edits: yesterday's appointment stayed listed under TODAY
  // until something in the file changed. A coarse tick — one a minute, and
  // only while the list is on screen with something to age — is the dep that
  // lets "upcoming" mean upcoming from now.
  const listNow = useNowTick(!far && anyEvent, 60_000);

  // The review of the last seven days: what was planned, done or not. Read
  // against the clock at the moment it is drawn, so reopening it is a fresh
  // read; `listNow` keeps it moving while it stays open.
  const [reviewOpen, setReviewOpen] = useState(false);
  const review = useMemo(
    () => buildReview(viewEvents, everyTask.map(x => x.task), Math.max(listNow, Date.now())),
    // `reviewOpen` is a dep on purpose: opening the panel re-reads the clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewEvents, everyTask, listNow, reviewOpen],
  );
  const reviewMissed = review.total - review.done;
  const handleReviewToggle = useCallback(function handleReviewToggleImpl(item: ReviewItem) {
    if (item.kind === 'event') {
      setOccurrenceDone(item.eventId, item.day, !item.done)
        .catch(err => console.warn('[Agenda] review: done mark failed:', err instanceof Error ? err.message : 'error'));
      return;
    }
    // The switch IS the answer: no second question, no celebration.
    toggleComplete(item.taskId, { confirm: false, celebrate: false })
      .catch(err => console.warn('[Agenda] review: task tick failed:', err instanceof Error ? err.message : 'error'));
  }, []);
  const items = useMemo(function itemsImpl() {
    const now = listNow;
    const out: ListItem[] = [];
    for (const event of viewEvents) {
      const occ = nextOccurrence(event, now);
      if (!occ) continue;
      if (occ.start > now + LOOKAHEAD_MS) continue;
      out.push({ kind: 'event', event, start: occ.start });
    }
    for (const { task } of everyTask) {
      if (task.completed || task.dueAt == null) continue;
      out.push({ kind: 'task', task, dueAt: task.dueAt });
    }
    return out.sort(itemSort);
  }, [viewEvents, everyTask, listNow]);

  /**
   * What a picked day (or dragged range) actually holds.
   *
   * 🚨 Computed from the window itself, NOT by filtering `items`. `items`
   * only looks forward from now, while the month grid dots and lists every
   * occurrence in the month it is showing — so picking a day in the past
   * (which the grid invites, it has arrows) landed on "nothing on the
   * calendar yet" under a dot saying there was. Two surfaces, two answers,
   * about the same day.
   *
   * `null` = nothing picked, so the forward-looking list stands.
   */
  const selectedItems = useMemo(function selectedItemsImpl() {
    const bounds = selectedRange ?? (selectedDay ? { start: selectedDay, end: selectedDay } : null);
    if (!bounds) return null;
    // One computation, shared with the day window (agendaDayModel): the two
    // surfaces must read a day the same way.
    return itemsInDays(viewEvents, everyTask.map(x => x.task), bounds.start, bounds.end);
  }, [selectedDay, selectedRange, viewEvents, everyTask]);

  const visibleGroups = useMemo(function visibleGroupsImpl() {
    const byDay = new Map<string, ListItem[]>();
    for (const item of selectedItems ?? items) {
      const at = item.kind === 'event' ? item.start : item.dueAt;
      const key = dayKey(at);
      const list = byDay.get(key);
      if (list) list.push(item); else byDay.set(key, [item]);
    }
    return Array.from(byDay.entries());
  }, [selectedItems, items]);

  const todayKey = dayKey(Date.now());


  // Every day in the VIEWED month that carries an event occurrence or a due
  // task — independent of `items` (which only looks forward from now), so
  // navigating to a past month still shows what happened there.
  const markedDays = useMemo(function markedDaysImpl() {
    const monthStart = new Date(viewYear, viewMonth, 1, 0, 0, 0, 0).getTime();
    const monthEnd = new Date(viewYear, viewMonth + 1, 0, 23, 59, 59, 999).getTime();
    const set = new Set<string>();
    for (const event of viewEvents) {
      for (const occ of occurrencesInRange(event, monthStart, monthEnd)) set.add(dayKey(occ.start));
    }
    for (const { task } of everyTask) {
      const due = taskDueWithin(task, monthStart, monthEnd);
      if (due !== null) set.add(dayKey(due));
    }
    return set;
  }, [viewEvents, everyTask, viewYear, viewMonth]);

  const linkedCounts = useCallback(function linkedCountsImpl(event: AgendaEvent) {
    const ids = event.linkedTaskIds ?? [];
    if (ids.length === 0) return { open: 0, total: 0 };
    const total = ids.length;
    const open = ids.filter(id => {
      const found = everyTask.find(x => x.task.id === id);
      // 🎭 A prep task nobody can find is UNKNOWN, and this badge reads
      // `done/total` — counting it as not-open made it count as DONE, so
      // deleting a prep task from the Todo widget quietly moved this event
      // to "2/2, all ready". Absent is not finished.
      return found ? !found.task.completed : true;
    }).length;
    return { open, total };
  }, [everyTask]);

  // The card an appointment or a due task opens, from the month chips and the
  // week/day grid alike: one way to build it, so both surfaces show the same card.
  const openEventCard = useCallback((event: AgendaEvent, start: number, anchor: DOMRect, key: string) => {
    const { open, total } = linkedCounts(event);
    setPeek({ entry: { kind: 'event', event, start, openLinked: open, totalLinked: total }, anchor, dayKey: key });
  }, [linkedCounts]);
  const openTaskCard = useCallback(function openTaskCardImpl(task: Task, dueAt: number, anchor: DOMRect, key: string) {
    const tab = everyTask.find(x => x.task.id === task.id)?.tab;
    const cat = tab !== undefined ? findCategory(todo.data, tab) : null;
    setPeek({ entry: { kind: 'task', task, dueAt, list: cat ? { cat, label: catLabel(cat, t) } : null }, anchor, dayKey: key });
  }, [everyTask, todo.data, t]);
  const gridTasks = useMemo(() => everyTask.map(x => x.task), [everyTask]);

  // Expanded-mode chips: every occurrence/due-task in the VIEWED month, with
  // its own click — which OPENS THE CARD (AgendaEntryPopover) and does
  // nothing else. Field 2026-09-26: the press used to load an appointment
  // into the composer a screen away, and COMPLETE a task outright. Recomputed
  // only when expanded (entriesByDay is unused, and wasted, in compact mode).
  const entriesByDay = useMemo(function entriesByDayImpl() {
    if (!expanded) return new Map<string, AgendaDayEntry[]>();
    const monthStart = new Date(viewYear, viewMonth, 1, 0, 0, 0, 0).getTime();
    const monthEnd = new Date(viewYear, viewMonth + 1, 0, 23, 59, 59, 999).getTime();
    const byDay = new Map<string, AgendaDayEntry[]>();
    const push = (key: string, entry: AgendaDayEntry) => {
      const list = byDay.get(key);
      if (list) list.push(entry); else byDay.set(key, [entry]);
    };
    for (const event of viewEvents) {
      for (const occ of occurrencesInRange(event, monthStart, monthEnd)) {
        const d = new Date(occ.start);
        push(dayKey(occ.start), {
          key: `${event.id}:${occ.key}`,
          title: event.title,
          color: event.color,
          ...(isOccurrenceDone(event, occ.start) ? { done: true } : {}),
          ...(event.allDay ? {} : { time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }),
          onClick: (anchor: DOMRect) => openEventCard(event, occ.start, anchor, dayKey(occ.start)),
        });
      }
    }
    for (const { task } of everyTask) {
      const due = taskDueWithin(task, monthStart, monthEnd);
      if (due === null) continue;
      push(dayKey(due), {
        key: `task-${task.id}`,
        title: task.text,
        onClick: (anchor: DOMRect) => openTaskCard(task, due, anchor, dayKey(due)),
      });
    }
    for (const list of byDay.values()) list.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
    return byDay;
  }, [expanded, viewEvents, everyTask, viewYear, viewMonth, openEventCard, openTaskCard]);

  const handlePrevMonth = useCallback(() => {
    const next = addMonthsToView(viewYear, viewMonth, -1);
    setViewYear(next.year);
    setViewMonth(next.month0);
  }, [viewYear, viewMonth]);

  const handleNextMonth = useCallback(() => {
    const next = addMonthsToView(viewYear, viewMonth, 1);
    setViewYear(next.year);
    setViewMonth(next.month0);
  }, [viewYear, viewMonth]);

  const handleToday = useCallback(() => {
    const n = new Date();
    setViewYear(n.getFullYear());
    setViewMonth(n.getMonth());
    setSelectedDay(dayKey(n.getTime()));
    setSelectedRange(null);
  }, []);

  const handleSelectDay = useCallback(function handleSelectDayImpl(key: string) {
    setSelectedRange(null);
    setSelectedDay(current => (current === key ? null : key));
  }, []);

  const handleSelectRange = useCallback((start: string, end: string) => {
    setSelectedDay(null);
    setSelectedRange({ start, end });
  }, []);

  const handleAdd = useCallback(async (fields: AgendaDraftFields) => {
    return addEvent(draftToNewFields(fields));
  }, []);

  const handleSave = useCallback(async function handleSaveImpl(eventId: string, fields: AgendaDraftFields) {
    const ok = await editEvent(eventId, draftToEditFields(fields));
    if (ok) setEditing(null);
    return ok;
  }, []);

  const handleDelete = useCallback(function handleDeleteImpl(eventId: string) {
    void deleteEvent(eventId);
    setEditing(current => (current?.id === eventId ? null : current));
  }, []);

  const handleChangeView = useCallback(function handleChangeViewImpl(next: StoredAgendaView) {
    setView(next);
    writeAgendaView(next);
    setPeek(null);
    // A day picked in the month is the day the person was looking at: the
    // week or day view opens on it.
    if (next !== 'month' && selectedDay) setAnchorKey(selectedDay);
  }, [selectedDay]);

  // A destination raised from outside (the voice, doc 168 §12): a view, the
  // day it opens on, or one appointment's card. Read on MOUNT (the window was
  // closed) and on the EVENT (it was open), the To-do's pair; consumed, never
  // peeked, so a later plain « open the Agenda » does not jump again.
  useEffect(() => {
    const go = (e?: Event) => {
      const link = (e ? agendaLinkFromEvent(e) : null) ?? consumeAgendaDeepLink();
      if (e) consumeAgendaDeepLink();
      if (!link) return;
      if (link.view) {
        setView(link.view);
        writeAgendaView(link.view);
        setPeek(null);
      }
      if (link.dayKey) {
        setAnchorKey(link.dayKey);
        const [y, m] = link.dayKey.split('-').map(Number);
        if (y && m) { setViewYear(y); setViewMonth(m - 1); }
      }
      if (link.eventId) {
        const event = readAgenda().events.find(ev => ev.id === link.eventId);
        if (event) setEditDialog(event);
        else console.warn('[Agenda] deep link to an appointment that is not in the file:', link.eventId);
      }
    };
    go();
    window.addEventListener(OPEN_AGENDA_EVENT, go);
    return () => window.removeEventListener(OPEN_AGENDA_EVENT, go);
  }, []);

  // A moved or resized block states BOTH ends: `editEvent` keeps the old end
  // when none is given, so a block moved without its end would change length.
  const handleWriteTimes = useCallback(async function handleWriteTimesImpl(eventId: string, times: EventTimes) {
    const ok = await editEvent(eventId, { startAt: times.startAt, endAt: times.endAt });
    if (!ok) {
      // `mutateAgenda` refuses without a word when the store is not loaded or
      // the appointment is not in it: the journal says which, the grid only
      // knows « not saved ».
      const s = readAgendaState();
      const found = s.data.events.some(e => e.id === eventId);
      window.mnemo?.logs?.note?.(`[agenda-grid] write refused for ${eventId}: store ${s.status}, file ${s.path ? 'known' : 'unknown'}, appointment ${found ? 'in the store' : 'NOT in the store'}, save ${s.save ?? '-'}`);
    }
    return ok;
  }, []);

  // One occurrence of a series, or the whole series (doc 168 lot 2). Each
  // answer carries its own undo, built from what was actually written.
  const handleMoveSeries = useCallback(async function handleMoveSeriesImpl(
    event: AgendaEvent, occStart: number, times: EventTimes, scope: 'one' | 'all',
  ): Promise<{ ok: true; undo: () => Promise<boolean> } | { ok: false }> {
    if (scope === 'one') {
      const singleId = await detachAndMove(event.id, occStart, times);
      return singleId ? { ok: true, undo: () => reattachOccurrence(event.id, occStart, singleId) } : { ok: false };
    }
    const before = await moveWholeSeries(event.id, occStart, times);
    return before ? { ok: true, undo: () => restoreEvent(before) } : { ok: false };
  }, []);

  const handleDeleteOccurrence = useCallback((eventId: string, occStart: number) => {
    void excludeOccurrence(eventId, occStart);
  }, []);

  // « Supprimer aussi dans Google » (doc 168 lot 3): the source first, then
  // here. A refusal is said where it is seen and nothing is deleted here.
  const [actionError, setActionError] = useState<string | null>(null);
  const handleDeleteUpstream = useCallback(async function handleDeleteUpstreamImpl(event: AgendaEvent) {
    setActionError(null);
    const google = parseGoogleSourceId(event.sourceId);
    if (google) {
      try {
        const res = await withDeadlineCode(window.mnemo.calendar.deleteEvent(google), 'TIMEOUT');
        if (!res?.success) { setActionError(res?.error ?? 'NETWORK'); return; }
      } catch (err) {
        setActionError(err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK');
        return;
      }
    } else if (parseCaldavSourceId(event.sourceId)) {
      const err = await deleteExternalUpstream(event);
      if (err) { setActionError(`source:${err}`); return; }
    } else {
      return;
    }
    await deleteEvent(event.id);
  }, []);
  /** The source's name for « Supprimer aussi dans … », or null when it takes no deletion. */
  const upstreamNameOf = useCallback(function upstreamNameOfImpl(event: AgendaEvent): string | null {
    if (parseGoogleSourceId(event.sourceId)) return 'Google';
    const caldav = parseCaldavSourceId(event.sourceId);
    if (!caldav) return null;
    return sources.sources?.find(s => s.id === caldav.source)?.name ?? null;
  }, [sources.sources]);


  const body = (() => {
    if (status === 'loading' || status === 'idle') {
      return <Centered>{t('agenda.loading').toUpperCase()}</Centered>;
    }
    if (status === 'noVault') {
      return (
        <Centered icon={<CalendarDays size={20} style={{ opacity: 0.3 }} />}>
          {t('agenda.noVault')}
        </Centered>
      );
    }
    if (status === 'error') {
      return (
        <Centered tone="var(--accent-danger)">
          {t('agenda.loadError')}
          {error ? <div style={{ marginTop: 6, color: 'var(--text-muted)' }}>{error}</div> : null}
        </Centered>
      );
    }
    if (visibleGroups.length === 0) {
      return (
        <Centered icon={<CalendarDays size={20} style={{ opacity: 0.3 }} />}>
          {t('agenda.empty').toUpperCase()}
        </Centered>
      );
    }
    return visibleGroups.map(([key, dayItems]) => (
      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '2px 2px',
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.12em',
          textTransform: 'uppercase', fontWeight: 600,
          color: key === todayKey ? 'var(--accent)' : 'var(--text-muted)',
        }}>
          <span>{key === todayKey ? t('agenda.today') : key}</span>
          <span aria-hidden="true" style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
        </div>
        {dayItems.map(item => item.kind === 'event' ? (
          <AgendaEventRow
            key={item.event.id}
            event={item.event}
            occurrenceStart={item.start}
            openLinkedCount={linkedCounts(item.event).open}
            totalLinkedCount={linkedCounts(item.event).total}
            onEdit={setEditing}
            onDelete={handleDelete}
            ringing={ringingIds.includes(item.event.id)}
          />
        ) : (
          <label
            key={`task-${item.task.id}`}
            data-testid="agenda-due-task-row"
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 6,
              background: 'rgba(255, 255, 255, 0.015)', border: '1px dashed rgba(255, 255, 255, 0.08)',
              cursor: 'pointer',
            }}
          >
            <input type="checkbox" checked={false} onChange={() => { void toggleComplete(item.task.id); }} />
            <span style={{ flex: 1, fontSize: 11, color: 'var(--text-primary)' }}>{item.task.text}</span>
            <span style={{
              fontSize: 8, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em', textTransform: 'uppercase',
              color: 'var(--text-muted)',
            }}>
              {t('agenda.taskDueBadge')}
            </span>
          </label>
        ))}
      </div>
    ));
  })();

  return (
    <WidgetShell
      {...props}
      icon="📅"
      title={t('agenda.title').toUpperCase()}
      initW={360}
      initH={480}
      minW={300}
      minH={320}
      canMaximize={true}
      canResize={true}
      hasFarView
    >
      {far ? (
        <AgendaFar
          now={farNow} lang={lang} ready={status === 'ready'} next={nextFar} inLabel={nextFarIn} t={t}
          events={viewEvents}
          onAdd={() => setQuickAdd(true)}
          onOpenDay={() => openAgendaDay(dayKey(farNow))}
        />
      ) : (
      <div ref={setRootEl} style={{
        position: 'relative', display: 'flex', flexDirection: 'column', width: '100%', height: '100%',
        background: 'transparent', boxSizing: 'border-box', overflow: 'hidden', color: 'var(--text-primary)',
      }}>
        <style dangerouslySetInnerHTML={{ __html: `
          .spin { animation: spin 1.2s linear infinite; }
          @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
          .fade-in { animation: fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
          @keyframes fadeIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
        ` }} />

        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6,
          borderBottom: '1px solid var(--border-subtle)', background: 'rgba(0, 0, 0, 0.15)', padding: '6px 10px',
        }}>
          <div style={{ marginRight: 'auto' }}>
            <AgendaViewSwitch view={view} onChange={handleChangeView} t={t} />
          </div>
          {save && (
            <span style={{
              fontSize: 8, fontFamily: 'var(--font-mono)',
              color: save === 'saved' ? 'var(--accent)' : save === 'error' ? 'var(--accent-danger)' : 'var(--text-muted)',
            }}>
              {save === 'saved' ? t('agenda.saved').toUpperCase() : save === 'error' ? t('agenda.error').toUpperCase() : t('agenda.saving').toUpperCase()}
            </span>
          )}
          <button
            type="button"
            data-testid="agenda-review-open"
            onClick={() => setReviewOpen(true)}
            title={t('agenda.review.open')}
            aria-label={t('agenda.review.open')}
            style={{
              background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, padding: 4,
              color: reviewMissed > 0 ? 'var(--accent-danger)' : 'var(--text-muted)',
              fontSize: 9, fontFamily: 'var(--font-mono)',
            }}
          >
            <ListChecks size={12} />
            {reviewMissed > 0 && <span data-testid="agenda-review-badge">{reviewMissed}</span>}
          </button>
          <button
            onClick={() => { void reload(); }}
            title={t('agenda.reload')}
            aria-label={t('agenda.reload')}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 4 }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
          >
            <RefreshCw size={11} className={status === 'loading' ? 'spin' : ''} />
          </button>
          <button
            ref={settingsTriggerRef}
            onClick={() => setSettingsOpen(v => !v)}
            title={t('agenda.settingsTitle')}
            aria-label={t('agenda.settingsTitle')}
            aria-pressed={settingsOpen}
            style={{
              background: 'transparent', border: 'none',
              color: settingsOpen ? 'var(--text-primary)' : 'var(--text-muted)',
              cursor: 'pointer', display: 'flex', padding: 4,
            }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; }}
            onMouseLeave={e => { if (!settingsOpen) e.currentTarget.style.color = 'var(--text-muted)'; }}
          >
            <Settings size={11} />
          </button>
        </div>

        {reviewOpen && (
          <AgendaReviewPanel
            review={review}
            lang={lang}
            t={t}
            onClose={() => setReviewOpen(false)}
            onToggle={handleReviewToggle}
          />
        )}

        <AgendaSettingsPopover
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          triggerRef={settingsTriggerRef}
          defaultAlarmMinutes={defaultAlarmMinutes}
          onChangeDefaultAlarm={handleChangeDefaultAlarm}
          googleSection={<AgendaGoogleSection google={google} lang={lang} t={t} />}
          sourcesSection={<AgendaSourcesSection sources={sources} onAddClick={() => setAddingSource(true)} lang={lang} t={t} />}
          layersSection={<AgendaLayersSection layers={layers} hidden={hiddenLayers} onToggle={toggleLayer} t={t} />}
        />

        {/* A sync that failed is said where it is seen, not only behind the
            gear: an Agenda silently missing its Google appointments reads as
            complete. A consent to redo is offered as a button right here. */}
        {google.phase === 'error' && google.error && (
          <div
            data-testid="agenda-google-error"
            role="alert"
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px',
              fontSize: 9, lineHeight: 1.4, color: 'var(--accent-danger)',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <span style={{ flex: 1 }}>{googleErrorText(google.error, t)}</span>
            <button
              type="button"
              onClick={() => { void (NEEDS_CONSENT.has(google.error ?? '') ? google.connect() : google.sync()); }}
              style={{
                background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 4,
                fontSize: 9, padding: '2px 6px', cursor: 'pointer', color: 'var(--text-primary)',
              }}
            >
              {NEEDS_CONSENT.has(google.error) ? t('agenda.google.reconnect') : t('agenda.google.retry')}
            </button>
          </div>
        )}

        {/* First opening with nothing connected: say the Agenda can show the
            calendars the person already keeps. The connect button opens the
            gear, where Google, iCloud and ICS each have their line. */}
        {!inviteDismissed && google.phase === 'disconnected' && sources.sources !== null && sources.sources.length === 0 && (
          <div
            data-testid="agenda-connect-invite"
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px',
              fontSize: 10, lineHeight: 1.45, color: 'var(--text-primary)',
              borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
            }}
          >
            <CalendarDays size={14} style={{ flexShrink: 0, color: 'var(--accent)' }} />
            <span style={{ flex: 1 }}>{t('agenda.connectInvite.body')}</span>
            <button
              type="button"
              data-testid="agenda-connect-invite-open"
              onClick={() => setSettingsOpen(true)}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 4,
                fontSize: 10, padding: '3px 8px', cursor: 'pointer', color: 'var(--text-primary)', flexShrink: 0,
              }}
            >
              {t('agenda.connectInvite.connect')}
            </button>
            <button
              type="button"
              data-testid="agenda-connect-invite-never"
              onClick={dismissInvite}
              style={{
                background: 'none', border: 'none', fontSize: 10, padding: '3px 4px',
                cursor: 'pointer', color: 'var(--text-muted)', textDecoration: 'underline', flexShrink: 0,
              }}
            >
              {t('agenda.connectInvite.never')}
            </button>
          </div>
        )}

        {actionError && (
          <div data-testid="agenda-action-error" role="alert" style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px',
            fontSize: 9, lineHeight: 1.4, color: 'var(--accent-danger)', borderBottom: '1px solid var(--border-subtle)',
          }}>
            <span style={{ flex: 1 }}>{actionError.startsWith('source:') ? sourceErrorText(actionError.slice(7), t) : googleErrorText(actionError, t)}</span>
            <button type="button" aria-label={t('agenda.far.close')} onClick={() => setActionError(null)}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 11 }}>✕</button>
          </div>
        )}

        {view === 'month' && <AgendaMonthGrid
          year={viewYear}
          month0={viewMonth}
          todayKey={todayKey}
          markedDays={markedDays}
          selectedDay={selectedDay}
          onSelectDay={handleSelectDay}
          onSelectRange={handleSelectRange}
          onPrevMonth={handlePrevMonth}
          onNextMonth={handleNextMonth}
          onToday={handleToday}
          lang={lang}
          expanded={expanded}
          entriesByDay={entriesByDay}
        />}

        {view !== 'month' && status === 'ready' ? (
          <Suspense fallback={<Centered>{t('agenda.loading').toUpperCase()}</Centered>}>
            <ErrorBoundary fallbackLabel="AgendaWeekGrid" surface="agenda:AgendaWeekGrid">
              <AgendaWeekGrid
                view={view}
                anchorKey={anchorKey}
                onAnchorChange={setAnchorKey}
                events={viewEvents}
                tasks={gridTasks}
                lang={lang}
                t={t}
                onOpenEvent={openEventCard}
                onOpenTask={openTaskCard}
                onCreateSlot={setSlotDraft}
                onWriteTimes={handleWriteTimes}
                onMoveSeries={handleMoveSeries}
                readOnlySources={readOnlySources}
              />
            </ErrorBoundary>
          </Suspense>
        ) : (
          <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {body}
          </div>
        )}

        <AgendaAddForm
          editing={editing}
          // The day view's foot composer writes on the day on screen; the week
          // view shows several, so it keeps the composer's own default.
          presetDateKey={view === 'month' ? selectedDay : view === 'day' ? anchorKey : null}
          presetRange={view === 'month' ? selectedRange : null}
          defaultAlarmMinutes={defaultAlarmMinutes}
          onAdd={handleAdd}
          onSave={handleSave}
          onCancelEdit={() => setEditing(null)}
          disabled={status !== 'ready'}
        />
      </div>
      )}

      {addingSource && <AgendaAddSourceDialog onAdd={sources.add} onClose={() => setAddingSource(false)} t={t} />}

      {/* The card a grid chip opened — beside the chip, out of the plane. */}
      {peek && !far && (
        <AgendaEntryPopover
          entry={peek.entry}
          anchor={peek.anchor}
          dayKey={peek.dayKey}
          lang={lang}
          onEdit={setEditDialog}
          onDelete={handleDelete}
          onDeleteOccurrence={handleDeleteOccurrence}
          onDeleteUpstream={event => { void handleDeleteUpstream(event); }}
          onToggleOccurrenceDone={(eventId, occStart, done) => {
            setOccurrenceDone(eventId, dayKey(occStart), done)
              .catch(err => console.warn('[Agenda] peek: done mark failed:', err instanceof Error ? err.message : 'error'));
          }}
          upstreamName={peek.entry.kind === 'event' ? upstreamNameOf(peek.entry.event) : null}
          onCompleteTask={id => { void toggleComplete(id); }}
          onOpenBacklog={listKey => openTodoWidget(listKey ?? undefined)}
          onOpenDay={openAgendaDay}
          onClose={() => setPeek(null)}
          t={t}
        />
      )}

      {/* Portalled over the app: it reads at screen size however far the board
          is. The add dialog from the far view, or the edit dialog from a chip's
          card — one component, two openers. */}
      {((quickAdd && far) || editDialog || (slotDraft && !far)) && status === 'ready' && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="AgendaQuickAdd" surface="agenda:AgendaQuickAdd">
            <AgendaQuickAdd
              dayKey={editDialog ? dayKey(editDialog.startAt) : slotDraft ? dayKey(slotDraft.startAt) : dayKey(farNow)}
              dayLabel={dayTitle(editDialog ? dayKey(editDialog.startAt) : slotDraft ? dayKey(slotDraft.startAt) : dayKey(farNow), lang)}
              defaultAlarmMinutes={defaultAlarmMinutes}
              presetSlot={editDialog ? null : slotDraft}
              onAdd={handleAdd}
              editing={editDialog}
              onSave={async (id, fields) => editEvent(id, draftToEditFields(fields))}
              onClose={() => { setQuickAdd(false); setEditDialog(null); setSlotDraft(null); }}
              t={t}
            />
          </ErrorBoundary>
        </Suspense>
      )}
    </WidgetShell>
  );
}

function Centered({ children, icon, tone }: { children: React.ReactNode; icon?: React.ReactNode; tone?: string }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      height: '100%', textAlign: 'center', padding: '0 16px', fontSize: 10, lineHeight: 1.5,
      fontFamily: 'var(--font-mono)', color: tone ?? 'var(--text-muted)', gap: 6,
    }}>
      {icon}
      <div>{children}</div>
    </div>
  );
}
