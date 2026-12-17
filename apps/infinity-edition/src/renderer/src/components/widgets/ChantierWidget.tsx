// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget — the last day of development on one frise (doc 158).
 *
 * One line per ZONE (an architecture doc, or the folder a session writes in),
 * the commits as beads coloured by kind, and every coding session as a robot
 * on the line it works in, with its validators beside it. Coding-session
 * cards are never drawn on the board (chantierAbsorb, doc 158 §11): the robot
 * carries what the card carried — the attention, the mail, the reply — and,
 * since the finished-cards dock went with them, « free the memory » too. A bead knows which robot laid it when the commit line git printed is
 * in that session's transcript (doc 158 §10); pressing the bead opens that
 * robot.
 *
 * @module widgets/ChantierWidget
 */
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { FoldVertical, Loader2, Mail, RefreshCw, SlidersHorizontal, UnfoldVertical, X } from 'lucide-react';
import WidgetShell from './WidgetShell';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';
import { formatElapsed } from '../../lib/formatElapsed';
import { CHOSEN_GREEN, glassBtn, planIconBtn } from '../ui/planDialogStyles';
import ReplyBox from '../canvas/cockpit/ReplyBox';
import { releaseCardAttention } from '../canvas/cockpit/cardAttention';
import ChantierBoard from './chantier/ChantierBoard';
import {
  readUnfolded, readWindowHours, storedWindowHours, useChantier, writeUnfolded, writeWindowHours, WINDOW_HOURS, type WindowHours,
} from './chantier/useChantier';
import { beadKind, buildTimeline, DEFAULT_MAX_LANES, type Lane, type LaneSession } from './chantier/devTimelineModel';
import { childrenOf, type LineageMap } from './chantier/devTimelineFamily';
import ChantierFar from './chantier/ChantierFar';
import { MailList } from './chantier/ChantierMail';
import ChantierViewPanel, { ZonePanel } from './chantier/ChantierViewPanel';
import { SessionTests, TestsPanel } from './chantier/ChantierTests';
import { lastRun } from './chantier/devTimelineTestRuns';
import type { ChantierRead } from './chantier/useChantier';
import { laneTitleOf, summarizeTimeline } from './chantier/devTimelineSummary';
import ChantierSummary from './chantier/ChantierSummary';
import type { BeadKindName } from './chantier/devTimelineCustom';
import { addressedTo, mailEvents, mailFx, pendingFor, senderOf, type MailFx, type MailItem, type MailRobot } from './chantier/devTimelineMail';
import FreeAgentMemory from '../canvas/cockpit/FreeAgentMemory';
import { useFarView } from '../../hooks/useFarView';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}

/**
 * The frise and, once something is pressed, its panel on the right (doc 158 §18).
 * Side by side only where both fit: under 880 px of window the panel goes under
 * the frise, as before. A container query, so the rule follows the WINDOW's
 * width, not the screen's.
 */
const LAYOUT_CSS = `
.chantier-wrap { container-type: inline-size; height: 100%; min-height: 0 }
.chantier-cols { display: flex; flex-direction: column; gap: 10px; height: 100%; min-height: 0; overflow-y: auto; padding: 8px 10px; box-sizing: border-box }
.chantier-main, .chantier-side { display: flex; flex-direction: column; gap: 8px; min-width: 0 }
@container (min-width: 880px) {
  .chantier-cols { flex-direction: row; overflow: hidden }
  .chantier-main { flex: 1 1 auto; overflow-y: auto }
  .chantier-side { flex: 0 0 320px; overflow-y: auto; padding-left: 10px; border-left: 1px solid var(--border-subtle) }
}
`;

/** The viewer chose to see the frise without the agents' settings (§21). A comfort: per viewer, try/catch. */
const RAW_VIEW_KEY = 'mnemo:chantier:rawView';
function readRawView(): boolean {
  try {
    return localStorage.getItem(RAW_VIEW_KEY) === '1';
  } catch (err) {
    console.warn('[CHANTIER] raw-view choice unreadable:', err);
    return false;
  }
}
function writeRawView(on: boolean): void {
  try {
    localStorage.setItem(RAW_VIEW_KEY, on ? '1' : '0');
  } catch (err) {
    console.warn('[CHANTIER] raw-view choice not kept:', err);
  }
}

/** How long one mail motion plays (the CSS animations last 1.4 s). */
const MAIL_FX_MS = 1_600;

/** « seen … ago » moves at this pace; nothing on the board moves faster. */
const CLOCK_MS = 30_000;

export default function ChantierWidget(props: Props) {
  const { t } = useI18n();
  const far = useFarView(props.id);
  const [windowHours, setWindowHours] = useState<WindowHours>(readWindowHours);
  // Every zone, or the first nine and the open work (doc 158 §17): the ranking never changes, only where it stops.
  const [unfolded, setUnfolded] = useState<boolean>(readUnfolded);
  const { read, sessions, sessionErrors, agents, cardless, lineage, mail, view: settings, reading, refresh } = useChantier(windowHours);
  // The human's last word on the agents' settings, without writing the file: per viewer (§21).
  const [rawView, setRawView] = useState<boolean>(readRawView);
  const chooseRaw = (on: boolean) => { setRawView(on); writeRawView(on); };
  const custom = !rawView && settings.k === 'ok' ? settings.view : null;
  const [viewOpen, setViewOpen] = useState(false);
  // A lane whose name was pressed: its note and plan in the right panel (§21.3).
  const [zoneOpen, setZoneOpen] = useState<string | null>(null);
  // The sessions whose last test run is red, in the right panel (§22).
  const [testsOpen, setTestsOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [selected, setSelected] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // The whole mailbox in the right panel, opened from its chip (doc 158 §20).
  const [mailOpen, setMailOpen] = useState(false);
  // The mail motions playing right now, per robot, and the read they were measured against.
  const [fx, setFx] = useState<ReadonlyMap<string, MailFx>>(new Map());
  const prevMail = useRef<MailItem[] | null>(null);
  const robotsRef = useRef<MailRobot[]>([]);
  const fxTimer = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const units = { s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d') };
  const ago = (at: number | null) => (at === null ? t('chantier.neverSeen') : t('cockpit.seenAgo', { delay: formatElapsed(now - at, units) }));
  // A count of one reads its singular string, `<key>One` (the house's way, chat.sourcesUsedOne).
  const tn = (key: string, n: number, vars: Record<string, string | number> = {}) => t(n === 1 ? `${key}One` : key, { ...vars, n });

  // The axis spans what main READ, never what was asked: a main that clamps the
  // window must not get a week-long axis over a day of beads.
  const readHours = read.k === 'ready' && typeof read.windowHours === 'number' ? read.windowHours : windowHours;
  const timelineInput = useMemo(() => ({
    commits: read.k === 'ready' ? read.commits : [],
    sessions,
    docTitles: read.k === 'ready' ? read.docTitles : {},
    now,
    windowMs: readHours * 3_600_000,
    lineage,
    custom,
  }), [read, sessions, now, readHours, lineage, custom]);
  const view = useMemo(() => buildTimeline({
    ...timelineInput, maxLanes: unfolded ? Number.POSITIVE_INFINITY : DEFAULT_MAX_LANES,
  }), [timelineInput, unfolded]);
  // The summary reads EVERY zone, folded or not: the door says the same (§23).
  const summary = useMemo(() => {
    const full = unfolded ? view : buildTimeline({ ...timelineInput, maxLanes: Number.POSITIVE_INFINITY });
    return summarizeTimeline(full, mail, lane => laneTitleOf(lane, t));
  }, [view, timelineInput, unfolded, mail, t]);

  // The agents may suggest the window; the person's own choice, once made, wins (§21).
  const suggested = custom?.window ?? null;
  useEffect(function adoptSuggestedWindow() {
    if (suggested !== null && storedWindowHours() === null) setWindowHours(suggested);
  }, [suggested]);
  const hideKinds = useMemo(() => new Set<BeadKindName>(custom?.beads.hide ?? []), [custom]);
  const beadName = (k: BeadKindName) => custom?.beads.names[k] ?? t(`chantier.bead.${k}`);
  const chooseWindow = (h: WindowHours) => { setWindowHours(h); writeWindowHours(h); };
  const chooseUnfolded = (on: boolean) => { setUnfolded(on); writeUnfolded(on); };
  // Offered only when it changes the board: lanes folded away, or more lanes than the fold keeps.
  const canFold = unfolded && view.lanes.length > DEFAULT_MAX_LANES;
  const foldToggle = view.hiddenLanes > 0 || canFold;
  const lanesBtn = { ...glassBtn, alignSelf: 'flex-start', fontSize: 11, padding: '2px 8px', color: 'var(--text-muted)' } as const;

  const laneTitle = (lane: Lane) => laneTitleOf(lane, t);
  const laneSub = (lane: Lane) => (lane.zone.kind === 'doc' ? t('chantier.laneDoc', { n: lane.zone.doc ?? 0 }) : t(`chantier.kind.${lane.zone.kind}`));

  const all = view.lanes.flatMap(l => l.sessions.map(s => ({ lane: l, s })));
  // A session's name: its title on the board, else the one the desktop app recorded (§16).
  const nameOf = (id: string) => all.find(e => e.s.input.session === id)?.s.input.title
    || lineage?.get(id)?.title || id.slice(0, 8);
  const picked = all.find(e => e.s.input.session === selected) ?? null;
  const robots: MailRobot[] = all.map(e => ({ session: e.s.input.session, title: e.s.input.title }));
  robotsRef.current = robots;
  const pending = pendingByRobot(mail, robots);
  const pendingTotal = [...pending.values()].reduce((a, b) => a + b, 0);
  // The sessions whose LAST run is red (§22): a red followed by a green is not one.
  const redSessions = redSessionsOf(all);
  const mailAgo = (at: number | null) => (at === null ? '—' : t('chantier.mail.ago', { delay: formatElapsed(now - at, units) }));

  // Two reads compared: what was sent, what was put in front of its robot. The first read moves nothing.
  // 🪤 The timer lives in a ref, not in this effect's cleanup: a read that brings no event
  // would otherwise cancel the running one, and its envelope would stay mid-motion for good.
  useEffect(function playMailMotions() {
    if (mail === null) return;
    const events = mailEvents(prevMail.current, mail);
    prevMail.current = mail;
    if (events.length === 0) return;
    setFx(mailFx(events, mail, robotsRef.current));
    if (fxTimer.current !== null) window.clearTimeout(fxTimer.current);
    fxTimer.current = window.setTimeout(() => { fxTimer.current = null; setFx(new Map()); }, MAIL_FX_MS);
  }, [mail]);
  useEffect(() => () => { if (fxTimer.current !== null) window.clearTimeout(fxTimer.current); }, []);

  const select = (session: string) => {
    setSelected(cur => (cur === session ? null : session));
    setInfo(null);
    setMailOpen(false);
    setViewOpen(false);
    setZoneOpen(null);
    setTestsOpen(false);
    const hit = all.find(e => e.s.input.session === session);
    // The card used to take the press that stops the taskbar flash; the robot takes it now.
    if (hit?.s.input.attention) releaseCardAttention(hit.s.input.sourceId);
  };
  // The panel's ✕: nothing pressed any more, the frise takes the whole width back.
  const closeSide = () => { setSelected(null); setInfo(null); setMailOpen(false); setViewOpen(false); setZoneOpen(null); setTestsOpen(false); };
  const openMail = () => { setSelected(null); setInfo(null); setViewOpen(false); setZoneOpen(null); setTestsOpen(false); setMailOpen(true); };
  const openView = () => { setSelected(null); setInfo(null); setMailOpen(false); setZoneOpen(null); setTestsOpen(false); setViewOpen(v => !v); };
  const openTests = () => { setSelected(null); setInfo(null); setMailOpen(false); setViewOpen(false); setZoneOpen(null); setTestsOpen(true); };
  const openZone = (key: string) => {
    setSelected(null); setInfo(null); setMailOpen(false); setViewOpen(false); setTestsOpen(false);
    setZoneOpen(cur => (cur === key ? null : key));
  };
  // A bead opens the robot that laid it — only when ONE session recorded it,
  // and without the robot's press: the flash stops on the robot, not here.
  const pickCommit = (text: string, recordedBy: readonly string[]) => {
    setInfo(text);
    setMailOpen(false);
    setViewOpen(false);
    setZoneOpen(null);
    setTestsOpen(false);
    const author = recordedBy.length === 1 ? recordedBy[0] : undefined;
    if (author !== undefined && all.some(e => e.s.input.session === author)) setSelected(author);
  };

  const stats = {
    zones: view.lanes.length,
    commits: view.commitCount,
    live: all.filter(e => e.s.status === 'live').length,
    waiting: all.filter(e => e.s.status === 'waiting').length,
    crowds: view.lanes.filter(l => l.crowd !== null).length,
  };
  // The robots past ChantierBoard's MAX_ROBOTS (5), grouped under the lane they belong to:
  // loose under the folded-lanes line, their titles read as the folded zones' names.
  const overflow = view.lanes.filter(l => l.sessions.length > 5).map(l => ({ lane: l, rest: l.sessions.slice(5) }));

  let body = plainBody({ far, read, readHours, sessions, stats, t, view });
  if (body === null) {
    const zoneLane = zoneOpen === null ? null : view.lanes.find(l => l.zone.key === zoneOpen) ?? null;
    // Something pressed takes the panel; with nothing pressed, the panel is the summary (§23).
    const pressed = picked !== null || info !== null || mailOpen || viewOpen || zoneLane !== null || testsOpen;
    const beadsHidden = beadsHiddenOf(view, hideKinds);
    const ahead = milestonesAhead(custom, view);
    body = (
      <div className="chantier-wrap">
        <style>{LAYOUT_CSS}</style>
        <div className="chantier-cols">
        <div className="chantier-main" data-testid="chantier-main">
        <ChantierStats beadName={beadName} beadsHidden={beadsHidden} custom={custom} hideKinds={hideKinds} mail={mail} now={now} openMail={openMail} openTests={openTests} pendingTotal={pendingTotal} read={read} redSessions={redSessions} stats={stats} t={t} tn={tn} units={units} view={view} />
        {read.k === 'error' && <div role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('chantier.readFailed', { code: read.code })}</div>}
        {read.k === 'ready' && Object.entries(read.gitErrors).map(([tree, code]) => (
          <div key={tree} role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('chantier.gitFailed', { tree, code })}</div>
        ))}
        <ChantierBoard view={view} selected={selected} onSelect={select} onCommit={pickCommit}
          laneTitle={laneTitle} laneSub={laneSub} t={t} dense={unfolded} mail={{ pending, fx }}
          milestones={custom?.milestones} hideKinds={hideKinds} safePoints={custom?.safePoints} onLane={openZone} />
        <ChantierMainFoot agents={agents} ahead={ahead} canFold={canFold} chooseUnfolded={chooseUnfolded} laneTitle={laneTitle} lanesBtn={lanesBtn} now={now} overflow={overflow} read={read} select={select} stats={stats} t={t} tn={tn} units={units} view={view} />
        </div>
        {/* What was pressed opens BESIDE the robots, on the right (doc 158 §18): at the foot
            of a long frise it was a screen away from the robot it describes. */}
        <ChantierSide ago={ago} all={all} cardless={cardless} chooseRaw={chooseRaw} closeSide={closeSide} custom={custom} info={info} laneTitle={laneTitle} lineage={lineage} mail={mail} mailAgo={mailAgo} mailOpen={mailOpen} nameOf={nameOf} openMail={openMail} openTests={openTests} openZone={openZone} picked={picked} pressed={pressed} rawView={rawView} read={read} redSessions={redSessions} refresh={refresh} robots={robots} select={select} sessionErrors={sessionErrors} settings={settings} summary={summary} t={t} testsOpen={testsOpen} tn={tn} view={view} viewOpen={viewOpen} zoneLane={zoneLane} />
        </div>
      </div>
    );
  }

  return (
    <WidgetShell
      {...props}
      icon="⚒"
      title={t('chantier.title').toUpperCase()}
      initW={780}
      initH={520}
      minW={480}
      minH={300}
      canResize
      // From far away the window says who waits for you, who is here, and where two hands meet.
      hasFarView
      headerActions={(
        <ChantierHeaderActions chooseUnfolded={chooseUnfolded} chooseWindow={chooseWindow} custom={custom} foldToggle={foldToggle} openView={openView} read={read} reading={reading} refresh={refresh} settings={settings} t={t} unfolded={unfolded} viewOpen={viewOpen} windowHours={windowHours} />
      )}
    >
      {body}
    </WidgetShell>
  );
}


type Chantier = ReturnType<typeof useChantier>;
type ChantierCustom = Extract<Chantier['view'], { k: 'ok' }>['view'] | null;
type Timeline = ReturnType<typeof buildTimeline>;
type Milestone = NonNullable<NonNullable<ChantierCustom>['milestones']>[number];
type RedSession = Parameters<typeof TestsPanel>[0]['sessions'][number];
type Units = Parameters<typeof formatElapsed>[1];
type Tr = (key: string, vars?: Record<string, string | number>) => string;
type Tn = (key: string, n: number, vars?: Record<string, string | number>) => string;
interface ChantierStatsCounts { zones: number; commits: number; live: number; waiting: number; crowds: number }

/** Mail put in front of each robot and not yet taken, per session; none when the box is not read. */
function pendingByRobot(mail: MailItem[] | null, robots: readonly MailRobot[]): Map<string, number> {
  const pending = new Map<string, number>();
  if (mail !== null) {
    for (const r of robots) {
      const n = pendingFor(mail, r).length;
      if (n > 0) pending.set(r.session, n);
    }
  }
  return pending;
}

/** The bodies that are not the board: far away, loading, failed, empty. Null when the board is drawn. */
function plainBody({ far, read, readHours, sessions, stats, t, view }: {
  far: boolean; read: ChantierRead; readHours: number; sessions: Chantier['sessions'];
  stats: ChantierStatsCounts; t: Tr; view: Timeline;
}): ReactNode {
  if (far) {
    // Crowds and commits come from what main read: unknown until it answered, never a zero.
    return (
      <ChantierFar
        counts={{ waiting: stats.waiting, live: stats.live, crowds: read.k === 'ready' ? stats.crowds : null, commits: read.k === 'ready' ? view.commitCount : null }}
        error={read.k === 'error' ? read.code : null}
        t={t}
      />
    );
  } else if (read.k === 'loading' && sessions.length === 0) {
    return <div style={{ padding: 16, fontSize: 12, color: 'var(--text-muted)' }}><Loader2 size={12} className="mnemo-spin" /> {t('chantier.loading')}</div>;
  } else if (read.k === 'error' && sessions.length === 0) {
    return <div role="alert" data-testid="chantier-error" style={{ padding: 16, fontSize: 12, color: 'var(--accent-danger)' }}>{t('chantier.readFailed', { code: read.code })}</div>;
  } else if (view.lanes.length === 0) {
    return <div data-testid="chantier-empty" style={{ padding: 16, fontSize: 12, color: 'var(--text-muted)' }}>{t('chantier.empty', { hours: readHours })}</div>;
  }
  return null;
}

/** The sessions whose LAST test run is red (§22). */
function redSessionsOf(all: Array<{ lane: Lane; s: LaneSession }>): RedSession[] {
  return all
    .filter(e => lastRun(e.s.input.read?.tests)?.outcome === 'red')
    .map(e => ({ session: e.s.input.session, name: e.s.input.title || e.s.input.session.slice(0, 8), runs: e.s.input.read?.tests ?? [] }));
}

/** How many beads the agents' settings hide on the board. */
function beadsHiddenOf(view: Timeline, hideKinds: Set<BeadKindName>): number {
  return hideKinds.size === 0 ? 0
    : view.lanes.reduce((n, l) => n + l.commits.filter(c => hideKinds.has(beadKind(c.type))).length, 0);
}

/** The next three milestones past the axis: it stops at now, so they are said under it (§21). */
function milestonesAhead(custom: ChantierCustom, view: Timeline): Milestone[] {
  return (custom?.milestones ?? []).filter(m => m.at > view.to).sort((a, b) => a.at - b.at).slice(0, 3);
}


/** The counters line over the frise, and the bead legend. */
function ChantierStats({ beadName, beadsHidden, custom, hideKinds, mail, now, openMail, openTests, pendingTotal, read, redSessions, stats, t, tn, units, view }: {
  beadName: (k: BeadKindName) => string;
  beadsHidden: number;
  custom: ChantierCustom;
  hideKinds: Set<BeadKindName>;
  mail: MailItem[] | null;
  now: number;
  openMail: () => void;
  openTests: () => void;
  pendingTotal: number;
  read: ChantierRead;
  redSessions: RedSession[];
  stats: ChantierStatsCounts;
  t: Tr;
  tn: Tn;
  units: Units;
  view: Timeline;
}) {
  return (
    <div data-testid="chantier-stats" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11, color: 'var(--text-secondary)' }}>
      <span>{tn('chantier.statZones', stats.zones)}</span>
      <span data-testid="chantier-stat-commits">
        {read.k === 'ready' && read.commitsCapped === true
          ? t('chantier.statCommitsFloor', { n: stats.commits })
          : tn('chantier.statCommits', stats.commits)}
        {beadsHidden > 0 && ` · ${tn('chantier.view.beadsHidden', beadsHidden)}`}
      </span>
      {/* Simple mode (§21.3): the git counters a person who does not read git has no use for are left out. */}
      {!custom?.simple && view.commitCount > 0 && <span data-testid="chantier-stat-linked">{tn('chantier.statLinked', view.linked, { total: view.commitCount })}</span>}
      {!custom?.simple && view.ambiguous > 0 && <span>{tn('chantier.statAmbiguous', view.ambiguous)}</span>}
      <span>{tn('chantier.statLive', stats.live)}</span>
      {redSessions.length > 0 && (
        <button type="button" data-testid="chantier-tests-chip" onClick={openTests}
          style={{ ...glassBtn, fontSize: 11, padding: '1px 8px', color: 'var(--accent-danger-text)', borderColor: 'var(--accent-danger-border)' }}>
          ✗ {tn('chantier.tests.chip', redSessions.length)}
        </button>
      )}
      {mail !== null && (
        <button type="button" data-testid="chantier-mail-chip" onClick={openMail}
          style={{ ...glassBtn, fontSize: 11, padding: '1px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Mail size={11} />
          {tn('chantier.mail.chip', mail.length)}
          {pendingTotal > 0 && <span style={{ color: 'var(--accent-warning-text)' }}>· {tn('chantier.mail.chipPending', pendingTotal)}</span>}
        </button>
      )}
      {read.k === 'ready' && <span data-testid="chantier-read-at">{t('chantier.readAgo', { delay: formatElapsed(now - read.readAt, units) })}</span>}
      {stats.waiting > 0 && <span style={{ color: 'var(--accent-warning-text)' }}>{tn('chantier.statWaiting', stats.waiting)}</span>}
      {stats.crowds > 0 && <span style={{ color: 'var(--accent-danger-text)' }}>{tn('chantier.statCrowd', stats.crowds)}</span>}
      <span style={{ flex: 1 }} />
      {(['feat', 'fix', 'perf', 'other'] as const).filter(k => !hideKinds.has(k)).map(k => (
        <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: `var(${k === 'feat' ? '--accent-success-text' : k === 'fix' ? '--accent-warning' : k === 'perf' ? '--accent-info' : '--text-muted'})` }} />
          {beadName(k)}
        </span>
      ))}
    </div>
  );
}

/** Under the frise: the milestones ahead, the folded lanes, the overflowing robots, « free the memory ». */
function ChantierMainFoot({ agents, ahead, canFold, chooseUnfolded, laneTitle, lanesBtn, now, overflow, read, select, stats, t, tn, units, view }: {
  agents: Chantier['agents'];
  ahead: Milestone[];
  canFold: boolean;
  chooseUnfolded: (on: boolean) => void;
  laneTitle: (lane: Lane) => string;
  lanesBtn: CSSProperties;
  now: number;
  overflow: Array<{ lane: Lane; rest: LaneSession[] }>;
  read: ChantierRead;
  select: (session: string) => void;
  stats: ChantierStatsCounts;
  t: Tr;
  tn: Tn;
  units: Units;
  view: Timeline;
}) {
  return (
    <>
      {/* The milestones ahead: the axis stops at now, so they are said under it (§21). */}
      {ahead.map(m => (
        <span key={`${m.at}-${m.label}`} data-testid="chantier-milestone-ahead" style={{ fontSize: 11, color: 'var(--accent-violet)' }}>
          {t('chantier.view.ahead', { label: m.label, delay: formatElapsed(m.at - now, units) })}
        </span>
      ))}
      {view.hiddenByView > 0 && (
        <span data-testid="chantier-hidden-by-view" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{tn('chantier.view.hiddenZones', view.hiddenByView)}</span>
      )}
      {/* The folded count IS the button that unfolds; unfolded, the same place folds back. */}
      {view.hiddenLanes > 0 && (
        <button type="button" data-testid="chantier-unfold" onClick={() => chooseUnfolded(true)}
          style={lanesBtn}>
          <UnfoldVertical size={12} />
          {tn('chantier.hiddenLanes', view.hiddenLanes)} · {t('chantier.lanes.unfold')}
        </button>
      )}
      {canFold && (
        <button type="button" data-testid="chantier-fold" onClick={() => chooseUnfolded(false)}
          style={lanesBtn}>
          <FoldVertical size={12} />
          {t('chantier.lanes.fold')}
        </button>
      )}
      {read.k === 'ready' && read.discoveredCapped === true && (
        <span data-testid="chantier-discovered-capped" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('chantier.discoveredCapped')}</span>
      )}
      {overflow.map(({ lane, rest }) => (
        <div key={lane.zone.key} data-testid="chantier-overflow" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('chantier.overflow', { n: rest.length, lane: laneTitle(lane) })}</span>
          {rest.map(s => (
            <button key={s.input.session} type="button" onClick={() => select(s.input.session)} style={{ ...glassBtn, fontSize: 11, padding: '2px 8px' }}>
              {s.input.title || s.input.session}
            </button>
          ))}
        </div>
      ))}
      {/* The cards' dock is gone, and « free the memory » lived at its foot (doc 110 §13.1). */}
      {/* …and never under a robot seen in the last minutes: a cardless session is
          counted by no card, so the dock's rule alone would offer to stop it. */}
      {agents.working === 0 && stats.live === 0 && <FreeAgentMemory waiting={agents.waiting} fs={11} />}
    </>
  );
}

/** The right panel: what was pressed, or the summary when nothing is (doc 158 §18, §23). */
function ChantierSide({ ago, all, cardless, chooseRaw, closeSide, custom, info, laneTitle, lineage, mail, mailAgo, mailOpen, nameOf, openMail, openTests, openZone, picked, pressed, rawView, read, redSessions, refresh, robots, select, sessionErrors, settings, summary, t, testsOpen, tn, view, viewOpen, zoneLane }: {
  ago: (at: number | null) => string;
  all: Array<{ lane: Lane; s: LaneSession }>;
  cardless: Chantier['cardless'];
  chooseRaw: (on: boolean) => void;
  closeSide: () => void;
  custom: ChantierCustom;
  info: string | null;
  laneTitle: (lane: Lane) => string;
  lineage: Chantier['lineage'];
  mail: MailItem[] | null;
  mailAgo: (at: number | null) => string;
  mailOpen: boolean;
  nameOf: (id: string) => string;
  openMail: () => void;
  openTests: () => void;
  openZone: (key: string) => void;
  picked: { lane: Lane; s: LaneSession } | null;
  pressed: boolean;
  rawView: boolean;
  read: ChantierRead;
  redSessions: RedSession[];
  refresh: () => void;
  robots: MailRobot[];
  select: (session: string) => void;
  sessionErrors: Record<string, string>;
  settings: Chantier['view'];
  summary: ReturnType<typeof summarizeTimeline>;
  t: Tr;
  testsOpen: boolean;
  tn: Tn;
  view: Timeline;
  viewOpen: boolean;
  zoneLane: Lane | null;
}) {
  return (
    <aside className="chantier-side" data-testid="chantier-side">
        {pressed && (
          <button type="button" data-testid="chantier-side-close" onClick={closeSide}
            aria-label={t('chantier.sideClose')} title={t('chantier.sideClose')} style={{ ...planIconBtn, alignSelf: 'flex-end' }}>
            <X size={14} />
          </button>
        )}
        {!pressed && (
          <ChantierSummary s={summary} ago={mailAgo} t={t} onSelect={select} onZone={openZone} onMail={openMail} onTests={openTests} />
        )}
        {info !== null && <div data-testid="chantier-info" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{info}</div>}
        {picked && (
          <SessionPanel lane={picked.lane} s={picked.s} error={sessionErrors[picked.s.input.session] ?? null} cardless={cardless.has(picked.s.input.session)} ago={ago} laneTitle={laneTitle} t={t} tn={tn}
            lineage={lineage} onBoard={id => all.some(e => e.s.input.session === id)} nameOf={nameOf} onSelect={select}
            mail={mail} robots={robots} mailAgo={mailAgo} onSent={refresh} />
        )}
        {testsOpen && (
          <TestsPanel sessions={redSessions} onSelect={select} nameOf={nameOf} ago={mailAgo} t={t}
            writers={all.map(e => ({ session: e.s.input.session, paths: e.s.input.read?.paths ?? [] }))} />
        )}
        {zoneLane && <ZonePanel lane={zoneLane} title={laneTitle(zoneLane)} custom={custom} ago={mailAgo} t={t} />}
        {viewOpen && (
          <ChantierViewPanel view={settings} raw={rawView} onRaw={chooseRaw} ago={mailAgo} t={t}
            commits={read.k === 'ready' ? read.commits : []}
            zones={view.lanes.flatMap(l => l.keys.map(key => ({ key, title: laneTitle(l) })))} />
        )}
        {mailOpen && mail !== null && (
          <div data-testid="chantier-mailbox" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{t('chantier.mail.title')}</span>
            {read.k === 'ready' && (read.mailUnlistable ?? []).map(tree => (
              <span key={tree} role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('chantier.mail.unlistable', { tree })}</span>
            ))}
            <MailList items={mail} robots={robots} ago={mailAgo} nameOf={nameOf} t={t} empty={t('chantier.mail.empty')} />
          </div>
        )}
      </aside>
  );
}

/** The header: the window, the fold, the agents settings and « read again ». */
function ChantierHeaderActions({ chooseUnfolded, chooseWindow, custom, foldToggle, openView, read, reading, refresh, settings, t, unfolded, viewOpen, windowHours }: {
  chooseUnfolded: (on: boolean) => void;
  chooseWindow: (h: WindowHours) => void;
  custom: ChantierCustom;
  foldToggle: boolean;
  openView: () => void;
  read: ChantierRead;
  reading: boolean;
  refresh: () => void;
  settings: Chantier['view'];
  t: Tr;
  unfolded: boolean;
  viewOpen: boolean;
  windowHours: WindowHours;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <div role="group" aria-label={t('chantier.window.label')} style={{ display: 'flex', gap: 2 }}>
        {WINDOW_HOURS.map(h => {
          const on = h === windowHours;
          return (
            <button key={h} type="button" data-testid={`chantier-window-${h}`} aria-pressed={on} onClick={() => chooseWindow(h)}
              style={{ ...glassBtn, padding: '2px 8px', fontSize: 11, ...(on ? { background: `color-mix(in srgb, ${CHOSEN_GREEN} 22%, transparent)`, border: `1px solid ${CHOSEN_GREEN}` } : {}) }}>
              {t(h === 24 ? 'chantier.window.day' : 'chantier.window.week')}
            </button>
          );
        })}
      </div>
      {foldToggle && (
        <button type="button" data-testid="chantier-lanes-toggle" aria-pressed={unfolded} onClick={() => chooseUnfolded(!unfolded)}
          aria-label={t(unfolded ? 'chantier.lanes.fold' : 'chantier.lanes.all')} title={t(unfolded ? 'chantier.lanes.fold' : 'chantier.lanes.all')}
          style={{ ...planIconBtn, ...(unfolded ? { borderRadius: 6, background: `color-mix(in srgb, ${CHOSEN_GREEN} 22%, transparent)`, border: `1px solid ${CHOSEN_GREEN}` } : {}) }}>
          {unfolded ? <FoldVertical size={14} /> : <UnfoldVertical size={14} />}
        </button>
      )}
      {/* The agents' settings: what was read, the switch back to the raw view, the instructions to copy (§21). */}
      <button type="button" data-testid="chantier-view-btn" onClick={openView} aria-pressed={viewOpen}
        aria-label={t('chantier.view.open')} title={t('chantier.view.open')}
        style={{ ...planIconBtn, position: 'relative', ...(custom ? { color: CHOSEN_GREEN } : {}) }}>
        <SlidersHorizontal size={14} />
        {settings.k === 'error' && <span style={{ position: 'absolute', top: 1, right: 1, width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-danger)' }} />}
      </button>
      <button type="button" data-testid="chantier-refresh" onClick={refresh} aria-label={t('chantier.refresh')} title={t('chantier.refresh')} style={planIconBtn}>
        {reading || read.k === 'loading' ? <Loader2 size={14} className="mnemo-spin" /> : <RefreshCw size={14} />}
      </button>
    </div>
  );
}

function SessionPanel({ lane, s, error, cardless, ago, laneTitle, t, tn, lineage, onBoard, nameOf, onSelect, mail, robots, mailAgo, onSent }: {
  lane: Lane; s: LaneSession; error: string | null;
  /** Found in the transcripts with no card: nobody reads a mailbox for it, so no reply box. */
  cardless: boolean;
  ago: (at: number | null) => string; laneTitle: (l: Lane) => string;
  t: (key: string, vars?: Record<string, string | number>) => string;
  tn: (key: string, n: number, vars?: Record<string, string | number>) => string;
  /** Which session started which (§16); null = not read. */
  lineage: LineageMap | null;
  onBoard: (session: string) => boolean;
  nameOf: (session: string) => string;
  onSelect: (session: string) => void;
  /** The agent mailbox (§20); null = not read, the hook's count is the fallback. */
  mail: MailItem[] | null;
  robots: readonly MailRobot[];
  mailAgo: (at: number | null) => string;
  /** A reply was written: read the mailbox now, so its envelope lands at once. */
  onSent: () => void;
}) {
  const i = s.input;
  // A cardless session has no hook count, but main read what it wrote: say that
  // count rather than « not counted » above the very files it lists.
  const written = i.read ? new Set(i.read.paths).size : null;
  // 🎭 No record = nothing said: an unknown lineage is not « started by nobody ».
  const own = lineage?.get(i.session) ?? null;
  // Only the sessions main read: a child finished before the window is not in the lineage,
  // so the list names its scope and carries no count (a count here would be a floor said as a total).
  const kids = childrenOf(i.session, lineage);
  // Its mail: written to it by name, or sent by it (its label is unique on the board).
  const self: MailRobot = { session: i.session, title: i.title };
  const ownMail = mail === null ? [] : mail.filter(m => addressedTo(m, self) || senderOf(m, robots) === i.session);
  const waiting = mail === null ? i.pendingMail : pendingFor(mail, self).length;
  // A session on the board is a button that opens its robot; one off the board is only named.
  const sessionBtn = (id: string) => (onBoard(id)
    ? <button key={id} type="button" onClick={() => onSelect(id)} style={{ ...glassBtn, fontSize: 11, padding: '1px 7px', marginLeft: 4 }}>{nameOf(id)}</button>
    : <span key={id} style={{ marginLeft: 4, color: 'var(--text-primary)' }}>{nameOf(id)}</span>);
  const line = { fontSize: 11.5, color: 'var(--text-secondary)' } as const;
  const shared = lane.crowd?.sharedFiles ?? [];
  return (
    <div data-testid="chantier-session" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
      <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{i.title || i.session}</span>
      <span style={line}>
        {ago(i.seenAt)}
        {i.state !== null && ` · ${t('chantier.declared', { state: t(`cockpit.state.${i.state}`) })}`}
      </span>
      <span style={line}>{t('chantier.zoneLine', { zone: laneTitle(lane), how: t(`chantier.from.${s.from}`) })}</span>
      {/* The key an agent writes in the settings file to name this zone (§21). */}
      <span data-testid="chantier-zone-key" style={{ ...line, fontFamily: 'var(--font-mono, monospace)', fontSize: 10.5 }}>{t('chantier.view.zoneKey', { key: lane.keys.join(', ') })}</span>
      {own?.parent && <span data-testid="chantier-spawned-by" style={line}>{t('chantier.spawnedBy')}{sessionBtn(own.parent)}</span>}
      {own && own.parent === null && own.parentUnread && <span data-testid="chantier-spawned-by" style={line}>{t('chantier.spawnedByUnread')}</span>}
      {kids.length > 0 && <span data-testid="chantier-spawned" style={line}>{t('chantier.spawned')}{kids.map(sessionBtn)}</span>}
      <SessionFacts error={error} i={i} lane={lane} line={line} s={s} shared={shared} t={t} tn={tn} waiting={waiting} written={written} />
      <SessionTests runs={i.read?.tests ?? []} ago={mailAgo} t={t} />
      {ownMail.length > 0 && (
        <div data-testid="chantier-session-mail" style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
          <span style={{ ...line, color: 'var(--text-primary)' }}>{t('chantier.mail.sessionTitle')}</span>
          <MailList items={ownMail} robots={robots} ago={mailAgo} nameOf={nameOf} t={t} empty="" />
        </div>
      )}
      {cardless && <span data-testid="chantier-cardless" style={line}>{t('chantier.noCard')}</span>}
      {!cardless && i.tree !== null && <ReplyBox session={i.session} tree={i.tree} onSent={onSent} />}
    </div>
  );
}

/** What one session did: files, subagents, beads laid, validators, failures, shared files, waiting mail. */
function SessionFacts({ error, i, lane, line, s, shared, t, tn, waiting, written }: {
  error: string | null; i: LaneSession['input']; lane: Lane; line: CSSProperties; s: LaneSession; shared: string[];
  t: Tr; tn: Tn; waiting: number | null; written: number | null;
}) {
  return (
    <>
      <span style={line}>
        {i.files !== null ? t('cockpit.stats.files', { n: i.files })
          : written !== null ? tn('chantier.filesRead', written)
          : t('chantier.filesUnknown')}
        {i.read && ` · ${i.read.subagents.length === 1 ? t('chantier.subagentsOne') : t('cockpit.stats.subagents', { n: i.read.subagents.length })}`}
      </span>
      {i.read?.capped === true && <span data-testid="chantier-files-capped" style={line}>{t('chantier.filesCapped')}</span>}
      {s.laid !== null && (
        <span data-testid="chantier-laid" style={line}>
          {s.laid > 0 ? t('chantier.laid', { n: s.laid }) : t('chantier.laidNone')}
        </span>
      )}
      {s.validators.map((v, k) => (
        <span key={`${v.kind}-${k}`} style={{ ...line, color: v.ok ? 'var(--accent-success-text)' : 'var(--text-muted)' }}>
          {t(v.ok ? 'chantier.validatorOk' : 'chantier.validatorNoReceipt', { kind: v.kind })}
        </span>
      ))}
      {error !== null && <span role="alert" style={{ ...line, color: 'var(--accent-danger)' }}>{t('chantier.transcriptFailed', { code: error })}</span>}
      {shared.length > 0 && lane.crowd?.sessions.includes(i.session) && (
        <span style={{ ...line, color: 'var(--accent-danger-text)' }}>{t('chantier.sharedFiles', { files: shared.slice(0, 4).join(', ') })}</span>
      )}
      {/* One count on the line: the mailbox read when main sent it, the hook's count otherwise. */}
      {waiting !== null && waiting > 0 && <span style={line}>{t('cockpit.mail', { n: waiting })}</span>}
    </>
  );
}
