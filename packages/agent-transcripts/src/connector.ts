/**
 * Connector interpreter — reads a declarative connector and applies it to raw
 * files. Doc 93 §3.
 *
 * The connector is DATA: paths are walked, never evaluated. A hostile connector
 * can at worst mislabel a field; it cannot execute. That property is the whole
 * reason an open connector catalogue is defensible, so nothing in this file may
 * ever grow a code path that runs connector-supplied strings.
 */

import { shellWriteTargets } from './shellWrites';
import {
  asCount,
  dayKey,
  emptyCounts,
  type Artifact,
  type Connector,
  type DocState,
  type SessionState,
  type TokenCounts,
  type UsageSpec,
} from './connectorTypes';

export * from './connectorTypes';

/**
 * Walk a dotted path. `a.b` descends keys; a trailing `[]` marks the value as
 * an array to iterate. Returns undefined rather than throwing.
 */
export function pick(obj: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  const wantsArray = path.endsWith('[]');
  const clean = wantsArray ? path.slice(0, -2) : path;
  let cur: unknown = obj;
  for (const key of clean.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  if (wantsArray && !Array.isArray(cur)) {
    // A single object iterates as one element (e.g. OpenClaw trajectory export).
    if (cur !== null && typeof cur === 'object') return [cur];
    return undefined;
  }
  return cur;
}

/** Shallow "every declared key matches" test. Used for `where` clauses. */
function matches(obj: unknown, where: Record<string, unknown>): boolean {
  if (obj === null || typeof obj !== 'object') return false;
  const rec = obj as Record<string, unknown>;
  return Object.entries(where).every(([k, v]) => rec[k] === v);
}

/**
 * Parse the complete lines of a chunk, stopping at the last complete newline
 * so a half-written JSON line does not look like format drift (doc 93 §5).
 */
export function completeLines(text: string): string[] {
  const parts = text.split(/\r?\n/);
  if (!/\r?\n$/.test(text)) parts.pop();
  return parts.filter(l => l.trim().length > 0);
}

/** The session directory for a transcript buried under `tree.subPath`. */
function sessionDirOf(conn: Connector, path: string): string | null {
  const segs = path.replace(/\\/g, '/').split('/').filter(Boolean);
  if (conn.tree?.nest === 'session-dir') return segs[segs.length - 2] ?? null;
  const depth = (conn.tree?.subPath ?? '').split('/').filter(Boolean).length;
  return segs[segs.length - depth - 2] ?? null;
}

/** Never coerce: absent stays absent. */
export function asString(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** Plain text of a turn, whether the harness stored a string or content parts. */
function turnText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((p): p is { type: string; text?: string } => !!p && typeof p === 'object')
    .filter(p => p.type === 'text' && typeof p.text === 'string')
    .map(p => p.text as string)
    .join('\n');
}

/** The slice between two literal markers, or the whole string when they are not both present. */
function clipBetween(text: string, between?: { start: string; end: string }): string {
  if (!between) return text;
  const from = text.indexOf(between.start);
  if (from < 0) return text;
  const to = text.indexOf(between.end, from + between.start.length);
  if (to < 0) return text;
  return cleanMetadata(text.slice(from + between.start.length, to));
}

function cleanMetadata(text: string): string {
  return text
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '')
    .replace(/<EPHEMERAL_MESSAGE>[\s\S]*?<\/EPHEMERAL_MESSAGE>/g, '')
    .trim();
}

/** How many human turns to keep per session. */
const MAX_HUMAN_TURNS = 40;
/** How many files one session may list before setting `artifactsCapped`. */
export const MAX_ARTIFACTS = 400;

/** Add one file to a session, unless it is already there or the list is full. */
function addArtifact(
  st: SessionState,
  seen: Set<string>,
  target: string | null,
  origin: Artifact['origin'],
  at: string | null,
): void {
  if (!target || seen.has(target)) return;
  if (st.artifacts.length >= MAX_ARTIFACTS) { st.artifactsCapped = true; return; }
  seen.add(target);
  st.artifacts.push({ path: target, origin, at });
}

/** Fold one line's usage into the per-day map, unless this call is already in it. */
function accumulateUsage(
  spec: UsageSpec,
  line: unknown,
  ts: string | null,
  byDay: Record<string, TokenCounts>,
  seenCalls: Set<string>,
): void {
  if (spec.where && !matches(line, spec.where)) return;

  const id = spec.callId ? asString(pick(line, spec.callId)) : null;
  if (id !== null && seenCalls.has(id)) return;

  const f = spec.fields;
  const input = asCount(pick(line, f.input));
  const cacheWrite = asCount(pick(line, f.cacheWrite));
  const cacheRead = asCount(pick(line, f.cacheRead));
  const output = asCount(pick(line, f.output));
  const thinking = asCount(pick(line, f.thinking));
  if (input === null && cacheWrite === null && cacheRead === null && output === null) return;

  if (id !== null) seenCalls.add(id);

  const day = dayKey(ts);
  if (day === null) return;

  const bucket = byDay[day] ?? (byDay[day] = emptyCounts());
  bucket.input += input ?? 0;
  bucket.cacheWrite += cacheWrite ?? 0;
  bucket.cacheRead += cacheRead ?? 0;
  bucket.output += output ?? 0;
  bucket.thinking += thinking ?? 0;
  bucket.calls += 1;
}

/** Current state of one session, computed in one backward walk over the whole file. */
export function readSession(
  conn: Connector,
  file: string,
  path: string,
  text: string,
  sizeBytes: number,
  mtime?: number,
): SessionState | null {
  const st: SessionState = {
    file, path, sessionId: null, title: null, model: null, projectPath: null, branch: null,
    isSidechain: false, lastEventAt: null, firstEventAt: null, tool: null, sizeBytes,
    artifacts: [], artifactsCapped: false, humanTurns: [],
    tokens: conn.usage ? {} : null,
  };
  const lines = completeLines(text);
  const seenArtifacts = new Set<string>();
  const seenCalls = new Set<string>();
  let sidechainRead = false;

  for (let i = lines.length - 1; i >= 0; i--) {
    let o: unknown;
    try {
      o = JSON.parse(lines[i] ?? '');
    } catch {
      // A truncated or corrupt line is skipped, never fatal.
      continue;
    }

    if (!st.lastEventAt) {
      const ts = pick(o, conn.fields?.timestamp);
      if (typeof ts === 'string') st.lastEventAt = ts;
    }
    if (st.sessionId === null) st.sessionId = asString(pick(o, conn.fields?.sessionId));
    if (st.branch === null) st.branch = asString(pick(o, conn.fields?.branch));
    if (st.projectPath === null) st.projectPath = asString(pick(o, conn.fields?.projectPath));
    if (!sidechainRead) {
      const side = pick(o, conn.fields?.isSidechain);
      if (typeof side === 'boolean') { st.isSidechain = side; sidechainRead = true; }
    }
    const ts = asString(pick(o, conn.fields?.timestamp));
    if (ts) st.firstEventAt = ts;

    if (!st.model) st.model = asString(pick(o, conn.fields?.model));

    if (conn.usage && st.tokens) accumulateUsage(conn.usage, o, ts, st.tokens, seenCalls);

    if (!st.title && conn.title && matches(o, conn.title.where)) {
      st.title = asString((o as Record<string, unknown>)[conn.title.take]);
    }

    if (!st.tool && conn.action) {
      const arr = pick(o, conn.action.path);
      if (Array.isArray(arr)) {
        for (const part of arr) {
          if (matches(part, conn.action.where)) {
            st.tool = asString((part as Record<string, unknown>)[conn.action.take]);
            break;
          }
        }
      }
    }

    if (conn.artifact) {
      const arr = pick(o, conn.artifact.path);
      if (Array.isArray(arr)) {
        for (const part of arr) {
          if (!matches(part, conn.artifact.where)) continue;
          const rec = part as Record<string, unknown>;
          const toolName = asString(rec.name);
          if (!toolName || !conn.artifact.tools.includes(toolName)) continue;
          addArtifact(st, seenArtifacts, asString(pick(rec, conn.artifact.take)), 'tool', ts);
        }
      }
    }

    if (conn.shellWrite) {
      const arr = pick(o, conn.shellWrite.path);
      if (Array.isArray(arr)) {
        for (const part of arr) {
          if (!matches(part, conn.shellWrite.where)) continue;
          const rec = part as Record<string, unknown>;
          const toolName = asString(rec.name);
          if (!toolName || !conn.shellWrite.tools.includes(toolName)) continue;
          const command = asString(pick(rec, conn.shellWrite.take));
          if (!command) continue;
          for (const target of shellWriteTargets(command)) {
            addArtifact(st, seenArtifacts, target, 'shell', ts);
          }
        }
      }
    }

    if (conn.humanTurn && st.humanTurns.length < MAX_HUMAN_TURNS && matches(o, conn.humanTurn.where)) {
      const parts = pick(o, conn.humanTurn.notWhen?.path ?? '');
      const isToolResult = Array.isArray(parts)
        && parts.some(p => !!p && typeof p === 'object' && (p as { type?: string }).type === conn.humanTurn?.notWhen?.has);
      if (!isToolResult) {
        const text = clipBetween(turnText(pick(o, conn.humanTurn.text)), conn.humanTurn.between);
        if (text.trim()) {
          st.humanTurns.push({ at: asString(pick(o, conn.fields?.timestamp)), text: text.trim() });
        }
      }
    }
  }

  if (!st.sessionId && conn.tree?.idFrom === 'dir') st.sessionId = sessionDirOf(conn, path);

  if (!st.lastEventAt && conn.eventTime === 'mtime'
      && typeof mtime === 'number' && Number.isFinite(mtime) && mtime > 0) {
    const iso = new Date(mtime).toISOString();
    st.lastEventAt = iso;
    if (!st.firstEventAt) st.firstEventAt = iso;
  }

  st.humanTurns.reverse();
  return st.lastEventAt ? st : null;
}

/** One markdown document with frontmatter. */
export function readDoc(
  conn: Connector,
  file: string,
  path: string,
  text: string,
  sizeBytes: number,
  mtime: number,
  sidecarText?: string | null,
): DocState {
  const doc: DocState = {
    file, path, name: null, description: null, type: null, links: [],
    body: text, sizeBytes, mtime,
  };

  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (fm) {
    doc.body = text.slice(fm[0].length);
    const flat = parseFrontmatter(fm[1] ?? '');
    const map = conn.frontmatter ?? {};
    doc.name = asString(flat[map.name ?? 'name']);
    doc.description = asString(flat[map.description ?? 'description']);
    doc.type = asString(flat[map.type ?? 'type']);
  }
  if (conn.sidecar && sidecarText) {
    try {
      const meta = JSON.parse(sidecarText) as Record<string, unknown>;
      const map = conn.sidecar.fields;
      doc.description = doc.description ?? asString(pick(meta, map.description));
      doc.type = doc.type ?? asString(pick(meta, map.type));
    } catch (err) {
      console.warn(`[Ariadne] sidecar unreadable for ${file}:`, err);
    }
  }

  if (!doc.name) doc.name = file.replace(/\.[^.]+$/, '');

  const seen = new Set<string>();
  for (const m of doc.body.matchAll(/\[\[([^[\]]+)\]\]/g)) {
    const target = (m[1] ?? '').trim();
    if (target && !seen.has(target)) { seen.add(target); doc.links.push(target); }
  }
  return doc;
}

/** `key: value` lines, with one nesting level flattened to `parent.child`. */
function parseFrontmatter(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  let parent = '';
  for (const raw of block.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const indented = /^\s+/.test(raw);
    const m = /^([A-Za-z0-9_-]+)\s*:(.*)/.exec(raw.trim());
    if (!m) continue;
    const [, key = '', value = ''] = m;
    const clean = value.trim().replace(/^["']|["']$/g, '');
    if (!clean) { parent = key; continue; }
    out[indented && parent ? `${parent}.${key}` : key] = clean;
    if (!indented) parent = '';
  }
  return out;
}

/** The consent sentence, derived from the connector rather than written by its author (doc 93 §3). */
export function describeConnector(conn: Connector): string[] {
  const fields = Object.keys(conn.format === 'markdown' ? (conn.frontmatter ?? {}) : (conn.fields ?? {}));
  if (conn.artifact) fields.push('files written');
  if (conn.shellWrite) fields.push('shell commands, for the files they write');
  if (conn.usage) fields.push('tokens used, per call');
  return fields;
}
