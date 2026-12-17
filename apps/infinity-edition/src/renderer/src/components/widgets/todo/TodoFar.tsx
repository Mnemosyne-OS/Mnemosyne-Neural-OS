// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoFar — what the backlog becomes when the board pulls away.
 *
 * A list of eleven-pixel rows is not small at 40% zoom, it is gone: ten of them
 * fit in the window and each ends up about three screen pixels tall. So the
 * distance view is not the list shrunk, it is the things you actually want to
 * know from across the plane — how much is left, how much of it is done, what
 * the day holds, what comes next, and whether anything is ringing — plus the
 * acts done often enough to deserve a target out here.
 *
 * ## What it counts is a choice
 *
 * By default, everything: the number is the whole backlog, not the tab that
 * happened to be open up close (field call 2026-09-01: « le nombre au total »).
 * The label above the number is a selector — every list, or one of them — and
 * everything below follows the same choice.
 *
 * 🚨 The list of choices lives in a menu **portalled out of the canvas**, which
 * is what makes it readable: everything inside the plane is painted at the
 * board's zoom, and the portal is not in the plane. Same trick as the vault
 * pad's far view and the quick-add dialog.
 *
 * 🚨 "All lists" is a STATE, not a place, and wears no list colour (doc 59
 * §6.8): a colour here names one list, and dressing the total in one would have
 * the window claim a list that does not exist.
 *
 * ## The quieter version (2026-10-23)
 *
 * « revoi la vue de loin en plus pro et ajoute des ptites fonctionnalités ».
 * The arcade gauge of 2026-09-01 (glow, scanlines, a blinking cursor, a rank
 * that read « EN FEU ») kept its measurement and lost its theatre: sixteen flat
 * blocks with honest ends, and the rate written beside them. Added, each a
 * target a thumb can hit from across the board:
 *
 *  - three readings under the count — today, late, to triage — each a door: it
 *    sets the near view and brings the camera to the window;
 *  - NEXT: the one task to do now in scope, with a box that ticks it (its text
 *    opens its project);
 *  - an overview button: the window goes fullscreen on the overview (doc 170
 *    §10), every project at once.
 *
 * ## The tasks, from over here (2026-09-02)
 *
 * One button flips the window between the count and the OPEN tasks of the same
 * scope, drawn at the distance scale. Ticking one completes it through the same
 * action the near rows use. Coming up close resets the flip.
 *
 * ## Sizes come off the box
 *
 * One unit from whichever dimension of the window runs out first, so two
 * windows side by side at the same distance read at the same scale.
 *
 * 🚨 IT NEVER SHOWS A NUMBER IT WAS NOT GIVEN. `open` is null while the file has
 * not been read, and the readout is a dash; `pct` is null when there is nothing
 * to take a rate of, and the gauge is absent; `counts` is null while unread and
 * the readings are absent. A zero painted over an unread file is the most
 * convincing kind of wrong: it says "nothing left to do".
 *
 * Pure and `t`-injected, like the other far views here — it keeps no state but
 * the size of its own box and whether its menu is open.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { AlarmClock, Check, Inbox, LayoutDashboard, ListTodo, Pin, Plus, Sun } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { FAR_ALL, ARCADE_SEGMENTS, litSegments, type FarCounts, type FarScope } from './todoFarModel';

export interface TodoFarOption {
  key: string;
  /** Localised name of the list. */
  label: string;
  /** Its colour, so the identity survives the distance. */
  color: string;
  /**
   * Unfinished tasks in it, shown beside the name in the menu.
   *
   * 🎭 `null` while the file is still unread — the same rule the big number two
   * fields down already followed. It did not: the menu computed a real count off
   * an empty task list, so opening the scope selector before the first read
   * showed a confident `0` against every list, right beside the `—` the big
   * number was drawing about the same data.
   */
  open: number | null;
}

/** One open task, as the distance list draws it. */
export interface TodoFarTask {
  id: string;
  text: string;
  /** The step it was filed under, drawn as a header where it changes. */
  group?: string;
  /** Colour of the list it belongs to — matters when the scope is "all". */
  color: string;
}

/** The one task the far view offers to tick. */
export interface TodoFarNext {
  id: string;
  num?: number;
  text: string;
  /** Colour of its list. */
  color: string;
}

/** The near views a reading can open. */
export type FarDoor = 'today' | 'triage';

export interface TodoFarProps {
  /** Which list the number and the rate are about; `all` = every list. */
  scope: FarScope;
  /** Every list, in tab order. */
  options: readonly TodoFarOption[];
  onScope: (scope: FarScope) => void;
  /** Unfinished tasks in scope; null while the file is still unread. */
  open: number | null;
  /**
   * Projects with work left, as the overview counts them. With every list in
   * scope it is the big number and `open` reads under it as actions (field
   * 2026-10-24: « c'est 16 tâches, éventuellement 118 actions »). Absent or
   * null = the big number stays `open`.
   */
  projects?: number | null;
  /** Completion rate in scope, 0–100; null when there is nothing to rate. */
  pct: number | null;
  /** Tasks with a card on the canvas, across all lists. */
  pinned: number;
  /** Text of the task ringing right now, if any. */
  ringingText: string | null;
  /** How many are ringing (may exceed one; the card names the first). */
  ringingCount: number;
  /** Countdown to the next ring, already formatted; null when none is coming. */
  nextIn: string | null;
  /**
   * Whether there is a file to add to (the store has read it). False renders
   * NO button rather than a disabled one: from a distance a greyed control and
   * a live one look the same, and pressing one that does nothing reads as a
   * broken widget.
   */
  canAdd?: boolean;
  /** Opens the quick-add dialog. */
  onAdd?: () => void;
  /** The open tasks in scope, in list order — what the tasks view draws. */
  tasks?: readonly TodoFarTask[];
  /** Whether the window shows the tasks rather than the count. */
  tasksOpen?: boolean;
  /** Flips between the count and the tasks. Absent = no button. */
  onToggleTasks?: () => void;
  /** Completes (or reopens) one task from the distance list. */
  onToggleTask?: (id: string, at?: { x: number; y: number }) => void;
  /** Today, late and to-triage in scope; null while unread (the row is then absent). */
  counts?: FarCounts | null;
  /** Opens a near view and brings the camera to the window. Absent = readings are not buttons. */
  onDoor?: (door: FarDoor) => void;
  /** The task to do next in scope; null = none, the card is absent. */
  next?: TodoFarNext | null;
  /** Opens the next task's project, up close. */
  onOpenNext?: () => void;
  /** Fullscreen on the overview. Absent = no button. */
  onOverview?: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** Menu width in SCREEN px — it is portalled out of the plane, so this is real. */
const MENU_W = 240;
const MENU_MAX_H = 320;
const SCREEN_MARGIN = 12;

/** A light glass panel: the surface every reading and target sits on. */
const panel: CSSProperties = {
  background: 'color-mix(in srgb, var(--text-primary) 5%, transparent)',
  boxShadow: 'inset 0 0 0 1px var(--border-subtle), inset 0 1px 0 color-mix(in srgb, var(--text-primary) 8%, transparent)',
  backdropFilter: 'blur(16px) saturate(170%)',
};

export default function TodoFar({
  scope, options, onScope, open, projects, pct, pinned, ringingText, ringingCount, nextIn,
  canAdd = false, onAdd, tasks = [], tasksOpen = false, onToggleTasks, onToggleTask,
  counts = null, onDoor, next = null, onOpenNext, onOverview, t,
}: TodoFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [menuAt, setMenuAt] = useState<{ left: number; top: number } | null>(null);
  const ringing = ringingCount > 0;

  useEffect(function measureBox() {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  /** Anchored to the selector in SCREEN coordinates: the menu is not in the plane. */
  const placeMenu = useCallback(function placeMenuImpl() {
    const el = pickerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = r.bottom + 6;
    const maxH = Math.min(MENU_MAX_H, window.innerHeight - SCREEN_MARGIN * 2);
    const top = below + maxH > window.innerHeight ? Math.max(SCREEN_MARGIN, r.top - maxH - 6) : below;
    const centre = r.left + r.width / 2 - MENU_W / 2;
    const left = Math.max(SCREEN_MARGIN, Math.min(centre, window.innerWidth - MENU_W - SCREEN_MARGIN));
    setMenuAt({ left, top });
  }, []);

  const closeMenu = useCallback(() => setMenuAt(null), []);
  useDismissOnOutside(!!menuAt, closeMenu, [menuRef, pickerRef]);

  useEffect(function keepMenuPlaced() {
    if (!menuAt) return;
    // The board can move under an open menu: keep it glued to the control.
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [menuAt, placeMenu]);

  // One unit off whichever dimension runs out first: the height budget is
  // about seven units (scope, count, gauge, readings, next, acts).
  // Before the first measure (jsdom, the frame before ResizeObserver fires) it
  // falls back to a size, never to zero — a zero-height button cannot be pressed.
  const unit = Math.max(24, Math.min(80, Math.min(box.h / 7, box.w * 0.22) || 44));
  const pad = unit >= 40 ? 12 : 8;
  const numberSize = Math.round(unit * 1.4);
  const labelSize = Math.max(11, Math.round(unit * 0.28));
  const metaSize = Math.max(10, Math.round(unit * 0.24));
  const buttonFont = Math.max(12, Math.round(unit * 0.3));
  const showAdd = canAdd && !!onAdd;
  const showToggle = !!onToggleTasks && open !== null;
  const showingTasks = tasksOpen && showToggle;
  const showOverview = !!onOverview && open !== null;
  // A short window (the minimum is 320 high) cannot hold every reading: the
  // pinned count and the next alarm go first, the next task's caption second.
  const compact = box.h > 0 && box.h < 380;

  const chosen = scope === FAR_ALL ? null : options.find(o => o.key === scope) ?? null;
  // Every list in scope counts projects first; one list is one project, so it counts actions.
  const byProject = scope === FAR_ALL && projects !== undefined && projects !== null;
  const { scopeLabel, scopeFullLabel, scopeColor, actColor } = scopeLook(chosen, t);

  const selector = (
    <button
      ref={pickerRef}
      type="button"
      data-testid="todo-far-scope"
      title={scopeFullLabel}
      aria-haspopup="listbox"
      aria-expanded={menuAt ? 'true' : 'false'}
      aria-label={t('todo.far.scope')}
      onClick={() => (menuAt ? closeMenu() : placeMenu())}
      style={{
        display: 'flex', alignItems: 'center', gap: Math.round(labelSize * 0.4),
        maxWidth: '100%',
        padding: `${Math.round(labelSize * 0.25)}px ${Math.round(labelSize * 0.7)}px`,
        borderRadius: 999, border: 'none', cursor: 'pointer',
        background: `color-mix(in srgb, ${scopeColor} 12%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${scopeColor} 40%, transparent)`,
        fontSize: labelSize, fontFamily: 'var(--font-mono)', letterSpacing: '0.12em',
        textTransform: 'uppercase', color: scopeColor, fontWeight: 600, lineHeight: 1.2,
      }}
    >
      <span style={clip}>{scopeLabel}</span>
      <span aria-hidden="true" style={{ flex: '0 0 auto', fontSize: Math.round(labelSize * 0.9), lineHeight: 1 }}>▾</span>
    </button>
  );

  // The three readings, each a door to the near view that lists it.
  const readings = farReadings(counts, metaSize, t);

  return (
    <div ref={rootRef} data-testid="todo-far" style={{
      width: '100%', height: '100%', boxSizing: 'border-box', overflow: 'hidden',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: pad, padding: pad, textAlign: 'center',
      // The whole card carries the alarm, because from a distance the colour
      // arrives before any of the words do.
      background: ringing ? 'var(--accent-danger-bg)' : 'transparent',
      color: 'var(--text-primary)',
    }}>
      {ringing ? (
        farRinging({ unit, metaSize, ringingText, ringingCount, t })
      ) : showingTasks ? (
        farTasks({ selector, open, tasks, unit, pad, labelSize, onToggleTask, t })
      ) : (
        <>
          {selector}

          {farHero({ unit, numberSize, metaSize, open, byProject, projects, pct, actColor, compact, pinned, nextIn, t })}

          {/* ── The day, in three readings ─────────────────────────────────
              Each one opens the near view that lists it and brings the camera
              to the window: a gesture the person made, so the trip is wanted. */}
          {readings.length > 0 && (
            <FarReadings readings={readings} pad={pad} metaSize={metaSize} unit={unit} onDoor={onDoor} t={t} />
          )}

          {/* ── What comes next ────────────────────────────────────────────
              The one task to do now, ticked from here; its text opens it. */}
          {next && (
            <FarNext next={next} unit={unit} compact={compact} onToggleTask={onToggleTask} onOpenNext={onOpenNext} t={t} />
          )}
        </>
      )}

      {/* ── The acts, side by side ──────────────────────────────────────────
          The tasks button carries its STATE (pressed while the tasks show);
          the add button wears the colour of the list it will land in and takes
          the room the two icon buttons leave. Every child may shrink: the row
          is never wider than the window. */}
      {!ringing && (showToggle || showAdd || showOverview) && (
        <FarActs pad={pad} unit={unit} buttonFont={buttonFont} actColor={actColor} showToggle={showToggle} showingTasks={showingTasks}
          onToggleTasks={onToggleTasks} showOverview={showOverview} onOverview={onOverview} showAdd={showAdd} onAdd={onAdd} t={t} />
      )}

      {/* ── The lists, at SCREEN size ──────────────────────────────────────
          Portalled to the body on purpose: anything rendered inside the plane
          is painted at the board's zoom, and at 40% a menu row is three pixels
          tall. Out here it is the same menu you would get standing next to the
          window. */}
      {menuAt && createPortal(
        <FarMenu menuRef={menuRef} menuAt={menuAt} options={options} scope={scope} closeMenu={closeMenu} onScope={onScope} t={t} />,
        document.body,
      )}
    </div>
  );
}

/**
 * One open task, at the distance scale: a checkbox a thumb could hit, the text
 * at the label size, the step it belongs to as a header where it changes.
 */
function FarTaskRow({
  task, header, unit, onToggle, title,
}: {
  task: TodoFarTask;
  header: string | null;
  unit: number;
  onToggle?: (id: string, at?: { x: number; y: number }) => void;
  title: string;
}) {
  const font = Math.max(12, Math.round(unit * 0.36));
  const boxSize = Math.round(font * 1.35);
  return (
    <>
      {header && (
        <div data-testid="todo-far-group" style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: `${Math.round(unit * 0.16)}px 2px 0`,
          fontSize: Math.max(9, Math.round(unit * 0.22)), fontFamily: 'var(--font-mono)',
          letterSpacing: '0.14em', textTransform: 'uppercase', fontWeight: 600, color: task.color,
        }}>
          <span style={clip}>{header}</span>
          <span aria-hidden="true" style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
        </div>
      )}
      <div
        data-testid="todo-far-task"
        style={{
          ...panel,
          display: 'flex', alignItems: 'flex-start', gap: Math.round(font * 0.6),
          padding: `${Math.round(font * 0.45)}px ${Math.round(font * 0.6)}px`,
          borderRadius: 10,
        }}
      >
        <button
          type="button"
          data-testid="todo-far-task-check"
          onClick={e => onToggle?.(task.id, { x: e.clientX, y: e.clientY })}
          title={title}
          aria-label={title}
          style={{
            flex: '0 0 auto', width: boxSize, height: boxSize, borderRadius: Math.round(boxSize * 0.25),
            border: `2px solid ${task.color}`, background: 'transparent', color: task.color,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', padding: 0, marginTop: Math.round(font * 0.05),
          }}
        >
          <Check size={Math.round(boxSize * 0.65)} strokeWidth={3} style={{ opacity: 0 }} />
        </button>
        <span style={{
          flex: 1, minWidth: 0, fontSize: font, lineHeight: 1.3, fontWeight: 500,
          color: 'var(--text-primary)', overflowWrap: 'anywhere',
          display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          {task.text}
        </span>
      </div>
    </>
  );
}

/**
 * The completion rate: sixteen flat blocks and the figure beside them.
 *
 * Until 2026-10-23 this was an arcade gauge (asked for on 2026-09-01: glow,
 * scanlines, a blinking cursor, a rank that read « EN FEU »); « plus pro » took
 * the theatre and kept the measurement. `role="progressbar"` carries the exact
 * value, and `litSegments` keeps the ends honest: an empty bar means 0, a full
 * one 100, and nothing in between is rounded to either.
 */
function ProgressGauge({
  pct, color, unit, t,
}: {
  pct: number;
  color: string;
  unit: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const lit = litSegments(pct);
  const block = Math.max(5, Math.round(unit * 0.12));
  const gap = Math.max(2, Math.round(block * 0.35));
  return (
    <div
      data-testid="todo-far-pct"
      style={{ width: '82%', display: 'flex', alignItems: 'center', gap: Math.round(unit * 0.14) }}
    >
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={t('todo.far.pctDone', { pct })}
        data-testid="todo-far-gauge"
        style={{
          flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: `repeat(${ARCADE_SEGMENTS}, 1fr)`, gap,
        }}
      >
        {Array.from({ length: ARCADE_SEGMENTS }, (_, i) => (
          <span
            key={i}
            data-lit={i < lit ? 'true' : 'false'}
            style={{
              display: 'block', height: block, borderRadius: Math.max(1, Math.round(block * 0.3)),
              background: i < lit ? color : 'color-mix(in srgb, var(--text-muted) 18%, transparent)',
            }}
          />
        ))}
      </div>
      <span
        data-testid="todo-far-pct-value"
        style={{
          flex: '0 0 auto', fontSize: Math.max(12, Math.round(unit * 0.26)), fontWeight: 700, lineHeight: 1,
          fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', color,
        }}
      >
        {pct}%
      </span>
    </div>
  );
}

/** One choice in the screen-size menu, wearing the colour the badge will take. */
function MenuRow({
  testId, label, color, count, here, onPick,
}: {
  testId: string;
  label: string;
  color: string;
  /** `null` = not read yet. Drawn as a dash, never as a zero. */
  count: number | null;
  here: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={here}
      data-testid={testId}
      onClick={onPick}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '8px 10px', borderRadius: 8,
        background: here ? `color-mix(in srgb, ${color} 14%, transparent)` : 'transparent',
        border: 'none', cursor: 'pointer', textAlign: 'left',
        fontFamily: 'inherit',
      }}
    >
      <span aria-hidden="true" style={{
        width: 8, height: 8, borderRadius: '50%', flex: '0 0 auto', background: color,
      }} />
      <span style={{
        ...rowLabel,
        fontWeight: here ? 700 : 500,
        color: here ? color : 'var(--text-primary)',
      }}>
        {label}
      </span>
      <span style={{
        flex: '0 0 auto',
        fontFamily: 'var(--font-mono, ui-monospace, monospace)',
        fontVariantNumeric: 'tabular-nums',
        fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)',
      }}>
        {count === null ? '—' : count}
      </span>
    </button>
  );
}

/** The shared shape of the bottom acts. */
function actStyle(pad: number, unit: number, font: number): CSSProperties {
  return {
    boxSizing: 'border-box',
    minHeight: Math.round(unit * 0.95),
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    gap: Math.round(pad / 2),
    padding: `${Math.round(pad * 0.6)}px ${Math.round(pad * 0.8)}px`,
    borderRadius: 12, border: 'none',
    fontSize: font, fontWeight: 700, lineHeight: 1.1,
    fontFamily: 'var(--font-family)',
    cursor: 'pointer',
  };
}

const clip: CSSProperties = {
  minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};

/** The small badge a meta reading (pinned count, next alarm) sits in. */
function metaPill(metaSize: number): CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: 4,
    padding: `${Math.round(metaSize * 0.3)}px ${Math.round(metaSize * 0.6)}px`,
    borderRadius: 999,
    background: 'color-mix(in srgb, var(--text-muted) 10%, transparent)',
  };
}

const rowLabel: CSSProperties = {
  flex: 1, minWidth: 0,
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  fontSize: 13,
};

type Translate = TodoFarProps['t'];

/**
 * The scope's words and colours. The pill is small and the letter-spacing
 * wide, so the built-in "every list" state reads short there — "Toutes les
 * listes" is what ran off the edge in the first cut. A chosen list keeps its
 * own (usually short) name; the full sentence still lives in the title, one
 * hover away. A list has a colour; the total is a state and has none.
 */
function scopeLook(chosen: TodoFarOption | null, t: Translate) {
  const scopeLabel = chosen ? chosen.label : t('todo.far.allShort');
  const scopeFullLabel = chosen ? chosen.label : t('todo.far.all');
  const scopeColor = chosen ? chosen.color : 'var(--text-secondary)';
  const actColor = chosen ? chosen.color : 'var(--accent)';
  return { scopeLabel, scopeFullLabel, scopeColor, actColor };
}

/** One of the day's readings, a door to the near view that lists it. */
type FarReading = { door: FarDoor | null; id: string; icon: React.ReactNode; value: number; label: string; tone?: string };

/** The three readings (today, late, to sort), toned when they ask for attention; none before the counts are read. */
function farReadings(counts: FarCounts | null, metaSize: number, t: Translate): FarReading[] {
  return counts ? [
    { door: 'today', id: 'today', icon: <Sun size={Math.round(metaSize * 1.1)} />, value: counts.today, label: t('todo.board.view.today') },
    {
      door: 'today', id: 'overdue', icon: <AlarmClock size={Math.round(metaSize * 1.1)} />, value: counts.overdue,
      label: t('todo.board.overview.kpi.overdue'), ...(counts.overdue > 0 ? { tone: 'var(--accent-danger)' } : {}),
    },
    {
      door: 'triage', id: 'triage', icon: <Inbox size={Math.round(metaSize * 1.1)} />, value: counts.triage,
      label: t('todo.board.view.triage'), ...(counts.triage > 0 ? { tone: 'var(--accent)' } : {}),
    },
  ] : [];
}

/*
 * farRinging, farTasks and farHero are called as functions, not mounted as
 * components: the card's three states are fragments whose children React
 * matches by position, so the hero's box, the tasks' box and the ringing text
 * keep reusing one DOM node when the card changes state, as they did inline.
 */

/** A ringing alarm takes the whole card: the bell, what rings, how many more. */
function farRinging({ unit, metaSize, ringingText, ringingCount, t }: {
  unit: number; metaSize: number; ringingText: string | null; ringingCount: number; t: Translate;
}) {
  return (
    <>
      <span style={{ display: 'flex', color: 'var(--accent-danger)' }} className="todo-alert-bell">
        <AlarmClock size={Math.round(unit * 0.9)} strokeWidth={1.6} />
      </span>
      <div style={{
        fontSize: Math.max(15, Math.round(unit * 0.4)), fontWeight: 700, lineHeight: 1.25,
        color: 'var(--accent-danger)',
        display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
        overflow: 'hidden', wordBreak: 'break-word',
      }}>
        {ringingText}
      </div>
      {ringingCount > 1 && (
        <div style={{ fontSize: metaSize, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          {t('todo.ringMore', { count: ringingCount - 1 })}
        </div>
      )}
    </>
  );
}

/**
 * The tasks, at the distance scale. The selector stays on top so the scope can
 * change without flipping back; the rows fill the rest and scroll.
 */
function farTasks({ selector, open, tasks, unit, pad, labelSize, onToggleTask, t }: {
  selector: React.ReactNode;
  open: number | null;
  tasks: readonly TodoFarTask[];
  unit: number;
  pad: number;
  labelSize: number;
  onToggleTask?: TodoFarProps['onToggleTask'];
  t: Translate;
}) {
  return (
    <>
      {/* ── The tasks, at the distance scale ────────────────────────────
          The selector stays on top so the scope can change without
          flipping back; the rows fill the rest and scroll. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: pad, width: '100%', justifyContent: 'center', minWidth: 0 }}>
        {selector}
        <span style={{
          fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums',
          fontSize: labelSize, fontWeight: 700, color: 'var(--text-secondary)',
        }}>
          {open}
        </span>
      </div>
      <div
        data-testid="todo-far-tasks"
        style={{
          flex: '1 1 0', minHeight: 0, width: '100%', overflowY: 'auto',
          display: 'flex', flexDirection: 'column', gap: Math.round(unit * 0.12),
          textAlign: 'left',
        }}
      >
        {tasks.length === 0 && (
          <div data-testid="todo-far-tasks-empty" style={{
            flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: labelSize, color: 'var(--accent)', fontWeight: 600, textAlign: 'center',
          }}>
            {t('todo.far.noOpen')}
          </div>
        )}
        {tasks.map((task, i) => {
          const header = task.group && tasks[i - 1]?.group !== task.group ? task.group : null;
          return (
            <FarTaskRow
              key={task.id}
              task={task}
              header={header}
              unit={unit}
              onToggle={onToggleTask}
              title={t('todo.far.completeTask')}
            />
          );
        })}
      </div>
    </>
  );
}

/** The count (projects or actions), how much of it is done, and the pinned and next-alarm pills. */
function farHero({ unit, numberSize, metaSize, open, byProject, projects, pct, actColor, compact, pinned, nextIn, t }: {
  unit: number;
  numberSize: number;
  metaSize: number;
  open: number | null;
  byProject: boolean;
  projects?: number | null;
  pct: number | null;
  actColor: string;
  compact: boolean;
  pinned: number;
  nextIn: string | null;
  t: Translate;
}) {
  // ── The count, and how much of it is done ─────────────────────
  // The count takes the room the rest leaves: it is the reading.
  return (
    <div data-testid="todo-far-hero" style={{
      flex: '1 1 0', minHeight: 0, width: '100%', overflow: 'hidden',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: Math.round(unit * 0.08),
    }}>
      <div
        data-testid="todo-far-count"
        style={{
          fontSize: numberSize, fontWeight: 650, lineHeight: 1,
          fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.04em',
          color: open === 0 ? 'var(--accent)' : 'var(--text-primary)',
        }}
      >
        {open === null ? '—' : byProject ? projects : open}
      </div>
      {open !== null && (
        <div data-testid="todo-far-count-unit" style={{
          fontSize: metaSize, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
          fontVariantNumeric: 'tabular-nums',
        }}>
          {byProject ? t('todo.far.tasksActions', { open }) : t('todo.far.actions')}
        </div>
      )}
      {/* Absent, not zero, when there is nothing to rate: "0 % done"
          over an empty list reads as a backlog nobody has started. */}
      {pct !== null && open !== null && <ProgressGauge pct={pct} color={actColor} unit={unit} t={t} />}
      {/* Each reading wears its own pill, so it never reads as debris. */}
      {!compact && (pinned > 0 || nextIn) && (
        <div data-testid="todo-far-meta" style={{
          display: 'flex', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center',
          gap: Math.round(metaSize * 0.5),
          fontSize: metaSize, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
          fontVariantNumeric: 'tabular-nums',
        }}>
          {pinned > 0 && (
            <span style={metaPill(metaSize)}>
              <Pin size={metaSize} fill="currentColor" />{pinned}
            </span>
          )}
          {/* Absent, not zero: no alarm set means nothing is said here. */}
          {nextIn && (
            <span style={metaPill(metaSize)}>
              <AlarmClock size={metaSize} />{nextIn}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** The day in three readings: each a door when the card can open the near view, a plain tile otherwise. */
function FarReadings({ readings, pad, metaSize, unit, onDoor, t }: {
  readings: FarReading[];
  pad: number;
  metaSize: number;
  unit: number;
  onDoor?: (door: FarDoor) => void;
  t: Translate;
}) {
  return (
    <div data-testid="todo-far-readings" style={{
      display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: Math.round(pad * 0.7), width: '100%',
    }}>
      {readings.map(r => {
        const body = (
          <>
            <span style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: Math.round(metaSize * 0.35),
              fontSize: Math.round(unit * 0.4), fontWeight: 700, lineHeight: 1,
              fontVariantNumeric: 'tabular-nums', color: r.tone ?? 'var(--text-primary)',
            }}>
              <span style={{ display: 'flex', color: r.tone ?? 'var(--text-muted)' }}>{r.icon}</span>
              {r.value}
            </span>
            <span style={{
              ...clip, maxWidth: '100%', fontSize: Math.max(9, Math.round(unit * 0.16)),
              fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em',
              color: 'var(--text-muted)',
            }}>
              {r.label}
            </span>
          </>
        );
        const style: CSSProperties = {
          ...panel, minWidth: 0, border: 'none', borderRadius: Math.round(unit * 0.16),
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: Math.round(unit * 0.06),
          padding: `${Math.round(unit * 0.12)}px ${Math.round(unit * 0.08)}px`,
          fontFamily: 'var(--font-family)', color: 'var(--text-primary)',
        };
        return onDoor && r.door ? (
          <button
            key={r.id} type="button" data-testid={`todo-far-reading-${r.id}`}
            title={r.label} aria-label={t('todo.board.overview.segment', { label: r.label, count: r.value })}
            onClick={() => onDoor(r.door as FarDoor)}
            style={{ ...style, cursor: 'pointer' }}
          >{body}</button>
        ) : (
          <div key={r.id} data-testid={`todo-far-reading-${r.id}`} title={r.label} style={style}>{body}</div>
        );
      })}
    </div>
  );
}

/** The one task to do now, ticked from here; its text opens it. */
function FarNext({ next, unit, compact, onToggleTask, onOpenNext, t }: {
  next: TodoFarNext;
  unit: number;
  compact: boolean;
  onToggleTask?: TodoFarProps['onToggleTask'];
  onOpenNext?: () => void;
  t: Translate;
}) {
  return (
    <div data-testid="todo-far-next" style={{
      ...panel, width: '100%', boxSizing: 'border-box', minWidth: 0,
      borderRadius: Math.round(unit * 0.16),
      borderLeft: `${Math.max(3, Math.round(unit * 0.05))}px solid ${next.color}`,
      display: 'flex', alignItems: 'center', gap: Math.round(unit * 0.14),
      padding: `${Math.round(unit * 0.12)}px ${Math.round(unit * 0.16)}px`,
      textAlign: 'left',
    }}>
      <button
        type="button"
        data-testid="todo-far-next-check"
        onClick={e => onToggleTask?.(next.id, { x: e.clientX, y: e.clientY })}
        title={t('todo.far.completeTask')}
        aria-label={t('todo.far.completeTask')}
        style={{
          flex: '0 0 auto', width: Math.round(unit * 0.42), height: Math.round(unit * 0.42),
          borderRadius: Math.round(unit * 0.1), border: `2px solid ${next.color}`,
          background: 'transparent', cursor: 'pointer', padding: 0,
        }}
      />
      <button
        type="button"
        data-testid="todo-far-next-open"
        onClick={onOpenNext}
        title={t('todo.far.openTask')}
        style={{
          flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2,
          background: 'transparent', border: 'none', padding: 0, cursor: onOpenNext ? 'pointer' : 'default',
          textAlign: 'left', fontFamily: 'var(--font-family)', color: 'var(--text-primary)',
        }}
      >
        {!compact && (
          <span style={{
            fontSize: Math.max(9, Math.round(unit * 0.15)), fontFamily: 'var(--font-mono)',
            textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--text-muted)',
          }}>
            {t('todo.far.next')}{next.num !== undefined ? ` · #${next.num}` : ''}
          </span>
        )}
        <span style={{
          width: '100%', fontSize: Math.max(12, Math.round(unit * 0.26)), fontWeight: 600, lineHeight: 1.25,
          overflowWrap: 'anywhere',
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          {next.text}
        </span>
      </button>
    </div>
  );
}

/**
 * The acts, side by side. The tasks button carries its STATE (pressed while
 * the tasks show); the add button wears the colour of the list it will land in.
 */
function FarActs({ pad, unit, buttonFont, actColor, showToggle, showingTasks, onToggleTasks, showOverview, onOverview, showAdd, onAdd, t }: {
  pad: number;
  unit: number;
  buttonFont: number;
  actColor: string;
  showToggle: boolean;
  showingTasks: boolean;
  onToggleTasks?: () => void;
  showOverview: boolean;
  onOverview?: () => void;
  showAdd: boolean;
  onAdd?: () => void;
  t: Translate;
}) {
  return (
    <div style={{ display: 'flex', gap: Math.round(pad * 0.7), width: '100%', flex: '0 0 auto', minWidth: 0, overflow: 'hidden' }}>
      {showToggle && (
        <button
          type="button"
          data-testid="todo-far-toggle-tasks"
          aria-pressed={showingTasks}
          onClick={onToggleTasks}
          title={showingTasks ? t('todo.far.hideTasks') : t('todo.far.showTasks')}
          aria-label={showingTasks ? t('todo.far.hideTasks') : t('todo.far.showTasks')}
          style={{
            ...actStyle(pad, unit, buttonFont),
            ...panel,
            flex: '0 1 auto', minWidth: 0, width: Math.round(unit * 0.95),
            background: showingTasks ? `color-mix(in srgb, ${actColor} 15%, transparent)` : panel.background,
            boxShadow: showingTasks ? `inset 0 0 0 2px color-mix(in srgb, ${actColor} 45%, transparent)` : panel.boxShadow,
            color: showingTasks ? actColor : 'var(--text-secondary)',
          }}
        >
          <ListTodo size={Math.round(buttonFont * 1.3)} strokeWidth={2.2} />
        </button>
      )}
      {showOverview && (
        <button
          type="button"
          data-testid="todo-far-overview"
          onClick={onOverview}
          title={t('todo.far.overview')}
          aria-label={t('todo.far.overview')}
          style={{
            ...actStyle(pad, unit, buttonFont), ...panel,
            flex: '0 1 auto', minWidth: 0, width: Math.round(unit * 0.95),
            color: 'var(--text-secondary)',
          }}
        >
          <LayoutDashboard size={Math.round(buttonFont * 1.3)} strokeWidth={2.2} />
        </button>
      )}
      {showAdd && (
        <button
          type="button"
          data-testid="todo-far-add"
          onClick={onAdd}
          title={t('todo.far.add')}
          aria-label={t('todo.far.add')}
          style={{
            ...actStyle(pad, unit, buttonFont),
            flex: '1 1 0', minWidth: 0,
            background: `color-mix(in srgb, ${actColor} 15%, transparent)`,
            boxShadow: `inset 0 0 0 2px color-mix(in srgb, ${actColor} 45%, transparent)`,
            color: actColor,
          }}
        >
          <Plus size={Math.round(buttonFont * 1.3)} strokeWidth={2.5} style={{ flex: '0 0 auto' }} />
          <span style={clip}>{t('todo.far.submit')}</span>
        </button>
      )}
    </div>
  );
}

/** The lists menu, at screen size: every list in scope first, then each list with its open count. */
function FarMenu({ menuRef, menuAt, options, scope, closeMenu, onScope, t }: {
  menuRef: React.MutableRefObject<HTMLDivElement | null>;
  menuAt: { left: number; top: number };
  options: readonly TodoFarOption[];
  scope: FarScope;
  closeMenu: () => void;
  onScope: (scope: FarScope) => void;
  t: Translate;
}) {
  return (
    <div
      ref={menuRef}
      data-testid="todo-far-menu"
      role="listbox"
      style={{
        position: 'fixed', left: menuAt.left, top: menuAt.top,
        width: MENU_W, maxHeight: Math.min(MENU_MAX_H, window.innerHeight - SCREEN_MARGIN * 2),
        overflowY: 'auto', zIndex: 12000,
        display: 'flex', flexDirection: 'column', gap: 2,
        padding: 8, borderRadius: 10,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-widget)',
        fontFamily: 'var(--font-family)',
      }}
    >
      <MenuRow
        testId="todo-far-option-all"
        label={t('todo.far.all')}
        color="var(--text-secondary)"
        // One unread list makes the TOTAL unread too: summing what is known
        // and calling it "all" is the fabrication this row exists to avoid.
        count={options.some(o => o.open === null)
          ? null
          : options.reduce((n, o) => n + (o.open ?? 0), 0)}
        here={scope === FAR_ALL}
        onPick={() => { closeMenu(); onScope(FAR_ALL); }}
      />
      {options.map(o => (
        <MenuRow
          key={o.key}
          testId={`todo-far-option-${o.key}`}
          label={o.label}
          color={o.color}
          count={o.open}
          here={scope === o.key}
          onPick={() => { closeMenu(); onScope(o.key); }}
        />
      ))}
    </div>
  );
}
