// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevLogsFar — the terminal, read from across the board.
 *
 * A log stream is the one panel where the useful information is a single bit
 * you cannot see from far away: did something break. Up close you scan the
 * lines; at 22% the lines are grey texture, and the widget that would have told
 * you your embedder died looks exactly like the one that has been quietly
 * fine for an hour.
 *
 * So the distant view answers that first — how many errors, how many warnings,
 * and what the last of each SAID — and nothing else. The filter, the follow
 * toggle and the stream itself are for someone sitting in front of it.
 *
 * Three controls, beside the counts they act on: copy the errors, copy the
 * warnings, empty the view. A count is read here, and the next step is to hand
 * it to whoever fixes it or to put it out: walking over to a panel for either
 * is what this view is there to spare.
 *
 * Everything packs to the TOP. A first cut let the message block stretch, and
 * two counters at the top with an all-clear stranded 200px below read as a
 * broken layout rather than a calm machine (field 2026-08-27).
 *
 * Honesty rules, same as everywhere: a buffer that has not come back yet reads
 * "—", never "0 errors", which would be a claim of health nobody measured. And
 * the last error is quoted verbatim, truncated by CSS rather than by us: a
 * clipped message is obviously clipped, a paraphrased one is a lie.
 */
import { useState, useEffect, useRef } from 'react';
import { AlertTriangle, AlertCircle, Check, CheckCircle2, Copy, Terminal as TerminalIcon, Trash2 } from 'lucide-react';
import { whenOf } from './logTower/towerTypes';
// The controls wear the tower's own buttons, hover and focus ring included.
import './logTower/logTower.css';

/** One captured line worth carrying this far. */
export interface FarLine {
  ts: number;
  text: string;
}

/**
 * An app that owns some of the errors, named from across the board.
 *
 * "9 errors" says something is wrong; it never said WHERE, and from far away
 * the only next step it offered was to walk over and read. The icon is the one
 * the dock shows for that app, drawn at whatever size this view is using.
 */
export interface FarOffender {
  id: string;
  name: string;
  icon: (sizePx: number) => React.ReactNode;
  count: number;
  level: 'error' | 'warn';
}

export interface DevLogsFarProps {
  /** null until the ring buffer has answered — 0 would claim a measured calm. */
  errors: number | null;
  warnings: number | null;
  /** The last error line, verbatim, with its timestamp. */
  lastError: FarLine | null;
  /** The last warning line, same contract. */
  lastWarning: FarLine | null;
  /** The last line of any level: the panel's heartbeat when nothing is wrong. */
  lastLine: string | null;
  /** Who the problems belong to, the worst first. Absent or empty: nobody is named. */
  offenders?: readonly FarOffender[];
  /**
   * Why the journal could not be read, when it could not. Said here too: from
   * across the board « waiting for output » was all a failed read showed, and
   * the counts that follow it only hold what arrived live since.
   */
  loadError?: string | null;
  /**
   * The map of who wrote what and what is running. Drawn between the counts
   * and the last error when the panel has the room for it; a panel too small
   * keeps the words alone.
   */
  map?: React.ReactNode;
  /**
   * Empties the view: the two counts, whose they are, the last of each. Offered
   * only while there is a count to empty. Absent: no control is drawn.
   */
  onReset?: () => void;
  /**
   * Copies the problems of one level, the errors alone or the warnings alone.
   * Each is offered only while its own count is not 0.
   */
  onCopy?: (level: 'error' | 'warn') => void;
  /** The level whose copy just reached the clipboard: its button says so for a moment. */
  copied?: 'error' | 'warn' | null;
  /** "Now", for telling a stamp of today from an older one. Read at render when absent. */
  now?: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * The smallest panels that draw the map. Beside the words: a panel wider than
 * tall by this ratio, with the width for a column of words and a map. Under
 * them: a panel tall enough for the counts, a quote and a whole map.
 */
const SIDE_RATIO = 1.25;
const SIDE_MIN_W = 640;
const SIDE_MIN_H = 420;
const UNDER_MIN_W = 400;
const UNDER_MIN_H = 620;

export default function DevLogsFar({
  errors, warnings, lastError, lastWarning, lastLine, offenders, loadError, map, onReset, onCopy, copied, now, t,
}: DevLogsFarProps) {
  // The far view is the one left on a board overnight: an hour alone would
  // read yesterday's last error as one of this morning (whenOf).
  const today = now ?? Date.now();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Same unit trick as the diagnostics far view: one number drives every size,
  // taken from whichever side of the panel runs out first. Two counters now
  // share the width, so the width term is halved.
  const known = errors !== null;
  // The map joins the words once the journal has answered and the panel can
  // hold both. A wide panel puts it BESIDE the words, where it gets the whole
  // height. A tall one puts it UNDER them, and the words shrink to make it
  // room: the two counts stay, the last error keeps two lines, the heartbeat
  // goes. A panel too small for either keeps the words alone.
  const mapAt: 'side' | 'under' | null = map == null || !known ? null
    : box.w >= box.h * SIDE_RATIO && box.w >= SIDE_MIN_W && box.h >= SIDE_MIN_H ? 'side'
      : box.w >= UNDER_MIN_W && box.h >= UNDER_MIN_H ? 'under'
        : null;
  const under = mapAt === 'under';
  const wordsW = Math.max(200, Math.min(420, box.w * 0.28));
  const unit = mapAt === 'side'
    ? Math.max(22, Math.min(76, Math.min(box.h * 0.22, wordsW * 0.26)))
    : Math.max(22, Math.min(76, Math.min(box.h * 0.22, box.w * 0.13) || 48)) * (under ? 0.6 : 1);
  // The house size for a control (34 px, logTower.css) is the floor: this view
  // is read with the board zoomed out, where a control shrinks with the rest.
  const controlSize = Math.round(Math.max(34, unit * 0.8));
  const controlBox: React.CSSProperties = { width: controlSize, height: controlSize };
  const controlIcon = Math.round(controlSize * 0.5);
  const wordsStyle: React.CSSProperties = {
    display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0, minHeight: 0, overflow: 'hidden',
    ...(mapAt === 'side' ? { width: wordsW, flexShrink: 0 } : mapAt === 'under' ? { flexShrink: 0 } : { flex: 1 }),
  };

  return (
    <div
      ref={rootRef} data-testid="logs-far" data-map={mapAt ?? undefined}
      style={{ ...rootStyle, flexDirection: mapAt === 'side' ? 'row' : 'column' }}
    >
     <div style={wordsStyle}>
      {/* The two counts, side by side and equally readable: a warning storm is
          its own signal, and burying it under the error count as a sub-line
          made it the one number nobody could see (field 2026-08-27). */}
      <div style={{ display: 'flex', gap: unit * 0.5, flexWrap: 'wrap', flexShrink: 0 }}>
        <Count
          unit={unit}
          value={errors}
          label={t('devLogs.far.errors')}
          color={(errors ?? 0) > 0 ? 'var(--accent-danger-text)' : 'var(--text-muted)'}
        />
        <Count
          unit={unit}
          value={warnings}
          label={t('devLogs.far.warnings')}
          color={(warnings ?? 0) > 0 ? 'var(--accent-warning-text)' : 'var(--text-muted)'}
        />
        {(onReset || onCopy) && (errors ?? 0) + (warnings ?? 0) > 0 && (
          <span className="lt-seg lt-far-controls" role="group">
            {/* One copy per level, each offered only while its count is not 0. */}
            {onCopy && (['error', 'warn'] as const).map(level => {
              if ((level === 'error' ? errors ?? 0 : warnings ?? 0) === 0) return null;
              // The copy that just landed says so, in place: a check and its word.
              const done = copied === level;
              const label = done ? t('devLogs.copied')
                : t(level === 'error' ? 'devLogs.copyErrorsTitle' : 'devLogs.copyWarningsTitle');
              return (
                <button
                  key={level}
                  type="button" className="lt-icon-btn" data-copy={level} data-copied={done || undefined}
                  data-testid={`logs-far-copy-${level}`}
                  title={label} aria-label={label}
                  onClick={() => onCopy(level)} style={controlBox}
                >
                  {done ? <Check size={controlIcon} aria-hidden="true" /> : <Copy size={controlIcon} aria-hidden="true" />}
                </button>
              );
            })}
            {onReset && (
              <button
                type="button" className="lt-icon-btn" data-testid="logs-far-reset"
                title={t('devLogs.clearTitle')} aria-label={t('devLogs.clearTitle')}
                onClick={onReset} style={controlBox}
              >
                <Trash2 size={controlIcon} aria-hidden="true" />
              </button>
            )}
          </span>
        )}
      </div>

      {/* Whose they are: the app's own icon and its share, right under the
          totals it explains. */}
      {known && offenders && offenders.length > 0 && (
        <div data-testid="logs-far-offenders" style={{ display: 'flex', gap: unit * 0.34, flexWrap: 'wrap', flexShrink: 0, minWidth: 0 }}>
          {offenders.map(o => (
            <span key={o.id} title={o.name} style={{ display: 'inline-flex', alignItems: 'center', gap: unit * 0.12, minWidth: 0 }}>
              {o.icon(Math.round(Math.max(13, unit * 0.36)))}
              <span style={{
                fontSize: Math.max(10, unit * 0.24), fontWeight: 600, color: 'var(--text-primary)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {o.name}
              </span>
              <span style={{
                fontSize: Math.max(10, unit * 0.26), fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                color: o.level === 'error' ? 'var(--accent-danger-text)' : 'var(--accent-warning-text)',
              }}>
                {o.count}
              </span>
            </span>
          ))}
        </div>
      )}

      {loadError != null && (
        <div role="alert" style={{ flexShrink: 0, minWidth: 0 }}>
          <Quote
            unit={unit}
            icon={<AlertTriangle size={unit * 0.36} style={{ color: 'var(--accent-danger-text)', flexShrink: 0 }} />}
            label=""
            text={t('devLogs.loadFailed', { why: loadError })}
            clamp={3}
            strong
            unitScale={0.2}
          />
        </div>
      )}

      {!known ? (
        // A read that failed is not a wait: its reason is just above.
        loadError == null && (
          <Line
            unit={unit}
            icon={<TerminalIcon size={unit * 0.42} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
            label={t('devLogs.far.waiting')}
          />
        )
      ) : (
        <>
          {lastError && (
            <Quote
              unit={unit}
              icon={<AlertTriangle size={unit * 0.42} style={{ color: 'var(--accent-danger-text)', flexShrink: 0 }} />}
              label={`${t('devLogs.far.lastError')} · ${whenOf(lastError.ts, today)}`}
              text={lastError.text}
              clamp={under ? 2 : 3}
              strong
              unitScale={0.24}
            />
          )}
          {lastWarning && !(under && lastError) && (
            <Quote
              unit={unit}
              icon={<AlertCircle size={unit * 0.36} style={{ color: 'var(--accent-warning-text)', flexShrink: 0 }} />}
              label={`${t('devLogs.far.lastWarning')} · ${whenOf(lastWarning.ts, today)}`}
              text={lastWarning.text}
              clamp={2}
              strong={false}
              unitScale={0.2}
            />
          )}
          {!lastError && !lastWarning && (
            <Line
              unit={unit}
              icon={<CheckCircle2 size={unit * 0.42} style={{ color: 'var(--accent-success-text)', flexShrink: 0 }} />}
              label={t('devLogs.far.noError')}
            />
          )}
        </>
      )}

      {/* The heartbeat, last and quietest: proof the stream is alive, not that
          it is happy. Kept even when something broke — a dead stream after an
          error is a different problem from an error. */}
      {known && lastLine && !under && (
        <span style={{
          fontFamily: 'Courier New, monospace',
          fontSize: Math.max(9, unit * 0.17),
          color: 'var(--text-muted)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          flexShrink: 0,
        }}>
          {lastLine}
        </span>
      )}
     </div>
      {mapAt !== null && (
        <div data-testid="logs-far-map" style={{ display: 'flex', flex: 1, minWidth: 0, minHeight: 0 }}>
          {map}
        </div>
      )}
    </div>
  );
}

/** One count with its name under it. "—" while unmeasured, never a 0. */
function Count({ unit, value, label, color }: {
  unit: number; value: number | null; label: string; color: string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <span style={{
        fontSize: unit * 1.25, lineHeight: 1, fontWeight: 700,
        fontVariantNumeric: 'tabular-nums', color,
      }}>
        {value === null ? '—' : value}
      </span>
      <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.21) }}>{label}</span>
    </div>
  );
}

/** An icon and a label on one row — the whole statement, no body. */
function Line({ unit, icon, label }: { unit: number; icon: React.ReactNode; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: unit * 0.16, flexShrink: 0 }}>
      {icon}
      <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.21) }}>{label}</span>
    </div>
  );
}

/** A captured line, quoted. Clipped by CSS, never rewritten. */
function Quote({ unit, icon, label, text, clamp, strong, unitScale }: {
  unit: number;
  icon: React.ReactNode;
  label: string;
  text: string;
  clamp: number;
  strong: boolean;
  unitScale: number;
}) {
  return (
    <div style={{ display: 'flex', gap: unit * 0.16, minWidth: 0, flexShrink: 0 }}>
      {icon}
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: unit * 0.04 }}>
        {label !== '' && <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.17) }}>{label}</span>}
        <span style={{
          fontFamily: 'Courier New, monospace',
          fontSize: Math.max(9, unit * unitScale),
          lineHeight: 1.3,
          color: strong ? 'var(--text-primary)' : 'var(--text-secondary)',
          display: '-webkit-box',
          WebkitLineClamp: clamp,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          wordBreak: 'break-word',
        }}>
          {text}
        </span>
      </div>
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column',
  // Packed to the top, nothing stretching: the panel is as tall as its content
  // and the rest is honest empty space, not a gap between two stranded rows.
  justifyContent: 'flex-start',
  flex: 1, minHeight: 0,
  padding: '14px', gap: '10px', overflow: 'hidden', background: 'transparent',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};

const labelStyle: React.CSSProperties = {
  color: 'var(--text-secondary)', fontWeight: 600,
  textTransform: 'uppercase', letterSpacing: '0.06em',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
