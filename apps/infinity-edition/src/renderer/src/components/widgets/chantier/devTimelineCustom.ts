// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devTimelineCustom — the IDE Timeline as the user's agents shape it (doc 158 §21).
 *
 * Tony: each user's agents should be able to change the window to fit their
 * human and the way they work. The agents write one file at the root of the
 * repository, `.claude/ide-timeline.json`; main sends it raw, and this module
 * reads it. A coding agent already knows how to edit a file, so there is no
 * tool to learn, and the file follows git: a bad setting is reverted like any
 * change.
 *
 * ⛔ DATA, NEVER CODE (the rule of the transcript connectors, doc 93): every
 * field is read through an allow-list. An unknown field is IGNORED and NAMED,
 * so the agent that wrote it can be told; nothing is guessed. A colour is a
 * palette name or `#rrggbb`, never a free CSS string (a `url(…)` would get in).
 * Lengths are capped.
 *
 * What the file cannot overturn, held by the model: a hidden zone where an
 * agent waits or works stays on the frise, and a pinned one never climbs
 * above a robot that waits.
 *
 * For people who build by talking to their agent (§21.3): a zone may carry a
 * NOTE in plain words and a PLAN of features with their state, and the file
 * may mark SAFE POINTS, commits where everything worked. All three are
 * DECLARED by an agent and shown as such, never as a measure.
 *
 * Pure, no imports: the widget and its tests read it.
 *
 * @module widgets/chantier/devTimelineCustom
 */

export const VIEW_FILE_NAME = '.claude/ide-timeline.json';

export const PALETTE = {
  green: 'var(--accent-success-text)',
  blue: 'var(--accent-info-text)',
  amber: 'var(--accent-warning-text)',
  red: 'var(--accent-danger-text)',
  violet: 'var(--accent-violet)',
  teal: 'var(--accent-teal-text)',
  grey: 'var(--text-muted)',
} as const;

export type BeadKindName = 'feat' | 'fix' | 'perf' | 'other';
const BEAD_KINDS: readonly BeadKindName[] = ['feat', 'fix', 'perf', 'other'];

/** One zone as the agents declared it: a name, the zones it gathers, and how it shows. */
export interface CustomZone {
  id: string;
  label: string;
  /** Zone keys as the frise names them (`doc:31`, `area:voice`, `scope:fix`, `none`). */
  match: string[];
  /** A CSS value from the palette or a checked `#rrggbb`; null = the default. */
  color: string | null;
  pin: boolean;
  hide: boolean;
  /** Where the zone stands, in plain words, as an agent says it. */
  note: string | null;
  /** The zone's features and their state, as an agent declares them. Empty = no plan. */
  plan: PlanItem[];
}

export type PlanState = 'todo' | 'doing' | 'done';
export interface PlanItem {
  label: string;
  state: PlanState;
}

/** A commit where things worked, as an agent marks it: somewhere to come back to. */
export interface SafePoint {
  /** A sha prefix, 7 to 40 hex digits. */
  commit: string;
  label: string;
}

export interface Milestone {
  at: number;
  label: string;
}

export interface CustomView {
  tree: string;
  file: string;
  /** When the file was last written, measured by main. */
  mtimeMs: number;
  /** Who says they wrote it: a DECLARED label, like the mailbox's `from`. */
  by: string | null;
  /** The window the agents suggest when the person has chosen none. */
  window: 24 | 168 | null;
  zones: CustomZone[];
  milestones: Milestone[];
  beads: { names: Partial<Record<BeadKindName, string>>; hide: BeadKindName[] };
  safePoints: SafePoint[];
  /** Hide the technical counters (linked, claimed) a person who does not read git has no use for. */
  simple: boolean;
  /** Fields read and dropped, by path: what the agent is told to fix. */
  ignored: string[];
}

export type ViewRead =
  | { k: 'none' }
  | { k: 'ok'; view: CustomView }
  | { k: 'error'; tree: string; file: string; error: string };

const MAX_LABEL = 60;
const MAX_ZONES = 40;
const MAX_MATCH = 20;
const MAX_MILESTONES = 20;
const MAX_NOTE = 300;
const MAX_PLAN = 20;
const MAX_SAFE_POINTS = 20;
const SHA = /^[0-9a-f]{7,40}$/i;
const PLAN_STATES: readonly PlanState[] = ['todo', 'doing', 'done'];
const ZONE_KEY = /^(doc:\d{1,4}|area:[^\s]{1,80}|scope:[^\s]{1,40}|none)$/;
const ZONE_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const HEX = /^#[0-9a-f]{6}$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}(T[0-9:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

/** Every field the file may carry. The copied instructions show each one in their example (test). */
export const TOP_FIELDS = ['version', 'by', 'window', 'zones', 'milestones', 'beads', 'safePoints', 'simple'] as const;
export const ZONE_FIELD_NAMES = ['id', 'label', 'match', 'color', 'pin', 'hide', 'note', 'plan'] as const;
const TOP = new Set<string>(TOP_FIELDS);
const ZONE_FIELDS = new Set<string>(ZONE_FIELD_NAMES);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** A colour the window may paint with, or null. */
export function colorOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim().toLowerCase();
  if (name in PALETTE) return PALETTE[name as keyof typeof PALETTE];
  return HEX.test(name) ? name : null;
}

/**
 * The view main sent, or none. The FIRST tree whose file is readable gives the
 * view; a file that does not parse is said with the parser's words.
 */
export function viewFrom(raw: unknown): ViewRead {
  if (!Array.isArray(raw)) return { k: 'none' };
  let failure: ViewRead | null = null;
  for (const item of raw) {
    if (!isObj(item) || typeof item.tree !== 'string' || typeof item.file !== 'string') continue;
    if (typeof item.error === 'string') {
      failure ??= { k: 'error', tree: item.tree, file: item.file, error: item.error };
      continue;
    }
    const read = parseView(item.raw, item.tree, item.file, typeof item.mtimeMs === 'number' ? item.mtimeMs : 0);
    if (read.k === 'ok') return read;
    failure ??= read;
  }
  return failure ?? { k: 'none' };
}

/** One file's settings, field by field. */
export function parseView(raw: unknown, tree: string, file: string, mtimeMs: number): ViewRead {
  if (!isObj(raw)) return { k: 'error', tree, file, error: 'NOT_AN_OBJECT: the file must hold one JSON object' };
  if (raw.version !== undefined && raw.version !== 1) {
    return { k: 'error', tree, file, error: `VERSION: this window reads version 1, the file says ${JSON.stringify(raw.version)}` };
  }
  // Each section adds what it drops, in this order: the order the agent reads it.
  const ignored: string[] = Object.keys(raw).filter(k => !TOP.has(k));
  const zones = readZones(raw.zones, ignored);
  const milestones = readMilestones(raw.milestones, ignored);
  const beads = readBeads(raw.beads, ignored);
  const safePoints = readSafePoints(raw.safePoints, ignored);
  if (raw.simple !== undefined && typeof raw.simple !== 'boolean') ignored.push('simple');
  const window = readWindow(raw.window, ignored);

  return {
    k: 'ok',
    view: { tree, file, mtimeMs, by: text(raw.by, MAX_LABEL), window, zones, milestones, beads, safePoints, simple: raw.simple === true, ignored },
  };
}

/** The zones, the first MAX_ZONES of them; a zone without a label or a valid, unique id is dropped whole. */
function readZones(raw: unknown, ignored: string[]): CustomZone[] {
  const zones: CustomZone[] = [];
  if (raw === undefined) return zones;
  if (!Array.isArray(raw)) { ignored.push('zones'); return zones; }
  const seen = new Set<string>();
  raw.slice(0, MAX_ZONES).forEach((z, i) => {
    const zone = readZone(z, `zones[${i}]`, seen, ignored);
    if (zone) zones.push(zone);
  });
  if (raw.length > MAX_ZONES) ignored.push(`zones[${MAX_ZONES}…]`);
  return zones;
}

/** One zone. Its unknown fields are named before the zone itself is judged. */
function readZone(z: unknown, at: string, seen: Set<string>, ignored: string[]): CustomZone | null {
  if (!isObj(z)) { ignored.push(at); return null; }
  for (const k of Object.keys(z)) if (!ZONE_FIELDS.has(k)) ignored.push(`${at}.${k}`);
  const label = text(z.label, MAX_LABEL);
  const id = typeof z.id === 'string' && ZONE_ID.test(z.id) ? z.id : null;
  if (!label || !id || seen.has(id)) { ignored.push(at); return null; }
  seen.add(id);
  const match = readMatch(z.match, at, ignored);
  const color = colorOf(z.color);
  if (z.color !== undefined && color === null) ignored.push(`${at}.color`);
  const plan = readPlan(z.plan, at, ignored);
  const note = text(z.note, MAX_NOTE);
  if (z.note !== undefined && note === null) ignored.push(`${at}.note`);
  return { id, label, match, color, pin: z.pin === true, hide: z.hide === true, note, plan };
}

/** The zone keys a zone gathers, each checked against the frise's own names. */
function readMatch(raw: unknown, at: string, ignored: string[]): string[] {
  const match: string[] = [];
  if (Array.isArray(raw)) {
    raw.slice(0, MAX_MATCH).forEach((m, j) => {
      if (typeof m === 'string' && ZONE_KEY.test(m.trim())) match.push(m.trim());
      else ignored.push(`${at}.match[${j}]`);
    });
  } else if (raw !== undefined) ignored.push(`${at}.match`);
  return match;
}

/** A zone's features: a label and one of the three states, or dropped. */
function readPlan(raw: unknown, at: string, ignored: string[]): PlanItem[] {
  const plan: PlanItem[] = [];
  if (Array.isArray(raw)) {
    raw.slice(0, MAX_PLAN).forEach((item, j) => {
      const itemLabel = isObj(item) ? text(item.label, 80) : null;
      const state = isObj(item) && (PLAN_STATES as readonly unknown[]).includes(item.state) ? item.state as PlanState : null;
      if (itemLabel && state) plan.push({ label: itemLabel, state });
      else ignored.push(`${at}.plan[${j}]`);
    });
  } else if (raw !== undefined) ignored.push(`${at}.plan`);
  return plan;
}

/** The milestones: a label and an ISO day (or time), or dropped. */
function readMilestones(raw: unknown, ignored: string[]): Milestone[] {
  const milestones: Milestone[] = [];
  if (raw === undefined) return milestones;
  if (!Array.isArray(raw)) { ignored.push('milestones'); return milestones; }
  raw.slice(0, MAX_MILESTONES).forEach((m, i) => {
    const label = isObj(m) ? text(m.label, MAX_LABEL) : null;
    const at = isObj(m) && typeof m.at === 'string' && ISO_DAY.test(m.at.trim()) ? Date.parse(m.at.trim()) : NaN;
    if (!label || !Number.isFinite(at)) { ignored.push(`milestones[${i}]`); return; }
    milestones.push({ at, label });
  });
  return milestones;
}

/** The beads' own names and the kinds hidden, each kind one of BEAD_KINDS. */
function readBeads(raw: unknown, ignored: string[]): CustomView['beads'] {
  const beads: CustomView['beads'] = { names: {}, hide: [] };
  if (raw === undefined) return beads;
  if (!isObj(raw)) { ignored.push('beads'); return beads; }
  for (const k of Object.keys(raw)) if (k !== 'names' && k !== 'hide') ignored.push(`beads.${k}`);
  if (isObj(raw.names)) {
    for (const [k, v] of Object.entries(raw.names)) {
      const name = text(v, 30);
      if ((BEAD_KINDS as readonly string[]).includes(k) && name) beads.names[k as BeadKindName] = name;
      else ignored.push(`beads.names.${k}`);
    }
  } else if (raw.names !== undefined) ignored.push('beads.names');
  if (Array.isArray(raw.hide)) {
    for (const k of raw.hide) {
      if (typeof k === 'string' && (BEAD_KINDS as readonly string[]).includes(k)) beads.hide.push(k as BeadKindName);
      else ignored.push(`beads.hide.${String(k)}`);
    }
  } else if (raw.hide !== undefined) ignored.push('beads.hide');
  return beads;
}

/** The safe points: a sha prefix, lowercased, and a label, or dropped. */
function readSafePoints(raw: unknown, ignored: string[]): SafePoint[] {
  const safePoints: SafePoint[] = [];
  if (raw === undefined) return safePoints;
  if (!Array.isArray(raw)) { ignored.push('safePoints'); return safePoints; }
  raw.slice(0, MAX_SAFE_POINTS).forEach((sp, i) => {
    const commit = isObj(sp) && typeof sp.commit === 'string' && SHA.test(sp.commit.trim()) ? sp.commit.trim().toLowerCase() : null;
    const label = isObj(sp) ? text(sp.label, MAX_LABEL) : null;
    if (!commit || !label) { ignored.push(`safePoints[${i}]`); return; }
    safePoints.push({ commit, label });
  });
  return safePoints;
}

/** The window the agents suggest: '24h' or '7d', in hours; anything else is dropped. */
function readWindow(raw: unknown, ignored: string[]): CustomView['window'] {
  if (raw === '24h') return 24;
  if (raw === '7d') return 168;
  if (raw !== undefined) ignored.push('window');
  return null;
}

/** A plan's progress, or null when there is no plan: never « 0/0 », never 0 %. */
export function planProgress(plan: readonly PlanItem[]): { done: number; total: number } | null {
  return plan.length === 0 ? null : { done: plan.filter(p => p.state === 'done').length, total: plan.length };
}

/** The safe point a commit is, if an agent marked it. */
export function safePointOf(sha: string, points: readonly SafePoint[]): SafePoint | null {
  const s = sha.toLowerCase();
  return points.find(p => s.startsWith(p.commit)) ?? null;
}

/** The custom zone a frise zone key belongs to: the first that names it. */
export function zoneMap(view: CustomView | null): Map<string, CustomZone> {
  const out = new Map<string, CustomZone>();
  for (const z of view?.zones ?? []) for (const m of z.match) if (!out.has(m)) out.set(m, z);
  return out;
}

/**
 * The text a person copies to their agent: what the file is, the zone keys on
 * the frise RIGHT NOW (no agent can write `doc:31` if it never sees it), and a
 * complete example. In English, the language agents read.
 */
export function agentInstructions(zones: ReadonlyArray<{ key: string; title: string }>): string {
  const keys = zones.length > 0
    ? zones.map(z => `- ${z.key}  ${z.title}`).join('\n')
    : '- (no zone on the timeline yet)';
  return [
    'You can shape the "IDE Timeline" window of Mnemosyne OS for the person you work with, to fit how they work.',
    `Write the file ${VIEW_FILE_NAME} at the root of this repository (one JSON object, version 1). The window re-reads it every minute.`,
    'It is data only: an unknown or invalid field is ignored and listed in the window, never guessed. The file is versioned with git, so a bad setting is reverted like any change.',
    '',
    'Zones on the timeline right now (use these keys in "match"):',
    keys,
    '',
    'Example:',
    JSON.stringify({
      version: 1,
      by: 'your session title',
      window: '24h',
      zones: [{
        id: 'voice', label: 'Voice', match: ['doc:31', 'area:voice'], color: 'teal', pin: true, hide: false,
        note: 'Dictation works; the wake word is next.',
        plan: [{ label: 'Dictation', state: 'done' }, { label: 'Wake word', state: 'doing' }, { label: 'Voice settings page', state: 'todo' }],
      }],
      milestones: [{ at: '2026-10-30', label: 'Release 1.9' }],
      safePoints: [{ commit: 'da1d91942', label: 'Mail works on the timeline' }],
      beads: { names: { feat: 'new', fix: 'repair' }, hide: ['other'] },
      simple: true,
    }, null, 2),
    '',
    'Fields:',
    '- by: who wrote the file, shown as declared.',
    '- window: "24h" or "7d", used while the person has chosen none.',
    '- zones[]: id (letters, digits, - or _), label (60 chars), match (zone keys above; several keys merge into one lane), color (green, blue, amber, red, violet, teal, grey, or #rrggbb), pin (true: shown first), hide (true: hidden unless an agent waits or works there).',
    '- milestones[]: at (YYYY-MM-DD), label. A future milestone is listed under the axis.',
    '- beads: names renames the four commit kinds (feat, fix, perf, other); hide lists the kinds not drawn.',
    '',
    'For a person who builds by talking to you rather than reading code:',
    '- zones[].note: where the zone stands, in plain words (300 chars). Shown as said by you, with the time of the file.',
    '- zones[].plan[]: label and state ("todo", "doing", "done"). The lane shows the progress; a zone with a plan has its lane even before any commit.',
    '- Give a planned zone a "match" as soon as you know where its code lives: until then its commits land on another lane, and the planned one stays empty.',
    '- safePoints[]: commit (a sha, 7+ hex digits) and label: a commit where everything worked. Mark one after the person checked it works, so they can ask you to come back to it. The window never changes the repository.',
    '- simple: true hides the technical counters (commits linked to robots, claimed commits).',
    'Keep the note and the plan true: update them when the work moves, the person reads them as your word.',
  ].join('\n');
}
