// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierBoard — the frise itself (doc 158): one line per zone, the commits
 * as beads, the sessions as robots in a column on the right.
 *
 * A bead whose commit line is in ONE session's transcript wears that
 * session's colour as a ring, and its robot wears the same colour as a plate
 * (doc 158 §10). Pressing a robot lights its beads and ties them to it; the
 * other beads fade. A bead claimed by two sessions wears a dashed grey ring:
 * shown, never decided. A bead with no record wears nothing.
 *
 * A session started by another one on the same lane stands right after it,
 * smaller, tied to it from below (doc 158 §16): the desktop app's sidebar,
 * drawn on the lane.
 *
 * Unfolded (every zone, doc 158 §17) the board is dense: a lane with no
 * robot is drawn lower, since it carries only its title and its beads; a
 * lane with a robot keeps its full height for the robot, its validators and
 * the family tie. Folded, every lane has the full height.
 *
 * Nothing moves on its own (doc 110 §13): a robot stands still and says when
 * a line was last seen; the only motion is the ring of a robot whose agent
 * asks for the person, and it stops under `prefers-reduced-motion`.
 *
 * ⚖️ Three exceptions, asked by Tony on 2026-10-15 (doc 158 §20), all about
 * the agent mailbox and all stopped by `prefers-reduced-motion`: an envelope
 * leaves the robot that sent a message, one lands on the robot it names, and
 * one is opened by the robot it was just put in front of. A message still
 * waiting for its robot is an envelope that breathes, without moving.
 *
 * @module widgets/chantier/ChantierBoard
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  beadKind, sessionAccent, xOf, type BeadKind, type Lane, type LaneCommit, type LaneSession, type RobotStatus, type TimelineView,
} from './devTimelineModel';
import type { MailFx } from './devTimelineMail';
import { planProgress, safePointOf, type SafePoint } from './devTimelineCustom';
import { lastRun } from './devTimelineTestRuns';

type T = (key: string, vars?: Record<string, string | number>) => string;

const LABEL_W = 168;
const ROBOT_STEP = 30;
const MAX_ROBOTS = 5;
const LANE_H = 56;
/** A lane with no robot on a dense board: its title, its kind and its beads, nothing below. */
const DENSE_LANE_H = 38;
const AXIS_H = 22;
/** Before the first measure (and under jsdom): a constant, never a zero-wide board. */
const FALLBACK_W = 640;

const BEAD_FILL: Record<BeadKind, string> = {
  feat: 'var(--accent-success-text)',
  fix: 'var(--accent-warning)',
  perf: 'var(--accent-info)',
  other: 'var(--text-muted)',
};

const ROBOT_FILL: Record<RobotStatus, string> = {
  waiting: 'var(--accent-warning)',
  live: 'var(--accent-teal-text)',
  quiet: 'color-mix(in srgb, var(--accent-teal-text) 45%, var(--text-muted))',
  done: 'var(--text-muted)',
};

const CSS = `
@keyframes chantierAsk { 0%,100% { opacity: .25 } 50% { opacity: .9 } }
.chantier-ask { animation: chantierAsk 1.6s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .chantier-ask { animation: none; opacity: .7 } }
@keyframes chantierMailOut { 0% { transform: translate(0, 0); opacity: 1 } 100% { transform: translate(16px, -18px); opacity: 0 } }
@keyframes chantierMailIn { 0% { transform: translate(0, -20px); opacity: 0 } 55% { opacity: 1 } 100% { transform: translate(0, 0); opacity: 1 } }
@keyframes chantierMailRead { 0% { transform: scale(1); opacity: 1 } 100% { transform: scale(.25); opacity: 0 } }
@keyframes chantierMailWait { 0%,100% { opacity: .55 } 50% { opacity: 1 } }
.chantier-mail { transform-box: fill-box; transform-origin: center }
.chantier-mail-out { animation: chantierMailOut 1.4s ease-out forwards }
.chantier-mail-in { animation: chantierMailIn 1.4s ease-out }
.chantier-mail-read { animation: chantierMailRead 1.4s ease-in forwards }
.chantier-mail-wait { animation: chantierMailWait 2.4s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .chantier-mail-out, .chantier-mail-in, .chantier-mail-read, .chantier-mail-wait { animation: none } }
.chantier-robot { cursor: pointer }
.chantier-robot:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }
`;

export interface BoardProps {
  view: TimelineView;
  selected: string | null;
  onSelect: (session: string) => void;
  /** A bead was pressed: its label, and the sessions that recorded it. */
  onCommit: (text: string, recordedBy: readonly string[]) => void;
  laneTitle: (lane: Lane) => string;
  laneSub: (lane: Lane) => string;
  t: T;
  /** Every zone is shown: lanes with no robot are drawn lower. */
  dense?: boolean;
  /** Per session: messages addressed to it and not delivered yet, and the mail motion it plays (doc 158 §20). */
  mail?: { pending: ReadonlyMap<string, number>; fx: ReadonlyMap<string, MailFx> };
  /** Milestones the user's agents declared (§21): those inside the window are drawn as a line. */
  milestones?: ReadonlyArray<{ at: number; label: string }>;
  /** Bead kinds the settings file hides: not drawn, still counted by the widget. */
  hideKinds?: ReadonlySet<BeadKind>;
  /** Commits an agent marked as places where everything worked (§21.3): a flag on their bead. */
  safePoints?: readonly SafePoint[];
  /** A lane's name was pressed: its note and plan open in the panel. */
  onLane?: (key: string) => void;
}

/** A small envelope: a rectangle and its flap. */
function Envelope({ x, y }: { x: number; y: number }) {
  return (
    <>
      <rect x={x - 5} y={y - 3.5} width={10} height={7} rx={1.2} fill="var(--bg-panel)" stroke="var(--accent-warning)" strokeWidth={1.2} />
      <path d={`M ${x - 5} ${y - 3.5} L ${x} ${y + 0.5} L ${x + 5} ${y - 3.5}`} fill="none" stroke="var(--accent-warning)" strokeWidth={1.1} />
    </>
  );
}

function Robot({ cx, cy, scale, status, sleeping }: { cx: number; cy: number; scale: number; status: RobotStatus; sleeping: boolean }) {
  const w = 16 * scale;
  const h = 13 * scale;
  const fill = ROBOT_FILL[status];
  return (
    <g aria-hidden="true">
      <line x1={cx} y1={cy - h / 2} x2={cx} y2={cy - h / 2 - 4 * scale} stroke={fill} strokeWidth={1.3 * scale} />
      <circle cx={cx} cy={cy - h / 2 - 5 * scale} r={2 * scale}
        fill={status === 'live' || status === 'waiting' ? 'var(--accent-warning)' : 'var(--text-muted)'} />
      <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={4.5 * scale} fill={fill} />
      {sleeping
        ? <line x1={cx - 3 * scale} y1={cy} x2={cx + 3 * scale} y2={cy} stroke="var(--bg-void, var(--bg-panel))" strokeWidth={1.6 * scale} strokeLinecap="round" />
        : <circle cx={cx} cy={cy} r={2.8 * scale} fill="var(--bg-void, var(--bg-panel))" />}
    </g>
  );
}

/** A robot started by the robot it is tied to is drawn this much smaller (§16). */
const NESTED_SCALE = 0.78;

function RobotGroup({ s, cx, cy, nested, selected, onSelect, t, pending, fx, clock }: {
  s: LaneSession; cx: number; cy: number; nested: boolean; selected: boolean; onSelect: (id: string) => void; t: T;
  /** Messages addressed to it, not delivered yet. */
  pending: number;
  /** The mail motion it plays right now, if any. */
  fx: MailFx | null;
  clock: (ms: number) => string;
}) {
  // Its LAST test run (§22): only red marks a robot, never its worst, never an unknown.
  const run = lastRun(s.input.read?.tests);
  const scale = nested ? NESTED_SCALE : 1;
  const activate = () => onSelect(s.input.session);
  const onKey = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
  };
  return (
    <g className="chantier-robot" role="button" tabIndex={0} data-testid={`chantier-robot-${s.input.session}`}
      data-status={s.status} data-nested={nested} aria-pressed={selected} aria-label={s.input.title || s.input.session}
      onClick={activate} onKeyDown={onKey}>
      <title>{s.input.title || s.input.session}</title>
      {s.status === 'waiting' && <circle className="chantier-ask" cx={cx} cy={cy} r={14 * scale} fill="none" stroke="var(--accent-warning)" strokeWidth={2} />}
      {selected && <circle cx={cx} cy={cy} r={15 * scale} fill="none" stroke="var(--accent)" strokeWidth={1.5} />}
      <Robot cx={cx} cy={cy} scale={scale} status={s.status} sleeping={s.status === 'done'} />
      {s.laid !== null && s.laid > 0 && (
        <rect data-testid="chantier-robot-plate" x={cx - 8} y={cy + 8.5} width={12} height={2.6} rx={1.3} fill={sessionAccent(s.input.session)} />
      )}
      {run?.outcome === 'red' && (
        <g data-testid="chantier-test-red">
          <circle cx={cx - 10} cy={cy - 12} r={5} fill="var(--accent-danger)" />
          <path d={`M ${cx - 12} ${cy - 14} l 4 4 M ${cx - 8} ${cy - 14} l -4 4`} stroke="var(--bg-panel)" strokeWidth={1.4} strokeLinecap="round" />
          <title>{t('chantier.tests.robotRed', { n: run.failed ?? 0, time: run.at !== null ? clock(run.at) : '—' })}</title>
        </g>
      )}
      {/* The mailbox (§20): the envelope that waits sits on the robot's shoulder; a motion plays once, keyed so a new one restarts it. */}
      {(pending > 0 || fx !== null) && <RobotMail cx={cx} cy={cy} fx={fx} pending={pending} t={t} />}
      {s.validators.slice(0, 2).map((v, i) => {
        const vx = cx + 10 + i * 9;
        const vy = cy + 13;
        return (
          <g key={`${v.kind}-${i}`} data-testid="chantier-validator" data-ok={v.ok}>
            <Robot cx={vx} cy={vy} scale={0.5} status={v.ok ? 'live' : 'quiet'} sleeping={false} />
            <circle cx={vx + 4} cy={vy - 5} r={3.4} fill={v.ok ? 'var(--accent-success-text)' : 'none'}
              stroke={v.ok ? 'none' : 'var(--text-muted)'} strokeWidth={1} />
            <title>{t(v.ok ? 'chantier.validatorOk' : 'chantier.validatorNoReceipt', { kind: v.kind })}</title>
          </g>
        );
      })}
    </g>
  );
}

/** The frise: lanes, beads and robots, sized to the box it is given. */
export default function ChantierBoard({ view, selected, onSelect, onCommit, laneTitle, laneSub, t, dense = false, mail, milestones = [], hideKinds, safePoints = [], onLane }: BoardProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(FALLBACK_W);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) setWidth(Math.round(w)); // an unmeasured box keeps the last real width
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const maxRobots = Math.min(MAX_ROBOTS, Math.max(1, ...view.lanes.map(l => l.sessions.length)));
  const robotsW = 24 + maxRobots * ROBOT_STEP;
  const lineW = Math.max(120, width - LABEL_W - robotsW - 8);
  const x0 = LABEL_W;
  // Each lane's top and height: a robot needs the full height, a lane of beads alone does not.
  const laneH = (lane: Lane) => (dense && lane.sessions.length === 0 ? DENSE_LANE_H : LANE_H);
  const tops: number[] = [];
  let bottom = AXIS_H;
  for (const lane of view.lanes) { tops.push(bottom); bottom += laneH(lane); }
  const laneMid = (i: number) => (tops[i] ?? AXIS_H) + laneH(view.lanes[i] as Lane) / 2;
  const height = bottom + 4;
  const hours = Math.round((view.to - view.from) / 3_600_000);
  const ticks = [0.25, 0.5, 0.75].map(r => view.from + r * (view.to - view.from));
  // Past a day, an hour alone does not say which day: the weekday comes with it.
  const clock = (ms: number) => (hours > 24
    ? new Date(ms).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

  // Where each drawn robot stands, and what each session is called, for the
  // ties and the « laid by » of a bead. A session past MAX_ROBOTS on its lane
  // has a name but no place: its beads light up, without a tie.
  const robotAt = new Map<string, { cx: number; cy: number }>();
  const names = new Map<string, string>();
  view.lanes.forEach((lane, i) => lane.sessions.forEach((s, j) => {
    names.set(s.input.session, s.input.title || s.input.session);
    if (j < MAX_ROBOTS) robotAt.set(s.input.session, { cx: x0 + lineW + 24 + j * ROBOT_STEP, cy: laneMid(i) });
  }));
  const nameOf = (id: string) => names.get(id) ?? id.slice(0, 8);
  const laidBy = (c: LaneCommit) => {
    if (c.recordedBy.length === 1) return ` · ${t('chantier.laidBy', { name: nameOf(c.recordedBy[0] as string) })}`;
    if (c.recordedBy.length > 1) return ` · ${t('chantier.laidByMany', { n: c.recordedBy.length })}`;
    return '';
  };
  const ties = selected === null ? [] : view.lanes.flatMap((lane, i) => lane.commits
    .filter(c => c.recordedBy.includes(selected))
    .map(c => ({ sha: c.sha, x: x0 + xOf(c.at, view.from, view.to, lineW), y: laneMid(i) })));
  const selectedAt = selected === null ? undefined : robotAt.get(selected);

  return (
    // Never shrunk by the column it sits in: sixty lanes scroll, they are not squashed.
    <div ref={boxRef} style={{ width: '100%', flexShrink: 0 }}>
      <style>{CSS}</style>
      <svg width={width} height={height} role="group" aria-label={t('chantier.boardLabel', { lanes: view.lanes.length, hours })}
        data-testid="chantier-board" style={{ display: 'block' }}>
        <text x={x0} y={14} fontSize={10.5} fill="var(--text-muted)">-{hours} {t('cockpit.unit.h')}</text>
        {ticks.map(at => (
          <g key={at}>
            <line x1={x0 + xOf(at, view.from, view.to, lineW)} y1={AXIS_H - 4} x2={x0 + xOf(at, view.from, view.to, lineW)} y2={height}
              stroke="var(--border-subtle)" strokeWidth={1} />
            <text x={x0 + xOf(at, view.from, view.to, lineW) - 14} y={14} fontSize={10.5} fill="var(--text-muted)">{clock(at)}</text>
          </g>
        ))}
        <line x1={x0 + lineW} y1={AXIS_H - 4} x2={x0 + lineW} y2={height} stroke="var(--accent-warning)" strokeDasharray="3 3" />
        <text x={x0 + lineW - 40} y={14} fontSize={10.5} fill="var(--accent-warning-text)">{t('chantier.now')}</text>
        {/* The agents' milestones inside the window (§21): a named line; the ones ahead are listed by the widget. */}
        {milestones.filter(m => m.at >= view.from && m.at <= view.to).map(m => {
          const mx = x0 + xOf(m.at, view.from, view.to, lineW);
          return (
            <g key={`${m.at}-${m.label}`} data-testid="chantier-milestone">
              <line x1={mx} y1={AXIS_H - 6} x2={mx} y2={height} stroke="var(--accent-violet)" strokeWidth={1.2} strokeDasharray="5 3" />
              <path d={`M ${mx} ${AXIS_H - 14} l 7 3 l -7 3 z`} fill="var(--accent-violet)" />
              <title>{m.label}</title>
            </g>
          );
        })}

        {view.lanes.map((lane, i) => (
          <BoardLane key={lane.zone.key} clock={clock} h={laneH(lane)} hideKinds={hideKinds} laidBy={laidBy} lane={lane}
            laneSub={laneSub} laneTitle={laneTitle} lineW={lineW} mail={mail} onCommit={onCommit} onLane={onLane} onSelect={onSelect}
            safePoints={safePoints} selected={selected} t={t} view={view} width={width} x0={x0} y={tops[i] ?? AXIS_H} />
        ))}
        {selectedAt && selected !== null && ties.map(tie => (
          <line key={tie.sha} data-testid="chantier-tie" x1={tie.x} y1={tie.y} x2={selectedAt.cx - 10} y2={selectedAt.cy}
            stroke={sessionAccent(selected)} strokeWidth={1} strokeDasharray="3 3" opacity={0.7} pointerEvents="none" />
        ))}
      </svg>
    </div>
  );
}


/** The mailbox on a robot (§20): the envelope that waits sits on its shoulder; a motion plays once, keyed so a new one restarts it. */
function RobotMail({ cx, cy, fx, pending, t }: { cx: number; cy: number; fx: MailFx | null; pending: number; t: T }) {
  return (
    <g data-testid="chantier-mail" data-mail-pending={pending} data-mail-fx={fx ?? ''}>
      <g key={fx ?? 'still'} className={`chantier-mail ${fx === 'out' ? 'chantier-mail-out' : fx === 'in' ? 'chantier-mail-in' : fx === 'read' ? 'chantier-mail-read' : 'chantier-mail-wait'}`}>
        <Envelope x={cx + 10} y={cy - 13} />
      </g>
      {pending > 1 && <text x={cx + 16} y={cy - 15} fontSize={8.5} fill="var(--accent-warning-text)">{pending}</text>}
      <title>{pending > 0 ? t(pending === 1 ? 'chantier.mail.robotPendingOne' : 'chantier.mail.robotPending', { n: pending }) : t(`chantier.mail.fx.${fx ?? 'out'}`)}</title>
    </g>
  );
}

/** One lane: its band, its title and line under it, its beads, the family ties and its robots. */
function BoardLane({ clock, h, hideKinds, laidBy, lane, laneSub, laneTitle, lineW, mail, onCommit, onLane, onSelect, safePoints, selected, t, view, width, x0, y }: {
  clock: (ms: number) => string;
  h: number;
  hideKinds: ReadonlySet<BeadKind> | undefined;
  laidBy: (c: LaneCommit) => string;
  lane: Lane;
  laneSub: (lane: Lane) => string;
  laneTitle: (lane: Lane) => string;
  lineW: number;
  mail: BoardProps['mail'];
  onCommit: BoardProps['onCommit'];
  onLane: BoardProps['onLane'];
  onSelect: BoardProps['onSelect'];
  safePoints: readonly SafePoint[];
  selected: string | null;
  t: T;
  view: TimelineView;
  width: number;
  x0: number;
  y: number;
}) {
  const cy = y + h / 2;
  const crowd = lane.crowd !== null;
  const shown = lane.sessions.slice(0, MAX_ROBOTS);
  const shownAt = new Map(shown.map((s, j) => [s.input.session, j]));
  return (
    <g data-testid={`chantier-lane-${lane.zone.key}`} data-crowd={crowd} data-height={h}>
      <rect x={1} y={y + 3} width={width - 2} height={h - 6} rx={8}
        fill={crowd ? 'var(--accent-danger-bg)' : 'color-mix(in srgb, var(--text-primary) 4%, transparent)'}
        stroke={crowd ? 'var(--accent-danger-border)' : 'none'} />
      {lane.custom?.color && <rect data-testid="chantier-zone-color" x={1} y={y + 3} width={4} height={h - 6} rx={2} fill={lane.custom.color} />}
      <LaneTitle cy={cy} lane={lane} laneTitle={laneTitle} onLane={onLane} />
      <text x={10} y={cy + 12} fontSize={10.5} fill={crowd ? 'var(--accent-danger-text)' : 'var(--text-muted)'}>
        {crowd ? t('chantier.crowdShort', { n: lane.crowd?.sessions.length ?? 0 })
          : lane.hiddenButOpen ? t('chantier.view.hiddenButOpen')
          : lane.custom?.note ? (lane.custom.note.length > 30 ? `« ${lane.custom.note.slice(0, 29)}… »` : `« ${lane.custom.note} »`)
          : laneSub(lane)}
      </text>
      <line x1={x0} y1={cy} x2={x0 + lineW} y2={cy} stroke="var(--border-subtle)" strokeWidth={2} />
      {lane.commits.filter(c => !hideKinds?.has(beadKind(c.type))).map(c => (
        <LaneBead key={c.sha} c={c} clock={clock} cy={cy} laidBy={laidBy} lineW={lineW} onCommit={onCommit}
          safePoints={safePoints} selected={selected} t={t} view={view} x0={x0} />
      ))}
      {shown.map((s, j) => {
        // The tie to the robot that started it, drawn under the robots (§16).
        const pj = s.parent !== null ? shownAt.get(s.parent) : undefined;
        if (pj === undefined) return null;
        const xp = x0 + lineW + 24 + pj * ROBOT_STEP;
        const xc = x0 + lineW + 24 + j * ROBOT_STEP;
        return (
          <path key={`tie-${s.input.session}`} data-testid="chantier-family-tie" data-child={s.input.session}
            d={`M ${xp} ${cy + 12} V ${cy + 20} H ${xc} V ${cy + 12}`} fill="none"
            stroke="var(--text-muted)" strokeWidth={1} opacity={0.8} pointerEvents="none" />
        );
      })}
      {shown.map((s, j) => (
        <RobotGroup key={s.input.session} s={s} cx={x0 + lineW + 24 + j * ROBOT_STEP} cy={cy}
          nested={s.parent !== null && shownAt.has(s.parent)}
          pending={mail?.pending.get(s.input.session) ?? 0} fx={mail?.fx.get(s.input.session) ?? null} clock={clock}
          selected={selected === s.input.session} onSelect={onSelect} t={t} />
      ))}
      {lane.sessions.length > MAX_ROBOTS && (
        <text x={x0 + lineW + 16 + MAX_ROBOTS * ROBOT_STEP} y={cy + 4} fontSize={10.5} fill="var(--text-muted)">
          +{lane.sessions.length - MAX_ROBOTS}
        </text>
      )}
    </g>
  );
}

/** A lane's name: pressed, its note and plan open; the plan's progress beside it. */
function LaneTitle({ cy, lane, laneTitle, onLane }: { cy: number; lane: Lane; laneTitle: (lane: Lane) => string; onLane: BoardProps['onLane'] }) {
  return (
    <text x={10} y={cy - 3} fontSize={12.5} fill="var(--text-primary)" data-testid="chantier-zone-title"
      role={onLane ? 'button' : undefined} tabIndex={onLane ? 0 : undefined} style={onLane ? { cursor: 'pointer' } : undefined}
      onClick={onLane ? () => onLane(lane.zone.key) : undefined}
      onKeyDown={onLane ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onLane(lane.zone.key); } } : undefined}>
      {laneTitle(lane).length > 24 ? `${laneTitle(lane).slice(0, 23)}…` : laneTitle(lane)}
      {/* The plan's progress as the agents declare it; no plan = nothing, never 0/0 (§21.3). */}
      {(() => {
        const p = planProgress(lane.custom?.plan ?? []);
        return p ? <tspan data-testid="chantier-plan-progress" dx={6} fontSize={10.5} fill="var(--accent-success-text)">{`${p.done}/${p.total}`}</tspan> : null;
      })()}
      <title>{`${laneTitle(lane)} · ${lane.keys.join(', ')}`}</title>
    </text>
  );
}

/** A commit as a bead: its kind, who laid it, whether it is lit, and its safe-point flag. */
function LaneBead({ c, clock, cy, laidBy, lineW, onCommit, safePoints, selected, t, view, x0 }: {
  c: LaneCommit;
  clock: (ms: number) => string;
  cy: number;
  laidBy: (c: LaneCommit) => string;
  lineW: number;
  onCommit: BoardProps['onCommit'];
  safePoints: readonly SafePoint[];
  selected: string | null;
  t: T;
  view: TimelineView;
  x0: number;
}) {
  const kind = beadKind(c.type);
  const safe = safePointOf(c.sha, safePoints);
  const label = `${clock(c.at)} · ${c.subject}${c.onHead ? '' : ` · ${t('chantier.offHead')}`}${laidBy(c)}${safe ? ` · ${t('chantier.view.safePoint', { label: safe.label })}` : ''}`;
  const bx = x0 + xOf(c.at, view.from, view.to, lineW);
  const author = c.recordedBy.length === 1 ? (c.recordedBy[0] as string) : null;
  const lit = selected !== null && c.recordedBy.includes(selected);
  return (
    <g data-testid="chantier-bead" data-kind={kind} data-recorded-by={c.recordedBy.join(' ')} data-author={author ?? ''}
      data-lit={lit} opacity={selected !== null && !lit ? 0.3 : 1}
      style={{ cursor: 'pointer' }} onClick={() => onCommit(label, c.recordedBy)}>
      <title>{label}</title>
      {author !== null && (
        <circle cx={bx} cy={cy} r={lit ? 9 : 8} fill="none" stroke={sessionAccent(author)} strokeWidth={lit ? 2.4 : 1.6} />
      )}
      {c.recordedBy.length > 1 && (
        <circle cx={bx} cy={cy} r={8} fill="none" stroke="var(--text-muted)" strokeWidth={1.2} strokeDasharray="2 2" />
      )}
      <circle cx={bx} cy={cy} r={5}
        fill={c.onHead ? BEAD_FILL[kind] : 'none'} stroke={c.onHead ? 'var(--bg-panel)' : BEAD_FILL[kind]}
        strokeWidth={c.onHead ? 1.5 : 2} />
      {/* A safe point: a flag on its pole, a shape and not a colour, so it reads apart from the kinds (§21.3). */}
      {safe && (
        <g data-testid="chantier-safe-point">
          <line x1={bx} y1={cy - 6} x2={bx} y2={cy - 19} stroke="var(--accent-success-text)" strokeWidth={1.4} />
          <path d={`M ${bx} ${cy - 19} l 8 3 l -8 3 z`} fill="var(--accent-success-text)" />
        </g>
      )}
    </g>
  );
}
