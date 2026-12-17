// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devTimelineModel — the pure half of the Chantier (doc 158): the last day of
 * development as one line per ZONE, the commits as beads on it, and the coding
 * sessions as robots standing on the line they work in.
 *
 * Tony, 2026-10-14, in front of a column of agent cards stacked over each
 * other: nobody read them, and several agents at once read as a mess.
 * Twelve cards say twelve times "a session exists"; none says WHERE two of
 * them are working on the same thing. The zone is the missing fact, and it
 * is measurable here: this repository names its features by architecture doc
 * (`feat(orb): … (doc 156 §6)`), and a session writes files in a folder.
 *
 * ## Where a zone comes from, strongest first
 *
 * 1. A doc number the commit SUBJECT carries (`(doc 156 §6)`, `docs(30)`).
 * 2. A file under `docs/architecture/NNN_…` the commit or session wrote.
 * 3. The folder its files are in (`widgets/chat` → `chat`), mapped onto a doc
 *    when today's commits taught that this folder belongs to it — a commit
 *    that says `doc 156` AND touches `shell/floatingOrb/` is the evidence.
 * 4. The commit's conventional scope.
 *
 * Every placement carries WHICH of these put it there (`ZoneSource`), and the
 * widget prints it: a zone read in a subject is a statement, a zone learned
 * from folders is an inference, and the two must not look the same.
 *
 * ## What a robot never says
 *
 * "Working". A transcript proves a line was written, nothing more (doc 110
 * §13): a crashed agent and a thinking one fall equally silent. A robot is
 * `live` when a line was seen less than five minutes ago, and says when.
 *
 * ⚠️ No component imports, on purpose: the widget, its tests and the cockpit
 * layers all read this file, and a renderer module that pulls a component is
 * the Fast Refresh mixed-export trap. Its imports are pure siblings.
 */
import { familyOf, familyOrder, type LineageMap } from './devTimelineFamily';
import { zoneMap, type CustomView, type CustomZone } from './devTimelineCustom';
import type { TestRunInfo } from './devTimelineTestRuns';

/** One commit, as main read it from `git log --branches` (doc 158 §5: never the stash `--all` walks). */
export interface TimelineCommit {
  sha: string;
  /** ms since epoch, committer date. */
  at: number;
  type: string | null;
  scope: string | null;
  subject: string;
  /** Repo-relative paths, as git printed them. */
  files: string[];
  /** Reachable from the tree's HEAD. False = a branch nobody merged yet. */
  onHead: boolean;
  /**
   * Author date, ms. A rebase or a cherry-pick moves `at` and keeps this one,
   * the time of the `git commit` that made the commit (doc 158 §13). Absent
   * from a main older than §13, null when git's field was unreadable.
   */
  authoredAt?: number | null;
}

/** A `git commit` the session ran itself: the subject it carried and when the command ran (ms). */
export interface CommandRecord {
  subject: string;
  at: number;
}

/** What main measured in a session's transcript and around it. */
export interface SessionRead {
  /** Repo-relative paths the session WROTE (tool-recorded), newest first. */
  paths: string[];
  /** The list stopped at its cap: a floor, not a count. */
  capped: boolean;
  /** One entry per subagent transcript: its declared kind, '' when unreadable. */
  subagents: string[];
  /** `.claude/verifications/<session>.md` exists in the session's tree. */
  receipt: boolean;
  /**
   * Short shas git printed in a `[branch sha]` commit line, in a tool RESULT
   * of this session or of one of its subagents. Only the part of the
   * transcript main read (its tail, 8 MB for the links since §13, then what was appended): a floor.
   * Null = main did not say (a main older than lot 1), never « none ».
   */
  shas: string[] | null;
  /**
   * The `git commit` commands of this session and its subagents whose subject
   * is the subject of a commit of the window (doc 158 §13): the record a QUIET
   * commit (`-q`) still leaves. A floor, like `shas`. Absent or null = main
   * did not say (older than §13), never « none ».
   */
  commands?: CommandRecord[] | null;
  /** The test runs of the session and its subagents, newest first (§22). Absent or null = main did not say. */
  tests?: TestRunInfo[] | null;
}

/** One coding session, from its cockpit card plus what main read. */
export interface TimelineSessionInput {
  /** The card id = the harness session id. */
  session: string;
  /** The cockpit source the card lives under (`agent:<session>`). */
  sourceId: string;
  title: string;
  /** DECLARED by the agent; null when it never said. */
  state: string | null;
  /** When a line was last seen, ms; null = unknown. */
  seenAt: number | null;
  attention: boolean;
  pendingMail: number | null;
  tree: string | null;
  /** Files counted by the hook, null when not measured. */
  files: number | null;
  /** Absolute markdown paths the hook proved exist. */
  documents: string[];
  /** Null = main could not read (or has not yet). */
  read: SessionRead | null;
}

/** `custom`: a zone the user's agents declared in the settings file (§21). */
export type ZoneKind = 'doc' | 'area' | 'scope' | 'none' | 'custom';
export type ZoneSource = 'subject' | 'files' | 'learned' | 'scope' | 'commits' | 'none';

export interface Zone {
  key: string;
  kind: ZoneKind;
  doc: number | null;
  /** The doc's title, the folder or the scope. Empty for `none`. */
  name: string;
}

export type RobotStatus = 'waiting' | 'live' | 'quiet' | 'done';

export interface Validator {
  kind: string;
  /** A receipt exists on disk for this session. Never because an agent said so. */
  ok: boolean;
}

export interface LaneCommit extends TimelineCommit {
  from: ZoneSource;
  /**
   * The sessions whose transcript RECORDED this commit: git printed its
   * `[branch sha]` line in one of their tool results (§10), or they ran the
   * `git commit` that carried its subject, at its time (§13). One = the robot
   * that laid the bead. Two or more (a forked conversation copies the line) is
   * shown and never decided. Empty = no record — never the nearest session
   * (doc 140 §4).
   */
  recordedBy: string[];
}

export interface LaneSession {
  input: TimelineSessionInput;
  from: ZoneSource;
  status: RobotStatus;
  validators: Validator[];
  /** Subagents that are not validators. */
  helpers: number;
  /** Commits of the window this session alone recorded. Null = not measured (transcript unread, or neither record sent). */
  laid: number | null;
  /** The session at the top of its chain of starters (doc 158 §16); itself when its lineage is unknown. */
  family: string;
  /** The session that started it, as the desktop app recorded; null = none recorded or unknown. */
  parent: string | null;
}

export interface Crowd {
  /** Sessions seen in the last CROWD_MS on this zone, not finished, from two families or more (§16). */
  sessions: string[];
  /** Repo-relative files written by two families or more (shared plumbing excluded). */
  sharedFiles: string[];
}

export interface Lane {
  zone: Zone;
  commits: LaneCommit[];
  sessions: LaneSession[];
  /** Latest commit or sighting on the lane, ms. */
  lastAt: number;
  crowd: Crowd | null;
  /** The frise zone keys this lane gathers: its own, or every key a custom zone matches (§21). */
  keys: string[];
  /** The zone the settings file declared for this lane, null for a lane the file does not name. */
  custom: CustomZone | null;
  /** The file hides this zone, but an agent waits or works there: it stays (§21). */
  hiddenButOpen: boolean;
}

export interface TimelineView {
  from: number;
  to: number;
  lanes: Lane[];
  /** Lanes past `maxLanes`: none holds a session that waits, was seen recently, or declared a state it did not finish (§12.3). */
  hiddenLanes: number;
  /** Lanes the settings file hides, open work excepted: a count of their own, never mixed with the folded ones (§21). */
  hiddenByView: number;
  commitCount: number;
  /** Commits of the window recorded by exactly one session. */
  linked: number;
  /** Commits recorded by two sessions or more: no robot is drawn as their author. */
  ambiguous: number;
}

/** A robot is `live` when a line was seen this recently. */
export const LIVE_MS = 5 * 60_000;
/** Two sessions on a zone within this window are two hands on one thing. */
export const CROWD_MS = 15 * 60_000;
/** The default window: the last day. */
export const DAY_MS = 24 * 60 * 60_000;
export const DEFAULT_MAX_LANES = 9;
/** A folder maps onto a doc only when this share of its votes agree. */
const LEARN_AGREEMENT = 0.6;
/**
 * …and only when at least this many commits agree. One commit is not a
 * pattern: on the week of 2026-10-15, 63 of 129 learned folders rested on a
 * single vote and placed 54 commits as if it were a fact (verification
 * 080a9895).
 */
const MIN_LEARN_VOTES = 2;

const TERMINAL = new Set(['done', 'closed']);
const ASKING = new Set(['waiting', 'blocked']);

/**
 * Files every feature touches: the locales, the shared types, the preload,
 * the mocks, the generated inventories. They say nothing about WHERE a
 * session works, and the Chantier's own commits touch all of them.
 */
const CROSS_CUTTING: readonly RegExp[] = [
  /^apps\/infinity-edition\/src\/renderer\/src\/i18n\//,
  /^apps\/infinity-edition\/src\/renderer\/src\/types\//,
  /^apps\/infinity-edition\/src\/preload\//,
  /^apps\/infinity-edition\/src\/test\//,
  /^apps\/infinity-edition\/src\/main\/index\.ts$/,
  /^apps\/infinity-edition\/src\/main\/ipc\/index\.ts$/,
  /^docs\/architecture\/(28|49|52)_/,
  /^docs\/architecture\/ipc-metrics\.json$/,
  /(^|\/)package\.json$/,
  /(^|\/)pnpm-lock\.yaml$/,
  /(^|\/)locales\/[a-z-]+\.json$/,
  /^claude\.md$/i,
  /^verification_map\.md$/i,
  /^\.claude\//,
];

const SUFFIX = /(Widget|Handlers|Handler|Window|Store|Model|View|Panel|Layer)$/;

/**
 * A repository path, whatever copy of the repository it was written in. A
 * session in the main tree that writes into `.claude/worktrees/<name>/…` is
 * working on the same repository file: without this, those writes read as
 * `.claude/` plumbing and the session lost its zone (verification 080a9895:
 * 10 of one session's 12 writes that day).
 */
export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\.claude\/worktrees\/[^/]+\//, '');
}

/** A path that every feature touches, which says nothing about where a session works. */
export function isCrossCutting(rel: string): boolean {
  const p = normalizePath(rel);
  return CROSS_CUTTING.some(r => r.test(p));
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9-]+/g, '');
}

/** The doc a path belongs to (`docs/architecture/156_pinned-orb.md` → 156). */
export function docOfPath(rel: string): number | null {
  const p = normalizePath(rel);
  if (isCrossCutting(p)) return null;
  const m = /^docs\/(?:architecture|verifications)\/(\d{1,4})[_-]/.exec(p);
  return m ? Number(m[1]) : null;
}

/**
 * The folder a path says a session works in, or null when the path says
 * nothing (cross-cutting plumbing, scripts, the session's scratch files).
 *
 * The renderer's `components/shell/floatingOrb/` and main's
 * `windows/floatingOrbWindow.ts` both land on `floatingorb`: a feature spans
 * both processes, and naming them alike is what puts them on one line.
 */
export function areaOfPath(rel: string): string | null {
  const p = normalizePath(rel);
  if (isCrossCutting(p)) return null;
  const rules: ReadonlyArray<[RegExp, boolean]> = [
    [/^apps\/infinity-edition\/src\/renderer\/src\/components\/[^/]+\/([^/]+)\//, false],
    [/^apps\/infinity-edition\/src\/renderer\/src\/components\/[^/]+\/([^/.]+)\.[^/]+$/, true],
    [/^apps\/infinity-edition\/src\/main\/(?:ipc|windows|lib)\/([^/.]+)\.[^/]+$/, true],
    [/^apps\/infinity-edition\/src\/renderer\/src\/(?:hooks|lib|utils)\/([^/.]+)\.[^/]+$/, true],
    [/^apps\/infinity-edition\/src\/main\/([^/]+)\//, false],
    [/^apps\/(?!infinity-edition\/)([^/]+)\//, false],
    [/^packages\/([^/]+)\//, false],
    [/^tools\/([^/]+)\//, false],
  ];
  for (const [re, isFile] of rules) {
    const name = re.exec(p)?.[1];
    if (name === undefined) continue;
    return slug(isFile ? name.replace(/^use(?=[A-Z])/, '').replace(SUFFIX, '') : name) || null;
  }
  return null;
}

/**
 * The doc numbers a commit subject names: a numeric conventional scope
 * (`docs(84,76,101)`, `bench(30)`) first, then every `doc N` in the text.
 */
export function docsInSubject(subject: string): number[] {
  const out: number[] = [];
  const add = (n: number) => { if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n); };
  const scope = /^[a-z][a-z0-9-]*\(([\d,\s]+)\)!?:/i.exec(subject);
  if (scope) for (const part of (scope[1] ?? '').split(',')) add(Number(part.trim()));
  for (const m of subject.matchAll(/\bdocs?\s+(\d{1,4})\b/gi)) add(Number(m[1]));
  return out;
}

/**
 * The doc a commit is ABOUT when its subject names several: the one whose file
 * it touches, else the one written with a section (`doc 145 §10.19` is the doc
 * being edited, `(doc 73)` a brick cited in passing), else the first.
 * Verification 080a9895: `feat(studio-door): … (doc 73) … doc 145 §10.19`
 * landed on doc 73.
 */
export function primaryDoc(c: TimelineCommit): number | undefined {
  const docs = docsInSubject(c.subject);
  if (docs.length <= 1) return docs[0];
  const touched = new Set(c.files.map(docOfPath).filter((d): d is number => d !== null));
  const byFile = docs.find(d => touched.has(d));
  if (byFile !== undefined) return byFile;
  const sectioned = docs.find(d => new RegExp(`\\bdocs?\\s+${d}\\s*§`, 'i').test(c.subject));
  return sectioned ?? docs[0];
}

/** The most frequent value, ties going to the one met first. */
function mostFrequent<T>(values: readonly T[]): T | null {
  const counts = new Map<T, number>();
  let best: T | null = null;
  let bestN = 0;
  for (const v of values) {
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > bestN) { best = v; bestN = n; }
  }
  return best;
}

/**
 * Which doc each folder belongs to, LEARNED from the commits that carry both
 * a doc number and files. A folder whose votes split (core-engine serves
 * many docs) is left unmapped: below LEARN_AGREEMENT, a guess would put a
 * session on the wrong feature with the confidence of a fact.
 */
export function learnAreaToDoc(commits: readonly TimelineCommit[]): Map<string, number> {
  const votes = new Map<string, Map<number, number>>();
  for (const c of commits) {
    const doc = primaryDoc(c) ?? mostFrequent(c.files.map(docOfPath).filter((d): d is number => d !== null));
    if (doc === null || doc === undefined) continue;
    for (const area of new Set(c.files.map(areaOfPath).filter((a): a is string => a !== null))) {
      const forArea = votes.get(area) ?? new Map<number, number>();
      forArea.set(doc, (forArea.get(doc) ?? 0) + 1);
      votes.set(area, forArea);
    }
  }
  const out = new Map<string, number>();
  for (const [area, forArea] of votes) {
    let total = 0;
    let bestDoc = -1;
    let bestN = 0;
    for (const [doc, n] of forArea) {
      total += n;
      if (n > bestN) { bestDoc = doc; bestN = n; }
    }
    if (bestN >= MIN_LEARN_VOTES && bestN / total >= LEARN_AGREEMENT) out.set(area, bestDoc);
  }
  return out;
}

interface Placement { zone: Omit<Zone, 'name'> & { name: string | null }; from: ZoneSource }

const NONE: Placement = { zone: { key: 'none', kind: 'none', doc: null, name: '' }, from: 'none' };

function docZone(doc: number, from: ZoneSource): Placement {
  return { zone: { key: `doc:${doc}`, kind: 'doc', doc, name: null }, from };
}

function areaZone(area: string, learned: ReadonlyMap<string, number>): Placement {
  const doc = learned.get(area);
  if (doc !== undefined) return docZone(doc, 'learned');
  return { zone: { key: `area:${area}`, kind: 'area', doc: null, name: area }, from: 'files' };
}

/** Where paths put their owner, or null when they say nothing. */
function placeByPaths(paths: readonly string[], learned: ReadonlyMap<string, number>): Placement | null {
  const doc = mostFrequent(paths.map(docOfPath).filter((d): d is number => d !== null));
  if (doc !== null) return docZone(doc, 'files');
  const area = mostFrequent(paths.map(areaOfPath).filter((a): a is string => a !== null));
  return area !== null ? areaZone(area, learned) : null;
}

/** Where a commit goes: its subject's doc, its files, a learned folder, its scope, or nowhere. */
export function placeCommit(c: TimelineCommit, learned: ReadonlyMap<string, number>): Placement {
  const doc = primaryDoc(c);
  if (doc !== undefined) return docZone(doc, 'subject');
  const byPaths = placeByPaths(c.files, learned);
  if (byPaths) return byPaths;
  const scope = c.scope ? slug(c.scope) : '';
  if (scope) {
    const mapped = learned.get(scope);
    if (mapped !== undefined) return docZone(mapped, 'learned');
    return { zone: { key: `scope:${scope}`, kind: 'scope', doc: null, name: scope }, from: 'scope' };
  }
  return NONE;
}

/**
 * The path of `abs` inside `tree`, or null when it is not inside. Both sides
 * may arrive with either slash, a drive letter in either case, or the Git
 * Bash spelling (`/c/Users/…`), so all three are folded before comparing.
 */
export function relativeTo(tree: string, abs: string): string | null {
  const fold = (p: string) => normalizePath(p).replace(/^\/([a-z])\//i, '$1:/').replace(/\/+$/, '');
  const t = fold(tree);
  const a = fold(abs);
  if (!t || a.length <= t.length + 1) return null;
  if (a.slice(0, t.length).toLowerCase() !== t.toLowerCase() || a[t.length] !== '/') return null;
  return a.slice(t.length + 1);
}

/** Every repo-relative path a session is known to have written. */
export function sessionPaths(s: TimelineSessionInput): string[] {
  const out: string[] = [...(s.read?.paths ?? [])];
  if (s.tree) {
    for (const d of s.documents) {
      const rel = relativeTo(s.tree, d);
      if (rel && !out.includes(rel)) out.push(rel);
    }
  }
  return out;
}

/** Where a session's written files put it, or `none` when they say nothing. */
export function placeSession(s: TimelineSessionInput, learned: ReadonlyMap<string, number>): Placement {
  return placeByPaths(sessionPaths(s), learned) ?? NONE;
}

/** What a robot shows: waiting, seen in the last minutes, quiet, or declared finished. Never « working ». */
export function robotStatus(s: TimelineSessionInput, now: number): RobotStatus {
  if ((s.state !== null && ASKING.has(s.state)) || s.attention) return 'waiting';
  if (s.state !== null && TERMINAL.has(s.state)) return 'done';
  if (s.seenAt !== null && now - s.seenAt <= LIVE_MS) return 'live';
  return 'quiet';
}

/** A subagent whose job is to check work, by the name its harness gave it. */
export function isValidatorKind(kind: string): boolean {
  return /verif|review|check/i.test(kind);
}

/**
 * Two hands or more on a zone: sessions of two FAMILIES at least (§16). A
 * session and the sub-sessions it started share a zone by design, and their
 * red was the noise the first look in the app showed (« 3 sessions here » was
 * one session and its two sub-sessions). Shared files count families too.
 */
function crowdOf(sessions: readonly LaneSession[], now: number): Crowd | null {
  const near = sessions.filter(s => s.status !== 'done'
    && s.input.seenAt !== null && now - s.input.seenAt <= CROWD_MS);
  if (new Set(near.map(s => s.family)).size < 2) return null;
  const byFamily = new Map<string, Set<string>>();
  for (const s of near) {
    const held = byFamily.get(s.family) ?? new Set<string>();
    for (const p of sessionPaths(s.input)) if (!isCrossCutting(p)) held.add(p);
    byFamily.set(s.family, held);
  }
  const owners = new Map<string, number>();
  for (const paths of byFamily.values()) {
    for (const p of paths) owners.set(p, (owners.get(p) ?? 0) + 1);
  }
  const sharedFiles = [...owners].filter(([, n]) => n >= 2).map(([p]) => p).sort();
  return { sessions: near.map(s => s.input.session), sharedFiles };
}

/** What git prints as a commit's short sha: 7 hex digits at least (this repository prints 9). */
const SHORT_SHA = /^[0-9a-f]{7,40}$/;

/**
 * A commit made by a command lands this long after it, at most: the longest a
 * foreground shell command runs in Claude Code (600 s). Measured on
 * 2026-10-15, command → commit: p50 2 s, p90 53 s, max 195 s.
 */
export const COMMAND_WINDOW_MS = 10 * 60_000;
/** Git dates are whole seconds and the command line is stamped in ms: a margin before it. */
export const COMMAND_SKEW_MS = 60_000;

/** The commit was made by the command at `at`: its committer OR its author date falls in the command's window. */
function madeBy(c: TimelineCommit, at: number): boolean {
  const inside = (t: number | null | undefined) => typeof t === 'number' && t >= at - COMMAND_SKEW_MS && t <= at + COMMAND_WINDOW_MS;
  return inside(c.at) || inside(c.authoredAt);
}

/**
 * Full sha → the sessions whose transcript recorded it (doc 158 §10).
 *
 * The match is global — every commit of the window against every session —
 * never lane by lane: a session placed on `chat` by its files may have
 * committed under `doc 149`. It does not move a commit or a robot to another
 * zone either: the link says who laid a bead, the zone says where.
 *
 * 🚨 A printed sha that is the prefix of TWO commits of the window links
 * neither: git printed the length that was unique when it committed, so two
 * matches mean the record cannot say which one it was. Not a guess.
 *
 * The second record (§13): the session ran `git commit` with EXACTLY this
 * subject, and the commit's committer or author date falls between a minute
 * before that command and COMMAND_WINDOW_MS after it. The window is the
 * command's, never the session's: a ten-hour session does not claim a commit
 * of the same subject made by someone else hours after its own. Both dates,
 * because a rebase moves the committer date and keeps the author date (on
 * 2026-10-15, four commits rebased four hours later). A command whose subject
 * two commits of its window carry links both: the same work, picked twice.
 */
export function recordedLinks(
  commits: readonly TimelineCommit[],
  sessions: readonly TimelineSessionInput[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const tie = (sha: string, session: string) => {
    const by = out.get(sha) ?? [];
    if (!by.includes(session)) by.push(session);
    out.set(sha, by);
  };
  const bySubject = new Map<string, TimelineCommit[]>();
  for (const c of commits) {
    const key = c.subject.trim();
    const list = bySubject.get(key);
    if (list) list.push(c); else bySubject.set(key, [c]);
  }
  for (const s of sessions) {
    for (const raw of s.read?.shas ?? []) {
      const short = raw.toLowerCase();
      if (!SHORT_SHA.test(short)) continue;
      const hits = commits.filter(c => c.sha.toLowerCase().startsWith(short));
      if (hits.length !== 1) continue;
      tie((hits[0] as TimelineCommit).sha, s.session);
    }
    for (const cmd of s.read?.commands ?? []) {
      if (typeof cmd?.subject !== 'string' || !Number.isFinite(cmd.at)) continue;
      for (const c of bySubject.get(cmd.subject.trim()) ?? []) {
        if (madeBy(c, cmd.at)) tie(c.sha, s.session);
      }
    }
  }
  for (const by of out.values()) by.sort();
  return out;
}

/**
 * The tokens a session's colour is taken from: defined in both themes, and
 * none of them the red of a crowded lane.
 */
export const SESSION_ACCENTS = [
  'var(--accent-violet)',
  'var(--accent-fuchsia-text)',
  'var(--accent-info-text)',
  'var(--accent-teal-text)',
  'var(--accent-warning-text)',
] as const;

/**
 * A session's colour, DERIVED from its id and never random or by position: the
 * same robot keeps its colour across refreshes, and a colour that moves is a
 * colour nobody learns (doc 119). Two sessions may share one; the selection is
 * what tells them apart.
 */
export function sessionAccent(session: string): string {
  let hash = 5381;
  for (let i = 0; i < session.length; i += 1) hash = ((hash << 5) + hash + session.charCodeAt(i)) | 0;
  return SESSION_ACCENTS[Math.abs(hash) % SESSION_ACCENTS.length] ?? SESSION_ACCENTS[0];
}

const STATUS_RANK: Record<RobotStatus, number> = { waiting: 0, live: 1, quiet: 2, done: 3 };

/**
 * A lane with someone waiting comes first, then one with someone seen in the
 * last minutes; everything else ranks by its latest activity.
 *
 * 🚨 A QUIET robot no longer lifts its lane above the commits (doc 158 §12.3).
 * Measured on this machine's week: 28 quiet cardless sessions took all ten
 * places and folded 54 lanes of commits away, so the frise of the week showed
 * idle sessions instead of the features.
 */
function laneRank(l: Lane): number {
  let best = 2;
  for (const s of l.sessions) {
    if (s.status === 'waiting') best = Math.min(best, 0);
    else if (s.status === 'live') best = Math.min(best, 1);
  }
  return best;
}

/**
 * Work the person may need to see whatever the lane limit: someone waiting,
 * someone seen in the last minutes, or a session that DECLARED a state and
 * has not said it finished. A cardless session declares nothing: quiet, it
 * competes for a place like a lane of commits.
 */
function holdsOpenWork(lane: Lane): boolean {
  return lane.sessions.some(s => s.status === 'waiting' || s.status === 'live'
    || (s.status === 'quiet' && s.input.state !== null));
}

export interface TimelineInput {
  commits: readonly TimelineCommit[];
  sessions: readonly TimelineSessionInput[];
  /** Doc number → title, as main read it. */
  docTitles: Readonly<Record<string, string>>;
  now: number;
  windowMs?: number;
  maxLanes?: number;
  /** Which session started which (§16). Absent or null = every lineage unknown. */
  lineage?: LineageMap | null;
  /** The settings the user's agents wrote (§21). Absent or null = the default frise. */
  custom?: CustomView | null;
}

/**
 * The lanes, the beads and the robots.
 *
 * 🚨 A session that waits, that was seen in the last minutes, or that
 * declared a state and never said it finished is NEVER folded away. The
 * Chantier replaces the agent cards on the board: a robot this function drops
 * is an agent the person can no longer see at all. Its lane is kept past
 * `maxLanes`, and a session with no zone gets the `none` lane. A QUIET
 * cardless session declares nothing and competes for a place (§12.3).
 *
 * A session older than the window stays while it has not declared itself
 * finished — a question asked yesterday is still waiting today.
 */
export function buildTimeline(input: TimelineInput): TimelineView {
  const to = input.now;
  const from = to - (input.windowMs ?? DAY_MS);
  const maxLanes = input.maxLanes ?? DEFAULT_MAX_LANES;
  const commits = input.commits.filter(c => c.at >= from && c.at <= to + 60_000);
  const learned = learnAreaToDoc(commits);
  const links = recordedLinks(commits, input.sessions);
  const laidBy = laidCounts(links);
  // The zones the user's agents declared (§21): a frise key they name lands on THEIR lane.
  const b: TimelineBuild = { input, from, to, commits, learned, links, laidBy, lanes: new Map(), declared: zoneMap(input.custom ?? null) };

  const commitPlace = placeCommits(b);
  placeSessions(b, commitPlace);

  // A pinned zone, or one with a plan, has its lane before anything landed on it: the agents asked for it.
  for (const c of input.custom?.zones ?? []) if ((c.pin || c.plan.length > 0) && !c.hide) customLane(b, c);
  const all = orderLanes([...b.lanes.values()], to);
  const { kept, hiddenLanes, hiddenByView } = keepLanes(all, maxLanes);
  const { linked, ambiguous } = countLinks(links);
  return { from, to, lanes: kept, hiddenLanes, hiddenByView, commitCount: commits.length, linked, ambiguous };
}

/** What the steps of {@link buildTimeline} share: the window, what was read of it, and the lanes so far. */
interface TimelineBuild {
  input: TimelineInput;
  from: number;
  to: number;
  commits: TimelineCommit[];
  learned: Map<string, number>;
  links: Map<string, string[]>;
  laidBy: Map<string, number>;
  lanes: Map<string, Lane>;
  declared: Map<string, CustomZone>;
}

/** Session → how many commits of the window it alone recorded. */
function laidCounts(links: ReadonlyMap<string, string[]>): Map<string, number> {
  const laidBy = new Map<string, number>();
  for (const by of links.values()) {
    const only = by.length === 1 ? by[0] : undefined;
    if (only !== undefined) laidBy.set(only, (laidBy.get(only) ?? 0) + 1);
  }
  return laidBy;
}

/** The lane of a zone the settings file declared, made on first use. */
function customLane(b: TimelineBuild, c: CustomZone): Lane {
  const key = `custom:${c.id}`;
  const held = b.lanes.get(key);
  if (held) return held;
  const lane: Lane = {
    zone: { key, kind: 'custom', doc: null, name: c.label }, commits: [], sessions: [], lastAt: 0, crowd: null,
    keys: [...c.match], custom: c, hiddenButOpen: false,
  };
  b.lanes.set(key, lane);
  return lane;
}

/** The lane a placement lands on: a declared zone's, else its own, made on first use. */
function laneFor(b: TimelineBuild, p: Placement): Lane {
  const c = b.declared.get(p.zone.key);
  if (c) return customLane(b, c);
  const held = b.lanes.get(p.zone.key);
  if (held) return held;
  const name = p.zone.kind === 'doc' && p.zone.doc !== null
    ? (b.input.docTitles[String(p.zone.doc)] ?? '')
    : (p.zone.name ?? '');
  const lane: Lane = {
    zone: { ...p.zone, name }, commits: [], sessions: [], lastAt: 0, crowd: null,
    keys: [p.zone.key], custom: null, hiddenButOpen: false,
  };
  b.lanes.set(p.zone.key, lane);
  return lane;
}

/** Each commit of the window as a bead on its lane; returns where each one went. */
function placeCommits(b: TimelineBuild): Map<string, Placement> {
  const commitPlace = new Map<string, Placement>();
  for (const c of b.commits) {
    const p = placeCommit(c, b.learned);
    commitPlace.set(c.sha, p);
    const lane = laneFor(b, p);
    lane.commits.push({ ...c, from: p.from, recordedBy: b.links.get(c.sha) ?? [] });
    lane.lastAt = Math.max(lane.lastAt, c.at);
  }
  return commitPlace;
}

/** Each session still worth showing as a robot on its lane. */
function placeSessions(b: TimelineBuild, commitPlace: ReadonlyMap<string, Placement>): void {
  for (const s of b.input.sessions) {
    const status = robotStatus(s, b.to);
    const inWindow = s.seenAt === null || s.seenAt >= b.from;
    if (!inWindow && status === 'done') continue;
    const p = placeSession(s, b.learned);
    const placed = p.from === 'none' ? (placeByLaidCommits(s.session, b.commits, b.links, commitPlace) ?? p) : p;
    const lane = laneFor(b, placed);
    lane.sessions.push(laneSessionOf(b, s, placed, status));
    if (s.seenAt !== null) lane.lastAt = Math.max(lane.lastAt, s.seenAt);
  }
}

/** A session as its lane shows it: status, validators, helpers, what it laid, its family. */
function laneSessionOf(b: TimelineBuild, s: TimelineSessionInput, placed: Placement, status: RobotStatus): LaneSession {
  const kinds = s.read?.subagents ?? [];
  const validators = kinds.filter(isValidatorKind).map(kind => ({ kind, ok: s.read?.receipt === true }));
  return {
    input: s, from: placed.from, status, validators, helpers: kinds.length - validators.length,
    laid: s.read === null || (s.read.shas === null && (s.read.commands ?? null) === null) ? null : (b.laidBy.get(s.session) ?? 0),
    family: familyOf(s.session, b.input.lineage ?? null),
    parent: b.input.lineage?.get(s.session)?.parent ?? null,
  };
}

/** Each lane's beads and robots in order, its crowd measured; then the lanes in order. */
function orderLanes(all: Lane[], to: number): Lane[] {
  for (const lane of all) {
    lane.commits.sort((a, b) => a.at - b.at);
    lane.sessions.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]
      || (b.input.seenAt ?? 0) - (a.input.seenAt ?? 0));
    // A family stands together, each child after its parent (§16).
    lane.sessions = familyOrder(lane.sessions);
    lane.crowd = crowdOf(lane.sessions, to);
  }
  const pinned = (l: Lane) => (l.custom?.pin ? 1 : 0);
  // A pinned lane comes first AMONG ITS RANK: never above a robot that waits (§21).
  all.sort((a, b) => laneRank(a) - laneRank(b) || pinned(b) - pinned(a) || b.lastAt - a.lastAt);
  return all;
}

/** The lanes kept under the cap, and how many were folded or hidden by the settings file. */
function keepLanes(all: readonly Lane[], maxLanes: number): { kept: Lane[]; hiddenLanes: number; hiddenByView: number } {
  const kept: Lane[] = [];
  let hiddenLanes = 0;
  let hiddenByView = 0;
  for (const lane of all) {
    // 🚨 The file hides a zone, never an agent: a robot that waits or works keeps its lane (§12.3).
    if (lane.custom?.hide) {
      if (!holdsOpenWork(lane)) { hiddenByView++; continue; }
      lane.hiddenButOpen = true;
    }
    if (kept.length < maxLanes || holdsOpenWork(lane) || lane.custom?.pin) kept.push(lane);
    else hiddenLanes++;
  }
  return { kept, hiddenLanes, hiddenByView };
}

/** Commits recorded by exactly one session, and by two or more. */
function countLinks(links: ReadonlyMap<string, string[]>): { linked: number; ambiguous: number } {
  let linked = 0;
  let ambiguous = 0;
  for (const by of links.values()) {
    if (by.length === 1) linked++;
    else if (by.length > 1) ambiguous++;
  }
  return { linked, ambiguous };
}

/**
 * A session whose written files say nothing (none in the part read, or only
 * outside the repository) takes the zone of the newest commit it ALONE is
 * recorded as having made (doc 158 §14). Verification 080a9895: 7 of the day's
 * 9 « no zone » robots had laid commits the frise drew elsewhere, the busiest
 * 18 of them. A record, never an inference: a commit two sessions claim moves
 * no robot, and a session with files keeps the zone its files give.
 */
function placeByLaidCommits(
  session: string,
  commits: readonly TimelineCommit[],
  links: ReadonlyMap<string, string[]>,
  commitPlace: ReadonlyMap<string, Placement>,
): Placement | null {
  let newest: TimelineCommit | null = null;
  for (const c of commits) {
    const by = links.get(c.sha);
    if (!by || by.length !== 1 || by[0] !== session) continue;
    if (newest === null || c.at > newest.at) newest = c;
  }
  const p = newest ? commitPlace.get(newest.sha) : undefined;
  return p && p.from !== 'none' ? { zone: p.zone, from: 'commits' } : null;
}

/** The commit's type as one of the four bead colours the widget draws. */
export type BeadKind = 'feat' | 'fix' | 'perf' | 'other';

/** `feat`, `fix`, `perf`, or `other` for every other type and for a subject that is not conventional. */
export function beadKind(type: string | null): BeadKind {
  if (type === 'feat') return 'feat';
  if (type === 'fix') return 'fix';
  if (type === 'perf') return 'perf';
  return 'other';
}

/** Where `at` falls on a [from, to] axis of `width` px, clamped. */
export function xOf(at: number, from: number, to: number, width: number): number {
  if (to <= from) return width;
  const r = (at - from) / (to - from);
  return Math.max(0, Math.min(1, r)) * width;
}
