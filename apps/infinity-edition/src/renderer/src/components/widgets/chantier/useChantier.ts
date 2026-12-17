// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChantier — the data behind the Chantier window (doc 158).
 *
 * Three sources, joined by session id:
 *
 * - the COCKPIT store, live: every coding session the agent door knows
 *   (`agent:<session>` with `stats`), its declared state, its last sighting,
 *   its attention and its mail. It moves between two reads, so a robot's
 *   « seen … ago » is never older than the card's.
 * - main's `chantier:read`, every minute and whenever the set of sessions
 *   changes: the commits of every local branch, the doc titles, and per
 *   session the files it wrote, its subagents and its receipt.
 *
 * 🎭 A session main could not read keeps its robot (`read: null`, the error
 * kept apart for the panel): « unreadable » is never « wrote nothing ».
 *
 * @module widgets/chantier/useChantier
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCockpit, unfinishedAgentCounts, type CockpitState } from '../../canvas/cockpit/cockpitStore';
import { AGENT_SOURCE_PREFIX } from '../../canvas/cockpit/cockpitModel';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { relativeTo, type CommandRecord, type TimelineCommit, type TimelineSessionInput } from './devTimelineModel';
import { lineageFrom, type SessionLineage } from './devTimelineFamily';
import { mailFrom, type MailItem } from './devTimelineMail';
import { testRunsFrom } from './devTimelineTestRuns';
import { viewFrom, type ViewRead } from './devTimelineCustom';

/** A day of history with file names, read once a minute. */
export const REFRESH_MS = 60_000;
/** Several git runs and transcript tails: longer than one IPC, still bounded (rule 9). */
const READ_TIMEOUT_MS = 45_000;
/** A change of sessions waits this long, so a burst of hook events is one read. */
const SETTLE_MS = 2_000;
/** The trees last read, so a reopen with no live session still has a history. Per viewer. */
export const TREES_KEY = 'mnemo:chantier:trees';
/** The two windows the person can choose (doc 158 §11): the day, or the week. */
export const WINDOW_HOURS = [24, 168] as const;
export type WindowHours = typeof WINDOW_HOURS[number];
/** The chosen window, per viewer. */
export const WINDOW_KEY = 'mnemo:chantier:window';

/** The window last chosen; a value nobody can choose falls back to the day. */
export function readWindowHours(): WindowHours {
  try {
    const n = Number(localStorage.getItem(WINDOW_KEY));
    return (WINDOW_HOURS as readonly number[]).includes(n) ? (n as WindowHours) : 24;
  } catch (err) {
    console.warn('[CHANTIER] chosen window unreadable:', err);
    return 24;
  }
}

/** Remembers the chosen window for this viewer; a refused write is logged, never thrown. */
/** The window the person chose, or null when they never chose one: the agents' default may apply (§21). */
export function storedWindowHours(): WindowHours | null {
  try {
    const raw = localStorage.getItem(WINDOW_KEY);
    if (raw === null) return null;
    const n = Number(raw);
    return (WINDOW_HOURS as readonly number[]).includes(n) ? (n as WindowHours) : null;
  } catch (err) {
    console.warn('[CHANTIER] window choice unreadable:', err);
    return null;
  }
}

export function writeWindowHours(h: WindowHours): void {
  try {
    localStorage.setItem(WINDOW_KEY, String(h));
  } catch (err) {
    console.warn('[CHANTIER] could not remember the window:', err);
  }
}

/** Every zone shown, the default lane limit lifted (doc 158 §17). Per viewer. */
export const UNFOLD_KEY = 'mnemo:chantier:unfold';

/** Whether this viewer unfolded every zone; anything but « 1 » is the folded default. */
export function readUnfolded(): boolean {
  try {
    return localStorage.getItem(UNFOLD_KEY) === '1';
  } catch (err) {
    console.warn('[CHANTIER] unfold choice unreadable:', err);
    return false;
  }
}

/** Remembers the unfold choice for this viewer; a refused write is logged, never thrown. */
export function writeUnfolded(on: boolean): void {
  try {
    localStorage.setItem(UNFOLD_KEY, on ? '1' : '0');
  } catch (err) {
    console.warn('[CHANTIER] could not remember the unfold choice:', err);
  }
}

export interface CockpitSession {
  input: Omit<TimelineSessionInput, 'read'>;
  transcript: string | null;
}

export type ChantierRead =
  | { k: 'loading' }
  | { k: 'error'; code: string }
  | {
    k: 'ready';
    commits: TimelineCommit[];
    docTitles: Record<string, string>;
    /**
     * Session → what main read, or why it could not. `shas` and `commands`
     * are optional HERE only: a main older than lot 1 / §13 (in dev, before
     * its restart) sends none, and that is « not measured », never « no commit ».
     */
    reads: Record<string, { ok: true; paths: string[]; relPaths?: string[]; capped: boolean; subagents: string[]; receipt: boolean; shas?: string[]; commands?: CommandRecord[]; tests?: unknown } | { ok: false; error: string }>;
    gitErrors: Record<string, string>;
    trees: string[];
    /** The window main actually read, in hours. Absent from a main older than lot 2: unknown. */
    windowHours?: number;
    /** A tree hit main's commit cap: the oldest beads of the window are missing. */
    commitsCapped?: boolean;
    /** Sessions with no card, found in the harness's folders (doc 158 §12). Absent from an older main. */
    discovered?: Array<{
      session: string; transcript: string; tree: string | null; title: string | null; seenAt: number;
      result: { ok: true; paths: string[]; relPaths?: string[]; capped: boolean; subagents: string[]; receipt: boolean; shas?: string[]; commands?: CommandRecord[]; tests?: unknown } | { ok: false; error: string };
    }>;
    discoveredCapped?: boolean;
    /** Which session started which (doc 158 §16). Absent or null: not read, every lineage unknown. */
    lineage?: Array<{ session: string; parent: string | null; parentUnread: boolean; title: string | null }> | null;
    lineageCapped?: boolean;
    /** The agent mailbox, last 72 h (doc 158 §20). Absent from an older main: not read. */
    mail?: Array<{ id: string; tree: string; from: string; to: string; at: number; subject: string; body: string; deliveredTo: string[] }>;
    mailUnlistable?: string[];
    mailCapped?: boolean;
    /** The settings files the user's agents wrote (doc 158 §21), raw. Absent from an older main. */
    views?: Array<{ tree: string; file: string; mtimeMs?: number; raw?: unknown; error?: string }>;
    readAt: number;
  };

function parseTime(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** The coding sessions in the cockpit store: agent-door cards that carry measured stats. */
export function cockpitSessions(state: CockpitState): CockpitSession[] {
  const out: CockpitSession[] = [];
  for (const [sourceId, src] of Object.entries(state.sources)) {
    if (!sourceId.startsWith(AGENT_SOURCE_PREFIX)) continue;
    const session = sourceId.slice(AGENT_SOURCE_PREFIX.length);
    const card = src.cards.find(c => c.id === session);
    if (!card || card.stats === null) continue;
    const seenAt = [parseTime(card.seenAt), parseTime(card.stats.lastAt)]
      .filter((t): t is number => t !== null)
      .reduce<number | null>((a, b) => (a === null ? b : Math.max(a, b)), null);
    out.push({
      transcript: card.stats.transcript,
      input: {
        session, sourceId, title: card.title, state: card.state, seenAt,
        attention: card.attention, pendingMail: card.pendingMail, tree: card.tree,
        files: card.stats.files, documents: card.stats.documents ?? [],
      },
    });
  }
  return out;
}

function rememberedTrees(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TREES_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === 'string').slice(0, 4) : [];
  } catch (err) {
    console.warn('[CHANTIER] remembered trees unreadable:', err);
    return [];
  }
}

function rememberTrees(trees: string[]): void {
  try {
    localStorage.setItem(TREES_KEY, JSON.stringify(trees.slice(0, 4)));
  } catch (err) {
    console.warn('[CHANTIER] could not remember the trees:', err);
  }
}

/**
 * The sessions the frise draws: the cards' sessions with what main read of
 * each, then the sessions found with no card. Pure: the window's hook and the
 * agent door (§23) build the same list.
 */
export function sessionsFromRead(live: readonly CockpitSession[], read: ChantierRead): {
  sessions: TimelineSessionInput[]; sessionErrors: Record<string, string>; cardless: ReadonlySet<string>;
} {
    const errors: Record<string, string> = {};
    type Read = Extract<ChantierRead, { k: 'ready' }>['reads'][string];
    const withRead = (input: Omit<TimelineSessionInput, 'read'>, r: Read | undefined): TimelineSessionInput => {
      if (r && !r.ok) errors[input.session] = r.error;
      if (!r || !r.ok) return { ...input, read: null };
      // Main's paths relative to THEIR own tree (§14) when it sends them; an older
      // main only sends absolute ones, relativized against the session's tree.
      const paths = Array.isArray(r.relPaths) ? r.relPaths
        : input.tree ? r.paths.map(p => relativeTo(input.tree as string, p)).filter((p): p is string => p !== null) : [];
      return {
        ...input,
        read: {
          paths, capped: r.capped, subagents: r.subagents, receipt: r.receipt,
          shas: Array.isArray(r.shas) ? r.shas : null,
          commands: Array.isArray(r.commands) ? r.commands : null,
          // The tests it ran and what they said (§22); checked field by field, absent from an older main.
          tests: testRunsFrom(r.tests),
        },
      };
    };
    const out: TimelineSessionInput[] = live.map(({ input }) => withRead(input, read.k === 'ready' ? read.reads[input.session] : undefined));
    // A session no card speaks for declares nothing: no state, no attention, no mail.
    const known = new Set(out.map(s => s.session));
    const noCard = new Set<string>();
    for (const d of read.k === 'ready' ? read.discovered ?? [] : []) {
      if (known.has(d.session)) continue;
      noCard.add(d.session);
      out.push(withRead({
        session: d.session, sourceId: '', title: d.title ?? '', state: null, seenAt: d.seenAt,
        attention: false, pendingMail: null, tree: d.tree, files: null, documents: [],
      }, d.result));
    }
    return { sessions: out, sessionErrors: errors, cardless: noCard as ReadonlySet<string> };
}

/**
 * One read of the frise's data, never throwing: the answer, or the reason it
 * has none. The window calls it every minute; the agent door calls it once,
 * with the window open or closed (§23).
 */
export async function readChantierOnce(live: readonly CockpitSession[], windowHours: WindowHours): Promise<ChantierRead> {
  try {
    const sessions = live.map(s => ({ session: s.input.session, transcript: s.transcript, tree: s.input.tree }));
    const res = await withIpcTimeout(
      window.mnemo.chantier.read({ sessions, trees: rememberedTrees(), windowHours }), 'chantier:read', READ_TIMEOUT_MS);
    if (!res?.success || !res.data) return { k: 'error', code: res?.error ?? 'NO_ANSWER' };
    if (res.data.trees.length > 0) rememberTrees(res.data.trees);
    return { k: 'ready', ...res.data, reads: res.data.sessions, readAt: Date.now() };
  } catch (err) {
    console.error('[CHANTIER] read failed:', err);
    return { k: 'error', code: err instanceof Error ? err.message : String(err) };
  }
}

/** The Chantier's data: the cockpit's sessions live, main's read every minute and on every change. */
export function useChantier(windowHours: WindowHours = 24): {
  read: ChantierRead;
  sessions: TimelineSessionInput[];
  sessionErrors: Record<string, string>;
  /** Declared states of the pinned agent cards: « free the memory » is offered at zero working. */
  agents: { working: number; waiting: number };
  /** Sessions drawn from their transcript alone: no card, so no mailbox and no declared state. */
  cardless: ReadonlySet<string>;
  /** Which session started which (doc 158 §16). Null = not read: every lineage unknown. */
  lineage: Map<string, SessionLineage> | null;
  /** The agent mailbox (doc 158 §20). Null = not read yet, never an empty box. */
  mail: MailItem[] | null;
  /** The settings the user's agents wrote (doc 158 §21): none, read, or unreadable and why. */
  view: ViewRead;
  /** A read is running right now: « Read again » shows it (doc 91 §7, a control must show its effect). */
  reading: boolean;
  refresh: () => void;
} {
  const cockpit = useCockpit();
  const live = useMemo(() => cockpitSessions(cockpit), [cockpit]);
  const agents = useMemo(() => unfinishedAgentCounts(cockpit), [cockpit]);
  const windowRef = useRef(windowHours);
  windowRef.current = windowHours;
  const [read, setRead] = useState<ChantierRead>({ k: 'loading' });
  const [reading, setReading] = useState(false);
  const alive = useRef(true);
  const inFlight = useRef(false);
  const liveRef = useRef(live);
  liveRef.current = live;

  useEffect(() => {
    alive.current = true; // re-armed on every mount, never only cleared (aliveRefDrift)
    return () => { alive.current = false; };
  }, []);

  // One read at a time; a request that arrives during one (a new window, a
  // new session) is not dropped: the loop runs once more with what is current.
  const again = useRef(false);
  const doRead = useCallback(async () => {
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true;
    setReading(true);
    try {
      do {
        again.current = false;
        await readOnce();
      } while (again.current && alive.current);
    } finally {
      inFlight.current = false;
      if (alive.current) setReading(false);
    }

    async function readOnce(): Promise<void> {
      const next = await readChantierOnce(liveRef.current, windowRef.current);
      if (alive.current) setRead(next);
    }
  }, []);

  // A new session, a session gone, a transcript renamed, another window: read again, once the burst settles.
  const sessionKey = live.map(s => `${s.input.session}|${s.transcript ?? ''}|${s.input.tree ?? ''}`).sort().join('\n');
  const firstRead = useRef(true);
  useEffect(() => {
    const delay = firstRead.current ? 0 : SETTLE_MS;
    firstRead.current = false;
    const timer = window.setTimeout(() => { void doRead(); }, delay);
    return () => window.clearTimeout(timer);
  }, [sessionKey, windowHours, doRead]);

  useEffect(() => {
    const timer = window.setInterval(() => { void doRead(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [doRead]);

  const { sessions, sessionErrors, cardless } = useMemo(() => sessionsFromRead(live, read), [live, read]);

  // Checked field by field: the records are another app's, and its format is not ours (§16).
  const lineage = useMemo(() => (read.k === 'ready' ? lineageFrom(read.lineage) : null), [read]);
  const mail = useMemo(() => (read.k === 'ready' ? mailFrom(read.mail) : null), [read]);
  // Checked field by field: the file is the agents' data, never code (§21).
  const view = useMemo<ViewRead>(() => (read.k === 'ready' ? viewFrom(read.views) : { k: 'none' }), [read]);

  const refresh = useCallback(() => { void doRead(); }, [doRead]);
  return { read, sessions, sessionErrors, agents, cardless, lineage, mail, view, reading, refresh };
}
