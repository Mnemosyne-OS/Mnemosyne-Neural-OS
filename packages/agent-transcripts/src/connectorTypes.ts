/**
 * Declarative connector types, session/doc state models, and token-count
 * helpers for `@mnemosyne_os/agent-transcripts`. Doc 93 §3.
 */

export type ConnectorFormat = 'jsonl' | 'markdown' | 'json' | 'chatlog';

/**
 * How a messaging app's exported text log is laid out. Doc 118 §9.
 */
export interface ChatLogSpec {
  lineShape: 'bracket-ts-colon' | 'dash-ts-colon';
  systemPrefix?: string;
  callMarkers?: string[];
  mediaMarkers?: string[];
  nullBodies?: string[];
  selfNames?: string[];
  dateOrder?: 'mdy' | 'dmy';
}

/**
 * How a Telegram export is read. Doc 118 §10, implemented in `telegram.ts`.
 */
export interface TelegramSpec {
  shape: 'telegram-desktop-json';
  skipChatTypes?: string[];
  callActions?: string[];
}

/** One side of a `keyed-turns` conversation (see ArchiveSpec.keyed). */
export interface KeyedSide {
  key: string;
  text?: string;
  parts?: string;
  partText?: string[];
  time?: string;
  skipped?: string[];
}

/**
 * How a provider's export is laid out. Declared, never inferred.
 */
export interface ArchiveSpec {
  /** Path to the array of records. Empty string means the document itself. */
  root: string;
  /** Which reading strategy applies. Closed set, implemented in `archive.ts`. */
  grouping: 'openai-mapping' | 'flat-turns' | 'keyed-turns' | 'none';
  keyed?: {
    human: KeyedSide;
    assistant: KeyedSide;
  };
  conversation?: {
    id?: string;
    title?: string;
    createdAt?: string;
    turns?: string | string[];
    nodes?: string;
    current?: string;
  };
  turn?: {
    parent?: string;
    role?: string | string[];
    text?: string;
    parts?: string;
    time?: string;
    recipient?: string;
    hidden?: string;
  };
  speakTo?: string[];
  record?: {
    time?: string;
    humanText?: string;
    assistantHtml?: string;
    assistantText?: string;
    attachments?: string;
  };
  roles?: { human: string[]; assistant: string[] };
  assistantName?: string;
  humanPrefixes?: string[];
  requirePrefix?: boolean;
}

/**
 * Where one API call's token counters sit, and how to tell two lines that
 * describe the SAME call apart from two calls.
 */
export interface UsageSpec {
  where?: Record<string, unknown>;
  callId?: string;
  fields: {
    input?: string;
    cacheWrite?: string;
    cacheRead?: string;
    output?: string;
    /** The part of `output` spent thinking. A SUBSET, never an addend. */
    thinking?: string;
  };
}

/**
 * What a set of API calls consumed. Five counters and a call count, none of
 * them folded into another — see {@link UsageSpec.fields}.
 */
export interface TokenCounts {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  /** Part of `output`. Adding it to `output` counts it twice. */
  thinking: number;
  calls: number;
}

export function emptyCounts(): TokenCounts {
  return { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, thinking: 0, calls: 0 };
}

/** Add `b` into `a`, in place. */
export function addCounts(a: TokenCounts, b: TokenCounts): TokenCounts {
  a.input += b.input;
  a.cacheWrite += b.cacheWrite;
  a.cacheRead += b.cacheRead;
  a.output += b.output;
  a.thinking += b.thinking;
  a.calls += b.calls;
  return a;
}

/** Every day of a per-day map summed into one. */
export function totalCounts(byDay: Record<string, TokenCounts> | null | undefined): TokenCounts | null {
  if (!byDay) return null;
  const out = emptyCounts();
  for (const day of Object.values(byDay)) addCounts(out, day);
  return out;
}

/**
 * The LOCAL calendar day an instant falls on, as `YYYY-MM-DD`.
 * Returns null for anything that is not a date.
 */
export function dayKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * A counter as the harness wrote it, or null.
 * Never coerced: an absent or negative value stays null.
 */
export function asCount(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

export interface Connector {
  id: string;
  displayName: string;
  version: string;
  format: ConnectorFormat;
  kind: 'session' | 'document' | 'archive';
  folderHint?: string;
  mark?: { label: string; tint?: string; svg?: string };
  tree?: { subPath: string; idFrom?: 'dir'; nest?: 'session-dir' };
  eventTime?: 'mtime';
  filePattern: string;
  fields?: Record<string, string>;
  action?: { path: string; where: Record<string, unknown>; take: string };
  title?: { where: Record<string, unknown>; take: string };
  artifact?: { path: string; where: Record<string, unknown>; tools: string[]; take: string };
  shellWrite?: { path: string; where: Record<string, unknown>; tools: string[]; take: string };
  humanTurn?: {
    where: Record<string, unknown>;
    notWhen?: { path: string; has: string };
    text: string;
    between?: { start: string; end: string };
  };
  archive?: ArchiveSpec;
  chatLog?: ChatLogSpec;
  telegram?: TelegramSpec;
  usage?: UsageSpec;
  frontmatter?: Record<string, string>;
  sidecar?: { suffix: string; fields: Record<string, string> };
}

/** One file a session produced, and HOW that is known. */
export interface Artifact {
  path: string;
  origin: 'tool' | 'shell';
  at: string | null;
}

/** One session's current state, in the normalised model. */
export interface SessionState {
  file: string;
  path: string;
  sessionId: string | null;
  title: string | null;
  model: string | null;
  projectPath: string | null;
  branch: string | null;
  isSidechain: boolean;
  lastEventAt: string | null;
  firstEventAt: string | null;
  tool: string | null;
  sizeBytes: number;
  artifacts: Artifact[];
  artifactsCapped: boolean;
  humanTurns: { at: string | null; text: string }[];
  tokens: Record<string, TokenCounts> | null;
}

/** One memory note, normalised. */
export interface DocState {
  file: string;
  path: string;
  name: string | null;
  description: string | null;
  type: string | null;
  links: string[];
  body: string;
  sizeBytes: number;
  mtime: number;
}
