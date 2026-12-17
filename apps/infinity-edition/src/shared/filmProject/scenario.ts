// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filmProject/scenario.ts — a film's shooting script, read from `scenario.json`
 * in the film folder (doc 200 §14).
 *
 * The scenario comes before the script: parts → sequences → shots, each shot
 * with what is filmed (camera, screen, an extract, motion graphics), how long
 * it lasts, what is seen and who says what. The Films window shows it, and the
 * shooting list is the same data filtered by kind: never a second file.
 *
 *  - Pure: no disk, no Electron. `filmStatus` hands it the parsed JSON, so the
 *    `avatar-film status` bundle reads the very same scenario.
 *  - A duration that is not written is unknown (null), never 0: totals add only
 *    what is known and say how many shots were left out.
 *  - A shot that does not parse refuses the whole file, named by where it is:
 *    a scenario shown with a hole in it would lie about the film's length.
 *
 * @module filmProject/scenario
 */

/** What a shot shows: the real camera, a capture of the screen, someone else's video, motion graphics. */
export const SHOT_KINDS = ['cam', 'screen', 'extract', 'mg'] as const;
export type ShotKind = (typeof SHOT_KINDS)[number];

/** One thing said in a shot, by whom: the voice is recorded or rendered from it. */
export interface ScenarioLine {
  who: string;
  text: string;
}

/** One shot: the unit the camera, the capture and the edit work in. */
export interface ScenarioShot {
  n: string;
  kinds: ShotKind[];
  /** Seconds; `min === max` for a fixed length, both null when not written. */
  min: number | null;
  max: number | null;
  /** Where the shot starts, at the shortest cut; null once a shot before it has no length. */
  start: number | null;
  image: string;
  lines: ScenarioLine[];
  note?: string;
}

/** What a group of shots adds up to, with the unknown kept apart so a total never lies. */
export interface ScenarioSpan {
  /** Sum of the known shortest lengths, null when none is known. */
  min: number | null;
  max: number | null;
  /** Shots without a length, left out of the sums. */
  unknown: number;
  shots: number;
}

/** A run of shots under one heading and one music cue. */
export interface ScenarioSequence extends ScenarioSpan {
  title: string;
  music?: string;
  note?: string;
  list: ScenarioShot[];
}

/** A part of the film: a YouTube chapter, written and shot on its own. */
export interface ScenarioPart extends ScenarioSpan {
  id: string;
  title: string;
  note?: string;
  sequences: ScenarioSequence[];
}

/** A point to check before shooting or publishing, with what is known of it. */
export interface ScenarioTodo {
  text: string;
  /** `done`: proven; `todo`: still to do; `risk`: a known doubt. */
  state: 'done' | 'todo' | 'risk';
}

/** The whole shooting script of a film. */
export interface Scenario extends ScenarioSpan {
  title?: string;
  parts: ScenarioPart[];
  todo: ScenarioTodo[];
}

/** The scenario, or the code and the place that made the file refused. */
export type ScenarioRead = { ok: true; scenario: Scenario } | { ok: false; error: string; where?: string };

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const secs = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

class Refused extends Error {
  constructor(readonly code: string, readonly where: string) {
    super(code);
  }
}

/** `6`, `[6, 8]` or absent → `{ min, max }`. Anything else is refused. */
function lengthOf(v: unknown, where: string): { min: number | null; max: number | null } {
  if (v === undefined || v === null) return { min: null, max: null };
  const one = secs(v);
  if (one !== null) return { min: one, max: one };
  if (Array.isArray(v) && v.length === 2) {
    const a = secs(v[0]);
    const b = secs(v[1]);
    if (a !== null && b !== null && a <= b) return { min: a, max: b };
  }
  throw new Refused('BAD_SECONDS', where);
}

function span(items: { min: number | null; max: number | null; unknown: number; shots: number }[]): ScenarioSpan {
  const known = items.filter((i) => i.min !== null);
  return {
    min: known.length ? known.reduce((s, i) => s + (i.min ?? 0), 0) : null,
    max: known.length ? known.reduce((s, i) => s + (i.max ?? 0), 0) : null,
    unknown: items.reduce((s, i) => s + i.unknown, 0),
    shots: items.reduce((s, i) => s + i.shots, 0),
  };
}

function shotOf(raw: unknown, where: string): Omit<ScenarioShot, 'start'> {
  const o = obj(raw);
  if (!o) throw new Refused('BAD_SHOT', where);
  const n = str(o.n) ?? (typeof o.n === 'number' ? String(o.n) : undefined);
  if (!n) throw new Refused('SHOT_WITHOUT_NUMBER', where);
  const at = `${where}#${n}`;
  const kindsRaw = Array.isArray(o.kinds) ? o.kinds : typeof o.kinds === 'string' ? [o.kinds] : [];
  if (!kindsRaw.length) throw new Refused('SHOT_WITHOUT_KIND', at);
  const kinds = kindsRaw.map((k) => {
    if (!(SHOT_KINDS as readonly unknown[]).includes(k)) throw new Refused('BAD_KIND', at);
    return k as ShotKind;
  });
  // Absent is fine; anything else than a list is a typo that would hide a dialogue.
  if (o.lines !== undefined && !Array.isArray(o.lines)) throw new Refused('BAD_LINE', at);
  if (o.image !== undefined && typeof o.image !== 'string') throw new Refused('BAD_SHOT', at);
  const lines = (Array.isArray(o.lines) ? o.lines : []).map((l, i) => {
    const lo = obj(l);
    const who = str(lo?.who);
    const text = str(lo?.text);
    if (!who || !text) throw new Refused('BAD_LINE', `${at}/${i + 1}`);
    return { who, text };
  });
  const note = str(o.note);
  return { n, kinds, ...lengthOf(o.seconds, at), image: str(o.image) ?? '', lines, ...(note ? { note } : {}) };
}

/** The scenario a parsed `scenario.json` describes, or why it is refused. */
export function parseScenario(raw: unknown): ScenarioRead {
  try {
    const root = obj(raw);
    if (!root) throw new Refused('NOT_AN_OBJECT', '');
    if (!Array.isArray(root.parts) || !root.parts.length) throw new Refused('NO_PARTS', '');
    const clock: Clock = { at: 0 };
    const parts: ScenarioPart[] = root.parts.map((p, pi) => readPart(p, pi, clock));
    const ids = parts.map((p) => p.id);
    const dup = ids.find((id, i) => ids.indexOf(id) !== i);
    if (dup) throw new Refused('DUPLICATE_PART', dup);
    const todo = readTodo(root);
    const title = str(root.title);
    return { ok: true, scenario: { ...(title ? { title } : {}), parts, todo, ...span(parts) } };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.code, ...(err.where ? { where: err.where } : {}) };
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** The film's running time at the next shot; null once a shot of unknown length has passed. */
interface Clock { at: number | null }

function readPart(p: unknown, pi: number, clock: Clock): ScenarioPart {
  const po = obj(p);
  const pid = str(po?.id) ?? `p${pi + 1}`;
  if (!po || !str(po.title)) throw new Refused('BAD_PART', pid);
  if (!Array.isArray(po.sequences)) throw new Refused('BAD_PART', pid);
  const sequences: ScenarioSequence[] = po.sequences.map((s, si) => readSequence(s, si, pid, clock));
  const titles = sequences.map((q) => q.title);
  const twice = titles.find((x, i) => titles.indexOf(x) !== i);
  if (twice) throw new Refused('DUPLICATE_SEQUENCE', `${pid}/${twice}`);
  const note = str(po.note);
  return { id: pid, title: str(po.title)!, ...(note ? { note } : {}), sequences, ...span(sequences) };
}

function readSequence(s: unknown, si: number, pid: string, clock: Clock): ScenarioSequence {
  const so = obj(s);
  const where = `${pid}/${si + 1}`;
  if (!so || !str(so.title) || !Array.isArray(so.shots)) throw new Refused('BAD_SEQUENCE', where);
  const list: ScenarioShot[] = so.shots.map((sh) => {
    const shot = shotOf(sh, where);
    const start = clock.at;
    clock.at = clock.at !== null && shot.min !== null ? clock.at + shot.min : null;
    return { ...shot, start };
  });
  const numbers = list.map((x) => x.n);
  const twice = numbers.find((n, i) => numbers.indexOf(n) !== i);
  if (twice) throw new Refused('DUPLICATE_SHOT', `${where}#${twice}`);
  const music = str(so.music);
  const note = str(so.note);
  return {
    title: str(so.title)!,
    ...(music ? { music } : {}),
    ...(note ? { note } : {}),
    list,
    ...span(list.map((x) => ({ min: x.min, max: x.max, unknown: x.min === null ? 1 : 0, shots: 1 }))),
  };
}

function readTodo(root: Record<string, unknown>): ScenarioTodo[] {
  if (root.todo !== undefined && !Array.isArray(root.todo)) throw new Refused('BAD_TODO', '');
  return (Array.isArray(root.todo) ? root.todo : []).map((t, i) => {
    const to = obj(t);
    const text = str(to?.text);
    const state = to?.state;
    if (!text || (state !== 'done' && state !== 'todo' && state !== 'risk')) throw new Refused('BAD_TODO', String(i + 1));
    return { text, state };
  });
}

/** The shots of a scenario that show one of `kinds`, in order, with their part and sequence. */
export function shotsOfKind(s: Scenario, kinds: readonly ShotKind[]): { part: string; sequence: string; shot: ScenarioShot }[] {
  return s.parts.flatMap((p) => p.sequences.flatMap((q) => q.list.filter((x) => x.kinds.some((k) => kinds.includes(k))).map((shot) => ({ part: p.title, sequence: q.title, shot }))));
}
