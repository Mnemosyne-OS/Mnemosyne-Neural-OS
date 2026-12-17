// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoArrival — what the shell says when an AGENT files tasks into the backlog.
 *
 * Until now the only trace of an external write was a `console.info` line
 * (`todoBridge`), which is to say none: an agent could fill a list while the
 * To-do window was closed and nothing on screen moved. A write nobody is told
 * about is indistinguishable from no write at all — and the human is the one
 * who governs the backlog.
 *
 * 🎭 WHO IT NAMES, AND WHAT IT REFUSES TO NAME. The only identity this path
 * carries is the `appId` the host registered and granted `todo:write` to, plus
 * the display name that app declared. It is NOT the model and NOT the IDE:
 * Claude Code, Cursor and a bare script all reach here as `mnemosyne-mcp`.
 * Writing "added by Opus" would be a value nobody measured, so the notice says
 * the app or nothing. An app the registry has no manifest for keeps its raw id,
 * which is true, rather than borrowing a label.
 *
 * 🚨 A REFUSED CALL IS NOT AN ARRIVAL, and neither is a successful call that
 * added zero tasks: {@link arrivalFrom} returns `null` for both. A card reading
 * "0 tasks filed" is the interface inventing an event out of a non-event.
 *
 * 🚨 IT DOES NOT AUTO-DISMISS. The two shell toasts in `App.tsx` fade after
 * 5 s, which is right for something you were watching happen; this fires while
 * you are elsewhere, which is the whole reason it exists. It sits in
 * `ShellCardStack` — centred under the header, where the cards that must be
 * seen live — until the human closes it.
 *
 * The model is pure so the rules above are testable without a shell, a store,
 * an audio device or a clock.
 *
 * @module widgets/todo/todoArrival
 */

/**
 * One thing an agent touched, named.
 *
 * 🚨 A COUNT CANNOT BE CHECKED AGAINST A MEMORY, a title can. "changed 1
 * appointment in your calendar" is true and useless: the only way to learn
 * WHICH one was to open the calendar and compare it against what you thought
 * was in it. The ops already report the subject and the start (agendaOps says
 * so in as many words); the notice used to throw both away.
 *
 * 🎭 An op whose subject could not be read gets NO item — never a placeholder.
 * It still counts in `changed`, so the card's "+2 more" stays honest about how
 * many things moved even when it cannot name them.
 */
export interface ArrivalItem {
  /** What it is, in the human's own words. Never empty. */
  label: string;
  /** Agenda only — epoch ms of the appointment's start. */
  at?: number;
  /** Agenda only — that start is a DAY, so printing a time would invent one. */
  allDay?: boolean;
  /** This one is GONE (removed or archived) rather than edited. */
  gone?: boolean;
}

/**
 * How many named things one notice carries.
 *
 * The card shows fewer than this; the rest exist so a merge of several batches
 * still has something to show after the first few, without a chunked sender
 * growing the notice without bound.
 */
export const MAX_ARRIVAL_ITEMS = 6;

/**
 * The one list a batch of changes touched, or null when it touched several.
 *
 * 🚨 Null is a REFUSAL, not a gap. Field report, Tony, 2026-09-11: "Open the
 * backlog" from a change notice landed on whatever tab was open, because a
 * change carried no list at all. The fix is not "pick one" — a batch that
 * spans three lists has no destination, and sending someone to the first of
 * them would be the card choosing for them and looking like it knew.
 *
 * ⛔ Ops with no list are IGNORED rather than counted as disagreement: a
 * failed op, or one that removed the list it names, has nowhere to point, and
 * letting it veto the others would silence the common case for nothing.
 */
export function soleListOf(results: readonly ChangeOutcome[]): string | null {
  let only: string | null = null;
  for (const r of results) {
    if (!r.ok) continue;
    const key = typeof r.listKey === 'string' ? r.listKey.trim() : '';
    if (!key) continue;
    if (only === null) only = key;
    else if (only !== key) return null;
  }
  return only;
}

/**
 * One app's act on the backlog, possibly several calls merged together.
 *
 * Two kinds, because they are two different pieces of news and one sentence
 * cannot carry both. `filed` is "three tasks appeared in Perso" — the list is
 * the point. `changed` is "two tasks were edited and one was removed" — the
 * COUNT of removals is the point, and there may be no single list involved at
 * all. Folding them into one card would have meant a body that says "3" and
 * leaves the reader to work out three of what.
 *
 * ⚠️ That does NOT mean a filing goes unnamed, and it used to. Field report,
 * Tony, 2026-09-11, looking at a card reading "1 task filed into Backlinks &
 * annuaires": « pourquoi j'ai pas eu le nom de la task ? ». The rule two
 * paragraphs above answers it — a COUNT cannot be checked against a memory and
 * a title can — so `filed` names what it wrote, exactly like `agendaFiled`
 * already did. The list stays in the body; the names are what make the notice
 * verifiable.
 */
export interface TodoArrival {
  /**
   * Which piece of news this is. `agenda` shares this stack rather than growing
   * a second one: the card is "an agent touched your things", and two identical
   * columns of cards in two corners is the wall of noise ShellCardStack exists
   * to prevent.
   */
  kind: 'filed' | 'changed' | 'agenda' | 'agendaFiled';
  /** Same app, same list (or same kind) = same notice. Stable across merges. */
  key: string;
  /** The registered `appId`. Always present: it is what the host granted. */
  source: string;
  /** The name that app declared, when the registry had one. */
  sourceName?: string;
  /** `filed` only — where they landed. */
  listKey?: string;
  listLabel?: string;
  /** `filed` — tasks filed, summed over every call merged into this notice. */
  added: number;
  /** `changed` — ops that did something, summed over merged calls. */
  changed?: number;
  /**
   * `changed` — how many of those took a task OUT of a list (archived or
   * deleted). Called out on its own because it is the half a person needs to
   * check: an edit can be read back, a removal has to be looked for.
   */
  removed?: number;
  /**
   * What was touched or filed, named, capped at {@link MAX_ARRIVAL_ITEMS}.
   * Absent when nothing could be named: an empty array would read as a
   * measured "nothing to show".
   */
  items?: ArrivalItem[];
  /** True when any merged call created the list. */
  created: boolean;
  /** When the most recent call landed. */
  at: number;
}

/** What the bridge knows about the request that produced a result. */
export interface ArrivalRequest {
  source: string;
  sourceName?: string;
}

/** The store's verdict, as `answerExternalAdd` returns it. */
export interface ArrivalResult {
  ok: boolean;
  listKey?: string;
  listLabel?: string;
  added?: number;
  created?: boolean;
  /** The tasks actually written, in order — never the ones merely requested. */
  titles?: string[];
}

/**
 * How many notices the stack may hold at once.
 *
 * Merging by key already collapses a chunked sender into one card, so this only
 * bites when several DIFFERENT apps write at once. Past it the oldest goes: a
 * column of cards is the wall of noise `ShellCardStack` exists to prevent.
 */
export const MAX_ARRIVALS = 4;

/**
 * Reads one bridge outcome into a notice, or `null` when there is nothing to
 * announce.
 *
 * 🎭 `added` must be a finite number above zero. `undefined`, `NaN` and `0` all
 * mean "no tasks landed", and none of them may become a card.
 */
export function arrivalFrom(req: ArrivalRequest, res: ArrivalResult, now: number): TodoArrival | null {
  if (!res.ok) return null;
  const added = typeof res.added === 'number' && Number.isFinite(res.added) ? res.added : 0;
  if (added <= 0) return null;

  const source = (req.source ?? '').trim();
  if (!source) return null;

  const listKey = (res.listKey ?? '').trim();
  const listLabel = (res.listLabel ?? '').trim();
  if (!listKey || !listLabel) return null;

  const name = (req.sourceName ?? '').trim();
  /**
   * 🎭 Absent, never empty. A notice whose tasks could not be named still says
   * how many landed and where; an `items: []` would be read downstream as a
   * measured "nothing to show" and would flip the card into its named layout
   * with nothing in it.
   */
  const items = (res.titles ?? [])
    .map(text => (typeof text === 'string' ? text.trim() : ''))
    .filter(Boolean)
    .slice(0, MAX_ARRIVAL_ITEMS)
    .map(label => ({ label }));
  return {
    kind: 'filed',
    key: `${source}::${listKey}`,
    source,
    ...(name ? { sourceName: name } : {}),
    listKey,
    listLabel,
    added,
    ...(items.length > 0 ? { items } : {}),
    created: res.created === true,
    at: now,
  };
}

/** One appointment an agent put in the calendar, as it was written. */
export interface FiledEvent {
  title: string;
  startAt: number;
  allDay?: boolean;
}

/**
 * Reads a batch of NEW appointments into a notice, or `null` when none landed.
 *
 * 🚨 ADDING IS NOT CHANGING, so it is not `changeArrivalFrom` with a friendlier
 * word. An agent that files three appointments has done something the calendar
 * announced nowhere until now: `agendaBridge` pushed no notice at all, so a
 * whole afternoon could appear in the human's week with nothing on screen
 * moving — the exact failure this card was built to end, reached by the other
 * door. Measured on 2026-09-11 by filing one through the MCP and watching the
 * shell stay silent.
 *
 * The count lives in `added`, like a backlog filing and unlike a change: a
 * notice that reported adds under `changed` would make the word mean both.
 */
export function filedAgendaArrivalFrom(
  req: ArrivalRequest,
  events: readonly FiledEvent[],
  now: number,
): TodoArrival | null {
  const source = (req.source ?? '').trim();
  if (!source) return null;
  // 🎭 The three shapes of "nothing landed" — an empty plan, a plan every event
  // of which was refused, and a caller that sent none. None may draw a card.
  // 🚨 A LIST THAT IS NOT A LIST IS "nothing landed", never a throw. This runs
  // inside a bridge: an exception here would answer the agent WRITE_FAILED for
  // appointments that are already on the disk, which is worse than the silence
  // this function exists to end. Measured — the first version threw on a caller
  // that had not forwarded the field.
  if (!Array.isArray(events)) return null;
  const landed = events.filter(e => (e?.title ?? '').trim() && Number.isFinite(e?.startAt));
  if (landed.length === 0) return null;

  const name = (req.sourceName ?? '').trim();
  return {
    kind: 'agendaFiled',
    key: `${source}::agendaFiled`,
    source,
    ...(name ? { sourceName: name } : {}),
    added: landed.length,
    items: landed.slice(0, MAX_ARRIVAL_ITEMS).map(e => ({
      label: e.title.trim(),
      at: e.startAt,
      ...(e.allDay ? { allDay: true } : {}),
    })),
    created: false,
    at: now,
  };
}

/** What one op of a batch did, as far as this notice cares. */
export interface ChangeOutcome {
  op: string;
  ok: boolean;
  /**
   * What it touched, in the human's words — `todoOps` calls it the subject and
   * `agendaOps` the title; the bridge that owns each maps it to this one name.
   * Absent when the op resolved to nothing there was anything to name.
   */
  subject?: string;
  /** Agenda only — epoch ms of the appointment's start. */
  at?: number;
  /** Agenda only — that start is a day, not a moment. */
  allDay?: boolean;
  /** To-do only — the KEY of the list this op touched (`todoOps`). */
  listKey?: string;
}

/** The ops that take something out — the half worth calling out. */
const REMOVING_OPS = new Set(['remove', 'list.remove']);

/**
 * Reads one applied op into a nameable item, or `null` when it named nothing.
 *
 * 🎭 The three optional fields are each carried ONLY when they were measured:
 * a `0` start would place an appointment in 1970, and `allDay: false` on a
 * result that never reported one is a claim nobody made.
 */
function itemOf(r: ChangeOutcome): ArrivalItem | null {
  const label = (r.subject ?? '').trim();
  if (!label) return null;
  return {
    label,
    ...(typeof r.at === 'number' && Number.isFinite(r.at) ? { at: r.at } : {}),
    ...(r.allDay === true ? { allDay: true } : {}),
    ...(REMOVING_OPS.has(r.op) ? { gone: true } : {}),
  };
}

/**
 * Reads a batch of changes into a notice, or `null` when there is nothing to
 * announce.
 *
 * 🎭 A batch where every op was REFUSED changed nothing, and a card saying so
 * would be the interface reporting an event out of a non-event — the same rule
 * `arrivalFrom` applies to `added: 0`. The refusals are already in the answer
 * the agent got; they are not news for the human.
 */
export function changeArrivalFrom(
  req: ArrivalRequest,
  results: readonly ChangeOutcome[],
  now: number,
  kind: 'changed' | 'agenda' = 'changed',
): TodoArrival | null {
  const source = (req.source ?? '').trim();
  if (!source) return null;
  const applied = results.filter(r => r.ok);
  if (applied.length === 0) return null;

  const name = (req.sourceName ?? '').trim();
  const items = applied
    .map(itemOf)
    .filter((i): i is ArrivalItem => i !== null)
    .slice(0, MAX_ARRIVAL_ITEMS);
  // 🎭 Only when the whole batch agrees. The card still groups by app and kind
  // rather than by list — a batch CAN touch several — so this is a
  // destination, not an identity: it changes where "open the backlog" lands
  // and nothing about which card this is.
  const sole = kind === 'changed' ? soleListOf(results) : null;
  return {
    kind,
    // One card per app and kind, not per list: a batch can touch several, and
    // the news is what the app did rather than where.
    key: `${source}::${kind}`,
    source,
    ...(name ? { sourceName: name } : {}),
    ...(sole ? { listKey: sole } : {}),
    added: 0,
    changed: applied.length,
    removed: applied.filter(r => REMOVING_OPS.has(r.op)).length,
    ...(items.length > 0 ? { items } : {}),
    created: false,
    at: now,
  };
}

/**
 * Adds a notice to the stack, merging it into its twin when one is already up.
 *
 * A sender that chunks (the capture browser sends in slices of 8, and nothing
 * stops an agent doing the same) would otherwise draw one card per slice for a
 * single human-visible act. Merging keeps the ORDER of the existing card rather
 * than promoting it: a card that jumps under the cursor is how a dismiss button
 * gets pressed on the wrong thing.
 */
export function mergeArrival(current: readonly TodoArrival[], incoming: TodoArrival): TodoArrival[] {
  const at = current.findIndex((a) => a.key === incoming.key);
  if (at >= 0) {
    const prev = current[at] as TodoArrival;
    /**
     * 🚨 A merged notice keeps its destination only while the two halves AGREE.
     *
     * `soleListOf` refuses to name a list when one batch spans several, for the
     * field report it was written for — "open the backlog" landing on a list
     * nobody was talking about. A merge re-opened the exact hole from the other
     * side: a `changed` notice is keyed on `app::kind`, so two batches from the
     * same agent touching two DIFFERENT lists collapsed into one card that kept
     * the FIRST one's `listKey` and sent the human there, looking like it knew.
     *
     * Disagreement drops it: the card then opens the backlog with no destination,
     * which is the honest answer for a batch that touched more than one place.
     * `filed` is untouched by this — its key already contains the list, so two
     * `filed` notices can only merge when they name the same one.
     */
    const { listKey: prevList, ...prevRest } = prev;
    const agreedList = prevList === incoming.listKey ? prevList : '';
    const merged: TodoArrival = {
      ...prevRest,
      ...(agreedList ? { listKey: agreedList } : {}),
      // The later call's name wins only if it HAS one: a nameless second call
      // must not erase a name the first one carried.
      ...(incoming.sourceName ? { sourceName: incoming.sourceName } : {}),
      added:   prev.added + incoming.added,
      // Absent stays absent: a `changed` notice has no `added` to grow and a
      // `filed` one has no `changed`, and writing 0 into either would put a
      // measured-looking zero where nothing was measured.
      ...(prev.changed !== undefined || incoming.changed !== undefined
        ? { changed: (prev.changed ?? 0) + (incoming.changed ?? 0) } : {}),
      ...(prev.removed !== undefined || incoming.removed !== undefined
        ? { removed: (prev.removed ?? 0) + (incoming.removed ?? 0) } : {}),
      // Oldest first and capped: the card's "+N more" is computed from the
      // COUNT, so dropping the tail loses names, never acts. Keeping the head
      // rather than the newest is the same rule as the card's position — a
      // list that reshuffles under the cursor gets the wrong thing clicked.
      ...(prev.items || incoming.items
        ? { items: [...(prev.items ?? []), ...(incoming.items ?? [])].slice(0, MAX_ARRIVAL_ITEMS) }
        : {}),
      created: prev.created || incoming.created,
      at:      Math.max(prev.at, incoming.at),
    };
    return current.map((a, i) => (i === at ? merged : a));
  }
  const next = [...current, incoming];
  return next.length > MAX_ARRIVALS ? next.slice(next.length - MAX_ARRIVALS) : next;
}

/** Removes one notice by key. Unknown keys leave the stack untouched. */
export function dismissArrival(current: readonly TodoArrival[], key: string): TodoArrival[] {
  return current.filter((a) => a.key !== key);
}

/**
 * The name to print for the caller.
 *
 * The declared name when there is one, the raw `appId` otherwise — never a
 * prettified guess at what the id might stand for.
 */
export function arrivalWho(a: Pick<TodoArrival, 'source' | 'sourceName'>): string {
  const name = (a.sourceName ?? '').trim();
  return name || a.source;
}

// The sound switch is NOT here. It lives with the other alert channels in
// `lib/notificationPrefs`, so the Settings page and this card read one value
// instead of each keeping their own idea of it.
