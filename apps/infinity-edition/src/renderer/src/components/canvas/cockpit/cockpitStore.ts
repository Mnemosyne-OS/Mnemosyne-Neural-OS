// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitStore — the one place the cockpit's state lives.
 *
 * Module state, like `canvasZOrder`: the bridge handler (a cartridge publishing
 * from its iframe), the HUD layer and the plane layer must all see the SAME
 * cards and the SAME pins, and a second copy anywhere would be a second cockpit
 * that silently disagrees with the first.
 *
 * Two kinds of state, deliberately kept apart:
 *   - `sources` — the last snapshot each module published, with the moment the
 *     host received it. Persisted for PINNED cards only (see below).
 *   - `pins` — which cards the human pinned, at which level and where. Kept
 *     in localStorage, so a restart keeps the arrangement.
 *
 * 🚨 This file used to keep snapshots in memory only, on the grounds that a
 * restored card is one nobody has vouched for since the boot. The field showed
 * the other half of it (2026-09-06): a card is published by a HOOK — session
 * start, a human prompt, the end of a turn — so a session that is alive and
 * working between two of those has nothing to publish, and after a restart the
 * board showed nothing at all. An empty board is also a false impression, and
 * an orphaned pin is worse than a stale card.
 *
 * So the snapshot is restored, and what makes it honest is what was already
 * there: `publishedAt` is kept as it was, so the card comes back with its real
 * age and `mutedFor` prints the silence. ⛔ The host NEVER re-declares a state
 * — "working" on a restored card is the agent's last word, never the app's
 * guess — and nothing older than RESTORE_MAX_AGE_MS is redrawn at all.
 *
 * `useCockpit` subscribes a component with useSyncExternalStore; every
 * mutation replaces the snapshot object, never mutates it.
 */
import { useSyncExternalStore } from 'react';
import {
  AGENT_SOURCE_PREFIX,
  JOURNAL_SOURCE_PREFIX,
  MEETING_CARD_SOURCE_PREFIX,
  MEETING_LIVE_SOURCE_PREFIX,
  cardKey, sanitizeCard, sanitizeCards, splitKey,
  MAX_SOURCES, PIN_MIN_SCALE, PIN_MAX_SCALE, RESTORE_MAX_AGE_MS, TERMINAL_STATES,
  type CockpitCard, type CockpitLevel, type CockpitPin, type CockpitSourceState,
} from './cockpitModel';

export interface CockpitState {
  sources: Readonly<Record<string, CockpitSourceState>>;
  pins: Readonly<Record<string, CockpitPin>>;
}

const LS_KEY = 'mnemo_cockpit_pins_v1';
/** Snapshots of pinned cards. Its own key: a snapshot too big to store, or
 *  unreadable, must not take the pin arrangement down with it. */
const LS_SOURCES_KEY = 'mnemo_cockpit_sources_v1';

/**
 * Fired on `window` whenever the PINS change. The canvas keeps the two layers
 * out of the boot graph and mounts them the first time this fires (or when a
 * pin is already on disk at boot) — see SpatialCanvas, which mirrors both
 * literals because importing them from here would put this file back in the
 * boot graph. The store test pins the mirror.
 */
export const COCKPIT_CHANGE_EVENT = 'mnemo:cockpit-changed';
export const COCKPIT_PINS_KEY = LS_KEY;
/**
 * Fired on `window` by "tidy everything" (the rail's ⛶, the plane menu): the
 * plane layer answers by laying the cards of the board it draws out again,
 * against the camera in front of the person. Mirrored in SpatialCanvas for
 * the same reason as the two above, and pinned by the same test.
 */
export const COCKPIT_ARRANGE_EVENT = 'mnemo:cockpit-arrange';

function readPins(): Record<string, CockpitPin> {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, CockpitPin> = {};
    for (const [key, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!splitKey(key) || !v || typeof v !== 'object') continue;
      const p = v as Record<string, unknown>;
      const level: CockpitLevel = p.level === 'plane' ? 'plane' : 'hud';
      const x = typeof p.x === 'number' && Number.isFinite(p.x) ? p.x : 0;
      const y = typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : 0;
      const scale = typeof p.scale === 'number' && Number.isFinite(p.scale)
        ? Math.max(PIN_MIN_SCALE, Math.min(PIN_MAX_SCALE, p.scale)) : 1;
      const rot = typeof p.rot === 'number' && Number.isFinite(p.rot) ? p.rot : 0;
      // A placement comes back AS a placement: reloading the window is not a
      // human gesture, so it must not promote a card the agent put there.
      // What that costs it is its own expiry, below in ensureLoaded.
      out[key] = {
        level, x, y, scale, rot,
        locked: p.locked === true, collapsed: p.collapsed === true, auto: p.auto === true,
        // A pin that was waiting for its first paint when the window closed is
        // still waiting: only a plane pin can be, and a `true` is the only
        // spelling — anything else is a placed pin.
        ...(level === 'plane' && p.unplaced === true ? { unplaced: true } : {}),
        // The board a session asked for survives a reload: reloading a window
        // is not a decision to send its cards somewhere else. Only a non-empty
        // string is a request — anything else is nobody having asked.
        ...(typeof p.desktopId === 'string' && p.desktopId.trim() ? { desktopId: p.desktopId } : {}),
      };
    }
    return out;
  } catch (err) {
    // A private window or a blocked store: the cockpit starts empty and says
    // so in the console, rather than throwing out of a render.
    console.warn('[cockpit] could not read pins from localStorage:', err);
    return {};
  }
}

function writePins(pins: Readonly<Record<string, CockpitPin>>): void {
  try {
    /**
     * Placements are written too, and carry their `auto` flag.
     *
     * 🚨 They used to be filtered out here, on the grounds that a placement is
     * not an arrangement: a card an agent put on the board must not still be
     * there in three days because the app remembered it. The worry was right
     * and the implementation read "the session" as the RENDERER'S LIFETIME, so
     * a reload emptied the board of every agent card the human had not moved
     * by hand (field, 2026-09-08: "quand je refresh et que la carte n'est pas
     * épinglée elle disparaît"). Reloading a window is not a decision to
     * forget anything.
     *
     * What bounds them instead is the snapshot they are drawn from: it is
     * already dropped past RESTORE_MAX_AGE_MS, and ensureLoaded drops a
     * placement whose card did not come back with it. So a placement cannot
     * outlive 24 h, which is what "not in three days" was asking for, while a
     * human's arrangement stays forever as before.
     */
    localStorage.setItem(LS_KEY, JSON.stringify(pins));
  } catch (err) {
    console.warn('[cockpit] could not persist pins:', err);
  }
}

/**
 * Reads back the snapshots of pinned cards.
 *
 * Sanitised through the same funnel as a live publish — what was on disk is
 * data from the last boot, not a promise — and dropped when older than
 * RESTORE_MAX_AGE_MS or when the timestamp is not a number: a card whose age
 * cannot be measured cannot carry its silence line, and would read as fresh.
 */
function readSources(now: number): Record<string, CockpitSourceState> {
  try {
    const raw = localStorage.getItem(LS_SOURCES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, CockpitSourceState> = {};
    for (const [sourceId, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const entry = v as Record<string, unknown>;
      const publishedAt = entry.publishedAt;
      if (typeof publishedAt !== 'number' || !Number.isFinite(publishedAt) || publishedAt <= 0) continue;
      if (now - publishedAt > RESTORE_MAX_AGE_MS) continue;
      const { cards } = sanitizeCards(entry.cards);
      if (cards.length === 0) continue;
      out[sourceId] = { cards, publishedAt };
      if (Object.keys(out).length >= MAX_SOURCES) break;
    }
    return out;
  } catch (err) {
    console.warn('[cockpit] could not read snapshots from localStorage:', err);
    return {};
  }
}

/**
 * Keeps the snapshot of every source that has a pinned card, and only those:
 * a card nobody kept must not come back on the next boot, and the store holds
 * up to MAX_SOURCES modules of which usually one or two are pinned.
 */
function writeSources(next: CockpitState): void {
  try {
    const pinnedSources = new Set<string>();
    for (const key of Object.keys(next.pins)) {
      const parts = splitKey(key);
      if (parts) pinnedSources.add(parts.sourceId);
    }
    const keep: Record<string, CockpitSourceState> = {};
    for (const id of pinnedSources) {
      const src = next.sources[id];
      if (src && src.cards.length > 0) keep[id] = src;
    }
    if (Object.keys(keep).length === 0) localStorage.removeItem(LS_SOURCES_KEY);
    else localStorage.setItem(LS_SOURCES_KEY, JSON.stringify(keep));
  } catch (err) {
    // A quota, a private window: the pins still work, the cards wait for their
    // module to speak again — exactly the behaviour this replaced.
    console.warn('[cockpit] could not persist snapshots:', err);
  }
}

let state: CockpitState = { sources: {}, pins: {} };
let pinsLoaded = false;
const listeners = new Set<() => void>();
/**
 * Cards the human REMOVED this session. An agent door pins on its own (doc 110
 * §9), so without this memory every status update would put back the card the
 * person just closed. In memory only: a new boot is a new decision.
 */
const dismissed = new Set<string>();

function ensureLoaded(): void {
  if (pinsLoaded) return;
  pinsLoaded = true;
  const pins = readPins();
  const sources = readSources(Date.now());
  /**
   * A PLACEMENT expires with the card it was drawn from. The snapshot is
   * already refused past RESTORE_MAX_AGE_MS, so a card the agent placed and
   * nobody kept leaves the board on its own once its module has been quiet
   * that long — no second clock, and no placement that outlives its subject.
   *
   * ⚠️ A HUMAN's pin is untouched by this and survives without its card, as
   * it always has: it is drawn nowhere until the module speaks again, which
   * is the difference between "I keep this" and "an agent put this here".
   */
  for (const [key, pin] of Object.entries(pins)) {
    if (!pin.auto) continue;
    const parts = splitKey(key);
    const back = parts ? sources[parts.sourceId]?.cards.some(c => c.id === parts.cardId) : false;
    if (!back) delete pins[key];
  }
  // Only what a pin asks for: a snapshot whose pin is gone has nobody to draw
  // it, and keeping it would hold a module slot for a card nobody kept.
  const pinnedSources = new Set<string>();
  for (const key of Object.keys(pins)) {
    const parts = splitKey(key);
    if (parts) pinnedSources.add(parts.sourceId);
  }
  for (const id of Object.keys(sources)) if (!pinnedSources.has(id)) delete sources[id];
  state = { sources: { ...state.sources, ...sources }, pins };
}

function emit(): void {
  for (const l of listeners) l();
}

function setState(next: CockpitState, persist: boolean): void {
  const prev = state;
  state = next;
  // The snapshots follow any change to either half: a new publish to keep, or
  // a pin that just appeared or went.
  if (next.sources !== prev.sources || next.pins !== prev.pins) writeSources(next);
  if (persist) {
    writePins(next.pins);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(COCKPIT_CHANGE_EVENT));
  }
  emit();
}

export function getCockpitState(): CockpitState {
  ensureLoaded();
  return state;
}

export function subscribeCockpit(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useCockpit(): CockpitState {
  return useSyncExternalStore(subscribeCockpit, getCockpitState, getCockpitState);
}

/** Ids pinned for one module — what `cockpit.state` and `cockpit.publish` answer. */
export function pinnedIds(sourceId: string): string[] {
  ensureLoaded();
  const out: string[] = [];
  for (const key of Object.keys(state.pins)) {
    const s = splitKey(key);
    if (s && s.sourceId === sourceId) out.push(s.cardId);
  }
  return out;
}

export interface PublishResult {
  accepted: number;
  dropped: number;
  pinned: string[];
}

/**
 * A module's full snapshot replaces its previous one. Pins are untouched: a
 * pinned card missing from the new snapshot simply has nothing to show until
 * the module publishes it again — the pin waits, the layer draws nothing for
 * it, and no stale card is repainted from memory.
 */
/**
 * Sweep 2026-09-23: a cartridge could publish a card under the id
 * `hermes-run:<id>` with buttons, and a click was routed by that prefix to a
 * REAL run's approval. Buttons and deadlines are carried only for what the
 * agent door publishes; a cartridge's card has neither. ONE function for both
 * ways a card enters the store — the verifier pass on doc 123 (2026-09-27)
 * found `cockpit.pin` with a `card` still carrying them, because the strip
 * lived inside publishCards only.
 */
function withoutButtonsUnlessAgent(sourceId: string, card: CockpitCard): CockpitCard {
  const own = stripMeetingUnlessHost(sourceId, card);
  if (sourceId.startsWith(AGENT_SOURCE_PREFIX)) return own;
  return own.actions.length || own.deadlineAt !== null ? { ...own, actions: [], deadlineAt: null } : own;
}

/**
 * A meeting block (people, « Rejoindre », « Enregistrer ») is drawn only on
 * the host's own meeting cards (doc 154): a cartridge or an agent publishing
 * one would put buttons that start the microphone on a card the host did not
 * make.
 */
export function stripMeetingUnlessHost(sourceId: string, card: CockpitCard): CockpitCard {
  let out = card;
  if (out.meeting && !sourceId.startsWith(MEETING_CARD_SOURCE_PREFIX)) {
    const { meeting: _drop, ...rest } = out;
    void _drop;
    out = rest;
  }
  // The live pills (doc 154 lot 9) send their words to the memory and, on a
  // click, to the web: only the host's own live card may carry them.
  if (out.live && !sourceId.startsWith(MEETING_LIVE_SOURCE_PREFIX)) {
    const { live: _drop, ...rest } = out;
    void _drop;
    out = rest;
  }
  // The journal's button opens an editor that writes into a vault (doc 154
  // lot 6): only the host's own journal card may carry it.
  if (out.journal && !sourceId.startsWith(JOURNAL_SOURCE_PREFIX)) {
    const { journal: _drop, ...rest } = out;
    void _drop;
    out = rest;
  }
  return out;
}

export function publishCards(sourceId: string, raw: unknown, now = Date.now()): PublishResult {
  ensureLoaded();
  const sanitized = sanitizeCards(raw);
  const cards = sanitized.cards.map((c) => withoutButtonsUnlessAgent(sourceId, c));
  const dropped = sanitized.dropped;
  const known = Object.keys(state.sources);
  if (!known.includes(sourceId) && known.length >= MAX_SOURCES) {
    console.warn(`[cockpit] refused ${sourceId}: ${MAX_SOURCES} modules already publishing`);
    return { accepted: 0, dropped: dropped + cards.length, pinned: pinnedIds(sourceId) };
  }
  setState({
    ...state,
    sources: { ...state.sources, [sourceId]: { cards, publishedAt: now } },
  }, false);
  return { accepted: cards.length, dropped, pinned: pinnedIds(sourceId) };
}

export interface PinOptions {
  level?: CockpitLevel;
  /** Where it lands, in the level's own px. Chosen by the layer when absent. */
  at?: { x: number; y: number };
  /**
   * The card as the module sees it right now, so a pin taken from a gesture
   * shows a card in the same frame rather than waiting for the next snapshot.
   */
  card?: unknown;
  now?: number;
  /**
   * A pin the MODULE takes on its own (an agent door): refused, with null, when
   * the human removed that card this session. A human gesture never sets it.
   */
  unlessDismissed?: boolean;
  /**
   * Also a module's pin, but one that MAY put a removed card back (a session
   * that resumed). Sweep 2026-09-23: the door only had `unlessDismissed` to
   * say "module", so a first arrival — no prior state, read as a resume —
   * was recorded as a HUMAN keep (`auto: false`): never expired, never in
   * "close the finished ones", and Hermes run cards piled up for ever.
   */
  byModule?: boolean;
}

export function isDismissed(sourceId: string, cardId: string): boolean {
  return dismissed.has(cardKey(sourceId, cardId));
}

/** Pin one card. Re-pinning an already pinned card keeps its place. */
export function pinCard(sourceId: string, cardId: string, opts: PinOptions = {}): CockpitPin | null {
  ensureLoaded();
  const key = cardKey(sourceId, cardId);
  if (opts.unlessDismissed && dismissed.has(key)) return null;
  // A human gesture on a card they had removed is the decision reversed.
  if (!opts.unlessDismissed) dismissed.delete(key);
  const existing = state.pins[key];
  let sources = state.sources;

  if (opts.card !== undefined) {
    const clean = sanitizeCard(opts.card);
    const card = clean ? withoutButtonsUnlessAgent(sourceId, clean) : null;
    if (card && card.id === cardId) {
      const prev = sources[sourceId] ?? { cards: [], publishedAt: 0 };
      const cards = prev.cards.some(c => c.id === card.id)
        ? prev.cards.map(c => (c.id === card.id ? card : c))
        : [...prev.cards, card];
      sources = { ...sources, [sourceId]: { cards, publishedAt: opts.now ?? Date.now() } };
    }
  }

  // A module pinning its own card is placing it; a human pinning it is keeping
  // it. The same call does both, and the difference is who asked.
  const placedByModule = opts.unlessDismissed === true || opts.byModule === true;

  if (existing) {
    // 🚨 The promotion: a human gesture on a card the agent had placed is the
    // decision to keep it. Its position is untouched — it is already where the
    // human sees it.
    if (!placedByModule && existing.auto) {
      const kept: CockpitPin = { ...existing, auto: false };
      setState({ sources, pins: { ...state.pins, [key]: kept } }, true);
      return kept;
    }
    setState({ sources, pins: state.pins }, false);
    return existing;
  }

  const level = opts.level ?? 'hud';
  const pin: CockpitPin = {
    level,
    x: opts.at?.x ?? 0,
    y: opts.at?.y ?? 0,
    scale: 1,
    rot: 0,
    locked: false,
    collapsed: false,
    auto: placedByModule,
    // A plane pin with no spot asked for is placed by the layer that first
    // draws it (see CockpitPin.unplaced). A HUD pin without one keeps the
    // corner it always had: the HUD is the screen, and the screen is always
    // in front of the person.
    ...(level === 'plane' && !opts.at ? { unplaced: true } : {}),
  };
  /**
   * A NEW pin is written and announced whoever asked for it. The announcement
   * matters as much as the write: COCKPIT_CHANGE_EVENT is what mounts the two
   * canvas layers, so without it an agent's first card had nothing to draw it
   * on a board that had never held a human pin.
   *
   * ⚠️ Only on creation. The door re-pins on every update, and the branch
   * above returns early for a pin that already exists, so a working session
   * does not write to localStorage once per publish.
   */
  setState({ sources, pins: { ...state.pins, [key]: pin } }, true);
  return pin;
}

/**
 * Give several plane pins their place in ONE write: the arrivals the layer
 * just placed at their first paint, or the whole board tidied by the button.
 *
 * One write and one announcement for the lot, whatever the count: placing a
 * boot's worth of restored cards one `patchPin` at a time would persist and
 * re-render the board once per card. A key that is not a pin is skipped, not
 * an error — the card may have been removed between the measure and the write.
 * A non-finite coordinate is refused for that key alone (`patchPin`'s rule),
 * so one unmeasurable card cannot hold the others' places hostage.
 */
export function placePins(spots: Readonly<Record<string, { x: number; y: number }>>): void {
  ensureLoaded();
  let pins = state.pins;
  let changed = false;
  for (const [key, at] of Object.entries(spots)) {
    const prev = pins[key];
    if (!prev) continue;
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) continue;
    if (prev.unplaced !== true && prev.x === at.x && prev.y === at.y) continue;
    // `unplaced` is dropped, not set to false: absent is the spelling of
    // "placed" on disk, and a `false` written out would be a third state.
    const { unplaced: _drop, ...rest } = prev;
    void _drop;
    pins = { ...pins, [key]: { ...rest, x: at.x, y: at.y } };
    changed = true;
  }
  if (!changed) return;
  setState({ ...state, pins }, true);
}

/**
 * The human takes a card off the board.
 *
 * ⚖️ `dismissed` is IN MEMORY on purpose, and it is the one asymmetry here
 * that is not an oversight. Placements now survive a reload (see writePins),
 * so it looks as though the refusal should too — and it deliberately does
 * not: asked on 2026-09-08, the answer was that an agent putting its card
 * back BECAUSE IT IS STILL WORKING is the wanted behaviour, since removing it
 * may simply have been a misclick. A refusal kept forever would turn one
 * stray gesture into a session you can never see again, and nothing on the
 * card would explain why.
 *
 * ⛔ So this is not a persistence gap to close. The decision is pinned by a
 * test in cockpitStore.test.ts; change it only with the human saying so.
 *
 * ✅ 2026-09-11 — that intent is now actually DELIVERED, and it was not before:
 * the door asked `unlessDismissed` on EVERY update, so nothing an agent did
 * ever brought a card back and only a reload did. `agentDoor` now asks for the
 * refusal only while the session repeats the state it was removed in. This
 * function is unchanged: `unlessDismissed` still means exactly what it says.
 */
export function unpinCard(sourceId: string, cardId: string): void {
  ensureLoaded();
  const key = cardKey(sourceId, cardId);
  // Recorded even when nothing was pinned: "do not put this one back" is the
  // decision, whether the card was on screen at that instant or not.
  dismissed.add(key);
  if (!(key in state.pins)) return;
  const pins = { ...state.pins };
  delete pins[key];
  setState({ ...state, pins }, true);
}

/**
 * A module is gone for good (an agent session that ended): its cards AND its
 * pins go. Nothing else drops a pin without a gesture — a card with no module
 * behind it is otherwise kept, drawn nowhere, until the module speaks again.
 */
export function forgetSource(sourceId: string): void {
  ensureLoaded();
  const sources = { ...state.sources };
  delete sources[sourceId];
  const pins = { ...state.pins };
  let dropped = false;
  for (const key of Object.keys(pins)) {
    if (splitKey(key)?.sourceId === sourceId) { delete pins[key]; dropped = true; }
  }
  if (!(sourceId in state.sources) && !dropped) return;
  setState({ sources, pins }, dropped);
}

/** Patch a pin's geometry or level. Unknown keys are ignored, never created:
 *  a layer racing an unpin must not resurrect the card. */
export function patchPin(key: string, patch: Partial<CockpitPin>): void {
  ensureLoaded();
  const prev = state.pins[key];
  if (!prev) return;
  const next: CockpitPin = { ...prev, ...patch };
  if (!Number.isFinite(next.x) || !Number.isFinite(next.y) || !Number.isFinite(next.rot)) return;
  next.scale = Math.max(PIN_MIN_SCALE, Math.min(PIN_MAX_SCALE, next.scale));
  setState({ ...state, pins: { ...state.pins, [key]: next } }, true);
}

/** One pinned card with everything a layer needs to draw it. */
export interface PinnedCard {
  key: string;
  sourceId: string;
  card: CockpitCard;
  pin: CockpitPin;
  publishedAt: number;
}

/**
 * The cards a layer draws: pinned AND present in their module's last
 * snapshot. A pin whose card is absent is kept in the store and drawn
 * nowhere — the honest state between two boots.
 *
 * 🚨 Two cards that DECLARE the same subject are one thing seen twice — a
 * coding session publishing about itself, and Ariadne watching the same
 * transcript from outside — so only one is drawn. The subject's own card wins
 * (it is the one that can be replied to and the one whose state is declared
 * rather than read); between two observers, the one that spoke last. The pin
 * of the one not drawn is untouched: unfold it by removing the other, never
 * by us deciding the human's arrangement is wrong.
 */
export function pinnedCards(s: CockpitState, level: CockpitLevel): PinnedCard[] {
  const out: PinnedCard[] = [];
  for (const [key, pin] of Object.entries(s.pins)) {
    if (pin.level !== level) continue;
    const parts = splitKey(key);
    if (!parts) continue;
    const src = s.sources[parts.sourceId];
    if (!src) continue;
    const card = src.cards.find(c => c.id === parts.cardId);
    if (!card) continue;
    out.push({ key, sourceId: parts.sourceId, card, pin, publishedAt: src.publishedAt });
  }
  return collapseBySubject(out);
}

/** True for the card a subject publishes about ITSELF (the agent door). */
/**
 * The pinned cards whose DECLARED state is terminal — a board's finished work,
 * ready to be cleared in one gesture (field, 2026-09-08: « un bouton qui
 * permet de fermer toutes les terminées d'un coup »).
 *
 * 🚨 Terminal means the AGENT said `done` or `closed`. It is never inferred
 * from silence: a session that has not spoken in an hour may be finished, or
 * may be thinking, and closing the second kind because it was quiet would
 * throw away the card the person most needs. A module that declares no state
 * at all — Ariadne publishes `live`/`idle` and deliberately never claims a
 * session finished (doc 93) — therefore has NO card in here, ever.
 *
 * ⚖️ `includeKept` is the difference between a placement and a decision. An
 * agent put most of these on the board itself; those go without ceremony. One
 * the person pinned BY HAND is a standing choice, so it survives unless they
 * say otherwise — which is what the checkbox beside the button is for.
 *
 * Both levels at once: "all of them" means the screen and the plane. The
 * caller gets keys, so the count it displays and the cards it closes are the
 * same list and cannot drift apart.
 */
export function finishedPins(s: CockpitState, includeKept: boolean): string[] {
  return finishedCards(s, includeKept).map(entry => entry.key);
}

/**
 * The same set as {@link finishedPins}, whole — the dock lists them, says
 * where each one is and flies to it. ONE selection behind both, so the count
 * on the square and the rows under it can never describe different cards.
 */
export function finishedCards(s: CockpitState, includeKept: boolean): PinnedCard[] {
  const out: PinnedCard[] = [];
  for (const level of ['hud', 'plane'] as const) {
    for (const entry of pinnedCards(s, level)) {
      const st = entry.card.state;
      if (st === null || !TERMINAL_STATES.includes(st)) continue;
      if (!includeKept && !entry.pin.auto) continue;
      out.push(entry);
    }
  }
  return out;
}

/**
 * The agents that have NOT said they are finished, by what they declared
 * (doc 110 §13.1). « Libérer la mémoire » is offered only when `working` is 0,
 * and the confirmation names `waiting` (waiting or blocked on the human).
 *
 * 🎭 A card with no declared state (Ariadne's) counts as neither: it never
 * claims to be working or done, so it can neither block nor clear the offer.
 */
export function unfinishedAgentCounts(s: CockpitState): { working: number; waiting: number } {
  let working = 0;
  let waiting = 0;
  for (const level of ['hud', 'plane'] as const) {
    for (const entry of pinnedCards(s, level)) {
      const st = entry.card.state;
      if (st === 'working') working++;
      else if (st === 'waiting' || st === 'blocked') waiting++;
    }
  }
  return { working, waiting };
}

/**
 * Closes them, and answers with how many actually went.
 *
 * One `unpinCard` each, so every one is recorded as a refusal the same way a
 * single press would be — a bulk path that bypassed that would let the modules
 * put them straight back on their next publish.
 */
export function closeFinished(includeKept: boolean): number {
  ensureLoaded();
  const keys = finishedPins(state, includeKept);
  for (const key of keys) {
    const parts = splitKey(key);
    if (parts) unpinCard(parts.sourceId, parts.cardId);
  }
  return keys.length;
}

function isOwnCard(entry: PinnedCard): boolean {
  return entry.sourceId.startsWith(AGENT_SOURCE_PREFIX) && entry.card.id === entry.card.subject;
}

/** One card per declared subject; cards without one are all kept. */
function collapseBySubject(entries: PinnedCard[]): PinnedCard[] {
  const bySubject = new Map<string, PinnedCard>();
  for (const e of entries) {
    const subject = e.card.subject;
    if (!subject) continue;
    const held = bySubject.get(subject);
    if (!held) { bySubject.set(subject, e); continue; }
    if (isOwnCard(e) && !isOwnCard(held)) { bySubject.set(subject, e); continue; }
    if (isOwnCard(held) && !isOwnCard(e)) continue;
    if (e.publishedAt > held.publishedAt) bySubject.set(subject, e);
  }
  // Kept in the order the pins came in, so collapsing does not reshuffle a board.
  const chosen = new Set(bySubject.values());
  return entries.filter(e => !e.card.subject || chosen.has(e));
}

/** Tests only: forget everything, including what was persisted. */
export function resetCockpitForTests(): void {
  state = { sources: {}, pins: {} };
  pinsLoaded = true;
  dismissed.clear();
  try {
    localStorage.removeItem(LS_KEY);
    localStorage.removeItem(LS_SOURCES_KEY);
  } catch (err) {
    console.warn('[cockpit] test reset: no storage to clear:', err);
  }
  emit();
}
