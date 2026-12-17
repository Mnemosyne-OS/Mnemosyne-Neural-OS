// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoArrivalCard — "an agent just touched your backlog / your calendar".
 *
 * Before this, the only trace of an external filing was a `console.info` in
 * `todoBridge`. An agent could fill a list while the To-do window was closed
 * and nothing on screen moved — which is indistinguishable from no write at
 * all, on the one surface the human is supposed to govern.
 *
 * 🎭 IT NAMES THE APP, NEVER THE MODEL. The only identity that reaches here is
 * the `appId` the host registered and granted `todo:write` to, plus the name
 * that app declared. Claude Code, Cursor and a bare script all arrive as
 * `mnemosyne-mcp`: "added by Opus" would be a value nobody measured. An app the
 * registry has no manifest for keeps its raw id — true, if less pretty.
 *
 * 🚨 IT NAMES WHAT WAS TOUCHED (2026-09-11, seen on screen). "changed 1
 * appointment in your calendar" is true and useless: the only way to find out
 * WHICH appointment was to open the calendar and compare it against memory.
 * The ops have always reported the title and the start; the notice threw them
 * away. A count cannot be checked, a title can — and for a REMOVED item the
 * card is the only record left, the calendar having no archive.
 *
 * 🚨 AND IT NAMES IT FIRST. The first pass printed the names UNDER "Mnemosyne
 * MCP Server changed 1 appointment in your calendar", which put the loudest
 * type on the one line that is the same every time the same agent writes. The
 * sentence is provenance; the appointment is the news. So the names are on top
 * in the card's largest type, the sentence sits under them muted — and only
 * when there are names to demote it under (see below) — and the date moved to
 * its own line, because sitting beside the name it was eating the width that
 * turned "RDV Léa Martin (atelier …" into a truncation. A name too long
 * even for the full width unfolds instead of being cut for good.
 *
 * 🚨 IT IS NOW A DESTINATION. This file used to carry a written refusal to grow
 * an "open it" control, because there was no generic open-a-widget event and
 * `requestWidgetFocus` only flies the camera to a window already on the
 * plateau — a control that does nothing whenever the window is closed, which is
 * exactly when this card matters, is worse than no control. `plannerDeepLink`
 * is that missing half: the canvas reveals the window and brings it here.
 *
 * ⚖️ CLICKING DOES NOT DISMISS. Tempting, and wrong for the one case that
 * cannot be recovered: an appointment an agent REMOVED is not in the calendar
 * you are being taken to, so the card's line naming it is the last trace of it
 * anywhere. The human closes it when they are done reading.
 *
 * ⚖️ It does not auto-dismiss either. The two toasts in `App.tsx` fade after
 * 5 s, which is right for something you watched happen; this fires while you
 * are elsewhere.
 *
 * @module components/shell/TodoArrivalCard
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react';
import { ArrowUpRight, Bot, ChevronDown, ChevronUp, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useNotificationPrefs, writeNotificationPref } from '../../lib/notificationPrefs';
import { openAgendaWidget, openTodoWidget } from '../../lib/plannerDeepLink';
import { arrivalWho, type ArrivalItem, type TodoArrival } from '../widgets/todo/todoArrival';
import { closeArrival, readArrivals, subscribeArrivals } from '../widgets/todo/todoArrivalStore';
import { playArrival } from '../widgets/todo/todoChime';

/**
 * Shortest gap between two chimes.
 *
 * A sender that chunks (the capture browser files in slices of 8; nothing stops
 * an agent doing the same) would otherwise play one note per slice for a single
 * human-visible act.
 */
const CHIME_GAP_MS = 2_500;

/**
 * How many named things the card prints.
 *
 * Fewer than the notice carries: past three lines this stops being a notice and
 * becomes a list, and the window it points at is the place to read a list.
 */
const SHOWN_ITEMS = 3;

/**
 * Past how many characters a name gets a control to unfold it.
 *
 * 🚨 A CHARACTER COUNT AND NOT A MEASUREMENT OF THE BOX, deliberately. Asking
 * the DOM whether this line overflowed is the reflex, and it answers wrong
 * here: the card is drawn inside a stack that is still settling, jsdom does no
 * layout at all (so the decision would be untestable), and the reading changes
 * with the font the platform happened to load.
 *
 * It is set ABOVE what one line of this card actually holds (~38 at 13px in a
 * 340px card), so a name that gets the control is a name that really was cut.
 * The failure it trades for is benign and visible: a long name in a language
 * with narrow glyphs may unfold to reveal nothing it was hiding.
 */
const LONG_LABEL_CHARS = 42;

export default function TodoArrivalCard(): JSX.Element | null {
  const { t, lang } = useI18n();
  const arrivals = useSyncExternalStore(subscribeArrivals, readArrivals);
  // Read live rather than held in state: the same switch is on the Settings
  // page, and a card showing 🔊 while Settings says off would be one of them
  // lying about a channel.
  const prefs = useNotificationPrefs();
  const sound = prefs.agentArrivalSound;

  // One formatter per language rather than one per line drawn. Two of them,
  // because an all-day event starts at local midnight: printing "00:00" for
  // something that has no time is the interface inventing precision.
  const fmt = useMemo(() => ({
    day: new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }),
    moment: new Intl.DateTimeFormat(lang, {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }),
  }), [lang]);

  /**
   * Which names the human has unfolded.
   *
   * 🚨 KEYED ON THE NAME, never on its position. A notice's key is
   * `app::kind`, so the same card comes back for the next appointment the same
   * agent touches — and a fold remembered by index would open a DIFFERENT
   * appointment's name than the one that was unfolded.
   */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  /** Acts already announced per notice, so a merge that adds more chimes again. */
  const announced = useRef(new Map<string, number>());
  const lastChime = useRef(0);

  useEffect(() => chimeIfFresh(arrivals, { announced, lastChime }, sound, prefs.agentArrivalRing), [arrivals, sound, prefs.agentArrivalRing]);

  // Folds for names that are no longer on screen are dropped, so the set does
  // not grow for the life of the session. 🪤 It must return the SAME set when
  // nothing changed: a new object every run re-renders, which re-runs this.
  useEffect(() => {
    setExpanded(prev => dropStaleFolds(prev, arrivals));
  }, [arrivals]);

  const toggleSound = useCallback(() => {
    writeNotificationPref('agentArrivalSound', !sound);
  }, [sound]);

  const toggleFold = useCallback((key: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  /** Where a card sends you. The calendar has its own window; both other kinds
   *  of news are about the backlog. */
  const goTo = useCallback((a: TodoArrival) => goToArrival(a), []);

  /** The date under an item, or nothing at all when none was measured. */
  const whenOf = useCallback((item: ArrivalItem): string => whenOfItem(item, fmt), [fmt]);

  if (arrivals.length === 0) return null;

  return (
    <>
      {arrivals.map((a) => arrivalCard({ t, sound, expanded, toggleSound, toggleFold, goTo, whenOf }, a))}
    </>
  );
}


type Translate = ReturnType<typeof useI18n>['t'];

/** What the cards read. */
interface CardCtx {
  t: Translate;
  sound: boolean;
  expanded: ReadonlySet<string>;
  toggleSound: () => void;
  toggleFold: (key: string) => void;
  goTo: (a: TodoArrival) => void;
  whenOf: (item: ArrivalItem) => string;
}

/** A name's fold, keyed on the name and never on its position. */
function foldKey(a: TodoArrival, item: ArrivalItem): string {
  return `${a.key}#${item.label}`;
}

/** Chimes when a notice carries more acts than were announced, the sound on and the gap kept. */
function chimeIfFresh(
  arrivals: readonly TodoArrival[],
  refs: { announced: MutableRefObject<Map<string, number>>; lastChime: MutableRefObject<number> },
  sound: boolean,
  ring: ReturnType<typeof useNotificationPrefs>['agentArrivalRing'],
): void {
  const { announced, lastChime } = refs;
  let fresh = false;
  for (const a of arrivals) {
    // 🚨 Freshness counts EVERY act the notice carries, not only filings.
    // Measured on `added` alone, a `changed` or `agenda` notice (which
    // carries `added: 0` by construction, todoArrival.ts) was never fresh:
    // the card appeared and the chime stayed silent — one channel of two
    // missing for exactly the notices about removals, the ones a person
    // most needs to hear while they are elsewhere.
    const acts = a.added + (a.changed ?? 0);
    if ((announced.current.get(a.key) ?? 0) < acts) fresh = true;
    announced.current.set(a.key, acts);
  }
  // Keys the human dismissed must be forgotten, or the same app filing into
  // the same list again would be read as "already announced" and stay silent.
  for (const key of [...announced.current.keys()]) {
    if (!arrivals.some((a) => a.key === key)) announced.current.delete(key);
  }
  if (!fresh || !sound) return;
  const now = Date.now();
  if (now - lastChime.current < CHIME_GAP_MS) return;
  lastChime.current = now;
  // Returns false when the browser has no audio yet. The card IS the alert;
  // the sound is the part allowed to be missing.
  playArrival(ring);
}

/** Drops the folds of names no longer on screen; the SAME set when nothing changed. */
function dropStaleFolds(prev: ReadonlySet<string>, arrivals: readonly TodoArrival[]): ReadonlySet<string> {
  if (prev.size === 0) return prev;
  const live = new Set<string>();
  for (const a of arrivals) for (const item of a.items ?? []) live.add(foldKey(a, item));
  const next = new Set([...prev].filter(k => live.has(k)));
  return next.size === prev.size ? prev : next;
}

/** Where a card sends you. The calendar has its own window; both other kinds of news are about the backlog. */
function goToArrival(a: TodoArrival): void {
  if (a.kind === 'agenda' || a.kind === 'agendaFiled') openAgendaWidget();
  // 🎭 The list only when there IS one: a `changed` notice can span several
  // lists or none, and sending the human to a list the notice never named
  // would be the card inventing a destination.
  else openTodoWidget(a.listKey);
}

/** The date under an item, or nothing at all when none was measured. */
function whenOfItem(item: ArrivalItem, fmt: { day: Intl.DateTimeFormat; moment: Intl.DateTimeFormat }): string {
  if (typeof item.at !== 'number' || !Number.isFinite(item.at)) return '';
  return (item.allDay ? fmt.day : fmt.moment).format(new Date(item.at));
}

/** What one notice says: who, the sentence, the removals, the names shown, how many more, where it opens. */
function arrivalText(t: Translate, a: TodoArrival) {
  const who = arrivalWho(a);
  // Two kinds of news, two sentences. A `changed` card also names the
  // REMOVALS on their own line when there were any: an edit can be read
  // back off the list, a task that is gone has to be looked for.
  const changed = a.changed ?? 0;
  const body = a.kind === 'filed'
    ? t(a.added === 1 ? 'todo.arrival.bodyOne' : 'todo.arrival.body', {
        n: a.added, list: a.listLabel ?? '', who,
      })
    : a.kind === 'agendaFiled'
      ? t(a.added === 1 ? 'todo.arrival.agendaFiledOne' : 'todo.arrival.agendaFiled', { n: a.added, who })
    : a.kind === 'agenda'
      ? t(changed === 1 ? 'todo.arrival.agendaOne' : 'todo.arrival.agenda', { n: changed, who })
      : t(changed === 1 ? 'todo.arrival.changedOne' : 'todo.arrival.changed', { n: changed, who });
  const removedNote = a.kind !== 'filed' && (a.removed ?? 0) > 0
    ? t((a.removed ?? 0) === 1 ? 'todo.arrival.removedOne' : 'todo.arrival.removed', { n: a.removed ?? 0 })
    : '';
  const shown = (a.items ?? []).slice(0, SHOWN_ITEMS);
  // 🎭 Counted from the ACTS, not from the items: ops whose subject could
  // not be read carry no line, and they still moved something. "+2 more"
  // over one printed name is true even when the notice can name none of
  // the two.
  // 🚨 Counted from the acts of THIS kind: a notice that FILED holds its
  // count in `added` (adding is not changing), and reading `changed`
  // there would say "+0 more" over a list of three out of twenty.
  // `filed` joined `agendaFiled` here the day it started naming what it
  // wrote — before that it had no names, so the bug could not be seen.
  const acts = a.kind === 'agendaFiled' || a.kind === 'filed' ? a.added : changed;
  const more = Math.max(0, acts - shown.length);
  const openLabel = t(a.kind === 'agenda' || a.kind === 'agendaFiled'
    ? 'todo.arrival.openAgenda' : 'todo.arrival.openTodo');
  return { who, body, removedNote, shown, more, openLabel };
}

/** One notice: its header, the names it touched, who wrote, and where it opens. */
function arrivalCard(c: CardCtx, a: TodoArrival): JSX.Element {
  const { t, goTo } = c;
  const { who, body, removedNote, shown, more, openLabel } = arrivalText(t, a);
  const open = () => goTo(a);
  return (
    <div
      key={a.key}
      // A div rather than a <button>: the two icon controls in the header
      // are real buttons, and a button inside a button is not a thing.
      role="button"
      tabIndex={0}
      aria-label={openLabel}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      }}
      style={{
        // Placement belongs to ShellCardStack; this card only knows its own
        // shape. `pointerEvents` opts back in over the stack's `none`.
        pointerEvents: 'auto',
        width: 340, maxWidth: '86vw',
        background: 'var(--bg-menu)', border: '1px solid rgba(56,189,248,0.35)',
        borderRadius: 12, padding: '13px 14px',
        boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
        display: 'flex', flexDirection: 'column', gap: 6,
        cursor: 'pointer', textAlign: 'left',
      }}
    >
      {arrivalHeader(c, a)}
      {/* 🚨 THE APPOINTMENT FIRST, THE SENDER UNDER IT (2026-09-11, seen
          on screen). The first pass put the names below "Mnemosyne MCP
          Server changed 1 appointment", which is the wrong way round: the
          sentence is the PROVENANCE, always the same three lines for the
          same agent, and the thing you have to read is what it touched.
          The date moved onto its own line at the same time — it was
          sitting beside the name, eating the width that made
          "RDV Léa Martin (atelier …" a truncation. */}
      {shown.length > 0 && arrivalItems(c, a, shown)}
      {more > 0 && (
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          {t(more === 1 ? 'todo.arrival.andMoreOne' : 'todo.arrival.andMore', { n: more })}
        </div>
      )}

      {/* 🚨 The sentence is only DEMOTED when something took its place.
          A `filed` notice, and any batch whose ops could not be named,
          have nothing above them — shrinking their one line to a muted
          10.5px would leave the card with no readable content at all.

          🚨 And when it IS demoted it is also SHORTENED to the one thing
          nothing else on the card says: who wrote. "Mnemosyne MCP Server
          changed 1 appointment in your calendar" ran to two lines under
          a header that already reads "Calendar changed by an agent",
          over a list that already shows the appointment — three ways of
          saying the same thing, and the only new word in it was the
          sender's name. The COUNT is not lost with it: the lines are the
          count, and "+2 more" carries what they cannot show.

          ⛔ Shortened rather than clipped to one line. An app name cut to
          "Mnemosyne MCP Ser…" is the identity of whoever just wrote to
          your calendar, which is the one thing here that must stay
          whole — so a very long name wraps, and that is the right trade.

          The removals keep their count even here: a strike-through names
          the ones on screen, and a removal among the ones it could not
          show would otherwise vanish — the irreversible half. */}
      <div style={shown.length > 0
        ? { fontSize: 10.5, lineHeight: 1.45, color: 'var(--text-muted)' }
        : { fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}
      >
        {shown.length > 0
          ? `${t('todo.arrival.byWho', { who })}${removedNote ? ` · ${removedNote}` : ''}`
          : `${body}${removedNote ? ` ${removedNote}` : ''}${a.created ? ` ${t('todo.arrival.created')}` : ''}`}
      </div>

      {/* The affordance. A card that is clickable and does not say so is
          a card nobody clicks. */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4,
        fontSize: 10.5, color: 'hsla(199,89%,68%,1)',
      }}>
        <span>{openLabel}</span>
        <ArrowUpRight size={12} />
      </div>
    </div>
  );
}

/** The notice's title, the sound switch and the dismiss. */
function arrivalHeader(c: CardCtx, a: TodoArrival): JSX.Element {
  const { t, sound, toggleSound } = c;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Bot size={15} style={{ color: 'hsla(199,89%,68%,1)', flexShrink: 0 }} />
      <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
        {/* 🚨 SEEN ON SCREEN 2026-09-08: one title served all three kinds,
            so a card whose body said "3 were taken out" was headed
            "Tasks ADDED by an agent". The header contradicted the body,
            and only looking at it could find that. */}
        {t(a.kind === 'agenda' ? 'todo.arrival.titleAgenda'
          : a.kind === 'agendaFiled' ? 'todo.arrival.titleAgendaFiled'
            : a.kind === 'changed' ? 'todo.arrival.titleChanged'
              : 'todo.arrival.title')}
      </span>
      <button
        onClick={(e) => { e.stopPropagation(); toggleSound(); }}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2, display: 'flex' }}
        aria-label={t(sound ? 'todo.arrival.soundOff' : 'todo.arrival.soundOn')}
        aria-pressed={sound}
      >
        {sound ? <Volume2 size={13} /> : <VolumeX size={13} />}
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); closeArrival(a.key); }}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
        aria-label={t('todo.arrival.dismiss')}
      >×</button>
    </div>
  );
}

/** The names the notice touched, the first few. */
function arrivalItems(c: CardCtx, a: TodoArrival, shown: ArrivalItem[]): JSX.Element {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
      {shown.map((item, i) => arrivalItem(c, a, item, i))}
    </ul>
  );
}

/** One name: gone or not, folded or not, and its date. */
function arrivalItem(c: CardCtx, a: TodoArrival, item: ArrivalItem, i: number): JSX.Element {
  const { t, expanded, toggleFold, whenOf } = c;
  const when = whenOf(item);
  const key = foldKey(a, item);
  const unfolded = expanded.has(key);
  const long = item.label.length > LONG_LABEL_CHARS;
  return (
    <li
      key={`${item.label}-${i}`}
      style={{
        // Gone is drawn as a SHAPE (the dash, the line through
        // the name), never as a colour alone — the palette is
        // not a channel everyone reads.
        opacity: item.gone ? 0.72 : 1,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
        <span style={{ color: 'var(--text-muted)', flexShrink: 0, fontSize: 13, lineHeight: 1.35 }}>
          {item.gone ? '–' : '·'}
        </span>
        <span style={{
          flex: 1, minWidth: 0,
          fontSize: 13, fontWeight: 600, lineHeight: 1.35, color: 'var(--text-primary)',
          ...(unfolded
            ? { whiteSpace: 'normal', overflowWrap: 'anywhere' }
            : { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }),
          ...(item.gone ? { textDecoration: 'line-through' } : {}),
        }}>{item.label}</span>
        {long && (
          <button
            onClick={(e) => { e.stopPropagation(); toggleFold(key); }}
            aria-expanded={unfolded}
            aria-label={t(unfolded ? 'todo.arrival.collapse' : 'todo.arrival.expand')}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--text-muted)', padding: 0, display: 'flex', flexShrink: 0,
            }}
          >
            {unfolded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        )}
      </div>
      {when && (
        <div style={{ marginLeft: 15, fontSize: 10.5, lineHeight: 1.4, color: 'var(--text-muted)' }}>
          {when}
        </div>
      )}
    </li>
  );
}
