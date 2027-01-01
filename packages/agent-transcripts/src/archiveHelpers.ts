/**
 * Types, pure conversion utilities, path helpers, and skip accounting for
 * provider data-export archives (doc 118).
 */
import { pick, asString } from './connector';

/** Who said it. The two values every provider agrees on, whatever they call them. */
export type Role = 'human' | 'assistant';

export interface Turn {
  role: Role;
  text: string;
  /** ISO 8601, or null when the export carried no usable time for this turn. */
  at: string | null;
}

export interface ConversationState {
  id: string | null;
  title: string | null;
  startedAt: string | null;
  endedAt: string | null;
  turns: Turn[];
  /** Turns the export carried that are NOT on the kept path. */
  abandonedTurns: number;
  /** File names the export references for this conversation, in order seen. */
  attachments: string[];
}

export interface ArchiveState {
  /** The connector that read it. */
  source: string;
  conversations: ConversationState[];
  /** What was not kept, and why. */
  skipped: { reason: SkipReason; count: number }[];
  /** True when the format carries no conversation grouping at all. */
  turnsOnly: boolean;
  /** Whether the connector's `root` actually led to a list of records. */
  rootFound: boolean;
  /** Records the reader looked at, before any of them were kept or skipped. */
  recordsSeen: number;
}

export type SkipReason =
  | 'no-prefix'
  | 'empty-prompt'
  | 'unknown-role'
  | 'empty'
  | 'no-live-path'
  | 'no-turns'
  | 'non-text-part'
  | 'hidden'
  | 'tool-call'
  | 'thoughts'
  | 'malformed';

/** Reasons that cost a whole RECORD, as opposed to one turn inside a kept one. */
export const RECORD_LEVEL_REASONS: readonly SkipReason[] =
  ['no-prefix', 'empty-prompt', 'no-live-path', 'no-turns', 'malformed'] as const;

/** Kept records plus record-level skips. Equals `recordsSeen` when fully accounted for. */
export function accountedFor(st: ArchiveState): number {
  return st.conversations.length
    + st.skipped.filter(s => RECORD_LEVEL_REASONS.includes(s.reason)).reduce((n, s) => n + s.count, 0);
}

/** Counter that only materialises the reasons actually hit. */
export class Skips {
  private readonly counts = new Map<SkipReason, number>();
  add(reason: SkipReason, n = 1): void {
    if (n <= 0) return;
    this.counts.set(reason, (this.counts.get(reason) ?? 0) + n);
  }
  list(): { reason: SkipReason; count: number }[] {
    return [...this.counts.entries()].map(([reason, count]) => ({ reason, count }));
  }
}

/**
 * A timestamp, whatever the provider chose to store (seconds, ms, or ISO string).
 * Zero, non-finite, or unparseable values return null.
 */
export function toIso(v: unknown): string | null {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v <= 0) return null;
    const ms = v < 1e11 ? v * 1000 : v;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof v === 'string' && v.trim()) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#34': '"',
};

/** Escaped HTML to plain text (for Google Takeout activity replies). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, code: string) => {
      const key = code.toLowerCase();
      const named = ENTITIES[key];
      if (named !== undefined) return named;
      if (key.startsWith('#x')) {
        const n = parseInt(key.slice(2), 16);
        return Number.isFinite(n) ? String.fromCodePoint(n) : whole;
      }
      if (key.startsWith('#')) {
        const n = parseInt(key.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : whole;
      }
      return whole;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Strip whichever declared prefix this text opens with, longest first. */
export function stripPrefix(
  text: string,
  prefixes: string[] | undefined,
): { text: string; matched: boolean } {
  if (!prefixes || prefixes.length === 0) return { text, matched: true };
  const ordered = [...prefixes].sort((a, b) => b.length - a.length);
  for (const p of ordered) {
    if (p && text.startsWith(p)) return { text: text.slice(p.length).trim(), matched: true };
  }
  return { text, matched: false };
}

/** Every value at a path that walks THROUGH an array: `a[].b`. */
export function pickList(obj: unknown, path: string | undefined): unknown[] {
  if (!path) return [];
  const idx = path.indexOf('[]');
  if (idx < 0) {
    const v = pick(obj, path);
    if (Array.isArray(v)) return v;
    return v === undefined || v === null ? [] : [v];
  }
  const arr = pick(obj, path.slice(0, idx));
  if (!Array.isArray(arr)) return [];
  const tail = path.slice(idx + 2).replace(/^\./, '');
  if (!tail) return arr;
  return arr.map(el => pick(el, tail)).filter(v => v !== undefined && v !== null);
}

/** The value at the first of several declared paths that holds one. */
export function pickFirst(obj: unknown, paths: string | string[] | undefined): unknown {
  for (const p of Array.isArray(paths) ? paths : [paths]) {
    const v = pick(obj, p);
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

/**
 * The nodes on the live path of an OpenAI-style conversation, oldest first.
 * Returns null when the walk cannot be completed cleanly (missing node or cycle).
 */
export function walkOpenAiPath(
  nodes: Record<string, unknown>,
  currentId: string | null,
  parentPath: string,
): unknown[] | null {
  if (!currentId || !(currentId in nodes)) return null;
  const path: unknown[] = [];
  const seen = new Set<string>();
  let id: string | null = currentId;
  while (id) {
    if (seen.has(id)) return null;
    seen.add(id);
    const node = nodes[id];
    if (node === undefined) return null;
    path.push(node);
    id = asString(pick(node, parentPath));
  }
  path.reverse();
  return path;
}
