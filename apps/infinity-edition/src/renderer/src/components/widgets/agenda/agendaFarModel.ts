// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaFarModel — the pure half of the distance view: what "next" means,
 * today's appointments as arcs of a 24-hour dial, and every size the view
 * draws at, derived from its box.
 *
 * Today's date needs no model of its own — `Intl.DateTimeFormat` against `now`
 * is the whole of it, done in the component. What is worth pulling out and
 * testing is picking the single soonest event across the whole file, which
 * the near view never has to do (it groups everything by day instead), and
 * the layout arithmetic, which jsdom cannot see (it never lays anything out).
 *
 * @module widgets/agenda/agendaFarModel
 */
import { nextOccurrence, occurrencesInRange } from './agendaRecurrence';
import type { AgendaEvent } from './agendaShared';

export interface FarNextEvent {
  id: string;
  title: string;
  /** Epoch ms of the occurrence — always `>= now`, see {@link nextFarEvent}. */
  at: number;
  color?: string;
  allDay?: boolean;
}

/**
 * The single soonest occurrence across every event, at or after `now` — the
 * "prochain rendez-vous" the far view counts down to.
 *
 * `nextOccurrence` never returns a start before `now` (occurrencesInRange only
 * ever pushes `start >= rangeStart`), so there is no overdue case to reason
 * about here: an appointment that has already begun is simply not "next"
 * any more, the same way a recurring event's past occurrences never are.
 */
export function nextFarEvent(events: readonly AgendaEvent[], now: number): FarNextEvent | null {
  let best: { event: AgendaEvent; at: number } | null = null;
  for (const event of events) {
    const occ = nextOccurrence(event, now);
    if (!occ) continue;
    if (best === null || occ.start < best.at) best = { event, at: occ.start };
  }
  if (!best) return null;
  const { event, at } = best;
  return {
    id: event.id,
    title: event.title,
    at,
    ...(event.color ? { color: event.color } : {}),
    ...(event.allDay ? { allDay: true } : {}),
  };
}

/**
 * Average glyph width as a fraction of the font size, for a sans face with
 * tabular digits. A countdown is mostly digits and short unit letters, which
 * sit around 0.55–0.6 em; the margin above that is what keeps the line from
 * ever touching the padding.
 */
const GLYPH_EM = 0.62;

/**
 * The one-line size for `text` inside `width` pixels: the wanted size, or
 * smaller if the string would not fit at it. Never below `floor`.
 */
export function fitOneLine(text: string, width: number, wanted: number, floor: number): number {
  if (!text.length || width <= 0) return wanted;
  const fits = width / (text.length * GLYPH_EM);
  return Math.max(floor, Math.min(wanted, Math.floor(fits)));
}

/**
 * When the appointment is, as the calendar of that language would say it:
 * "today" / "tomorrow" (Intl's own words, so no key to translate) or the
 * short weekday + day + month, then the time unless it lasts all day.
 */
export function formatWhen(at: number, now: number, lang: string, allDay: boolean | undefined): string {
  const target = new Date(at);
  const today = new Date(now);
  const dayDiff = dayIndex(target) - dayIndex(today);
  let day: string;
  if (dayDiff === 0 || dayDiff === 1) {
    day = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(dayDiff, 'day');
  } else {
    day = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(target);
  }
  if (allDay) return day;
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(target);
  return `${day} · ${time}`;
}

/** Local calendar day as an integer, so two dates compare by day, not by ms. */
function dayIndex(d: Date): number {
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
}

// ── The third pass (field 2026-10-23, « effet whaou, super propre pro ») ─────

const DAY_MINUTES = 24 * 60;
/** A timed appointment without an end is drawn as this many minutes on the dial. */
const POINT_MINUTES = 30;
/** More arcs than this on one dial are a smear, not a reading. */
const MAX_ARCS = 48;

/** One of today's timed appointments, as a stretch of the 24-hour dial. */
export interface DayArc {
  key: string;
  eventId: string;
  /** Epoch ms of the occurrence's start (before clipping). */
  start: number;
  /** Minutes past local midnight, clipped to today: 0..1440. */
  from: number;
  to: number;
  color?: string;
}

/**
 * Today's timed appointments as stretches of a 24-hour dial, soonest first.
 * `now` only names the day: whether an arc is already past is the caller's
 * reading, so a clock that ticks every second never re-expands the series.
 *
 * `occurrencesInRange` only yields starts at or after its range start, so the
 * search begins a day early: an appointment that started last night and runs
 * past midnight is today's too. All-day appointments are left out: they have
 * no hours to draw.
 */
export function todayArcs(events: readonly AgendaEvent[], now: number): DayArc[] {
  const today = new Date(now);
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const dayEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime();
  const out: DayArc[] = [];
  for (const event of events) {
    if (event.allDay) continue;
    for (const occ of occurrencesInRange(event, dayStart - 86_400_000, dayEnd - 1)) {
      const end = occ.end ?? occ.start + POINT_MINUTES * 60_000;
      if (end <= dayStart || occ.start >= dayEnd) continue;
      const from = Math.max(0, (occ.start - dayStart) / 60_000);
      const to = Math.min(DAY_MINUTES, (end - dayStart) / 60_000);
      if (!(to > from)) continue;
      // `occ.key` is per day; an RRULE may repeat within one.
      out.push({
        key: `${occ.key}@${occ.start}`, eventId: event.id, start: occ.start, from, to,
        ...(event.color ? { color: event.color } : {}),
      });
    }
  }
  return out.sort((a, b) => a.from - b.from).slice(0, MAX_ARCS);
}

/**
 * The size at which `text` wraps into at most `maxLines` lines of `width`
 * pixels: the wanted size, or smaller, never below `floor`. Returns the size
 * and the number of lines the text takes at it (the layout reserves exactly
 * that many).
 */
export function fitLines(text: string, width: number, wanted: number, floor: number, maxLines: number): { size: number; lines: number } {
  const linesAt = (size: number) => {
    if (!text.length || width <= 0) return 1;
    const perLine = Math.max(1, Math.floor(width / (size * GLYPH_EM * 0.9)));
    return Math.ceil(text.length / perLine);
  };
  let size = Math.max(floor, wanted);
  while (size > floor && linesAt(size) > maxLines) size -= 1;
  return { size, lines: Math.min(maxLines, linesAt(size)) };
}

/** One run of a line drawn at `ratio` × the line's size (1 = full size). */
export interface LineRun { text: string; ratio: number }

/**
 * {@link fitOneLine} for a line whose runs are drawn at different sizes
 * (« dans » small, « 2j 23h » large): the size of the large run, or smaller
 * if the whole line would not fit in `width`. Never below `floor`.
 */
export function fitMixedLine(runs: readonly LineRun[], width: number, wanted: number, floor: number): number {
  const em = runs.reduce((sum, r) => sum + r.text.length * r.ratio, 0) * GLYPH_EM;
  if (em <= 0 || width <= 0) return wanted;
  return Math.max(floor, Math.min(wanted, Math.floor(width / em)));
}

/** Every size the distance view draws at, in pixels. See {@link farLayout}. */
export interface FarLayout {
  wide: boolean;
  pad: number;
  gap: number;
  /** Diameter of the 24-hour dial. */
  dial: number;
  /** Type unit the card sizes derive from. */
  unit: number;
  day: number;
  dialCaption: number;
  title: number;
  titleFloor: number;
  when: number;
  countdown: number;
  add: number;
  cardPad: number;
  /** Gap between the card's rows. */
  inner: number;
  /** Width the card's text may use (the countdown line). */
  cardText: number;
  /** Width the title and its date may use, beside the add button. */
  titleText: number;
}

/** The box before its first measure: a size, never a zero. */
const FALLBACK_BOX = { w: 220, h: 300 };

/**
 * Every size of the distance view, from the box alone. Portrait: the dial on
 * top, the appointment card under it. Wide (a window stretched sideways): the
 * dial on the left, the card beside it. In the card the add button sits
 * beside the title, so it costs no row of its own.
 *
 * 🚨 The card is laid out FIRST and the dial takes what is left: at the
 * window's smallest size (300 × 320) the card and its add button must never be
 * the thing that overflows, which is how the second pass cut its own button
 * in half. `titleLines` is how many lines the title takes (1 or 2); the
 * widths never depend on it, so a caller can measure the title against a
 * first call and lay out with a second.
 */
export function farLayout(boxW: number, boxH: number, titleLines = 2): FarLayout {
  const w = boxW > 0 ? boxW : FALLBACK_BOX.w;
  const h = boxH > 0 ? boxH : FALLBACK_BOX.h;
  const wide = w > h * 1.15;
  const unit = Math.max(22, Math.min(56, Math.min(w, h) / 10));
  const pad = Math.round(Math.max(10, Math.min(22, unit * 0.45)));
  const gap = Math.round(unit * 0.4);
  const add = Math.round(Math.max(30, Math.min(60, unit * 1.15)));
  const title = Math.round(unit * 0.6);
  const titleFloor = Math.max(12, Math.round(unit * 0.42));
  const when = Math.max(11, Math.round(unit * 0.42));
  const countdown = Math.round(unit * 0.95);
  const cardPad = Math.round(unit * 0.42);
  const inner = Math.round(unit * 0.16);
  const titleBlock = title * 1.2 * Math.max(1, titleLines) + when * 1.3 + inner;
  const cardH = cardPad * 2 + Math.max(add, titleBlock) + inner * 2 + countdown * 1.1;
  let dial: number;
  let cardText: number;
  if (wide) {
    dial = Math.min(h - pad * 2, (w - pad * 2 - gap) * 0.45);
    cardText = w - pad * 2 - gap - dial - cardPad * 2;
  } else {
    dial = Math.min(w - pad * 2, h - pad * 2 - gap - cardH, 300);
    cardText = w - pad * 2 - cardPad * 2;
  }
  dial = Math.round(Math.max(72, dial));
  return {
    wide, pad, gap, dial, unit,
    day: Math.round(dial * 0.34),
    dialCaption: Math.max(9, Math.round(dial * 0.075)),
    title, titleFloor, when, countdown, add, cardPad, inner,
    cardText: Math.max(40, Math.round(cardText)),
    titleText: Math.max(40, Math.round(cardText - add - inner * 2)),
  };
}

/**
 * The SVG path of an arc of the 24-hour dial (viewBox 0..100, midnight at the
 * top, clockwise), from minute `from` to minute `to`.
 */
export function dialArcPath(from: number, to: number, r: number): string {
  const angle = (m: number) => (m / DAY_MINUTES) * 2 * Math.PI - Math.PI / 2;
  const span = Math.min(to - from, DAY_MINUTES - 0.01);
  const a0 = angle(from);
  const a1 = angle(from + span);
  const x0 = 50 + r * Math.cos(a0); const y0 = 50 + r * Math.sin(a0);
  const x1 = 50 + r * Math.cos(a1); const y1 = 50 + r * Math.sin(a1);
  const large = span > DAY_MINUTES / 2 ? 1 : 0;
  return `M ${x0.toFixed(3)} ${y0.toFixed(3)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(3)} ${y1.toFixed(3)}`;
}

/** Where minute `m` sits on the dial (viewBox 0..100). */
export function dialPoint(m: number, r: number): { x: number; y: number } {
  const a = (m / DAY_MINUTES) * 2 * Math.PI - Math.PI / 2;
  return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
}
