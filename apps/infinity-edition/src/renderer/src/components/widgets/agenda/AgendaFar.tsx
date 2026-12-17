// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaFar — what the calendar becomes when the board pulls away.
 *
 * The near view answers "what's on, and when" over a whole month; from a
 * distance that is a grid of three-pixel squares, the same story as every
 * other far view on this board (doc 96 §12, doc 95's vault pad). What
 * survives the distance is two readings: what day it is, and how long until
 * the next thing on the calendar — asked for verbatim (field 2026-09-03).
 *
 * 🚨 THE DATE NEEDS NO STORE. `now` alone answers it, so it is drawn the
 * instant the window opens — never behind the same loading state as the
 * appointment below it, which DOES depend on the file having been read.
 *
 * 🚨 IT NEVER SHOWS A COUNTDOWN IT WAS NOT GIVEN. `ready` is false until the
 * agenda file has been read at least once, and the appointment slot says so
 * rather than claiming an empty calendar — the same discipline TodoFar keeps
 * for `open: null`. Once ready, `next: null` is the measured truth ("nothing
 * scheduled"), not a state to be confused with "haven't checked yet". The
 * dial follows the same rule: no arc is drawn from an unread file.
 *
 * ## The second pass (field 2026-09-26, « un truc un peu plus classy »)
 *
 * - 🚨 The countdown is ONE line, always. Its size is fitted to the box from
 *   the length of the string it will draw, so a long label shrinks instead of
 *   folding — a number split across two lines reads as two numbers.
 * - The appointment says WHEN it is, not only how far away, through `Intl`
 *   against `lang`, so no locale key is invented for « aujourd'hui ».
 *
 * ## The third pass (field 2026-10-23, « effet whaou, super propre pro »)
 *
 * The second pass was a column of centred text with a pill at the bottom, and
 * at the window's smallest size the pill was cut in half. Now:
 *
 * - The day sits inside a 24-hour DIAL, midnight at the top: today's timed
 *   appointments are arcs in their own colour (dimmed once over), the part of
 *   the day already gone is a fainter arc, and a dot marks now. The four
 *   hour numbers are what keeps it from reading as a 12-hour clock. Nothing
 *   on it moves by itself (doc 59 §6.10): the dot advances because the clock
 *   does.
 * - The next appointment is a glass card (style skill: tint + edge + top
 *   shine, no second blur inside a window that already has one), and its arc
 *   on the dial glows in its colour: the one link between the two halves.
 * - The add button is a square glass target tinted green, BESIDE the title,
 *   so it costs no row of its own. The caption « Prochain rendez-vous » left
 *   the screen for the card's accessible name.
 * - 🚨 The card is laid out FIRST and the dial takes what is left
 *   (`farLayout`), so the controls are never what overflows.
 * - A window stretched sideways puts the dial left and the card right.
 *
 * Pure and `t`-injected, like the other far views here — it keeps no state
 * but the size of its own box.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Plus } from 'lucide-react';
import {
  dialArcPath, dialPoint, farLayout, fitLines, fitMixedLine, fitOneLine, formatWhen, todayArcs,
  type FarNextEvent, type LineRun,
} from './agendaFarModel';
import type { AgendaEvent } from './agendaShared';

export interface AgendaFarProps {
  /** Ticking clock — drives the date and the dot on the dial. */
  now: number;
  /** BCP-47 language tag, for the weekday/month names. */
  lang: string;
  /** Whether the agenda file has been read at least once. */
  ready: boolean;
  /** The soonest event at or after `now`; only meaningful once `ready`. */
  next: FarNextEvent | null;
  /**
   * `next`'s time-until, already formatted (e.g. "2h 15m") — computed by the
   * caller, the same split TodoWidget keeps between itself and TodoFar's
   * `nextIn`: a pure display component has no business calling `formatDelay`
   * (and re-entering `t()` for its unit labels) on every render.
   */
  inLabel: string | null;
  /**
   * The events the near view draws (hidden layers already removed), for the
   * dial. Absent = an empty dial, never a guess.
   */
  events?: readonly AgendaEvent[];
  /**
   * « une icône + pour ajouter un rdv » (field 2026-09-26): the add button,
   * drawn only once the file is READ (never greyed — from a distance a dead
   * control and a live one look the same, and a mutation before the first
   * read writes nothing anyway).
   */
  onAdd?: () => void;
  /**
   * The day itself is the target: pressing it opens today in a window of its
   * own (lib/plannerDeepLink's day window). Same gate as `onAdd`.
   */
  onOpenDay?: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const NO_EVENTS: readonly AgendaEvent[] = [];

/** Dial geometry, in the SVG's 0..100 viewBox. */
const RING = 44;
const TRACK_WIDTH = 3.2;
const ARC_WIDTH = 5.2;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** Midnight at the top: without these four, the dial reads as a 12-hour clock. */
const MAJOR_HOURS = [0, 6, 12, 18];
/** « dans » and « 后 » around the time, drawn at this fraction of its size. */
const SMALL_RUN = 0.42;
/**
 * Width a caption inside the dial may take, as a fraction of the dial, for
 * `fitOneLine`'s plain glyph estimate: the captions are tracked 0.14em, so
 * this is ~0.56 of the dial once the tracking is counted — inside the ticks
 * at the height they sit at (« ВОСКРЕСЕНЬЕ » is eleven letters).
 */
const CAPTION_SPAN = 0.46;

export default function AgendaFar({ now, lang, ready, next, inLabel, events = NO_EVENTS, onAdd, onOpenDay, t }: AgendaFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(function measureBox() {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const today = new Date(now);
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const nowMinute = (now - dayStart) / 60_000;
  // Keyed on the DAY, not on `now`: the clock ticks every second and the
  // series behind the arcs only change when the file or the day does.
  const arcs = useMemo(() => (ready ? todayArcs(events, dayStart) : []), [ready, events, dayStart]);

  // Two passes: how many lines the title takes depends on the card's width,
  // and the card's width never depends on it.
  const first = farLayout(box.w, box.h, 2);
  const titleFit = next
    ? fitLines(next.title, first.titleText, first.title, first.titleFloor, 2)
    : { size: first.title, lines: 1 };
  const L = titleFit.lines === 2 ? first : farLayout(box.w, box.h, titleFit.lines);
  const accent = next?.color || 'var(--accent)';

  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(today);
  const month = new Intl.DateTimeFormat(lang, { month: 'long' }).format(today);
  const weekdaySize = fitOneLine(weekday, L.dial * CAPTION_SPAN, L.dialCaption, 8);
  const monthSize = fitOneLine(month, L.dial * CAPTION_SPAN, L.dialCaption, 8);

  // The countdown is the time, large, with the words of the sentence around
  // it small: « dans 2h 15m », « 2h 15m后 ». When the sentence does not
  // contain the time (a stub translator) the whole of it is drawn plainly.
  const { countdownText, timeAt, before, after, runs } = countdownOf(next, inLabel, t);
  const countdownSize = fitMixedLine(runs, L.cardText, L.countdown, 12);

  const nowDot = dialPoint(nowMinute, RING);

  return (
    <div ref={rootRef} data-testid="agenda-far" style={{
      width: '100%', height: '100%', boxSizing: 'border-box', overflow: 'hidden',
      display: 'flex', flexDirection: L.wide ? 'row' : 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: L.gap, padding: L.pad,
      color: 'var(--text-primary)', fontFamily: 'var(--font-family)',
    }}>
      {/* ── What day it is, and what is left of it ───────────────────────── */}
      <div style={{ position: 'relative', width: L.dial, height: L.dial, flexShrink: 0 }}>
        <span aria-hidden="true" style={{
          position: 'absolute', inset: '6%', borderRadius: '50%',
          background: `radial-gradient(circle, color-mix(in srgb, ${accent} 16%, transparent) 0%, transparent 70%)`,
        }} />
        <Dial arcs={arcs} next={next} nowMinute={nowMinute} nowDot={nowDot} />
        <div style={{
          position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: Math.round(L.dial * 0.012),
        }}>
          <span data-testid="agenda-far-weekday" style={caption(weekdaySize)}>{weekday}</span>
          {ready && onOpenDay ? (
            <button
              type="button"
              data-testid="agenda-far-day"
              onClick={onOpenDay}
              title={t('agenda.far.openDay')}
              aria-label={t('agenda.far.openDay')}
              style={{
                ...dayStyle(L.day), background: 'transparent', border: 'none', cursor: 'pointer',
                padding: `0 ${Math.round(L.day * 0.12)}px`, borderRadius: Math.round(L.day * 0.2),
                color: 'inherit', fontFamily: 'inherit',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = 'color-mix(in srgb, var(--text-primary) 8%, transparent)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
            >
              {today.getDate()}
            </button>
          ) : (
            <span data-testid="agenda-far-day" style={dayStyle(L.day)}>{today.getDate()}</span>
          )}
          <span data-testid="agenda-far-month" style={caption(monthSize)}>{month}</span>
        </div>
      </div>

      {/* ── The next appointment ──────────────────────────────────────────── */}
      <div data-testid="agenda-far-card" role="group" aria-label={t('agenda.far.next')} style={{
        position: 'relative', boxSizing: 'border-box', minWidth: 0,
        ...(L.wide ? { flex: '1 1 0' } : { width: '100%' }),
        display: 'flex', flexDirection: 'column', gap: L.inner,
        padding: L.cardPad, borderRadius: Math.round(L.unit * 0.55), overflow: 'hidden',
        background: 'color-mix(in srgb, var(--text-primary) 5%, transparent)',
        border: '1px solid color-mix(in srgb, var(--text-primary) 11%, transparent)',
        boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-on-accent) 14%, transparent)',
      }}>
        {next && (
          <span aria-hidden="true" style={{
            position: 'absolute', left: 0, top: L.cardPad, bottom: L.cardPad,
            width: 3, borderRadius: '0 3px 3px 0', background: accent,
          }} />
        )}
        <div style={{ display: 'flex', alignItems: next ? 'flex-start' : 'center', gap: L.inner * 2 }}>
          <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: Math.round(L.inner * 0.5) }}>
            {!ready ? (
              <span style={{ fontSize: L.when, color: 'var(--text-muted)' }}>{t('agenda.loading')}</span>
            ) : next ? (
              <>
                <span data-testid="agenda-far-next-title" style={{
                  fontSize: titleFit.size, fontWeight: 600, lineHeight: 1.2, letterSpacing: '-0.01em',
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                  overflow: 'hidden', wordBreak: 'break-word',
                }}>
                  {next.title}
                </span>
                <span data-testid="agenda-far-next-when" style={{
                  fontSize: L.when, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>
                  {formatWhen(next.at, now, lang, next.allDay)}
                  {next.allDay && ` · ${t('agenda.allDay')}`}
                </span>
              </>
            ) : (
              <span data-testid="agenda-far-empty" style={{ fontSize: L.title, fontWeight: 500, color: 'var(--text-muted)' }}>
                {t('agenda.far.empty')}
              </span>
            )}
          </div>
          {/* A target the size the To-do's far buttons are (doc 59 §6.7):
              from a distance a 16 px icon is a speck. */}
          {ready && onAdd && (
            <button
              type="button"
              data-testid="agenda-far-add"
              onClick={onAdd}
              title={t('agenda.far.add')}
              aria-label={t('agenda.far.add')}
              style={{
                flexShrink: 0, boxSizing: 'border-box', width: L.add, height: L.add, padding: 0,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                borderRadius: Math.round(L.add * 0.32), cursor: 'pointer', color: 'var(--success)',
                background: 'color-mix(in srgb, var(--success) 22%, color-mix(in srgb, var(--text-primary) 6%, transparent))',
                border: '1px solid color-mix(in srgb, var(--success) 55%, transparent)',
                boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-on-accent) 22%, transparent), 0 6px 16px -10px color-mix(in srgb, var(--success) 70%, transparent)',
              }}
            >
              <Plus size={Math.round(L.add * 0.52)} strokeWidth={2.4} />
            </button>
          )}
        </div>

        {ready && next && inLabel !== null && (
          <span data-testid="agenda-far-next-in" style={{
            marginTop: L.inner, fontSize: countdownSize, fontWeight: 650, lineHeight: 1.05,
            letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
            color: accent,
          }}>
            {timeAt >= 0 ? (
              <>
                {before && <span style={smallRun}>{before}</span>}
                {inLabel}
                {after && <span style={smallRun}>{after}</span>}
              </>
            ) : countdownText}
          </span>
        )}
      </div>
    </div>
  );
}

const smallRun: CSSProperties = {
  fontSize: `${SMALL_RUN}em`, fontWeight: 500, letterSpacing: '0.01em', color: 'var(--text-muted)',
};

function dayStyle(size: number): CSSProperties {
  return {
    fontSize: size, fontWeight: 300, lineHeight: 0.95,
    fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.04em',
  };
}

function caption(size: number): CSSProperties {
  return {
    fontSize: size, letterSpacing: '0.14em', lineHeight: 1.2, whiteSpace: 'nowrap',
    textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-muted)',
  };
}

/**
 * The countdown sentence, and where the time sits in it: the runs it is
 * measured with, the words before and after drawn small. A sentence that does
 * not contain the time has no split.
 */
function countdownOf(next: FarNextEvent | null, inLabel: string | null, t: AgendaFarProps['t']) {
  const countdownText = next && inLabel !== null ? t('agenda.far.in', { time: inLabel }) : '';
  const timeAt = inLabel ? countdownText.indexOf(inLabel) : -1;
  const before = timeAt >= 0 ? countdownText.slice(0, timeAt) : '';
  const after = timeAt >= 0 && inLabel ? countdownText.slice(timeAt + inLabel.length) : '';
  const runs: LineRun[] = timeAt >= 0 && inLabel
    ? [{ text: before, ratio: SMALL_RUN }, { text: inLabel, ratio: 1 }, { text: after, ratio: SMALL_RUN }]
    : [{ text: countdownText, ratio: 1 }];
  return { countdownText, timeAt, before, after, runs };
}

/** The day as a dial: the hours, the time gone, today's appointments as arcs, the next one lit, now as a dot. */
function Dial({ arcs, next, nowMinute, nowDot }: {
  arcs: ReturnType<typeof todayArcs>;
  next: FarNextEvent | null;
  nowMinute: number;
  nowDot: ReturnType<typeof dialPoint>;
}) {
  return (
    <svg data-testid="agenda-far-dial" viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true"
      style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
      <circle cx={50} cy={50} r={RING} style={{
        fill: 'none', stroke: 'color-mix(in srgb, var(--text-primary) 9%, transparent)', strokeWidth: TRACK_WIDTH,
      }} />
      {nowMinute > 1 && (
        <path d={dialArcPath(0, nowMinute, RING)} style={{
          fill: 'none', stroke: 'color-mix(in srgb, var(--text-primary) 19%, transparent)',
          strokeWidth: TRACK_WIDTH, strokeLinecap: 'round',
        }} />
      )}
      {HOURS.map(h => {
        const major = h % 6 === 0;
        const a = dialPoint(h * 60, major ? 35.6 : 37.4);
        const b = dialPoint(h * 60, 39.4);
        return (
          <line key={h} x1={a.x} y1={a.y} x2={b.x} y2={b.y} style={{
            stroke: 'var(--text-muted)', strokeOpacity: major ? 0.75 : 0.3,
            strokeWidth: major ? 0.9 : 0.55, strokeLinecap: 'round',
          }} />
        );
      })}
      {MAJOR_HOURS.map(h => {
        const p = dialPoint(h * 60, 31.2);
        return (
          <text key={h} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" style={{
            fill: 'var(--text-muted)', fillOpacity: 0.75, fontSize: 4.4, fontWeight: 600,
            fontVariantNumeric: 'tabular-nums', fontFamily: 'inherit',
          }}>
            {h}
          </text>
        );
      })}
      {arcs.map(arc => {
        const isNext = !!next && arc.eventId === next.id && arc.start === next.at;
        const stroke = arc.color || 'var(--accent)';
        return (
          <path key={arc.key} data-arc={arc.eventId} data-next={isNext ? 'true' : undefined}
            d={dialArcPath(arc.from, arc.to, RING)} style={{
              fill: 'none', stroke, strokeWidth: isNext ? ARC_WIDTH + 1.2 : ARC_WIDTH,
              strokeLinecap: 'round', opacity: arc.to <= nowMinute ? 0.38 : 1,
              ...(isNext ? { filter: `drop-shadow(0 0 2.2px ${stroke})` } : {}),
            }} />
        );
      })}
      <circle cx={nowDot.x} cy={nowDot.y} r={6.4} style={{ fill: 'color-mix(in srgb, var(--text-primary) 14%, transparent)' }} />
      <circle cx={nowDot.x} cy={nowDot.y} r={3.1} style={{ fill: 'var(--text-primary)', stroke: 'var(--bg-panel)', strokeWidth: 1.2 }} />
    </svg>
  );
}
