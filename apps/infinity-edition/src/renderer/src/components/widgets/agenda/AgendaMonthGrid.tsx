// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaMonthGrid — the month calendar.
 *
 * Two sizes, one component: compact (a dot per marked day, the widget's
 * normal footprint) and expanded (Apple/Google-style — each cell tall
 * enough to list its own appointments, entered by maximizing or growing the
 * widget past a size threshold the parent decides). Rendering both from one
 * component keeps the geometry (agendaMonthModel) and the selection/drag
 * logic below in exactly one place rather than two components drifting
 * apart.
 *
 * Selecting a RANGE (field 2026-09-03: "pouvoir sélectionner une plage de
 * date") is a drag across day cells, pointer-events based rather than HTML5
 * drag-and-drop (which fires on `<button>` children unreliably and needs a
 * dataTransfer payload this never has). A drag that never moves — pointer
 * down and up on the SAME cell — is indistinguishable from, and handled as,
 * a plain click: one gesture, not two code paths to keep in sync.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { monthGrid, weekdayLabels, weekStartsMondayFor, expandedType, visibleEntries, MAX_VISIBLE_ENTRIES, type MonthDayCell } from './agendaMonthModel';

export interface AgendaDayEntry {
  key: string;
  title: string;
  color?: string;
  time?: string;
  /** This occurrence was marked as done: its title is struck through. */
  done?: boolean;
  /**
   * Pressed — with the chip's SCREEN rect, so whatever opens can sit beside
   * it (the grid is painted inside the plane, at the board's zoom; the rect
   * is the one honest place to anchor a card drawn outside it).
   */
  onClick: (anchor: DOMRect) => void;
}

export interface AgendaMonthGridProps {
  year: number;
  month0: number;
  todayKey: string;
  /** Day keys (YYYY-MM-DD) that carry at least one event or due task —
   *  compact mode's dot. Ignored in expanded mode (entriesByDay draws
   *  the same information as visible chips instead). */
  markedDays: ReadonlySet<string>;
  selectedDay: string | null;
  onSelectDay: (dateKey: string) => void;
  /** A drag across more than one cell. `start` is always the earlier date. */
  onSelectRange: (start: string, end: string) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
  lang: string;
  /** Apple/Google-style cells with their own entries, filling the space the
   *  parent gives this component (it must sit in a `flex:1` container). */
  expanded?: boolean;
  entriesByDay?: ReadonlyMap<string, AgendaDayEntry[]>;
}

function sortedRange(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}

export default function AgendaMonthGrid({
  year, month0, todayKey, markedDays, selectedDay, onSelectDay, onSelectRange,
  onPrevMonth, onNextMonth, onToday, lang, expanded = false, entriesByDay,
}: AgendaMonthGridProps) {
  const { t } = useI18n();

  // The cells' box, measured — expanded mode only reads it; compact mode is
  // the fixed footprint it always was.
  const cellsRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(function measureCells() {
    const el = cellsRef.current;
    if (!expanded || !el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [expanded]);
  // 🎭 Unmeasured is a fallback SIZE, never a zero: a zero cell width would
  // clamp every size to its floor and read as "measured small".
  const cellW = box && box.w > 0 ? box.w / 7 : 100;
  const rowH = box && box.h > 0 ? box.h / 6 : null;
  const type = expandedType(cellW);
  const maxVisible = expanded ? visibleEntries(rowH, type.num, type.chipRow) : MAX_VISIBLE_ENTRIES;

  // Sunday or Monday first is the LOCALE's call (G1): en-US and pt-BR open
  // on Sunday, fr/de/es/ru on Monday, and a platform tag of the same
  // language refines it (en + en-GB → Monday).
  const weekStartsMonday = weekStartsMondayFor(lang, typeof navigator !== 'undefined' ? navigator.language : undefined);
  const cells = monthGrid(year, month0, todayKey, weekStartsMonday);
  const weekdays = weekdayLabels(lang, weekStartsMonday);
  const label = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(new Date(year, month0, 1));

  // State drives the highlight; refs are the source of truth `finishDrag`
  // reads. Reading state through a setState UPDATER to get the latest value
  // (the previous approach) meant calling onSelectDay/onSelectRange — which
  // set state on the PARENT — from inside React's processing of THIS
  // component's own setState, one component updating another mid-render:
  // exactly the "Cannot update a component while rendering a different
  // component" warning React gives it. Refs sidestep the problem entirely:
  // `finishDrag` reads them directly, calls the parent callback as a plain
  // top-level call, and only then clears the local (rendering) state.
  const [dragStart, setDragStart] = useState<string | null>(null);
  const [dragEnd, setDragEnd] = useState<string | null>(null);
  const draggingRef = useRef(false);
  const dragStartRef = useRef<string | null>(null);
  const dragEndRef = useRef<string | null>(null);

  const beginDrag = useCallback((key: string) => {
    draggingRef.current = true;
    dragStartRef.current = key;
    dragEndRef.current = key;
    setDragStart(key);
    setDragEnd(key);
  }, []);

  const extendDrag = useCallback(function extendDragImpl(key: string) {
    if (!draggingRef.current) return;
    dragEndRef.current = key;
    setDragEnd(key);
  }, []);

  const finishDrag = useCallback(function finishDragImpl() {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const start = dragStartRef.current;
    const end = dragEndRef.current;
    dragStartRef.current = null;
    dragEndRef.current = null;
    setDragStart(null);
    setDragEnd(null);
    if (start && end) {
      if (start === end) onSelectDay(start);
      else onSelectRange(...sortedRange(start, end));
    }
  }, [onSelectDay, onSelectRange]);

  /**
   * The browser took the pointer back — no `pointerup` is coming.
   *
   * 🚨 Not `finishDrag` under another name: that one SELECTS the day or the
   * range it ended on. A gesture the human never completed must not choose a
   * date for them, so this clears the drag and picks nothing.
   */
  const abandonDrag = useCallback(function abandonDragImpl() {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    dragStartRef.current = null;
    dragEndRef.current = null;
    setDragStart(null);
    setDragEnd(null);
  }, []);

  // The drop can land outside any cell (pointer released past the grid's
  // edge, or over a chip) — a window listener is the only reliable "the
  // gesture is over" signal.
  useEffect(() => {
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', abandonDrag);
    return () => {
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', abandonDrag);
    };
  }, [finishDrag, abandonDrag]);

  const rangeBounds = dragStart && dragEnd ? sortedRange(dragStart, dragEnd) : null;

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: 4, padding: expanded ? '8px 10px' : '8px 10px 10px',
      borderBottom: '1px solid var(--border-subtle)', background: 'rgba(0, 0, 0, 0.1)',
      // Sized to its own (now capped) content, expanded or not — never
      // flex:1: with the row-height cap above, stretching this to fill a
      // maximized widget would just leave dead space between the capped
      // grid and its own bottom edge. The list below it (already flex:1 in
      // AgendaWidget) is what absorbs the room a taller window gives.
      flexShrink: 0,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <button
          onClick={onPrevMonth}
          aria-label={t('agenda.prevMonth')}
          title={t('agenda.prevMonth')}
          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 3 }}
        >
          <ChevronLeft size={13} />
        </button>
        <button
          onClick={onToday}
          title={todayKey}
          style={{
            background: 'transparent', border: 'none', cursor: 'pointer',
            fontSize: expanded ? 14 : 10,
            fontFamily: expanded ? 'var(--font-family)' : 'var(--font-mono)',
            fontWeight: expanded ? 600 : 400,
            letterSpacing: expanded ? '0.01em' : '0.06em',
            textTransform: 'capitalize', color: 'var(--text-primary)',
          }}
        >
          {label}
        </button>
        <button
          onClick={onNextMonth}
          aria-label={t('agenda.nextMonth')}
          title={t('agenda.nextMonth')}
          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 3 }}
        >
          <ChevronRight size={13} />
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
        {weekdays.map((w, i) => (
          <div key={i} style={{
            textAlign: expanded ? 'right' : 'center', paddingRight: expanded ? 8 : 0,
            fontSize: expanded ? type.head : 8,
            fontFamily: expanded ? 'var(--font-family)' : 'var(--font-mono)',
            fontWeight: expanded ? 500 : 400, letterSpacing: expanded ? '0.08em' : undefined,
            color: 'var(--text-muted)', textTransform: 'uppercase',
          }}>
            {w}
          </div>
        ))}
      </div>

      <div
        ref={cellsRef}
        data-testid="agenda-month-cells"
        style={{
          display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)',
          // Capped, never bare `1fr`: on a maximized widget an uncapped row
          // stretches to fill hundreds of spare pixels, and an EMPTY cell at
          // that height reads as a broken floating box rather than a day —
          // exactly what was reported (field 2026-09-03, screenshot: two
          // isolated highlighted rectangles in an otherwise blank panel).
          // `alignContent: start` stops the grid from also stretching the
          // rows to fill leftover vertical space once they hit the cap.
          // The cap follows the type: four readable chips under the number,
          // never the 108 px that fitted four 8 px ones.
          gridTemplateRows: expanded ? `repeat(6, minmax(58px, ${type.num + 10 + type.chipRow * 4 + 8}px))` : undefined,
          alignContent: expanded ? 'start' : undefined,
          gap: expanded ? 3 : 2, userSelect: 'none',
          ...(expanded ? { minHeight: 0 } : {}),
        }}
      >
        {cells.map(cell => (
          <MonthCell key={cell.dateKey} cell={cell} markedDays={markedDays} selectedDay={selectedDay} rangeBounds={rangeBounds}
            entriesByDay={entriesByDay} maxVisible={maxVisible} expanded={expanded} type={type}
            beginDrag={beginDrag} extendDrag={extendDrag} onSelectDay={onSelectDay} />
        ))}
      </div>
    </div>
  );
}

type ExpandedType = ReturnType<typeof expandedType>;

interface MonthCellProps {
  cell: MonthDayCell;
  markedDays: ReadonlySet<string>;
  selectedDay: string | null;
  rangeBounds: [string, string] | null;
  entriesByDay?: ReadonlyMap<string, AgendaDayEntry[]>;
  maxVisible: number;
  expanded: boolean;
  type: ExpandedType;
  beginDrag: (key: string) => void;
  extendDrag: (key: string) => void;
  onSelectDay: (dateKey: string) => void;
}

/**
 * One day of the grid: pressed, it starts a drag (a day, or a range once the
 * pointer moves on); Enter or Space picks it. Expanded, it carries its number
 * and its appointments; compact, a dot when something is on it.
 */
function MonthCell({
  cell, markedDays, selectedDay, rangeBounds, entriesByDay, maxVisible, expanded, type, beginDrag, extendDrag, onSelectDay,
}: MonthCellProps) {
  const marked = markedDays.has(cell.dateKey);
  const selected = !rangeBounds && selectedDay === cell.dateKey;
  const inDragRange = rangeBounds && cell.dateKey >= rangeBounds[0] && cell.dateKey <= rangeBounds[1];
  const isDragEdge = rangeBounds && (cell.dateKey === rangeBounds[0] || cell.dateKey === rangeBounds[1]);
  const entries = entriesByDay?.get(cell.dateKey) ?? [];
  const overflow = entries.length - maxVisible;

  return (
    <div
      key={cell.dateKey}
      data-testid="agenda-month-cell"
      data-date={cell.dateKey}
      data-agenda-drop="day"
      data-selected={selected || isDragEdge ? 'true' : 'false'}
      role="button"
      tabIndex={0}
      onPointerDown={() => beginDrag(cell.dateKey)}
      onPointerEnter={() => extendDrag(cell.dateKey)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectDay(cell.dateKey); } }}
      style={cellStyle(cell, selected, isDragEdge, inDragRange, expanded, type)}
    >
      {expanded ? (
        <DayNumber cell={cell} selected={selected} isDragEdge={isDragEdge} type={type} />
      ) : (
        <span style={{ alignSelf: 'center' }}>{cell.day}</span>
      )}
      {expanded ? (
        <CellEntries entries={entries} maxVisible={maxVisible} overflow={overflow} selected={selected} isDragEdge={isDragEdge} type={type} />
      ) : (
        <span style={{
          alignSelf: 'center', width: 3, height: 3, borderRadius: '50%',
          background: marked ? (selected ? 'var(--bg-base, #10121a)' : 'var(--accent)') : 'transparent',
        }} />
      )}
    </div>
  );
}

/** A day's box: the selection, the dragged range, today, this month or another, compact or expanded. */
function cellStyle(
  cell: MonthDayCell,
  selected: boolean,
  isDragEdge: boolean | null,
  inDragRange: boolean | null,
  expanded: boolean,
  type: ExpandedType,
): React.CSSProperties {
  return {
    position: 'relative',
    background: selected || isDragEdge
      ? 'var(--accent)'
      : inDragRange
        // Not accent-at-alpha (no `--accent-rgb` token exists — a
        // custom accent colour would fall back to a fixed violet
        // that clashes with it); a plain highlight instead.
        ? 'rgba(255, 255, 255, 0.16)'
        : cell.isToday ? 'rgba(255, 255, 255, 0.08)'
          // Every OTHER cell still gets a faint fill — never flat
          // `transparent`, which is what made the empty grid read
          // as a blank void with two stray boxes in it rather
          // than a calendar. Out-of-month days get an even
          // fainter one so the current month still reads first.
          : cell.inMonth ? 'rgba(255, 255, 255, 0.02)' : 'rgba(255, 255, 255, 0.01)',
    // A real gridline on every cell, not only the marked ones —
    // the thing that actually reads as "this is a day in a
    // calendar" versus "an empty dark rectangle".
    border: cell.isToday && !selected && !isDragEdge
      ? '1px solid var(--accent)'
      : '1px solid rgba(255, 255, 255, 0.06)',
    borderRadius: expanded ? 6 : 4,
    color: selected || isDragEdge ? 'var(--bg-base, #10121a)' : cell.inMonth ? 'var(--text-primary)' : 'var(--text-muted)',
    // The colour token and the fainter fill already say "another
    // month"; an `opacity` on top of them dimmed the APPOINTMENT
    // CHIPS in those cells too, which are the same real
    // appointments as everywhere else (CONVENTIONS rule 12 — a
    // token, never opacity, to soften text).
    fontSize: expanded ? type.num : 9,
    fontFamily: expanded ? 'var(--font-family)' : 'var(--font-mono)',
    padding: expanded ? '4px 5px 5px' : '3px 0',
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    alignItems: expanded ? 'stretch' : 'center',
    gap: expanded ? 3 : 2,
    overflow: 'hidden',
    minHeight: 0,
  };
}

/**
 * The day's number, expanded. Today wears a disc, the way every phone calendar
 * says "today" — the accent border on the cell alone was the only signal, and
 * on a 6-row grid it was one thin line among 42.
 */
function DayNumber({ cell, selected, isDragEdge, type }: {
  cell: MonthDayCell;
  selected: boolean;
  isDragEdge: boolean | null;
  type: ExpandedType;
}) {
  return (
    <span
      data-testid="agenda-month-daynum"
      data-today={cell.isToday ? 'true' : 'false'}
      style={{
        alignSelf: 'flex-end',
        minWidth: Math.round(type.num * 1.6), height: Math.round(type.num * 1.6),
        padding: '0 4px', boxSizing: 'border-box',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: 999, fontWeight: cell.isToday ? 700 : 500, lineHeight: 1,
        fontVariantNumeric: 'tabular-nums',
        background: cell.isToday && !selected && !isDragEdge ? 'var(--accent)' : 'transparent',
        color: cell.isToday && !selected && !isDragEdge ? 'var(--bg-base, #10121a)' : 'inherit',
      }}
    >
      {cell.day}
    </span>
  );
}

/** The appointments a cell has room for, then « +n » for the ones it has not. */
function CellEntries({ entries, maxVisible, overflow, selected, isDragEdge, type }: {
  entries: AgendaDayEntry[];
  maxVisible: number;
  overflow: number;
  selected: boolean;
  isDragEdge: boolean | null;
  type: ExpandedType;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minHeight: 0, overflow: 'hidden' }}>
      {entries.slice(0, maxVisible).map(entry => (
        <MonthChip key={entry.key} entry={entry} selected={selected} isDragEdge={isDragEdge} type={type} />
      ))}
      {overflow > 0 && (
        <div style={{ fontSize: type.chip, color: 'var(--text-muted)', textAlign: 'left', paddingLeft: 5 }}>
          +{overflow}
        </div>
      )}
    </div>
  );
}

/** One appointment in a cell: its time in its colour, its title; pressed, it opens and never starts a drag. */
function MonthChip({ entry, selected, isDragEdge, type }: {
  entry: AgendaDayEntry;
  selected: boolean;
  isDragEdge: boolean | null;
  type: ExpandedType;
}) {
  const tint = entry.color ?? 'var(--accent)';
  return (
    <div
      key={entry.key}
      data-testid="agenda-month-entry"
      data-done={entry.done ? 'true' : undefined}
      onPointerDown={e => e.stopPropagation()}
      onClick={e => { e.stopPropagation(); entry.onClick(e.currentTarget.getBoundingClientRect()); }}
      title={entry.time ? `${entry.time} · ${entry.title}` : entry.title}
      style={{
        // A tinted row with the colour on its edge, not a
        // solid block with dark text: at 13 px the solid
        // pill was a stripe you read against, the tint is a
        // line you read.
        display: 'flex', alignItems: 'baseline', gap: 5,
        fontSize: type.chip, lineHeight: 1.35, padding: '3px 6px 3px 5px',
        borderRadius: 4, borderLeft: `3px solid ${tint}`,
        background: `color-mix(in srgb, ${tint} 16%, transparent)`,
        color: selected || isDragEdge ? 'var(--bg-base, #10121a)' : 'var(--text-primary)',
        whiteSpace: 'nowrap', overflow: 'hidden', textAlign: 'left',
      }}
    >
      {entry.time && (
        <span data-testid="agenda-month-entry-time" style={{
          flex: '0 0 auto', fontVariantNumeric: 'tabular-nums', fontWeight: 600,
          color: selected || isDragEdge ? 'inherit' : tint,
        }}>
          {entry.time}
        </span>
      )}
      <span style={{
        flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
        ...(entry.done ? { textDecoration: 'line-through', opacity: 0.6 } : {}),
      }}>
        {entry.title}
      </span>
    </div>
  );
}
