// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationLiveModel — how the Création screen reads main's live events (doc
 * 270 §5.3): the reducer that folds them into the snapshot, the stream split
 * into the model's thought and its answer, the plan read while it is being
 * written (its tables and shared state too), each section's state; the answer
 * cut into prose and code blocks, what a step usually takes, how full a gauge
 * is (§14.13).
 *
 * The screen shows only what happens (doc 270 §6, « l'UI dit ce qui EST »):
 * every state here comes from an event of the engine's doors, never from a
 * timer that pretends.
 *
 * Pure: the screen and its tests share it.
 *
 * @module components/creation/creationLiveModel
 */
import type { CreationRecord, CreationRole } from '../../../../shared/types/creation/creationEngine';
import type { LiveCall, LiveCheck, LiveEvent, LiveJob, LiveSnapshot } from '../../../../shared/types/creation/creationLive';

/** Log lines the screen keeps (main keeps as many). */
const LOG_KEEP = 200;

function upsert<T extends { n: number }>(list: readonly T[], item: T): T[] {
  const i = list.findIndex((x) => x.n === item.n);
  if (i < 0) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

/**
 * Folds one event into the snapshot. An event already folded (its number is
 * not past the snapshot's) changes nothing; `gap` says one was missed in
 * between, and the snapshot must be asked again.
 */
export function applyLiveEvent(snap: LiveSnapshot, e: LiveEvent): { snap: LiveSnapshot; gap: boolean } {
  if (e.seq <= snap.seq) return { snap, gap: false };
  if (e.type === 'reset') return { snap: { ...e.snapshot, seq: e.seq }, gap: false };
  if (e.seq !== snap.seq + 1) return { snap, gap: true };
  const next: LiveSnapshot = { ...snap, seq: e.seq };
  switch (e.type) {
    case 'step': next.step = e.step; break;
    case 'call':
      // A new call starts its stream empty, as main's snapshot does: the Coder never shows the
      // last section's code under the next section's name.
      if (e.call.endedAt === null && !next.calls.some((c) => c.n === e.call.n)) next.stream = { call: e.call.n, text: '', dropped: 0 };
      next.calls = upsert(next.calls, e.call);
      break;
    case 'stream': {
      next.stream = next.stream && next.stream.call === e.call
        ? { ...next.stream, text: next.stream.text + e.text }
        : { call: e.call, text: e.text, dropped: 0 };
      const call = next.calls.find((c) => c.n === e.call);
      if (call) next.calls = upsert(next.calls, { ...call, chars: call.chars + e.text.length, pieces: call.pieces + e.pieces });
      break;
    }
    case 'received': next.received = e.received; break;
    case 'check': next.checks = upsert(next.checks, e.check); break;
    case 'record': next.record = e.record; break;
    case 'log': next.log = [...next.log, e.line].slice(-LOG_KEEP); break;
    case 'preview': next.preview = e.preview; break;
    case 'job': next.job = e.job; break;
  }
  return { snap: next, gap: false };
}

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

/** How many characters at the end of `text` could be the start of `tag` (held back until the tag is whole). */
function partialTag(text: string, tag: string): number {
  for (let k = Math.min(tag.length - 1, text.length); k > 0; k--) {
    if (text.endsWith(tag.slice(0, k))) return k;
  }
  return 0;
}

/**
 * The model's thought (inside `<think>…</think>`, the way the house door
 * streams it) apart from its answer. `thinking`: the stream ends inside a
 * thought. A tag cut in half at the very end is held back, never shown.
 */
export function splitThought(text: string): { thought: string; answer: string; thinking: boolean } {
  let thought = '';
  let answer = '';
  let i = 0;
  for (;;) {
    const open = text.indexOf(THINK_OPEN, i);
    if (open === -1) {
      const rest = text.slice(i);
      answer += rest.slice(0, rest.length - partialTag(rest, THINK_OPEN));
      return { thought, answer, thinking: false };
    }
    answer += text.slice(i, open);
    const close = text.indexOf(THINK_CLOSE, open + THINK_OPEN.length);
    if (close === -1) {
      const rest = text.slice(open + THINK_OPEN.length);
      thought += rest.slice(0, rest.length - partialTag(rest, THINK_CLOSE));
      return { thought, answer, thinking: true };
    }
    thought += text.slice(open + THINK_OPEN.length, close);
    i = close + THINK_CLOSE.length;
  }
}

/** A JSON string's body, with its escapes read. */
function unescapeJson(raw: string): string {
  return raw
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\(["\\/])/g, '$1')
    .replace(/\\n/g, ' ')
    .replace(/\\[bfrt]/g, ' ');
}

/** A table of the plan as the screen shows it: its columns by name, its rows counted. */
export interface VarTable { name: string; columns: string[]; rows: number }
/** A shared state of the plan as the screen shows it; `type` and `persist` are null until written. */
export interface VarState { name: string; type: string | null; fields: string[]; persist: boolean | null }

/** What the plan says so far, read from its answer while it streams. */
export interface PlanDraft {
  name: string | null;
  sections: { name: string; label: string | null }[];
  tables: VarTable[];
  state: VarState[];
}

type JsonPath = (string | number)[];
type JsonScalar = string | number | boolean | null;

/**
 * Reads a JSON text cut anywhere and hands each whole scalar with its path
 * (`['sections', 0, 'name']`). A value still being written is not handed: a
 * string not closed yet, a number or a literal at the very end (12 may become
 * 125). Reading stops where the first object closes.
 */
function scanPartialJson(text: string, onValue: (path: JsonPath, value: JsonScalar) => void): void {
  interface Frame { arr: boolean; key: string | null; idx: number; expectKey: boolean }
  const stack: Frame[] = [];
  const path = (): JsonPath => stack.map((f) => (f.arr ? f.idx : f.key ?? ''));
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text.charAt(i);
    const top = stack[stack.length - 1];
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (j >= n) return;
      const value = unescapeJson(text.slice(i + 1, j));
      i = j + 1;
      if (top && !top.arr && top.expectKey) {
        top.key = value;
        top.expectKey = false;
      } else if (top) {
        onValue(path(), value);
      }
      continue;
    }
    if (c === '{' || c === '[') {
      stack.push({ arr: c === '[', key: null, idx: 0, expectKey: c === '{' });
    } else if (c === '}' || c === ']') {
      stack.pop();
      if (!stack.length) return;
    } else if (c === ',') {
      if (top?.arr) top.idx += 1;
      else if (top) top.expectKey = true;
    } else if (top && /[-\dtfn]/.test(c)) {
      const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|null)/.exec(text.slice(i, i + 32));
      if (m) {
        const end = i + m[0].length;
        if (end >= n) return;
        if (top.arr || !top.expectKey) onValue(path(), JSON.parse(m[0]) as JsonScalar);
        i = end;
        continue;
      }
    }
    i += 1;
  }
}

/**
 * The plan as far as it is written: the app's name, its tables and its shared
 * state, each section, every one as soon as its name is complete. Read by
 * where each value sits in the JSON, so a table's or a state's name never
 * passes for a section's, whatever order the model writes the keys in.
 */
export function readPlanDraft(answer: string): PlanDraft {
  const draft: PlanDraft = { name: null, sections: [], tables: [], state: [] };
  const fence = answer.lastIndexOf('```json');
  const start = answer.indexOf('{', fence < 0 ? 0 : fence);
  if (start < 0) return draft;
  const read: DraftRead = { draft, sections: [], tables: [], state: [] };
  scanPartialJson(answer.slice(start), (path, value) => readDraftValue(read, path, value));
  collectSections(read);
  collectTables(read);
  collectState(read);
  return draft;
}

/** The plan read so far: the draft, and each list as written, holes and nameless rows included. */
interface DraftRead {
  draft: PlanDraft;
  sections: { name?: string; label?: string }[];
  tables: { name?: string; columns: string[]; rows: number }[];
  state: { name?: string; type: string | null; fields: string[]; persist: boolean | null }[];
}

/** One whole scalar of the plan, sent to the reader of the list it sits in. */
function readDraftValue(read: DraftRead, path: JsonPath, value: JsonScalar): void {
  const [top, i] = path;
  if (path.length === 1 && top === 'name' && typeof value === 'string') { read.draft.name = value; return; }
  if (typeof i !== 'number') return;
  if (top === 'sections') readSectionValue(read, i, path, value);
  else if (top === 'tables') readTableValue(read, i, path, value);
  else if (top === 'state') readStateValue(read, i, path, value);
}

/** `sections[i].name` and `sections[i].label`. */
function readSectionValue(read: DraftRead, i: number, path: JsonPath, value: JsonScalar): void {
  if (path.length !== 3 || typeof value !== 'string') return;
  const key = path[2];
  const s = (read.sections[i] ??= {});
  if (key === 'name') s.name = value;
  else if (key === 'label') s.label = value;
}

/** `tables[i].name`, `tables[i].columns[j].name`, and the rows counted from `tables[i].rows[j]`. */
function readTableValue(read: DraftRead, i: number, path: JsonPath, value: JsonScalar): void {
  const [, , key, j, inner] = path;
  const tb = (read.tables[i] ??= { columns: [], rows: 0 });
  if (path.length === 3 && key === 'name' && typeof value === 'string') tb.name = value;
  else if (key === 'columns' && typeof j === 'number' && inner === 'name' && path.length === 5 && typeof value === 'string') tb.columns[j] = value;
  else if (key === 'rows' && typeof j === 'number') tb.rows = Math.max(tb.rows, j + 1);
}

/** `state[i].name`, `.type`, `.persist`, and `state[i].fields[j].name`. */
function readStateValue(read: DraftRead, i: number, path: JsonPath, value: JsonScalar): void {
  const [, , key, j, inner] = path;
  const st = (read.state[i] ??= { type: null, fields: [], persist: null });
  if (path.length === 3 && key === 'name' && typeof value === 'string') st.name = value;
  else if (path.length === 3 && key === 'type' && typeof value === 'string') st.type = value;
  else if (path.length === 3 && key === 'persist' && typeof value === 'boolean') st.persist = value;
  else if (key === 'fields' && typeof j === 'number' && inner === 'name' && path.length === 5 && typeof value === 'string') st.fields[j] = value;
}

/** The sections with a whole name, each name once (the first one written wins). */
function collectSections(read: DraftRead): void {
  for (const s of read.sections) {
    if (s?.name && !read.draft.sections.some((d) => d.name === s.name)) read.draft.sections.push({ name: s.name, label: s.label ?? null });
  }
}

/** The tables with a whole name, their unnamed columns left out. */
function collectTables(read: DraftRead): void {
  for (const tb of read.tables) {
    if (tb?.name) read.draft.tables.push({ name: tb.name, columns: tb.columns.filter(Boolean), rows: tb.rows });
  }
}

/** The shared states with a whole name, their unnamed fields left out. */
function collectState(read: DraftRead): void {
  for (const st of read.state) {
    if (st?.name) read.draft.state.push({ name: st.name, type: st.type, fields: st.fields.filter(Boolean), persist: st.persist });
  }
}

/** The plan's tables and shared state: the record's once a plan passed, else the draft's. */
export interface PlanVars { tables: VarTable[]; state: VarState[] }

export function planVars(record: CreationRecord | null, draft: PlanDraft | null): PlanVars {
  const plan = record?.plan;
  if (!plan) return { tables: draft?.tables ?? [], state: draft?.state ?? [] };
  // A record written before a field existed reads as having none (records stay on disk for good).
  return {
    tables: (plan.tables ?? []).map((tb) => ({ name: tb.name, columns: (tb.columns ?? []).map((c) => c.name), rows: tb.rows?.length ?? 0 })),
    state: (plan.state ?? []).map((st) => ({ name: st.name, type: st.type, fields: (st.fields ?? []).map((f) => f.name), persist: st.persist })),
  };
}

/** What a section of the plan reads and writes: its shared states and the tables it reads. */
export interface SectionUse { reads: string[]; writes: string[]; tables: string[] }

export function sectionUse(record: CreationRecord | null, section: string | null): SectionUse | null {
  if (!record || !section) return null;
  const s = record.plan.sections.find((x) => x.name === section);
  return s ? { reads: s.reads ?? [], writes: s.writes ?? [], tables: s.tables ?? [] } : null;
}

/**
 * A model's thought or prose cut into its paragraphs, at the blank lines
 * outside a code fence: a paragraph already written never changes, so only
 * the last one is drawn again while the text streams.
 */
export function textChunks(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    if (!fenced && line.trim() === '') {
      if (cur.length) out.push(cur.join('\n'));
      cur = [];
      continue;
    }
    cur.push(line);
  }
  if (cur.length) out.push(cur.join('\n'));
  return out;
}

/**
 * One line of a model's text as the screen draws it. The markers stay as the
 * model typed them: a number is its own (`2.` after a blank line is not
 * renumbered 1), a bullet keeps its indent (`    *   **Role:**` is a nested
 * item, not italics), a code line is kept whole.
 */
export type ModelLine =
  | { kind: 'head'; level: 1 | 2 | 3; text: string }
  | { kind: 'item'; indent: number; marker: string; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'rule' };

/**
 * The lines of a model's thought or prose, by the few marks models write when
 * they reason: headings, numbered and bulleted items at any indent, fenced
 * code, a rule. Nothing else is read as markup, so nothing else is lost.
 */
export function modelLines(text: string): ModelLine[] {
  const out: ModelLine[] = [];
  let fenced = false;
  for (const raw of text.split('\n')) {
    if (/^\s*```/.test(raw)) { fenced = !fenced; continue; }
    if (fenced) { out.push({ kind: 'code', text: raw }); continue; }
    const head = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(raw);
    if (head) { out.push({ kind: 'head', level: Math.min(3, (head[1] ?? '').length) as 1 | 2 | 3, text: head[2] ?? '' }); continue; }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) { out.push({ kind: 'rule' }); continue; }
    const item = /^(\s*)(\d{1,3}[.)]|[-*•+])\s+(.*)$/.exec(raw);
    if (item) {
      const indent = (item[1] ?? '').replace(/\t/g, '    ').length;
      const mark = item[2] ?? '';
      const marker = /\d/.test(mark) ? mark : '•';
      out.push({ kind: 'item', indent: Math.min(indent, 24), marker, text: item[3] ?? '' });
      continue;
    }
    out.push({ kind: 'text', text: raw });
  }
  return out;
}

/** A run of a model's line: plain, `**bold**`, or `` `code` ``. */
export interface InlinePart { kind: 'text' | 'bold' | 'code'; s: string }

/**
 * Bold and inline code, and nothing else: a lone `*` stays a star
 * (`price * qty * 2`), a `$` stays a dollar (`${a}`). A pair still open at the
 * end of a streamed line stays as typed until it closes.
 */
export function inlineParts(text: string): InlinePart[] {
  const out: InlinePart[] = [];
  const re = /\*\*(?=\S)(.+?)(?<=\S)\*\*|`([^`\n]+)`/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ kind: 'text', s: text.slice(last, m.index) });
    out.push(m[1] !== undefined ? { kind: 'bold', s: m[1] } : { kind: 'code', s: m[2] ?? '' });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', s: text.slice(last) });
  return out;
}

/** A piece of a model's answer: prose, or a block of code in its language (the fence's tag). */
export interface AnswerSegment { code: boolean; lang: string; text: string }

/** Whether an answer without any fence is the code itself (sections and plans may come unfenced). */
function looksLikeCode(text: string, fallback: string): boolean {
  const head = text.trimStart();
  if (fallback === 'json') return head.startsWith('{') || head.startsWith('[');
  return /^(?:(?:function|const|let|var|import|export|class|return)\b|\/\/|\/\*|<|\(|\{)/.test(head);
}

/**
 * The answer cut into prose and code blocks, the fences themselves left out.
 * A fence still being written (its last line ` `` `) is held back; a block
 * not closed yet runs to the end. `fallback`: the language of a block whose
 * fence names none, and of an answer written without any fence.
 */
export function answerSegments(answer: string, fallback: string): AnswerSegment[] {
  const lines = answer.split('\n');
  const last = lines[lines.length - 1];
  if (last !== undefined && /^\s*`{1,2}$/.test(last)) lines.pop();
  if (!lines.some((l) => /^\s*```/.test(l))) {
    const text = lines.join('\n');
    return text.trim() ? [{ code: looksLikeCode(text, fallback), lang: fallback, text }] : [];
  }
  const parts: { code: boolean; lang: string; lines: string[] }[] = [];
  let cur: { code: boolean; lang: string; lines: string[] } | null = null;
  for (const line of lines) {
    const fence = /^\s*```\s*([A-Za-z0-9_+-]*)/.exec(line);
    if (fence) {
      if (cur?.code) {
        cur = null;
      } else {
        cur = { code: true, lang: (fence[1] ?? '').toLowerCase() || fallback, lines: [] };
        parts.push(cur);
      }
      continue;
    }
    if (!cur) {
      cur = { code: false, lang: '', lines: [] };
      parts.push(cur);
    }
    cur.lines.push(line);
  }
  return parts
    .map((p) => ({ code: p.code, lang: p.lang, text: p.lines.join('\n') }))
    .filter((p) => p.code || p.text.trim());
}

/** The call that writes now: the last one not ended. */
export function currentCall<C extends { endedAt: number | null }>(snap: { calls: readonly C[] }): C | null {
  for (let i = snap.calls.length - 1; i >= 0; i--) {
    const call = snap.calls[i];
    if (call && call.endedAt === null) return call;
  }
  return null;
}

/** The check that runs now, when the step is a check. */
export function currentCheck(snap: Pick<LiveSnapshot, 'checks' | 'step'>): LiveCheck | null {
  if (snap.step.what !== 'checking') return null;
  const n = snap.step.check;
  return snap.checks.find((c) => c.n === n) ?? null;
}

export type SectionPhase = 'todo' | 'writing' | 'checking' | 'green' | 'red';

/** The model name the engine records on a whole page's send-back (creationEngine): never a model's try. */
export const PAGE_CHECK_MODEL = 'page-check';

/** One section as the screen shows it. */
export interface SectionView {
  name: string;
  label: string;
  role: string;
  /** The shared states it reads and writes (the plan's contract). */
  reads: string[];
  writes: string[];
  phase: SectionPhase;
  /** The models' tries of its current contract; a send-back by the whole page is not one. */
  tries: number;
  /** Why it is red, or why its last try was refused. */
  reasons: string[];
  /** Its last try went to the large model (doc 270 §4.3). */
  escalated: boolean;
  /** Tries of earlier contracts, before a phase changed the section. */
  history: number;
}

/** Each section of the record's plan, with what is happening to it now. */
export function sectionViews(snap: {
  record: CreationRecord | null; calls: readonly CallRef[]; checks: LiveSnapshot['checks']; step: LiveSnapshot['step'];
}): SectionView[] {
  const record = snap.record;
  if (!record) return [];
  const call = currentCall(snap);
  const check = currentCheck(snap);
  return record.plan.sections.map((s) => {
    const sec = record.sections[s.name];
    const last = sec?.attempts.at(-1);
    const lastTry = sec?.attempts.filter((a) => a.model !== PAGE_CHECK_MODEL).at(-1);
    // A record written before a field existed reads as having none (records stay on disk for good).
    let phase: SectionPhase = sec?.status === 'green' ? 'green' : sec?.status === 'red' ? 'red' : 'todo';
    if (call && call.section === s.name) phase = 'writing';
    if (check && check.section === s.name) phase = 'checking';
    return {
      name: s.name, label: s.label, role: s.role, reads: s.reads ?? [], writes: s.writes ?? [], phase,
      tries: sec?.attempts.filter((a) => a.model !== PAGE_CHECK_MODEL).length ?? 0,
      reasons: last && !last.ok ? last.reasons : [],
      escalated: lastTry?.role === 'escalate',
      history: sec?.history?.length ?? 0,
    };
  });
}

/** What a section's chip says, by the bench viewer's words. */
export type SectionChip =
  | { key: 'todo' | 'writing' | 'rewriting' | 'checking' | 'green' | 'red' }
  | { key: 'greenAfter'; n: number };

/** The chip of a section: a retry says so, a green won after several tries says how many. */
export function sectionChip(view: Pick<SectionView, 'phase' | 'tries'>): SectionChip {
  switch (view.phase) {
    case 'writing': return { key: view.tries > 0 ? 'rewriting' : 'writing' };
    case 'checking': return { key: 'checking' };
    case 'green': return view.tries > 1 ? { key: 'greenAfter', n: view.tries } : { key: 'green' };
    case 'red': return { key: 'red' };
    default: return { key: 'todo' };
  }
}

/** A call, without the counters that move with each streamed piece: what the slow panes read. */
export interface CallRef {
  n: number;
  role: CreationRole;
  section: string | null;
  model: string;
  attempt: number;
  startedAt: number;
  endedAt: number | null;
}

/** The calls as the slow panes read them. */
export function callRefs(calls: readonly LiveCall[]): CallRef[] {
  return calls.map(({ n, role, section, model, attempt, startedAt, endedAt }) => ({ n, role, section, model, attempt, startedAt, endedAt }));
}

/** Changes when a call starts or ends, never with a streamed piece: the slow panes redraw on it alone. */
export function callsKey(calls: readonly LiveCall[]): string {
  return calls.map((c) => `${c.n}:${c.endedAt ?? ''}`).join('|');
}

/**
 * A try of a section as the screen lists it, by the bench viewer's rules
 * (tools/creation-bench/viewer.html, after its cold review): a send-back by
 * the whole page is said as such and never numbered as a try; the try being
 * written or checked follows the recorded ones; a try from an earlier run of
 * the creation is marked.
 */
export type AttemptLine =
  | { kind: 'try'; n: number; role: CreationRole; model: string; ms: number; ok: boolean; reasons: string[]; note: string | null; before: boolean }
  | { kind: 'sentBack'; at: number; reasons: string[]; before: boolean }
  | { kind: 'live'; n: number; role: CreationRole | null; model: string | null; what: 'writing' | 'checking' };

/** The tries of section `name`, then the one being written or checked now. */
export function attemptLines(
  record: CreationRecord | null,
  name: string,
  job: Pick<LiveJob, 'startedAt'> | null,
  live: { call: CallRef | null; check: Pick<LiveCheck, 'section' | 'ok'> | null },
): AttemptLine[] {
  const before = (at: number): boolean => !!job && at < job.startedAt;
  let k = 0;
  const lines: AttemptLine[] = (record?.sections[name]?.attempts ?? []).map((a): AttemptLine => {
    if (a.model === PAGE_CHECK_MODEL) return { kind: 'sentBack', at: a.at, reasons: a.reasons, before: before(a.at) };
    k += 1;
    return { kind: 'try', n: k, role: a.role, model: a.model, ms: a.ms, ok: a.ok, reasons: a.ok ? [] : a.reasons, note: a.note, before: before(a.at) };
  });
  // The engine records a try once its check is over: the one written or checked now is the next.
  if (live.call && live.call.endedAt === null && live.call.section === name) {
    lines.push({ kind: 'live', n: k + 1, role: live.call.role, model: live.call.model, what: 'writing' });
  } else if (live.check && live.check.ok === null && live.check.section === name) {
    lines.push({ kind: 'live', n: k + 1, role: null, model: null, what: 'checking' });
  }
  return lines;
}

/** A try at the plan, or at a phase's operations. */
export interface PlanAttemptLine {
  kind: 'plan' | 'phase';
  n: number;
  model: string;
  /** Null while it is being written. */
  ms: number | null;
  /** Null while it is written, or when no record holds its verdict yet (one is written once a plan passes). */
  ok: boolean | null;
  problems: string[];
  /** What code mended in the plan without asking again. */
  notes: string[];
  /** From before this phase. */
  before: boolean;
  live: boolean;
}

/**
 * The plan's tries: the record's, numbered per kind (a phase's first try is
 * « Phase, try 1 » after the plan's); before any plan passed, this job's plan
 * calls, whose verdicts only the journal holds.
 */
export function planAttemptLines(
  record: CreationRecord | null,
  job: Pick<LiveJob, 'kind' | 'startedAt'> | null,
  calls: readonly CallRef[],
): PlanAttemptLine[] {
  const counts = { plan: 0, phase: 0 };
  const lines: PlanAttemptLine[] = (record?.planAttempts ?? []).map((a) => {
    counts[a.kind] += 1;
    return {
      kind: a.kind, n: counts[a.kind], model: a.model, ms: a.ms, ok: a.ok, problems: a.problems, notes: a.notes,
      before: job?.kind === 'change' && a.at < job.startedAt, live: false,
    };
  });
  const kind = job?.kind === 'change' ? 'phase' : 'plan';
  const planCalls = calls.filter((c) => c.role === 'plan');
  if (!record) {
    return planCalls.map((c) => ({
      kind, n: c.attempt, model: c.model, ms: c.endedAt === null ? null : c.endedAt - c.startedAt, ok: null,
      problems: [], notes: [], before: false, live: c.endedAt === null,
    }));
  }
  const running = planCalls.find((c) => c.endedAt === null);
  if (running) lines.push({ kind, n: counts[kind] + 1, model: running.model, ms: null, ok: null, problems: [], notes: [], before: false, live: true });
  return lines;
}

/** A check of the whole page. */
export interface PageCheckLine { n: number; at: number; ok: boolean; reasons: string[]; before: boolean }

/** The record's checks of the whole page, numbered; those from an earlier run of the creation marked. */
export function pageCheckLines(record: CreationRecord | null, job: Pick<LiveJob, 'startedAt'> | null): PageCheckLine[] {
  return (record?.pageChecks ?? []).map((p, i) => ({ n: i + 1, at: p.at, ok: p.ok, reasons: p.reasons, before: !!job && p.at < job.startedAt }));
}

/** Sections a phase took out of the plan: the record keeps their tries. */
export function removedSections(record: CreationRecord | null): string[] {
  if (!record) return [];
  const planned = new Set(record.plan.sections.map((s) => s.name));
  return Object.keys(record.sections).filter((name) => !planned.has(name));
}

/** A duration in whole minutes and seconds, for « 6 min 39 s ». */
export function durationOf(ms: number): { min: number; sec: number } {
  const total = Math.max(0, Math.round(ms / 1000));
  return { min: Math.floor(total / 60), sec: total % 60 };
}

/** Green sections over all of them. */
export function progressOf(record: CreationRecord | null): { green: number; total: number } {
  if (!record) return { green: 0, total: 0 };
  const total = record.plan.sections.length;
  const green = record.plan.sections.filter((s) => record.sections[s.name]?.status === 'green').length;
  return { green, total };
}

/** What the step that runs is about, for its line on the screen. */
export type StepTopic =
  | { kind: 'idle' }
  | { kind: 'starting' }
  /** `install`: the engine of the model is downloaded first, this far (whole percents). */
  | { kind: 'loading'; model: string; install?: number }
  | { kind: 'writing'; role: CreationRole; section: string | null; attempt: number; model: string }
  | { kind: 'checking'; section: string | null }
  | { kind: 'finished' };

/**
 * The step's subject, read from the call or the check it points at. A step
 * whose call is not in the snapshot yet reads as starting, never as a guess.
 */
export function stepTopic(snap: Pick<LiveSnapshot, 'step' | 'calls' | 'checks'>): StepTopic {
  const step = snap.step;
  switch (step.what) {
    case 'idle': return { kind: 'idle' };
    case 'starting': return { kind: 'starting' };
    case 'loading': return step.install === undefined ? { kind: 'loading', model: step.model } : { kind: 'loading', model: step.model, install: step.install };
    case 'writing': {
      const call = snap.calls.find((c) => c.n === step.call);
      return call ? { kind: 'writing', role: call.role, section: call.section, attempt: call.attempt, model: call.model } : { kind: 'starting' };
    }
    case 'checking': return { kind: 'checking', section: currentCheck(snap)?.section ?? null };
    case 'finished': return { kind: 'finished' };
  }
}

/** What the step that runs usually takes: the median of `n` such steps before it. */
export interface StepEstimate { ms: number; n: number }

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid];
  if (hi === undefined) return null;
  if (sorted.length % 2) return hi;
  const lo = sorted[mid - 1];
  return lo === undefined ? null : (lo + hi) / 2;
}

/**
 * How long the step that runs usually takes, from the same steps already done:
 * a call, from this job's ended calls of the same role on the same model, and
 * from the record's tries of the runs before it (`labelOf` turns a recorded
 * model id into the label a live call carries); a check, from this job's
 * checks of the same kind (a section, or the whole page). Null with nothing
 * to go by: no number is made up.
 */
export function stepEstimate(
  snap: Pick<LiveSnapshot, 'step' | 'calls' | 'checks' | 'record' | 'job'>,
  labelOf: (id: string) => string = (id) => id,
): StepEstimate | null {
  const step = snap.step;
  let samples: number[] = [];
  if (step.what === 'writing') {
    const found = callSamples(snap, step.call, labelOf);
    if (!found) return null;
    samples = found;
  } else if (step.what === 'checking') {
    const found = checkSamples(snap, step.check);
    if (!found) return null;
    samples = found;
  }
  const ms = median(samples);
  return ms === null ? null : { ms, n: samples.length };
}

type EstimateSnap = Pick<LiveSnapshot, 'step' | 'calls' | 'checks' | 'record' | 'job'>;

/** The durations of the calls like call `n`: this job's ended ones, then the record's tries of the runs before; null when `n` is not in the snapshot. */
function callSamples(snap: EstimateSnap, n: number, labelOf: (id: string) => string): number[] | null {
  const call = snap.calls.find((c) => c.n === n);
  if (!call) return null;
  const before = (at: number) => !!snap.job && at < snap.job.startedAt;
  const samples = snap.calls
    .flatMap((c) => (c.n !== call.n && c.endedAt !== null && !c.error && c.role === call.role && c.model === call.model
      ? [c.endedAt - c.startedAt] : []));
  const record = snap.record;
  if (record && call.role === 'plan') {
    const kind = snap.job?.kind === 'change' ? 'phase' : 'plan';
    samples.push(...record.planAttempts.filter((a) => a.kind === kind && before(a.at) && labelOf(a.model) === call.model).map((a) => a.ms));
  } else if (record) {
    for (const sec of Object.values(record.sections)) {
      for (const a of sec.attempts) {
        if (a.model !== PAGE_CHECK_MODEL && a.role === call.role && before(a.at) && labelOf(a.model) === call.model) samples.push(a.ms);
      }
    }
  }
  return samples;
}

/** The durations of this job's checks of the same kind as check `n` (a section, or the whole page); null when `n` is not in the snapshot. */
function checkSamples(snap: EstimateSnap, n: number): number[] | null {
  const check = snap.checks.find((c) => c.n === n);
  if (!check) return null;
  return snap.checks
    .flatMap((c) => (c.n !== check.n && c.ms !== null && (c.section === null) === (check.section === null) ? [c.ms] : []));
}

/** How full a gauge is: from 85 % it warns, from 95 % it is saturated. */
export function loadLevel(pct: number | null): 'ok' | 'warn' | 'bad' {
  if (pct === null || !Number.isFinite(pct)) return 'ok';
  return pct >= 95 ? 'bad' : pct >= 85 ? 'warn' : 'ok';
}

/** Streamed pieces per second over the last `windowMs`, from (time, pieces) samples; null under one second of data. */
export function rateOf(samples: readonly { at: number; pieces: number }[], now: number, windowMs = 5_000): number | null {
  const recent = samples.filter((s) => now - s.at <= windowMs);
  const first = recent[0];
  if (recent.length < 2 || !first) return null;
  const span = (now - first.at) / 1000;
  if (span < 1) return null;
  const pieces = recent.slice(1).reduce((sum, s) => sum + s.pieces, 0);
  return pieces / span;
}

/** `m:ss`, or `h:mm:ss` past an hour. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** The preview's address for a creation and its version (creationProtocol.creationUrl, main: the id behind `c-`). */
export function previewUrl(slug: string, version: number): string {
  return `mnemo-creation://c-${slug}/preview/index.html?v=${version}`;
}

/**
 * A checked page's address, on a host of its own (creationProtocol.PAGE_HOST,
 * main: `k<tag>-<slug>`): the page keeps its own storage, apart from the
 * preview's. The tag is the page file's time and number, unique per page.
 */
export function checkPageUrl(slug: string, page: string): string {
  const file = page.split('/').pop() ?? page;
  const tag = file.split('-').slice(0, 2).join('').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || '0';
  return `mnemo-creation://k${tag}-${slug}/${page.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * What a section's checked page sends the frame that shows it, with its own height
 * (creationEnvelope.PAGE_HEIGHT_MESSAGE, main; doc 270 §14.14).
 */
export const PAGE_HEIGHT_MESSAGE = 'MNEMO_PAGE_HEIGHT';

/** The last page checked for `section` (null: the whole app) in this job, if one was written. */
export function lastPageOf(checks: readonly Pick<LiveCheck, 'section' | 'page'>[], section: string | null): string | null {
  for (let i = checks.length - 1; i >= 0; i--) {
    const c = checks[i];
    if (c && c.section === section && c.page) return c.page;
  }
  return null;
}

/** The cartridge id of a created app (creationEnvelope.appId, main). */
export function createdAppId(slug: string): string {
  return `@mnemosyne-creations/${slug}`;
}
