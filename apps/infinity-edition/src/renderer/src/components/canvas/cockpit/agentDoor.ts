// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agentDoor — an AGENT's status update, arriving from main, becomes a cockpit
 * card (doc 110 §9). The renderer side of ipc/cockpitBridgeHandlers.
 *
 * Loaded on demand by SpatialCanvas (a dynamic import on the first update), so
 * the door costs the boot graph nothing; the store it pulls in wakes the lazy
 * layers through COCKPIT_CHANGE_EVENT when the first pin lands.
 *
 * Every session is its own module (`agent:<session>`) with one card: the
 * silence line is per MODULE, and a session that stopped updating must go
 * quiet on its own card, not hide behind a chattier one.
 *
 * The agent pins on its own — the human said yes to that for their own
 * sessions — and the human's removal holds while the session REPEATS the
 * state it was removed in (§14.8): `unlessDismissed` refuses to put back a
 * card the person just closed, the card's data still updates underneath, and
 * a change of state brings it back on its own.
 */
import { retireCard } from './cockpitRetire';
import { DATA_WIDGET_CARD_PREFIX } from '../../../lib/dataWidgetDeepLink';
import {
  publishCards, pinCard, forgetSource, getCockpitState, pinnedIds, subscribeCockpit, patchPin,
} from './cockpitStore';
import {
  AGENT_SOURCE_PREFIX, ASK_STATES, HARNESS_HOOK_SOURCE, cardKey, type AgentState, type CockpitTone,
} from './cockpitModel';
import { desktopByName, type RoutableDesktop } from '../desktops/desktopProject';
import { holdWindowAttention } from '../../../lib/windowAttention';

/**
 * The cockpit source an agent session publishes under: `agent:<session>`, the
 * prefix the store reads to let buttons and deadlines through (cockpitStore).
 *
 * 🪤 This file used to RE-EXPORT `AGENT_SOURCE_PREFIX` after the constant moved
 * to `cockpitModel`. tsc was happy and 89 tests were green; the running app
 * answered `ReferenceError: AGENT_SOURCE_PREFIX is not defined` from inside
 * this door for three hours on 2026-09-06, so every agent card stopped
 * updating and the board showed states frozen where they were. A re-export
 * changes a module's export shape, which is where Vite's HMR graph gives up —
 * and no test can see it, because vitest resolves modules without HMR.
 *
 * The constant is imported like any other value and re-exported by nobody.
 */
export function agentSourceId(session: string): string {
  return `${AGENT_SOURCE_PREFIX}${session}`;
}

export function isAgentSource(sourceId: string): boolean {
  return sourceId.startsWith(AGENT_SOURCE_PREFIX);
}

export interface ExternalUpdateRequest {
  requestId: string;
  session: string;
  state: AgentState;
  title?: string;
  status?: string;
  detail?: string[];
  tree?: string;
  attention?: boolean;
  pendingMail?: number;
  /** What the transcript measures — only the hook can read it; the MCP tool sends none. */
  stats?: Record<string, unknown>;
  /**
   * The board this session wants its cards on, BY NAME, as a human said it.
   *
   * Sent once at the start of a conversation and remembered on the pin, so
   * the hook's later updates — which never carry one — keep landing there.
   */
  desktop?: string;
  /** The choices the human can answer from the card (doc 123 lot 1). */
  actions?: Array<{ id: string; tone?: string }>;
  /** When the question stops being asked, ISO — the asker's clock. */
  deadlineAt?: string;
  /** The card takes a typed reply without a mailbox (doc 133 lot 3, herdr). */
  replyable?: boolean;
  source: string;
  sourceName?: string;
}

/**
 * What became of a board request.
 *
 * 🎭 Four answers, because each sends the person somewhere different: it
 * worked; no board is called that (check the spelling); two are (rename one);
 * or the boards could not be read at all, which is an UNKNOWN and must never
 * be reported as "no such board" — a window still booting has not told us
 * that the board is missing.
 */
export type DesktopOutcome =
  | { ok: true; name: string }
  | { ok: false; reason: 'UNKNOWN' | 'AMBIGUOUS' | 'UNAVAILABLE'; names: string[] };

/**
 * Where the door learns which boards exist.
 *
 * A seam rather than a read, because desktops live in a React hook with no
 * module-level store, and the door is a plain module loaded on demand. The
 * canvas sets this when it mounts; until then the answer is an unknown, which
 * {@link DesktopOutcome} carries as `UNAVAILABLE` and never as a refusal.
 */
let readDesktops: (() => readonly RoutableDesktop[] | null) | null = null;

export function setDesktopSource(fn: (() => readonly RoutableDesktop[] | null) | null): void {
  readDesktops = fn;
}

/**
 * Resolve the name and write it on the pin.
 *
 * ⛔ Never touches the desktop's own project binding: §14's binding is learned
 * from a human dropping a card, and a session saying where to send its cards
 * is not that gesture.
 */
function placeOnDesktop(sourceId: string, session: string, name: string): DesktopOutcome {
  let desktops: readonly RoutableDesktop[] | null;
  try {
    desktops = readDesktops ? readDesktops() : null;
  } catch (err) {
    console.warn('[COCKPIT-DOOR] could not read the desktops:', err);
    return { ok: false, reason: 'UNAVAILABLE', names: [] };
  }
  // 🎭 No canvas mounted yet is an UNKNOWN. An empty list from a canvas that
  // IS mounted is an answer, and falls through to `UNKNOWN` with no names.
  if (!desktops) return { ok: false, reason: 'UNAVAILABLE', names: [] };

  const found = desktopByName(desktops, name);
  if (!found.ok) return found;

  // A card that changes board keeps coordinates computed against the OLD
  // board's camera; it is placed again by the layer that draws the new one.
  // 🚨 Only a PLANE pin is placed again: `unplaced` is a plane fact, and a HUD
  // card sits on the screen, on no board's camera. Written on a HUD pin, the
  // flag survived "put on the board" and the keeper then moved the card away
  // from the spot the human dropped it on (verifier pass, doc 110).
  const key = cardKey(sourceId, session);
  const current = getCockpitState().pins[key];
  const replaced = !!current && current.level === 'plane' && current.desktopId !== found.desktop.id;
  patchPin(key, replaced ? { desktopId: found.desktop.id, unplaced: true } : { desktopId: found.desktop.id });
  return { ok: true, name: found.desktop.name.trim() };
}

export interface ExternalUpdateResult {
  requestId: string;
  ok: boolean;
  pinned?: boolean;
  error?: string;
  /** Present only when the update asked for a board. */
  desktop?: DesktopOutcome;
}

const TONE_OF: Record<AgentState, CockpitTone> = {
  working: 'live',
  waiting: 'alert',
  blocked: 'alert',
  done: 'idle',
  closed: 'idle',
};

/** A short, honest label when the agent named nothing: the id, not a guess. */
export function fallbackTitle(session: string): string {
  return `Session ${session.slice(0, 8)}`;
}

/**
 * The card payload the store sanitizes — one place, so the hook and the MCP
 * produce the same card.
 *
 * `previous` is the card as it stands: an update that carries no `stats` (the
 * MCP tool never has the transcript) keeps the last ones the hook measured —
 * a "waiting" must not wipe the session's duration off the card. A title is
 * kept the same way, so a hook event after an MCP-named card does not fall
 * back to "Session <id>".
 */
export function agentCardFrom(
  req: ExternalUpdateRequest,
  now = Date.now(),
  previous: PreviousCard | null = null,
): Record<string, unknown> {
  /** The card whose ask is kept — null when the request speaks for itself. */
  const kept = keepsAsk(req, previous) ? previous : null;
  const state: AgentState = kept?.state ?? req.state;
  const attention = kept
    ? kept.attention === true
    : req.attention === true || ASK_STATES.includes(req.state);
  const said = saidOf(req, kept, previous);
  return {
    id: req.session,
    // Declared, so Ariadne's card about the same transcript collapses into
    // this one rather than sitting beside it saying the same thing.
    subject: req.session,
    title: cardTitle(req, previous),
    // No drawing: an agent coming through the SDK door has not told us
    // which harness it is, and inventing a logo for it would name it wrong.
    mark: { label: 'AI', tint: null, svg: null },
    status: said.status,
    seenAt: new Date(now).toISOString(),
    lines: said.lines,
    tone: TONE_OF[state],
    state,
    declaredBy: said.declaredBy,
    pendingMail: typeof req.pendingMail === 'number' ? req.pendingMail : null,
    attention,
    tree: req.tree ?? null,
    stats: req.stats ?? previous?.stats ?? null,
    // Never carried over from the previous card: an update that offers no
    // choices has none — a stale button row would answer a question that is
    // no longer being asked (the sanitizer vouches for each entry).
    actions: req.actions ?? [],
    deadlineAt: req.deadlineAt ?? null,
    // Never carried over either: a module that stopped offering a reply
    // (herdr lost its machine) has no reply box any more.
    replyable: req.replyable === true,
  };
}

/** The card as it stands, as far as {@link agentCardFrom} reads it. */
type PreviousCard = {
  title?: string; stats?: unknown; lines?: readonly string[];
  state?: AgentState | null; status?: string | null; attention?: boolean; declaredBy?: string | null;
};

/** Whether a hook « done » keeps the ask another source declared on the card. */
function keepsAsk(req: ExternalUpdateRequest, previous: PreviousCard | null): boolean {
  /**
   * 🚨 The harness's « done » does not overwrite an ask the AGENT declared.
   *
   * Two writers share this card. The Claude Code hook says `done` on every
   * `Stop`, meaning « the turn ended » — and an agent that asks the human
   * through the MCP tool ends its turn a second later, to wait. Seen on the
   * first « À regarder » of doc 110 (2026-09-26): the tool's « waiting » was
   * on the board for one second, then the card read « vient de finir » with
   * the answer's first line as status, and nothing pulsed. A « j'ai besoin de
   * toi » was undeclarable at the only moment it mattered.
   *
   * So a hook `done` on a card whose ask was declared by ANOTHER source keeps
   * the ask — state, status, lines, attention — and takes what the hook
   * measured (stats, title). An ask the hook itself declared (a permission
   * `Notification`) is still cleared by its `Stop`, as §9.4 says: the
   * permission was answered in between. The next prompt resets to working
   * either way.
   */
  return req.source === HARNESS_HOOK_SOURCE && req.state === 'done'
    && !!previous?.state && ASK_STATES.includes(previous.state)
    && !!previous.declaredBy && previous.declaredBy !== HARNESS_HOOK_SOURCE;
}

/** The title: named by the request, else the one the card had (never its fallback), else the fallback. */
function cardTitle(req: ExternalUpdateRequest, previous: PreviousCard | null): string {
  const named = req.title?.trim();
  const keptTitle = previous?.title && previous.title !== fallbackTitle(req.session) ? previous.title : null;
  return named || keptTitle || fallbackTitle(req.session);
}

/** What the card says and who said it: the kept ask's, or the request's. */
function saidOf(
  req: ExternalUpdateRequest, kept: PreviousCard | null, previous: PreviousCard | null,
): { status: string | null; lines: readonly string[]; declaredBy: string | null } {
  return {
    status: kept ? kept.status ?? null : req.status ?? null,
    // Kept like the title and the stats: an update that CARRIES no detail (the
    // MCP tool, the hook's resume after a blocked Stop) is not an update that
    // says "no detail" — that one sends `[]`. Without this, the project and
    // model lines vanished from the card until the next prompt.
    lines: kept ? kept.lines ?? [] : req.detail ?? previous?.lines ?? [],
    declaredBy: kept ? kept.declaredBy ?? null : req.source ?? null,
  };
}

/**
 * Taskbar flash — the one channel that survives a minimised window (doc 96).
 *
 * 🚨 Held PER SESSION through lib/windowAttention, never the raw switch. This
 * used to call `window.attention(on)` on every update with that update's own
 * verdict, so session B's routine `working` update switched the flash OFF
 * while session A was still waiting for a yes — and off under a To-do alarm
 * that still rang. Each session holds its own name; the window flashes while
 * anyone holds it.
 */
const holdingSessions = new Set<string>();
let watchingPins = false;

function holdFor(session: string, on: boolean): void {
  if (on) holdingSessions.add(session); else holdingSessions.delete(session);
  holdWindowAttention(agentSourceId(session), on);
  // A card the human removes must let go too — the door hears nothing about
  // an unpin, so it watches the store while anything is held.
  if (on && !watchingPins) {
    watchingPins = true;
    subscribeCockpit(releaseUnpinned);
  }
}

function releaseUnpinned(): void {
  for (const session of Array.from(holdingSessions)) {
    if (!pinnedIds(agentSourceId(session)).includes(session)) holdFor(session, false);
  }
}

/**
 * Apply one update and say what happened. Never throws: a malformed request
 * is answered with `ok: false` so main can settle it instead of timing out.
 */
/** How long « placed on the board » stays readable before the card leaves. */
export const PLACED_LINGER_MS = 1200;

export function answerExternalUpdate(raw: unknown): ExternalUpdateResult {
  const req = raw as Partial<ExternalUpdateRequest> | null;
  if (!req || typeof req.requestId !== 'string') return { requestId: '', ok: false, error: 'BAD_REQUEST' };
  if (typeof req.session !== 'string' || !req.session.trim()) {
    return { requestId: req.requestId, ok: false, error: 'NO_SESSION' };
  }
  const session = req.session.trim();
  const sourceId = agentSourceId(session);

  if (req.state === 'closed') {
    // An answered proposal leaves with its exit instead of vanishing in one frame.
    if (session.startsWith(DATA_WIDGET_CARD_PREFIX)) retireCard(sourceId, session);
    else forgetSource(sourceId);
    holdFor(session, false);
    console.info(`[COCKPIT-DOOR] ${req.source ?? '?'} closed ${session}`);
    return { requestId: req.requestId, ok: true, pinned: false };
  }

  const previous = getCockpitState().sources[sourceId]?.cards.find(c => c.id === session) ?? null;
  // Read BEFORE the publish below overwrites it: the state this session was
  // last seen in is what says whether it has resumed (see the pin, further down).
  const priorState = (previous as { state?: unknown } | null)?.state;
  const card = agentCardFrom(req as ExternalUpdateRequest, Date.now(), previous);
  // The state the card ENDS UP in (a kept ask is not the state the hook sent).
  const nextState = card['state'];
  const pub = publishCards(sourceId, [card]);
  if (pub.accepted !== 1) {
    console.warn(`[COCKPIT-DOOR] update for ${session} refused by the store (dropped ${pub.dropped})`);
    return { requestId: req.requestId, ok: false, error: 'REFUSED' };
  }

  const already = pinnedIds(sourceId).includes(session);
  let pinned = already;
  if (!already) {
    /**
     * 🚨 A card ARRIVES ON THE BOARD, not on the screen (Tony, 2026-09-11:
     * « elle doit s'ancrer dans le dashboard où est ouverte l'app »). The
     * plane is the anchored state — the card belongs to the desktop that
     * answers for its project — and the HUD is what the human promotes it to
     * when they want that one task to follow them across every desktop.
     *
     * Defaulting to the HUD meant every agent fighting over one screen:
     * « si 50 agents y a plus de place sur l'écran, mais je peux select celle
     * que je veux ». Selecting one is the gesture; arriving on the screen was
     * not.
     *
     * 🚨 No spot is computed HERE. The door runs whenever the agent speaks —
     * during boot before the layout has restored the camera, behind a
     * maximized window where the camera store answers `0 / 1`, while another
     * desktop is on screen — and a spot computed against any of those cameras
     * is a card that lands where nobody looks (« mes tuiles partent en bas »,
     * 2026-09-17). The pin is written WITHOUT a place and the plane layer
     * places it at its first paint, against the camera of the board that
     * draws it, stacked below the cards already there.
     */
    /**
     * 🚨 A removal is about the card AS IT STANDS, never about the session for
     * ever. Tony, 2026-09-11: « je peux la fermer car c'est une conv qui est
     * terminée, mais je peux y revenir quelques temps après — la carte doit
     * pouvoir revenir ». `cockpitStore` records the same intent (« an agent
     * putting its card back BECAUSE IT IS STILL WORKING is the wanted
     * behaviour »), and the door was not delivering it: it asked
     * `unlessDismissed` on EVERY update, so nothing an agent did ever brought
     * the card back and only a reload did.
     *
     * ⚖️ The signal is a state the session did NOT have when it was removed. A
     * conversation closed at « done » that goes back to work comes back on its
     * own; an agent republishing the same state at every milestone does not,
     * or the gesture would mean nothing — the card would return within
     * seconds and there would be no way to put it away.
     *
     * 🚨 Decided HERE and not in the store: `unlessDismissed` means exactly
     * what it says, and three tests pin that. What changes is when the door
     * asks for it.
     *
     * 🪤 An UNKNOWN prior state counts as a resume, and that is the case that
     * matters most: `forgetSource` (a `closed` session) drops the cards and
     * leaves the dismissal behind, so a conversation closed after being removed
     * came back with `previous === null` and was refused for ever. Guarding on
     * `typeof priorState === 'string'` looked safer and broke precisely the
     * scenario this rule exists for — found by mutation, not by reading. There
     * is nothing to repeat when nothing was published, so the spam case this
     * guards against cannot reach here.
     */
    const resumed = priorState !== nextState;
    pinned = pinCard(sourceId, session, {
      level: 'plane',
      byModule: true,
      ...(resumed ? {} : { unlessDismissed: true }),
    }) !== null;
  }

  /**
   * The board request, once the card has a pin to carry it.
   *
   * 🚨 Only when the card is ON the board. With no pin there is nothing to
   * place, and the answer already says why in the sentence the agent reads
   * ("removed by the human") — a second code for the same fact would be noise.
   */
  const asked = typeof req.desktop === 'string' ? req.desktop.trim() : '';
  const desktop = pinned && asked ? placeOnDesktop(sourceId, session, asked) : undefined;
  if (desktop && !desktop.ok) {
    console.warn(`[COCKPIT-DOOR] ${session} asked for board "${asked}": ${desktop.reason}`);
  }

  // The flash follows the card's own attention flag, both ways: a session
  // that moved on turns it off, and only a card ON the canvas may ask for it.
  holdFor(session, pinned && card['attention'] === true);
  // A proposal that was PLACED shows « placed » for a moment, then leaves (field, 27/09:
  // « la pop ne sert plus, fais-la disparaître avec un effet sympa »).
  if (session.startsWith(DATA_WIDGET_CARD_PREFIX) && nextState === 'done') retireCard(sourceId, session, PLACED_LINGER_MS);
  console.info(`[COCKPIT-DOOR] ${req.source ?? '?'} → ${session}: ${String(nextState)}${req.state !== nextState ? ` (ask kept over the hook's ${req.state})` : ''}${pinned ? '' : ' (not on the canvas — removed by the human)'}`);
  return { requestId: req.requestId, ok: true, pinned, ...(desktop ? { desktop } : {}) };
}
