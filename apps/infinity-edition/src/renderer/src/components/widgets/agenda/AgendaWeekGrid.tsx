// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWeekGrid — the week and day views: a grid of hours with the gestures
 * of a modern calendar (doc 168 lot 1).
 *
 * Drag an appointment to move it, pull its bottom edge to change its end, drag
 * on the empty grid to propose a slot, click anywhere to open what is there.
 * The arithmetic is `agendaWeekModel` (pure, tested without a layout engine);
 * this file only turns pointers into that arithmetic and draws the result.
 *
 * ⛔ Nothing is written from here. A finished gesture hands its times to
 * `onWriteTimes` (the widget calls `editEvent`), a slot goes to `onCreateSlot`
 * (the widget opens its add dialog). The store stays the only writer.
 *
 * Gestures are pointer events listened on the WINDOW once a press began, the
 * month grid's pattern: a release can land anywhere, over another widget or
 * past the edge of this one. Positions are read from the grid's DISPLAYED
 * rectangle at every move, which already carries the board's zoom and the
 * scroll — see `minuteAtY`.
 *
 * Loaded on demand (`lazyWithRetry` in AgendaWidget): the month is the view
 * most windows open on, and this chunk is not on its path.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Repeat, RotateCcw } from 'lucide-react';
import { dayKey, isOccurrenceDone, isSeries, type AgendaEvent } from './agendaShared';
import { shiftSeries } from './agendaSeries';
import type { Task } from '../todo/todoShared';
import { useNowTick } from '../todo/useTodoAlarms';
import { weekStartsMondayFor } from './agendaMonthModel';
import {
  addDaysToKey, buildGridDays, clockLabel, columnAtX, columnCountFor, dayHeader, DAY_MINUTES,
  edgeScrollSpeed, GUTTER_PX, HOUR_PX, initialScrollTop, minuteAtY, minuteOfDay, moveTimes,
  POINT_EVENT_MINUTES, rangeLabel, resizeEnd, slotFromPress, stepDays, visibleDays,
  type EventTimes, type GridBlock,
} from './agendaWeekModel';

/** Screen pixels a press must travel before it is a drag rather than a click. */
const DRAG_THRESHOLD_PX = 4;
/** How long the « Annuler » pill stays after a write. */
const UNDO_MS = 8000;

/**
 * One line in the app's journal per dragged block: where it ended. A drop that
 * writes nothing must leave a reason somewhere — « it lands and is not saved »
 * (field 2026-10-28) could not be told apart from the outside.
 */
function journal(line: string): void {
  window.mnemo?.logs?.note?.(`[agenda-grid] ${line}`);
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface AgendaWeekGridProps {
  view: 'week' | 'day';
  /** The day the view is built around (YYYY-MM-DD). */
  anchorKey: string;
  onAnchorChange: (key: string) => void;
  events: readonly AgendaEvent[];
  /** Every To-do task; the grid keeps the open ones with a due date. */
  tasks: readonly Task[];
  lang: string;
  t: Translate;
  /** A press on an appointment that did not move: open its card. */
  onOpenEvent: (event: AgendaEvent, occStart: number, anchor: DOMRect, dayKey: string) => void;
  onOpenTask: (task: Task, dueAt: number, anchor: DOMRect, dayKey: string) => void;
  /** A press on the empty grid: propose this slot for a new appointment. */
  onCreateSlot: (slot: { startAt: number; endAt: number }) => void;
  /** Write new times for an appointment; resolves to whether it was written. */
  onWriteTimes: (eventId: string, times: EventTimes) => Promise<boolean>;
  /**
   * Move one occurrence of a series, or the whole series (doc 168 lot 2).
   * Resolves to an undo when written.
   */
  onMoveSeries: (event: AgendaEvent, occStart: number, times: EventTimes, scope: 'one' | 'all') =>
    Promise<{ ok: true; undo: () => Promise<boolean> } | { ok: false }>;
  /** Source prefixes of the calendars the person can only read (agendaWeekModel.lockReasonFor). */
  readOnlySources?: ReadonlySet<string>;
}

interface GestureBase {
  pointerId: number | undefined;
  downX: number;
  downY: number;
  downMinute: number;
  downCol: number;
  moved: boolean;
  lastX: number;
  lastY: number;
}
type Gesture =
  | (GestureBase & { kind: 'move' | 'resize' | 'tap'; block: GridBlock; el: HTMLElement; dayKey: string })
  | (GestureBase & { kind: 'create' });

type Preview =
  | { kind: 'move' | 'resize'; blockKey: string; event: AgendaEvent; col: number; startMin: number; endMin: number; times: EventTimes }
  | { kind: 'create'; col: number; startMin: number; endMin: number };

type Notice =
  | { kind: 'moved' | 'resized'; undo: () => void }
  | { kind: 'failed' };

/** A series block dropped somewhere: the gesture waits for « this time » or « the whole series ». */
interface SeriesChoice {
  event: AgendaEvent;
  occStart: number;
  times: EventTimes;
  kind: 'moved' | 'resized';
  /** The whole series cannot follow (pinned to « the 2nd Tuesday », « the 15th »). */
  allRefused: boolean;
}

/** The minutes an instant occupies inside `columnKey`, for drawing. */
function spanInColumn(columnKey: string, times: EventTimes): { startMin: number; endMin: number } {
  const startKey = dayKey(times.startAt);
  const startMin = startKey === columnKey ? minuteOfDay(times.startAt) : 0;
  if (times.endAt === null) return { startMin, endMin: Math.min(DAY_MINUTES, startMin + POINT_EVENT_MINUTES) };
  const endKey = dayKey(times.endAt);
  const endMin = endKey === columnKey ? minuteOfDay(times.endAt) : endKey > columnKey ? DAY_MINUTES : startMin;
  return { startMin, endMin: Math.max(endMin, startMin + 15) };
}

export default function AgendaWeekGrid({
  view, anchorKey, onAnchorChange, events, tasks, lang, t,
  onOpenEvent, onOpenTask, onCreateSlot, onWriteTimes, onMoveSeries, readOnlySources,
}: AgendaWeekGridProps) {
  // ── Size → how many days ───────────────────────────────────────────────────
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(function watchWidth() {
    if (!rootEl) return;
    const observer = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number' && w > 0) setWidth(w);
    });
    observer.observe(rootEl);
    return () => observer.disconnect();
  }, [rootEl]);
  const columns = columnCountFor(width);
  const weekStartsMonday = useMemo(
    () => weekStartsMondayFor(lang, typeof navigator !== 'undefined' ? navigator.language : undefined),
    [lang],
  );
  const days = useMemo(() => visibleDays(anchorKey, view, columns, weekStartsMonday), [anchorKey, view, columns, weekStartsMonday]);

  // ── What is drawn ──────────────────────────────────────────────────────────
  // Times written but not yet read back from the store: the block stays where
  // the hand left it instead of jumping back for a frame.
  const [pending, setPending] = useState<Record<string, EventTimes>>({});
  const shownEvents = useMemo(function shownEventsImpl() {
    if (Object.keys(pending).length === 0) return events;
    return events.map(e => {
      const p = pending[e.id];
      if (!p) return e;
      const { endAt: _oldEnd, ...rest } = e;
      return p.endAt !== null ? { ...rest, startAt: p.startAt, endAt: p.endAt } : { ...rest, startAt: p.startAt };
    });
  }, [events, pending]);
  const gridDays = useMemo(() => buildGridDays(shownEvents, tasks, days, readOnlySources), [shownEvents, tasks, days, readOnlySources]);
  const hasAllDay = gridDays.some(d => d.allDay.length > 0);

  const now = useNowTick(true, 60_000);
  const todayKey = dayKey(now);
  const todayCol = days.indexOf(todayKey);

  // ── Scroll: open on the useful hours, once per view ───────────────────────
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const daysRef = useRef<HTMLDivElement | null>(null);
  const openedOn = useRef<string | null>(null);
  useLayoutEffect(function scrollToMorning() {
    const el = scrollRef.current;
    if (!el || openedOn.current === view) return;
    openedOn.current = view;
    el.scrollTop = initialScrollTop(todayCol >= 0, minuteOfDay(now));
  }, [view, todayCol, now]);

  // ── The notice under the header (« Déplacé · Annuler », « Pas enregistré ») ─
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  useEffect(function trackAlive() {
    alive.current = true;
    return () => {
      alive.current = false;
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);
  const showNotice = useCallback(function showNoticeImpl(next: Notice | null) {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = null;
    setNotice(next);
    if (next) noticeTimer.current = setTimeout(() => { if (alive.current) setNotice(null); }, UNDO_MS);
  }, []);

  const write = useCallback(function writeImpl(eventId: string, times: EventTimes, after: (ok: boolean) => void) {
    setPending(p => ({ ...p, [eventId]: times }));
    onWriteTimes(eventId, times)
      .catch((err: unknown) => {
        console.warn('[agenda] the grid could not write new times:', err);
        return false;
      })
      .then(ok => {
        if (!alive.current) return;
        setPending(p => {
          const { [eventId]: _done, ...rest } = p;
          return rest;
        });
        after(ok);
      });
  }, [onWriteTimes]);

  const commit = useCallback(function commitImpl(event: AgendaEvent, times: EventTimes, kind: 'moved' | 'resized') {
    const prev: EventTimes = { startAt: event.startAt, endAt: event.endAt ?? null };
    const undoMove = () => write(event.id, prev, ok => { if (!ok) showNotice({ kind: 'failed' }); });
    write(event.id, times, ok => {
      journal(`${kind} ${event.id}: ${ok ? 'written' : 'NOT written'}`);
      showNotice(ok ? { kind, undo: undoMove } : { kind: 'failed' });
    });
  }, [write, showNotice]);

  const undo = useCallback(function undoImpl() {
    if (!notice || notice.kind === 'failed') return;
    showNotice(null);
    notice.undo();
  }, [notice, showNotice]);

  // A series block waiting for « this time » or « the whole series ».
  const [choice, setChoice] = useState<SeriesChoice | null>(null);
  const settleSeries = useCallback(function settleSeriesImpl(scope: 'one' | 'all') {
    const c = choice;
    if (!c) return;
    setChoice(null);
    setPreview(null);
    onMoveSeries(c.event, c.occStart, c.times, scope)
      .catch((err: unknown) => {
        console.warn('[agenda] the grid could not move the series:', err);
        return { ok: false as const };
      })
      .then(res => {
        if (!alive.current) return;
        if (!res.ok) { showNotice({ kind: 'failed' }); return; }
        const undoSeries = () => {
          res.undo()
            .catch((err: unknown) => { console.warn('[agenda] undo failed:', err); return false; })
            .then(ok => { if (!ok && alive.current) showNotice({ kind: 'failed' }); });
        };
        showNotice({ kind: c.kind, undo: undoSeries });
      });
  }, [choice, onMoveSeries, showNotice]);
  const dropChoice = useCallback(() => { setChoice(null); setPreview(null); }, []);
  useEffect(function escapeDropsChoice() {
    if (!choice) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') dropChoice(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [choice, dropChoice]);

  // ── Gestures ───────────────────────────────────────────────────────────────
  const gestureRef = useRef<Gesture | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  // The window listeners outlive a render; they read the latest values here.
  const latest = useRef({ days, onOpenEvent, onCreateSlot, commit, setChoice });
  latest.current = { days, onOpenEvent, onCreateSlot, commit, setChoice };

  const readPointer = useCallback(function readPointerImpl(x: number, y: number) {
    const el = daysRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const minute = minuteAtY(y, r.top, r.height);
    const col = columnAtX(x, r.left, r.width, latest.current.days.length);
    return minute === null || col === null ? null : { minute, col };
  }, []);

  const computePreview = useCallback(function computePreviewImpl(g: Gesture): Preview | null {
    const p = readPointer(g.lastX, g.lastY);
    const cols = latest.current.days;
    if (!p) return null;
    if (g.kind === 'create') {
      const key = cols[g.downCol];
      const slot = key ? slotFromPress(key, g.downMinute, p.minute, true) : null;
      if (!key || !slot) return null;
      return { kind: 'create', col: g.downCol, ...spanInColumn(key, slot) };
    }
    if (g.kind === 'tap') return null;
    const { block } = g;
    let times: EventTimes | null = null;
    let col = g.downCol;
    if (g.kind === 'move') {
      times = moveTimes(block.occStart, block.occEnd, p.minute - g.downMinute, p.col - g.downCol);
      if (times) {
        const landed = cols.indexOf(dayKey(times.startAt));
        col = landed >= 0 ? landed : p.col;
      }
    } else {
      const endAt = resizeEnd(block.occStart, block.occEnd, g.dayKey, p.minute);
      if (endAt !== null) times = { startAt: block.occStart, endAt };
    }
    const key = cols[col];
    if (!times || !key) return null;
    return { kind: g.kind, blockKey: block.key, event: block.event, col, times, ...spanInColumn(key, times) };
  }, [readPointer]);

  const begin = useCallback((g: Gesture) => {
    gestureRef.current = g;
    setChoice(null);
    setDragging(true);
  }, []);

  const end = useCallback(() => {
    gestureRef.current = null;
    setDragging(false);
    setPreview(null);
  }, []);

  useEffect(function followDrag() {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g || e.pointerId !== g.pointerId) return;
      g.lastX = e.clientX;
      g.lastY = e.clientY;
      if (!g.moved && Math.hypot(e.clientX - g.downX, e.clientY - g.downY) >= DRAG_THRESHOLD_PX) {
        g.moved = true;
        if (g.kind !== 'create') journal(`${g.kind} started on ${g.block.event.id} (${e.pointerType})`);
      }
      if (g.moved && g.kind !== 'tap') setPreview(computePreview(g));
    };
    const onUp = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g || e.pointerId !== g.pointerId) return;
      g.lastX = e.clientX;
      g.lastY = e.clientY;
      const L = latest.current;
      const finalPreview = g.moved ? computePreview(g) : null;
      end();
      if (g.kind === 'create') {
        const key = L.days[g.downCol];
        const p = readPointer(e.clientX, e.clientY);
        const slot = key ? slotFromPress(key, g.downMinute, p?.minute ?? g.downMinute, g.moved) : null;
        if (slot) L.onCreateSlot(slot);
        return;
      }
      if (!g.moved) {
        L.onOpenEvent(g.block.event, g.block.occStart, g.el.getBoundingClientRect(), g.dayKey);
        return;
      }
      if (g.kind === 'tap') { journal(`drop on ${g.block.event.id}: locked (${g.block.lock ?? '?'}), nothing moves`); return; }
      if (!finalPreview || finalPreview.kind === 'create') {
        journal(`drop on ${g.block.event.id}: no new time (same slot, or released off the grid)`);
        return;
      }
      const kind = g.kind === 'move' ? 'moved' : 'resized';
      if (isSeries(g.block.event)) {
        journal(`drop on ${g.block.event.id}: a series, waiting for « this time » or « the whole series »`);
        // The ghost stays where the hand left it, with the two answers on it.
        setPreview(finalPreview);
        L.setChoice({
          event: g.block.event, occStart: g.block.occStart, times: finalPreview.times, kind,
          allRefused: shiftSeries(g.block.event, g.block.occStart, finalPreview.times) === null,
        });
        return;
      }
      L.commit(g.block.event, finalPreview.times, kind);
    };
    // The browser took the pointer back, or Escape: the gesture writes nothing.
    const onCancel = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g || e.pointerId !== g.pointerId) return;
      if (g.moved && g.kind !== 'create') journal(`${g.kind} on ${g.block.event.id}: the browser took the pointer back, nothing written`);
      end();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') end(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);

    // Near the top or bottom edge the grid scrolls on its own, and the preview
    // follows the content moving under a still pointer.
    let frame = requestAnimationFrame(function tick() {
      const g = gestureRef.current;
      const sc = scrollRef.current;
      if (g && g.moved && g.kind !== 'tap' && sc) {
        const r = sc.getBoundingClientRect();
        const speed = edgeScrollSpeed(g.lastY, r.top, r.bottom);
        if (speed !== 0) {
          sc.scrollTop += speed;
          setPreview(computePreview(g));
        }
      }
      frame = requestAnimationFrame(tick);
    });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(frame);
    };
  }, [dragging, computePreview, readPointer, end]);

  const onBackgroundDown = useCallback(function onBackgroundDownImpl(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const p = readPointer(e.clientX, e.clientY);
    if (!p) return;
    begin({
      kind: 'create', pointerId: e.pointerId, downX: e.clientX, downY: e.clientY,
      downMinute: p.minute, downCol: p.col, moved: false, lastX: e.clientX, lastY: e.clientY,
    });
  }, [readPointer, begin]);

  const onBlockDown = useCallback(function onBlockDownImpl(e: React.PointerEvent<HTMLElement>, block: GridBlock, col: number, key: string) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const p = readPointer(e.clientX, e.clientY);
    const onHandle = (e.target as HTMLElement).closest('[data-resize-handle]') !== null;
    begin({
      kind: block.lock ? 'tap' : onHandle ? 'resize' : 'move',
      block, el: e.currentTarget, dayKey: key,
      pointerId: e.pointerId, downX: e.clientX, downY: e.clientY,
      downMinute: p?.minute ?? block.startMin, downCol: p?.col ?? col,
      moved: false, lastX: e.clientX, lastY: e.clientY,
    });
  }, [readPointer, begin]);

  // ── Drawing ────────────────────────────────────────────────────────────────
  const step = stepDays(view, days.length);
  const gridColumns = `${GUTTER_PX}px repeat(${Math.max(1, days.length)}, minmax(0, 1fr))`;
  const navButton = { background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 3 } as const;

  return (
    <div ref={setRootEl} data-testid="agenda-week-grid" data-columns={days.length} style={{
      flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', userSelect: 'none',
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 4, padding: '6px 10px',
        borderBottom: '1px solid var(--border-subtle)', background: 'color-mix(in srgb, var(--bg-void) 10%, transparent)',
      }}>
        <button type="button" onClick={() => onAnchorChange(addDaysToKey(anchorKey, -step) ?? anchorKey)}
          aria-label={t('agenda.grid.prev')} title={t('agenda.grid.prev')} style={navButton}>
          <ChevronLeft size={13} />
        </button>
        <button type="button" onClick={() => onAnchorChange(dayKey(Date.now()))} style={{
          ...navButton, fontSize: 10, color: 'var(--text-primary)', padding: '2px 6px',
          border: '1px solid var(--border-subtle)', borderRadius: 5,
        }}>
          {t('agenda.today')}
        </button>
        <button type="button" onClick={() => onAnchorChange(addDaysToKey(anchorKey, step) ?? anchorKey)}
          aria-label={t('agenda.grid.next')} title={t('agenda.grid.next')} style={navButton}>
          <ChevronRight size={13} />
        </button>
        <span data-testid="agenda-grid-range" style={{
          flex: 1, minWidth: 0, fontSize: 11, fontWeight: 600, marginLeft: 4,
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textTransform: 'capitalize',
        }}>
          {rangeLabel(days, lang)}
        </span>
        {notice && (
          <span data-testid="agenda-grid-notice" role="status" style={{
            display: 'flex', alignItems: 'center', gap: 6, fontSize: 9, padding: '2px 4px 2px 8px',
            borderRadius: 10, border: '1px solid var(--border-subtle)',
            color: notice.kind === 'failed' ? 'var(--accent-danger)' : 'var(--text-primary)',
          }}>
            {notice.kind === 'failed' ? t('agenda.grid.saveFailed') : t(`agenda.grid.${notice.kind}`)}
            {notice.kind !== 'failed' && (
              <button type="button" onClick={undo} data-testid="agenda-grid-undo" style={{
                display: 'flex', alignItems: 'center', gap: 3, fontSize: 9, cursor: 'pointer',
                background: 'color-mix(in srgb, var(--success) 18%, transparent)',
                border: '1px solid color-mix(in srgb, var(--success) 55%, transparent)',
                borderRadius: 8, padding: '1px 6px', color: 'var(--text-primary)',
              }}>
                <RotateCcw size={9} /> {t('agenda.grid.undo')}
              </button>
            )}
          </span>
        )}
      </div>

      {/* Column headers */}
      <div style={{ display: 'grid', gridTemplateColumns: gridColumns, borderBottom: '1px solid var(--border-subtle)' }}>
        <div />
        {days.map(key => {
          const h = dayHeader(key, lang);
          const isToday = key === todayKey;
          return (
            <div key={key} data-testid="agenda-grid-day-header" data-date={key} data-agenda-drop="day"style={{
              display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 4, padding: '4px 0',
              fontSize: 10, color: isToday ? 'var(--accent)' : 'var(--text-muted)', minWidth: 0,
            }}>
              <span style={{ textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 9 }}>{h.weekday}</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: isToday ? 'var(--accent)' : 'var(--text-primary)' }}>{h.day}</span>
            </div>
          );
        })}
      </div>

      {/* All-day row: only when the drawn days have something for it */}
      {hasAllDay && (
        <div data-testid="agenda-grid-allday" style={{
          display: 'grid', gridTemplateColumns: gridColumns, borderBottom: '1px solid var(--border-subtle)',
          maxHeight: 76, overflowY: 'auto',
        }}>
          <div style={{ fontSize: 8, color: 'var(--text-muted)', padding: '4px 4px 0', textAlign: 'right' }}>
            {t('agenda.grid.allDay')}
          </div>
          {gridDays.map(day => (
            <div key={day.key} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 2, minWidth: 0, borderLeft: '1px solid var(--border-subtle)' }}>
              {day.allDay.map(item => {
                const color = item.event.color ?? 'var(--accent)';
                return (
                  <button key={item.key} type="button" data-testid="agenda-grid-allday-chip"
                    data-done={isOccurrenceDone(item.event, item.occStart) ? 'true' : undefined}
                    onClick={e => onOpenEvent(item.event, item.occStart, e.currentTarget.getBoundingClientRect(), day.key)}
                    style={{
                      ...(isOccurrenceDone(item.event, item.occStart) ? { textDecoration: 'line-through', opacity: 0.6 } : {}),
                      textAlign: 'left', fontSize: 9, padding: '1px 5px', borderRadius: 4, cursor: 'pointer',
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0,
                      background: `color-mix(in srgb, ${color} 24%, transparent)`,
                      border: 'none', borderLeft: `3px solid ${color}`, color: 'var(--text-primary)',
                    }}>
                    {item.event.title}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* The hours */}
      <div ref={scrollRef} data-testid="agenda-grid-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative' }}>
        <div style={{ display: 'flex', height: 24 * HOUR_PX, position: 'relative' }}>
          <div aria-hidden="true" style={{ width: GUTTER_PX, flexShrink: 0, position: 'relative' }}>
            {Array.from({ length: 23 }, (_, i) => i + 1).map(h => (
              <span key={h} style={{
                position: 'absolute', top: h * HOUR_PX - 6, right: 6,
                fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
              }}>
                {clockLabel(h * 60)}
              </span>
            ))}
          </div>
          <div
            ref={daysRef}
            data-testid="agenda-grid-days"
            onPointerDown={onBackgroundDown}
            style={{
              flex: 1, minWidth: 0, position: 'relative', display: 'grid',
              gridTemplateColumns: `repeat(${Math.max(1, days.length)}, minmax(0, 1fr))`,
              backgroundImage: `repeating-linear-gradient(to bottom, var(--border-subtle) 0 1px, transparent 1px ${HOUR_PX}px)`,
              cursor: 'cell',
            }}
          >
            {gridDays.map((day, col) => (
              <div key={day.key} data-testid="agenda-grid-column" data-date={day.key} data-agenda-drop="slot"style={{
                position: 'relative', borderLeft: '1px solid var(--border-subtle)', minWidth: 0,
                background: col === todayCol ? 'color-mix(in srgb, var(--accent) 5%, transparent)' : undefined,
              }}>
                {day.blocks.map(block => (
                  <Block
                    key={block.key}
                    block={block}
                    dimmed={preview !== null && preview.kind !== 'create' && preview.blockKey === block.key}
                    onPointerDown={e => onBlockDown(e, block, col, day.key)}
                    onOpen={el => onOpenEvent(block.event, block.occStart, el.getBoundingClientRect(), day.key)}
                    t={t}
                  />
                ))}

                {day.tasks.map(mark => (
                  <button key={mark.task.id} type="button" data-testid="agenda-grid-task"
                    onPointerDown={e => e.stopPropagation()}
                    onClick={e => onOpenTask(mark.task, mark.dueAt, e.currentTarget.getBoundingClientRect(), day.key)}
                    title={t('agenda.taskDueBadge')}
                    style={{
                      position: 'absolute', top: (mark.minute / 60) * HOUR_PX, left: 2, right: 2, height: 16,
                      fontSize: 9, padding: '0 5px', textAlign: 'left', borderRadius: 4, cursor: 'pointer',
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      background: 'var(--bg-panel)', border: '1px dashed var(--border-subtle)', color: 'var(--text-primary)',
                    }}>
                    {mark.task.text}
                  </button>
                ))}

                {col === todayCol && (
                  <div data-testid="agenda-grid-now" aria-hidden="true" style={{
                    position: 'absolute', left: 0, right: 0, top: (minuteOfDay(now) / 60) * HOUR_PX,
                    height: 2, background: 'var(--accent-danger)', pointerEvents: 'none', zIndex: 3,
                  }} />
                )}

                {preview && preview.col === col && (
                  <Ghost preview={preview} choice={choice} settleSeries={settleSeries} dropChoice={dropChoice} t={t} />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The buttons of the series question, on the ghost. */
const choiceButton = {
  fontSize: 9, padding: '1px 6px', borderRadius: 8, cursor: 'pointer', color: 'var(--text-primary)',
  background: 'color-mix(in srgb, var(--success) 18%, var(--bg-panel))',
  border: '1px solid color-mix(in srgb, var(--success) 55%, transparent)',
} as const;

/**
 * Where a gesture would land: the dragged block's title, its times, and while
 * a series waits for its answer, the « this one / all / cancel » buttons.
 */
function Ghost({ preview, choice, settleSeries, dropChoice, t }: {
  preview: Preview;
  choice: SeriesChoice | null;
  settleSeries: (scope: 'one' | 'all') => void;
  dropChoice: () => void;
  t: Translate;
}) {
  return (
    <div data-testid="agenda-grid-ghost" aria-hidden={choice ? undefined : true}
      onPointerDown={e => { if (choice) e.stopPropagation(); }}
      style={{
      position: 'absolute', left: 2, right: 2, zIndex: 4, pointerEvents: choice ? 'auto' : 'none',
      top: (preview.startMin / 60) * HOUR_PX,
      // 🚨 Holding the series question, the ghost grows to show its
      // buttons: at its span's height a 30-minute ghost cut them off,
      // and the block sat there with nothing to answer (28/10).
      ...(choice
        ? { height: 'auto', minHeight: Math.max(14, ((preview.endMin - preview.startMin) / 60) * HOUR_PX - 2), overflow: 'visible' }
        : { height: Math.max(14, ((preview.endMin - preview.startMin) / 60) * HOUR_PX - 2), overflow: 'hidden' }),
      borderRadius: 5, border: '1px dashed var(--accent)', padding: '2px 5px', boxSizing: 'border-box',
      // Opaque once grown: it may now cover the next appointment.
      background: `color-mix(in srgb, var(--accent) 18%, ${choice ? 'var(--bg-panel)' : 'transparent'})`,
      fontSize: 9, color: 'var(--text-primary)',
    }}>
      {preview.kind !== 'create' && <div style={{ fontWeight: 600 }}>{preview.event.title}</div>}
      <div>{clockLabel(preview.startMin)} – {clockLabel(preview.endMin)}</div>
      {choice && (
        <div data-testid="agenda-grid-series-choice" style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 3 }}>
          <button type="button" data-testid="agenda-grid-series-one" onClick={() => settleSeries('one')} style={choiceButton}>
            {t('agenda.series.thisOne')}
          </button>
          <button type="button" data-testid="agenda-grid-series-all" disabled={choice.allRefused}
            title={choice.allRefused ? t('agenda.series.cannotMoveAll') : undefined}
            onClick={() => settleSeries('all')} style={{ ...choiceButton, opacity: choice.allRefused ? 0.45 : 1 }}>
            {t('agenda.series.all')}
          </button>
          <button type="button" aria-label={t('agenda.cancel')} title={t('agenda.cancel')} onClick={dropChoice} style={choiceButton}>
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

interface BlockProps {
  block: GridBlock;
  dimmed: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onOpen: (el: HTMLElement) => void;
  t: Translate;
}

function Block({ block, dimmed, onPointerDown, onOpen, t }: BlockProps) {
  const { event, startMin, endMin, col, cols, lock } = block;
  const color = event.color ?? 'var(--accent)';
  const height = Math.max(16, ((endMin - startMin) / 60) * HOUR_PX - 2);
  const startLabel = clockLabel(minuteOfDay(block.occStart));
  const endLabel = block.occEnd !== null ? clockLabel(minuteOfDay(block.occEnd)) : null;
  const lockTitle = lock === 'imported' ? t('agenda.grid.lockedImported') : undefined;
  const done = isOccurrenceDone(event, block.occStart);
  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="agenda-grid-block"
      data-event-id={event.id}
      data-locked={lock ?? undefined}
      data-done={done ? 'true' : undefined}
      title={lockTitle ? `${event.title}\n${lockTitle}` : event.title}
      onPointerDown={onPointerDown}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(e.currentTarget); } }}
      style={{
        position: 'absolute', zIndex: 2, boxSizing: 'border-box', overflow: 'hidden',
        top: (startMin / 60) * HOUR_PX + 1, height,
        left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`,
        padding: '2px 5px', borderRadius: 5, fontSize: 10, lineHeight: 1.25,
        background: `color-mix(in srgb, ${color} 24%, var(--bg-panel))`,
        borderLeft: `3px solid ${color}`, color: 'var(--text-primary)',
        cursor: lock ? 'pointer' : 'grab', opacity: dimmed ? 0.35 : 1,
        borderTopLeftRadius: block.continuesBefore ? 0 : 5, borderTopRightRadius: block.continuesBefore ? 0 : 5,
        borderBottomLeftRadius: block.continuesAfter ? 0 : 5, borderBottomRightRadius: block.continuesAfter ? 0 : 5,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {lock === 'imported' && <Lock size={8} style={{ flexShrink: 0, opacity: 0.7 }} />}
        {isSeries(event) && <Repeat size={8} style={{ flexShrink: 0, opacity: 0.7 }} />}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', ...(done ? { textDecoration: 'line-through', opacity: 0.6 } : {}) }}>{event.title}</span>
      </div>
      {height >= 30 && (
        <div style={{ fontSize: 9, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
          {endLabel ? `${startLabel} – ${endLabel}` : startLabel}
        </div>
      )}
      {!lock && (
        <div data-resize-handle="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, cursor: 'ns-resize' }} />
      )}
    </div>
  );
}
