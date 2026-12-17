// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitModel — the pure half of the cockpit: what a card IS, what a module
 * may publish, and the arithmetic the two layers share.
 *
 * A cockpit card is a small status card a MODULE (a cartridge today, a
 * first-party widget tomorrow) publishes about something alive elsewhere — a
 * coding-agent session, a running job, a feed. The module publishes a full
 * SNAPSHOT of its cards on every refresh; the human pins the ones worth
 * watching; the host keeps the pin (where, at which level) and repaints the
 * card from whatever the module said last.
 *
 * Two levels, chosen per card by the human:
 *   - 'hud'   — screen-fixed, above the plane, follows nothing: pan, zoom and
 *               desktop switches leave it where it is. A maximized window
 *               covers it (the viewport is that window then).
 *   - 'plane' — a world-coordinate card wearing the ornament frame, like a
 *               pinned To-do: it pans with the board and scales with the zoom.
 *
 * 🚨 The card is a VIEW of the last snapshot, never a copy the host maintains:
 * when the module goes quiet the card does not invent freshness. `mutedFor`
 * says how long the module has been silent, and the layers print it.
 *
 * ⚠️ This file imports NO component and no store, on purpose: the store, the
 * two layers, the bridge handler and their tests all read it, and a renderer
 * module that pulls a component (or vice-versa) is the Fast Refresh
 * mixed-export trap. Its one import is the pure re-export of `formatElapsed`
 * at the bottom (a shared brick, never copied — see the note there).
 */

export type CockpitTone = 'live' | 'idle' | 'alert' | 'neutral';

export interface CockpitMark {
  /** Two to four letters the module uses to sign its cards ("CC", "AG"). */
  label: string;
  /** A hex colour the module chose for that signature, or none. */
  tint: string | null;
  /**
   * An SVG path `d` in a 0 0 24 24 box — the module's real logo, when it has
   * one. Rendered into an ATTRIBUTE, never as markup, and accepted only if it
   * contains nothing but path grammar: a module is a stranger, and the card is
   * drawn by the host.
   */
  svg: string | null;
}

export interface CockpitCard {
  /** Stable within the module: the same thing publishes under the same id. */
  id: string;
  title: string;
  mark: CockpitMark | null;
  /** A free line under the title — a branch, a step, a count. */
  status: string | null;
  /**
   * When the thing behind the card was last seen alive, ISO. The host renders
   * "seen 3 min ago" from it; the module never renders "working", which no
   * transcript can prove.
   */
  seenAt: string | null;
  /** Up to MAX_LINES short lines, in the module's order. */
  lines: string[];
  tone: CockpitTone;
  /**
   * An AGENT's declared state (doc 110 §9) — null for every other module. Said
   * by the agent about itself, never inferred by the host; the host prints it
   * next to what it measures (the time since the last update).
   */
  state: AgentState | null;
  /**
   * WHO declared that state: the app id of the update's source (the harness
   * hook, the MCP tool, a host module), null when nobody said. Two writers
   * share an agent's card, and the harness's `Stop` used to overwrite a
   * « waiting » the agent had just declared through the tool — at the one
   * moment it mattered (agentDoor, 2026-09-26).
   */
  declaredBy: string | null;
  /** Messages waiting for the agent in its mailbox, counted by main — null when unknown. */
  pendingMail: number | null;
  /** The module asked for the human's eye: the card pulses, the taskbar flashes. */
  attention: boolean;
  /** The agent's git working tree, where a reply is left. Null = no mailbox. */
  tree: string | null;
  /** What the session's transcript MEASURES (doc 110 §10) — null when nobody read it. */
  stats: AgentStats | null;
  /**
   * WHAT this card is about, when two modules can be about the same thing.
   *
   * A coding session gets a card from itself (the agent door, `agent:<id>`)
   * and another from Ariadne, which watches the transcript from outside: two
   * cards, same work, different ids — the path on one side, the session id on
   * the other — disagreeing on freshness on the same board. The host cannot
   * derive that they match without guessing at another module's id scheme, so
   * the modules DECLARE it and the host collapses on it (`pinnedCards`).
   *
   * Null for a card that is about itself, which is almost all of them.
   */
  subject: string | null;
  /**
   * What the human can ANSWER from the card (doc 123 lot 1): the choices a
   * gateway offered on a parked run, each a button. Empty for every card
   * that asks nothing. The id travels back to main as-is; the label is the
   * renderer's (`cockpit.action.<id>`), never a string a module typed.
   */
  actions: CardAction[];
  /**
   * When the question on the card stops being asked, ISO — the OTHER side's
   * clock (a gateway's approval timeout), not ours. The card counts down to
   * it and, past it, says the other side decided alone. Null = no deadline.
   */
  deadlineAt: string | null;
  /**
   * The card takes a typed reply WITHOUT a mailbox (doc 133 lot 3): the
   * module that owns its prefix puts the text where the agent reads it (herdr:
   * its terminal). Absent = false.
   */
  replyable?: boolean;
  /**
   * The card is a DATED MEASURE (MnemoVulns: the counts of a scan, dated by
   * `seenAt`), not a live feed: its module closing does not make it stale, so
   * the silence line is not drawn and the card is not dimmed for it. The date
   * on the card stays the honest half. Absent = false (a live module).
   */
  snapshot?: boolean;
  /**
   * A measured progress the host draws as coloured squares (MnemoVulns: fixes
   * measured by a scan). The module gives the COUNTS, never a drawing, so the
   * card and the module's own gauge light the same squares (`meterLit`).
   * Absent = no gauge, never an empty one.
   */
  meter?: CardMeter;
  /**
   * The appointment a MEETING card is about (doc 154 lot 1): the card draws
   * its participants (each opens their sheet), « Rejoindre » and
   * « Enregistrer ». Kept only for the host's own meeting cards
   * (`stripMeetingUnlessHost`): the buttons resolve the appointment by id in
   * the local agenda, never from a link the card carries.
   */
  meeting?: CardMeeting;
  /**
   * The meeting being recorded, seen live (doc 154 lot 9): the card draws
   * the subjects that come back as pills, each a search the human asks for.
   * Kept only for the host's own live card (`stripMeetingUnlessHost`): a pill
   * sends its words to the memory, and on a click to the web.
   */
  live?: CardLive;
  /**
   * The evening journal (doc 154 lot 6): the day it is about, and the button
   * that opens the editor where the person reads it and files it. Kept only for
   * the host's own journal cards (`stripMeetingUnlessHost`): the editor writes
   * into a vault.
   */
  journal?: CardJournal;
}

/** The module ids of the host's journal cards, `host:journal:<day>` (mirrors `JOURNAL_SOURCE_PREFIX`, pinned by a test). */
export const JOURNAL_SOURCE_PREFIX = 'host:journal:';

/** What a journal card carries beyond its four lines: the day, nothing else (the editor recomposes). */
export interface CardJournal {
  day: string;
}

/** A journal block from an untrusted payload, or null. */
function sanitizeJournal(v: unknown): CardJournal | null {
  if (!v || typeof v !== 'object') return null;
  const day = (v as Record<string, unknown>).day;
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? { day } : null;
}

/** What the live card of a meeting carries for its pills. */
export interface CardLive {
  sessionId: string;
  /** The subjects that came back, as heard, most frequent first. */
  topics: string[];
}

/**
 * The module ids of the host's live meeting cards (doc 154 lot 9),
 * `host:meeting-live:<recording id>`. Only a card published under it keeps its
 * `live` block (`stripMeetingUnlessHost`). Mirrors `LIVE_SOURCE_PREFIX` in
 * widgets/recorder/meetingLiveCard, pinned equal by a test.
 */
export const MEETING_LIVE_SOURCE_PREFIX = 'host:meeting-live:';
/** At most this many pills on a live card; the rest are dropped by the sanitizer. */
export const MAX_CARD_TOPICS = 8;
const MAX_TOPIC_CHARS = 60;

/** A live block from an untrusted payload, or null. */
function sanitizeLive(v: unknown): CardLive | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const sessionId = str(o.sessionId, 64);
  if (!sessionId) return null;
  const topics: string[] = [];
  if (Array.isArray(o.topics)) {
    for (const t of o.topics) {
      const s = str(t, MAX_TOPIC_CHARS);
      if (s && !topics.includes(s)) topics.push(s);
      if (topics.length >= MAX_CARD_TOPICS) break;
    }
  }
  return { sessionId, topics };
}

/** What a meeting card says about its appointment. */
export interface CardMeeting {
  eventId: string;
  /** Epoch ms of the occurrence the card is about. */
  startAt: number;
  people: Array<{ name?: string; email?: string }>;
  /**
   * The memory on the subject was NOT searched on its own (the embedder is
   * off this machine): the card offers « search my memory », the click
   * consents (doc 154 §1.1).
   */
  askTopic?: true;
}

/** The module ids of the host's meeting cards (mirrors `PREP_SOURCE_PREFIX` in meetingPrep, pinned by a test). */
export const MEETING_CARD_SOURCE_PREFIX = 'host:meeting-prep:';
export const MAX_CARD_PEOPLE = 12;

/** A meeting block from an untrusted payload, or null. */
function sanitizeMeeting(v: unknown): CardMeeting | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const eventId = str(o.eventId, 200);
  const startAt = typeof o.startAt === 'number' && Number.isFinite(o.startAt) ? o.startAt : null;
  if (!eventId || startAt === null) return null;
  const people: CardMeeting['people'] = [];
  if (Array.isArray(o.people)) {
    for (const p of o.people) {
      if (!p || typeof p !== 'object') continue;
      const r = p as Record<string, unknown>;
      const name = str(r.name, 120);
      const email = typeof r.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim()) ? r.email.trim().toLowerCase() : null;
      if (!name && !email) continue;
      people.push({ ...(name ? { name } : {}), ...(email ? { email } : {}) });
      if (people.length >= MAX_CARD_PEOPLE) break;
    }
  }
  return { eventId, startAt, people, ...(o.askTopic === true ? { askTopic: true as const } : {}) };
}

/** Counts behind a card's gauge: `done` of `total`, drawn on `blocks` squares. */
export interface CardMeter {
  done: number;
  total: number;
  blocks: number;
}

/** Squares a gauge is drawn on when the module does not say, and the bounds it may ask for. */
export const METER_BLOCKS = 16;
export const METER_BLOCKS_MIN = 4;
export const METER_BLOCKS_MAX = 24;

/**
 * How many squares are lit. Honest ends, the same rule as the module's gauge:
 * any measured progress lights at least one, and only a finished job lights
 * them all (rounding 99 % up to "all done" would claim a finish nobody made).
 */
export function meterLit(m: CardMeter): number {
  if (!(m.done > 0) || !(m.total > 0)) return 0;
  if (m.done >= m.total) return m.blocks;
  return Math.min(m.blocks - 1, Math.max(1, Math.round((m.done / m.total) * m.blocks)));
}

/** A meter read defensively: anything unreadable is dropped, never a gauge of invented counts. */
function sanitizeMeter(v: unknown): CardMeter | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : null);
  const done = int(o.done);
  const total = int(o.total);
  if (done === null || total === null || total === 0 || done > total) return null;
  const asked = int(o.blocks);
  const blocks = asked === null ? METER_BLOCKS : Math.min(METER_BLOCKS_MAX, Math.max(METER_BLOCKS_MIN, asked));
  return { done, total, blocks };
}

export interface CardAction {
  id: string;
  tone: 'primary' | 'default' | 'danger';
}

export const MAX_ACTIONS = 6;
/**
 * The answers a card can offer — each has a label in the seven locales.
 * Hermes' approvals (doc 123), then a data-widget proposal (doc 130 lot 2):
 * 🪤 an id missing here is DROPPED in silence by the sanitizer below, so a
 * module whose buttons never appear should look here first (27/09: the
 * proposal card showed its countdown and no button).
 */
export const KNOWN_ACTION_IDS = ['once', 'session', 'always', 'deny', 'place', 'dismiss', 'show', 'stop', 'stopConfirm'] as const;
const ACTION_ID = /^[a-z][\w-]{0,39}$/;
const ACTION_TONES: readonly CardAction['tone'][] = ['primary', 'default', 'danger'];

export type AgentState = 'working' | 'waiting' | 'done' | 'blocked' | 'closed';
export const AGENT_STATES: readonly AgentState[] = ['working', 'waiting', 'done', 'blocked', 'closed'];

/** The states that ASK for the human: the card pulses, the taskbar flashes. */
export const ASK_STATES: readonly AgentState[] = ['waiting', 'blocked'];

/**
 * The app id the Claude Code hook registers under (`HOOK_APP_ID` in
 * packages/mnemosyne-mcp/src/cockpitHook.ts — the two must agree, and the MCP
 * package's cockpit-tool test pins the value). The one writer whose « done »
 * means « the turn ended », not « the task is finished ».
 */
export const HARNESS_HOOK_SOURCE = 'agent-cockpit';

/**
 * Numbers read off the transcript by whoever has it (the hook). Every field is
 * absent rather than zero when it could not be read: a session whose
 * transcript was unreadable must not show "0 files".
 */
/** How many document paths a card may carry. Mirrors the hook's own cap; the
 *  card is not a file tree. */
export const MAX_CARD_DOCUMENTS = 6;

export interface AgentStats {
  /** First and last event stamps, ISO — the session's wall-clock span, not "work". */
  startedAt: string | null;
  lastAt: string | null;
  /** Files the session wrote or edited (tool AND shell), as the connector counts them. */
  files: number | null;
  /** The file list hit the connector's cap: `files` is a floor, not a count. */
  filesCapped: boolean;
  /** Subagent transcripts found beside the session's own. */
  subagents: number | null;
  /** The transcript file, so the card can open the session's folder. */
  transcript: string | null;
  /**
   * The markdown this session wrote, so the card can offer the DOCUMENTS and
   * not only how many files there were. Empty is never stored: an empty array
   * would draw a heading over nothing, which reads as a section that failed.
   */
  documents: string[] | null;
}

export type CockpitLevel = 'hud' | 'plane';

export interface CockpitPin {
  level: CockpitLevel;
  /** Screen px (canvas-relative) at 'hud', world px at 'plane'. */
  x: number;
  y: number;
  /** Plane level only — the ornament frame's size multiplier, tilt and freeze. */
  scale: number;
  rot: number;
  locked: boolean;
  /**
   * Folded to its name, its state and its duration (a double-click on the
   * title). PER CARD, unlike the line switches: folding one session you are no
   * longer following is not a statement about the others.
   */
  collapsed: boolean;
  /**
   * The MODULE put this card on the board, not the human.
   *
   * An agent pins its own card the moment it starts working, which is what
   * makes a session visible without anyone doing anything — but that is a
   * placement, not a decision. It survives a reload, because reloading a
   * window is not a decision to forget anything, and it expires with the
   * snapshot it is drawn from (RESTORE_MAX_AGE_MS), so it cannot outlive its
   * subject. A human gesture on the same card promotes it (`auto` goes false)
   * and from then on it is kept forever like any other pin.
   */
  auto: boolean;
  /**
   * The desktop this session ASKED its cards to go to, by name, resolved to an
   * id when the request arrived (doc 110 §14 routes by project; this is the
   * other half, a human naming the board for one conversation).
   *
   * 🚨 It does NOT bind the desktop to the project. « send my cards here » and
   * « this board answers for this repo » are two facts, and merging them lets
   * one throwaway instruction re-marry a board for good.
   *
   * 🎭 Absent = nobody asked, which is not the same as asking for nowhere.
   * An id pointing at a board that no longer exists falls back to the project
   * binding rather than hiding the card (see `homeDesktopIdOf`).
   */
  desktopId?: string | null;
  /**
   * Plane level only — the card has a pin but NO place yet: `x`/`y` are not to
   * be read. The layer that first DRAWS it places it, against the camera of the
   * board it appears on, at that moment.
   *
   * 🚨 The alternative was what the door did until 2026-09-17: compute the spot
   * on arrival, against whatever the camera store said at that instant — the
   * defaults during boot before the layout restored the view, `0 / 1` behind a
   * maximized window, THIS board's camera for a card routed to another desktop.
   * Each of those is a camera nobody is looking at, and a card placed against
   * it landed "somewhere" (field: « mes tuiles partent en bas »).
   *
   * Absent = placed (every pin written before the flag existed has a place).
   */
  unplaced?: boolean;
}

/**
 * How long after its last update a `done` card still reads as JUST finished.
 * Measured, never declared: the agent says "done", the host says how fresh
 * that is. Past this window the same card simply reads "finished".
 */
export const JUST_DONE_MS = 120_000;

/** True while a finished card is fresh enough to say so. */
export function justFinished(card: Pick<CockpitCard, 'state'>, publishedAt: number, now: number): boolean {
  if (card.state !== 'done') return false;
  if (!Number.isFinite(publishedAt) || publishedAt <= 0) return false;
  const age = now - publishedAt;
  return age >= 0 && age < JUST_DONE_MS;
}

export interface CockpitSourceState {
  cards: CockpitCard[];
  /** `Date.now()` of the last publish — the only freshness the host can vouch for. */
  publishedAt: number;
}

export const MAX_CARDS_PER_SOURCE = 12;
/** Agent sessions are modules too (one each, `agent:<session>`), so a day of
 *  work opens many; a closed session frees its slot (forgetSource). */
export const MAX_SOURCES = 32;
export const MAX_TITLE = 120;
export const MAX_STATUS = 160;
export const MAX_LINES = 4;
export const MAX_LINE = 80;
export const MAX_MARK = 4;
/** Past this silence the card says so: a module that stopped publishing is
 *  indistinguishable from one whose subject is fine, unless we print the gap. */
export const MUTE_AFTER_MS = 30_000;

/**
 * How old a persisted snapshot may be and still be redrawn after a restart.
 *
 * A card restored with its real age is honest — the silence line says "seen
 * 14 min ago" and the reader decides. A card restored from three days ago is
 * honest and useless: it fills the board with sessions that ended while the
 * app was closed and could never say so. The pin survives either way; past
 * this, only the module speaking again brings the card back.
 */
export const RESTORE_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * The states silence cannot cast doubt on. `done` and `closed` are TERMINAL:
 * an agent that finished does not have to keep saying so, and a card that
 * greys its own "terminé" is doubting a fact that can no longer change.
 */
export const TERMINAL_STATES: readonly AgentState[] = ['done', 'closed'];

/**
 * How long a NON-terminal declared state survives the module's silence before
 * the card stops painting it as live.
 *
 * ⚠️ A judgement, not a measurement. MUTE_AFTER_MS (30 s) is the right scale
 * for a POLLING module — Ariadne republishes on a loop, so half a minute of
 * quiet there means the loop stopped. It is the wrong scale for an AGENT card,
 * which publishes at discrete events (a `Stop` hook, a commit, an `update`
 * call): between two of those a live session is normally silent for minutes,
 * so the 30 s rule greyed every agent pill essentially always, and the colour
 * was never visible on the board (field, 2026-09-08: "au refresh j'ai perdu
 * l'état de couleur"). Ten minutes is long enough that a session claiming to
 * be working has earned the doubt.
 *
 * 🚨 The silence LINE is untouched by this and still appears at 30 s: it is a
 * MEASUREMENT the host made, and it belongs on the card whatever the state.
 * What moves here is only when the host stops repeating the agent's own
 * claim in confident colour.
 */
export const STATE_DOUBT_MS = 10 * 60_000;

/**
 * Whether the declared state should be drawn as unconfirmed. Never for a
 * terminal state; for the others, once the module has been quiet longer than
 * a session's normal gap between publishes.
 *
 * 🎭 An unreadable stamp is NOT doubt: with no timestamp there is nothing to
 * measure, and inventing a verdict from a missing number is the fabrication
 * this whole card is built to avoid.
 */
export function stateIsDoubtful(
  state: AgentState | null, publishedAt: number, now: number,
): boolean {
  if (state === null || TERMINAL_STATES.includes(state)) return false;
  if (!Number.isFinite(publishedAt) || publishedAt <= 0) return false;
  return now - publishedAt >= STATE_DOUBT_MS;
}


/**
 * A source id that starts with this is an agent session publishing about
 * ITSELF (doc 110 §9). Lives here, not in `agentDoor`, so the store can read
 * it without importing the door that imports the store.
 */
export const AGENT_SOURCE_PREFIX = 'agent:';

export const PIN_MIN_SCALE = 0.6;
export const PIN_MAX_SCALE = 2.5;

/** Card width at scale 1, in whichever px the level uses. */
export const CARD_W = 232;

const TONES: readonly CockpitTone[] = ['live', 'idle', 'alert', 'neutral'];
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
/** Path grammar and nothing else: commands, numbers, separators. Anything a
 *  module smuggles in beyond this is dropped and it falls back to its label. */
const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9\s.,+-]+$/;
export const MAX_PATH_D = 2048;

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

/**
 * One card from an untrusted payload, or null when it has no usable identity
 * or title. Everything else degrades to "absent" rather than failing the
 * whole snapshot — a module with one malformed card still gets the others.
 */
export function sanitizeCard(raw: unknown): CockpitCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 200);
  const title = str(r.title, MAX_TITLE);
  if (!id || !title) return null;

  const mark = readMark(r.mark);
  const seenAt = readSeenAt(r.seenAt);
  const lines = readLines(r.lines);

  const meter = sanitizeMeter(r.meter);
  const meeting = sanitizeMeeting(r.meeting);
  const live = sanitizeLive(r.live);
  const journal = sanitizeJournal(r.journal);
  const tone = TONES.includes(r.tone as CockpitTone) ? (r.tone as CockpitTone) : 'neutral';
  const state = AGENT_STATES.includes(r.state as AgentState) ? (r.state as AgentState) : null;
  const pendingMail = readPendingMail(r.pendingMail);
  const tree = typeof r.tree === 'string' && r.tree.trim() ? r.tree.trim() : null;

  const actions = readActions(r.actions);

  return {
    id, title, mark, status: str(r.status, MAX_STATUS), seenAt, lines, tone,
    state, declaredBy: str(r.declaredBy, 80), pendingMail, attention: r.attention === true, tree,
    stats: sanitizeStats(r.stats),
    subject: str(r.subject, 200),
    actions,
    deadlineAt: isoOrNull(r.deadlineAt),
    // Present only when true, so every card that takes no reply keeps its shape.
    ...(r.replyable === true ? { replyable: true } : {}),
    // A dated measure needs its date: without seenAt the card would say nothing about its age.
    ...(r.snapshot === true && seenAt !== null ? { snapshot: true } : {}),
    ...(meter ? { meter } : {}),
    ...(meeting ? { meeting } : {}),
    ...(live ? { live } : {}),
    ...(journal ? { journal } : {}),
  };
}

/** The card's mark, or null when it has no label. */
function readMark(v: unknown): CockpitMark | null {
  let mark: CockpitMark | null = null;
  if (v && typeof v === 'object') {
    const m = v as Record<string, unknown>;
    const label = str(m.label, MAX_MARK);
    if (label) {
      const tint = typeof m.tint === 'string' && HEX.test(m.tint) ? m.tint : null;
      const raw = str(m.svg, MAX_PATH_D);
      const svg = raw && PATH_D.test(raw) ? raw : null;
      mark = { label: label.toUpperCase(), tint, svg };
    }
  }
  return mark;
}

/** The card's date, kept only when it parses. */
function readSeenAt(v: unknown): string | null {
  let seenAt: string | null = null;
  if (typeof v === 'string' && Number.isFinite(Date.parse(v))) seenAt = v;
  return seenAt;
}

/** The card's lines: strings only, each capped, at most MAX_LINES. */
function readLines(v: unknown): string[] {
  const lines: string[] = [];
  if (Array.isArray(v)) {
    for (const l of v) {
      const s = str(l, MAX_LINE);
      if (s) lines.push(s);
      if (lines.length >= MAX_LINES) break;
    }
  }
  return lines;
}

/** A count of waiting mail: a finite number at or above zero, floored. */
function readPendingMail(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0
    ? Math.floor(v) : null;
}

/**
 * Actions: each vouched for on its own (id shape, known tone), capped; a
 * duplicate id is dropped — two buttons that mean the same answer is a UI
 * that lies about how many choices there are.
 */
function readActions(v: unknown): CardAction[] {
  const actions: CardAction[] = [];
  if (Array.isArray(v)) {
    const seen = new Set<string>();
    for (const a of v) {
      if (!a || typeof a !== 'object') continue;
      const o = a as Record<string, unknown>;
      // An id is a LABEL too (`cockpit.action.<id>`): one we cannot name would
      // paint its key on the button. Only the answers Hermes offers exist.
      const id = typeof o.id === 'string' && ACTION_ID.test(o.id) && (KNOWN_ACTION_IDS as readonly string[]).includes(o.id) ? o.id : null;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const tone = ACTION_TONES.includes(o.tone as CardAction['tone']) ? (o.tone as CardAction['tone']) : 'default';
      actions.push({ id, tone });
      if (actions.length >= MAX_ACTIONS) break;
    }
  }
  return actions;
}

function isoOrNull(v: unknown): string | null {
  return typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null;
}

function countOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
}

/** Stats from an untrusted payload: each field vouched for on its own, or absent. */
export function sanitizeStats(raw: unknown): AgentStats | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const out: AgentStats = {
    startedAt: isoOrNull(s.startedAt),
    lastAt: isoOrNull(s.lastAt),
    files: countOrNull(s.files),
    filesCapped: s.filesCapped === true,
    subagents: countOrNull(s.subagents),
    transcript: typeof s.transcript === 'string' && s.transcript.trim() ? s.transcript.trim() : null,
    // 🚨 A module is a stranger: only strings survive, only markdown, capped,
    // and an empty result is ABSENT rather than an empty list.
    documents: sanitizeDocuments(s.documents),
  };
  const empty = out.startedAt === null && out.lastAt === null && out.files === null
    && out.subagents === null && out.transcript === null && out.documents === null;
  return empty ? null : out;
}

/**
 * The document paths a card may carry, from an untrusted payload.
 *
 * ⛔ Markdown only, because the card offers to OPEN them and the host's reader
 * renders nothing else — a `.pdf` here would become an OS launch, which is
 * what this whole path exists to avoid.
 */
export function sanitizeDocuments(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const p = v.trim();
    if (!p || !/\.(md|mdx|markdown)$/i.test(p)) continue;
    if (out.includes(p)) continue;
    out.push(p);
    if (out.length >= MAX_CARD_DOCUMENTS) break;
  }
  return out.length > 0 ? out : null;
}

/** The session's wall-clock span in ms, or null when either end is missing or inverted. */
export function sessionSpan(stats: AgentStats | null): number | null {
  if (!stats?.startedAt || !stats.lastAt) return null;
  const a = Date.parse(stats.startedAt);
  const b = Date.parse(stats.lastAt);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return b - a;
}

/**
 * A whole snapshot. Duplicate ids keep the FIRST occurrence; the count past
 * the cap is returned, never silently lost — the module is told so it can
 * say "and 3 more" instead of showing a list that looks complete.
 */
export function sanitizeCards(raw: unknown): { cards: CockpitCard[]; dropped: number } {
  if (!Array.isArray(raw)) return { cards: [], dropped: 0 };
  const seen = new Set<string>();
  const cards: CockpitCard[] = [];
  let dropped = 0;
  for (const item of raw) {
    const card = sanitizeCard(item);
    if (!card || seen.has(card.id)) { dropped += 1; continue; }
    if (cards.length >= MAX_CARDS_PER_SOURCE) { dropped += 1; continue; }
    seen.add(card.id);
    cards.push(card);
  }
  return { cards, dropped };
}

/** The store key of one pin: a card id is only unique within its module. */
export function cardKey(sourceId: string, cardId: string): string {
  return `${sourceId}::${cardId}`;
}

export function splitKey(key: string): { sourceId: string; cardId: string } | null {
  const i = key.indexOf('::');
  if (i <= 0 || i === key.length - 2) return null;
  return { sourceId: key.slice(0, i), cardId: key.slice(i + 2) };
}

/**
 * How long the module has been silent, or null while it is fresh. Null is
 * "nothing to say", never "zero seconds": a card prints this line only when
 * there is a gap worth printing.
 */
export function mutedFor(publishedAt: number, now: number): number | null {
  if (!Number.isFinite(publishedAt)) return null;
  const gap = now - publishedAt;
  return gap >= MUTE_AFTER_MS ? gap : null;
}

/** Milliseconds since an ISO stamp, or null when the stamp is unreadable. */
export function elapsedSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, now - t);
}

/**
 * "12 s", "3 min", "2 h", "5 j" — one unit, the largest that is not zero.
 *
 * It MOVED to `lib/formatElapsed` when the link chips needed the same sentence
 * (doc 119), and is re-exported here so every caller and test of this module
 * keeps its import. Two copies of "how long ago" drift, and then two surfaces
 * round the same instant differently — the bug CockpitCardView already carries
 * a note about, one step further out.
 */
export { formatElapsed, type ElapsedUnits } from '../../../lib/formatElapsed';

/** Keep at least this much of a HUD card inside the viewport. */
export const HUD_KEEP_PX = 48;
export const HUD_MARGIN = 16;
export const HUD_GAP = 10;
/** Approximate card height used only to stack fresh pins; the real height
 *  comes from the DOM once painted. */
export const HUD_STACK_H = 88;

/**
 * Where a new HUD card lands: a column down the right edge, below any card
 * already there, so the third pin does not sit on the second. Falls back to
 * the top-right corner when the viewport is unmeasured (0×0), never NaN.
 */
export function nextHudPosition(
  existing: ReadonlyArray<{ x: number; y: number }>,
  viewport: { w: number; h: number },
): { x: number; y: number } {
  const w = viewport.w > 0 ? viewport.w : CARD_W + HUD_MARGIN * 2;
  const x = Math.max(HUD_MARGIN, w - CARD_W - HUD_MARGIN);
  let y = HUD_MARGIN;
  for (const p of existing) {
    if (Math.abs(p.x - x) < CARD_W / 2) y = Math.max(y, p.y + HUD_STACK_H + HUD_GAP);
  }
  if (viewport.h > 0 && y + HUD_STACK_H > viewport.h - HUD_MARGIN) y = HUD_MARGIN;
  return { x, y };
}

/** Clamp a HUD position so the card cannot be dragged out of reach. */
export function clampHud(
  x: number, y: number, viewport: { w: number; h: number },
): { x: number; y: number } {
  if (viewport.w <= 0 || viewport.h <= 0) return { x, y };
  return {
    x: Math.min(Math.max(x, HUD_KEEP_PX - CARD_W), viewport.w - HUD_KEEP_PX),
    y: Math.min(Math.max(y, 0), viewport.h - HUD_KEEP_PX),
  };
}

/** Screen (canvas-relative) → world, for a card leaving the HUD for the plane. */
export function hudToPlane(
  p: { x: number; y: number }, pan: { x: number; y: number }, zoom: number,
): { x: number; y: number } {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return { x: (p.x - pan.x) / z, y: (p.y - pan.y) / z };
}

/** World → screen (canvas-relative), for a card coming back to the HUD. */
export function planeToHud(
  p: { x: number; y: number }, pan: { x: number; y: number }, zoom: number,
  viewport: { w: number; h: number },
): { x: number; y: number } {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return clampHud(p.x * z + pan.x, p.y * z + pan.y, viewport);
}

/**
 * A card already on the plane, as the placement rule sees it: where it is and,
 * when the layer could measure it, how tall it is in WORLD units.
 *
 * 🎭 `h` ABSENT means "not painted yet" and falls back to {@link HUD_STACK_H},
 * an estimate. It is never 0: a card whose height could not be read is not a
 * card of no height, and stacking on a zero would put the next arrival on top
 * of it.
 */
export interface PlacedCard { x: number; y: number; h?: number }

/** Air between two cards of the column, and between two columns. */
export const PLANE_GAP = HUD_GAP;

/** The most columns the arrival rule opens before giving up and overlapping. */
const PLANE_MAX_COLUMNS = 12;

/**
 * Where a new card lands ON THE PLANE: the same right-hand column the HUD
 * uses, but in world coordinates, so it arrives inside the board the person
 * is actually looking at.
 *
 * 🚨 The plane is infinite. A fixed world coordinate would put the card
 * wherever the camera happens not to be, and a card that arrives off-view is
 * indistinguishable from a card that never arrived — so the column is derived
 * from the CURRENT camera and converted to world once. What is stored is
 * world, so panning afterwards leaves the card where it was put.
 *
 * 🚨 The stacking step is in WORLD units, never screen pixels. A plane card is
 * painted at the board's zoom, so stepping by screen pixels would pile the
 * arrivals on top of each other when zoomed in and scatter them when zoomed
 * out. Only the right EDGE is a screen fact (the card's screen width is
 * `CARD_W * zoom`), because that is what has to clear the viewport.
 *
 * 🚨 The step is the card's MEASURED height when the layer has one, and the
 * estimate only until it is painted. An agent card with its files, sub-agents
 * and folder lines is three times {@link HUD_STACK_H}: stepping by the
 * constant put the second arrival on the first one's body, and the diagonal
 * of cards a person had pulled apart by hand was the field report (2026-09-17).
 *
 * 🚨 A full column opens a SECOND one to its left instead of wrapping back to
 * the top: "back to the top" was a card painted over the first arrival, which
 * is exactly the overlap the column exists to avoid.
 *
 * ⚠️ It answers for the camera it is GIVEN. The plane layer calls it at the
 * first paint of a card on the board that draws it, against that board's
 * camera, which is what makes a card routed to another desktop land inside
 * that desktop's view rather than wherever this one's camera happened to be.
 */
export function nextPlanePosition(
  existing: ReadonlyArray<PlacedCard>,
  pan: { x: number; y: number },
  zoom: number,
  viewport: { w: number; h: number },
  height: number = HUD_STACK_H,
): { x: number; y: number } {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const h = Number.isFinite(height) && height > 0 ? height : HUD_STACK_H;
  const w = viewport.w > 0 ? viewport.w : CARD_W * z + HUD_MARGIN * 2;
  const screenX = Math.max(HUD_MARGIN, w - CARD_W * z - HUD_MARGIN);
  const top = hudToPlane({ x: screenX, y: HUD_MARGIN }, pan, z);
  const floor = viewport.h > 0
    ? hudToPlane({ x: screenX, y: viewport.h - HUD_MARGIN }, pan, z).y
    : Number.POSITIVE_INFINITY;
  const columnStep = CARD_W + PLANE_GAP;
  for (let col = 0; col < PLANE_MAX_COLUMNS; col += 1) {
    const x = top.x - col * columnStep;
    // Sweep 2026-09-23: the loop opened columns to the left without asking
    // whether they were still on screen — the 13th arrival landed where
    // nobody was looking. Off the left edge, the overlap fallback below is
    // the honest answer.
    if (col > 0 && x * z + pan.x < HUD_MARGIN) break;
    let y = top.y;
    for (const p of existing) {
      if (Math.abs(p.x - x) < CARD_W / 2) {
        const ph = typeof p.h === 'number' && Number.isFinite(p.h) && p.h > 0 ? p.h : HUD_STACK_H;
        y = Math.max(y, p.y + ph + PLANE_GAP);
      }
    }
    if (y + h <= floor) return { x, y };
  }
  // Every column the viewport can hold is full: the top of the first one,
  // overlapping, rather than a card off the bottom of what the camera shows.
  return { x: top.x, y: top.y };
}

/**
 * Where "tidy the cards" puts every card of a board: the column of arrivals,
 * laid out from scratch against ONE camera, in the order given.
 *
 * Built by replaying {@link nextPlanePosition} card by card, so a board tidied
 * by the button and a board filled by arrivals under a still camera are the
 * SAME picture — two layout rules would be two boards that disagree.
 *
 * `obstacles` are cards that do not move (a frozen one): they keep their
 * place and the column flows around them.
 */
export function planeColumnLayout(
  items: ReadonlyArray<{ key: string; h?: number }>,
  obstacles: ReadonlyArray<PlacedCard>,
  pan: { x: number; y: number },
  zoom: number,
  viewport: { w: number; h: number },
): Record<string, { x: number; y: number }> {
  const placed: PlacedCard[] = [...obstacles];
  const out: Record<string, { x: number; y: number }> = {};
  for (const item of items) {
    const at = nextPlanePosition(placed, pan, zoom, viewport, item.h);
    out[item.key] = at;
    placed.push({ ...at, h: item.h });
  }
  return out;
}

/**
 * Whether a card's deadline only closes an OFFER: when it passes nothing is done
 * (a data-widget proposal is never placed, a herdr « confirm stop » disarms). The
 * host owns these prefixes. Every other deadline is an agent that decides alone
 * once it passes (a Hermes approval, an SDK agent's own deadline). Verification
 * pass 05/10: the proposal card said « the agent decided alone » about a widget
 * nobody placed.
 */
export function deadlineOnlyClosesOffer(cardId: string): boolean {
  return /(^|:)(data-widget|herdr):/.test(cardId);
}
