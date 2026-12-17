// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMeetingPrep — the trigger of the meeting card (doc 154 lot 1).
 *
 * 🚨 Mounted on the CANVAS (AgendaCanvasBridge), never in the Agenda widget:
 * a card that only appears while the Agenda window is open is a label. The
 * agenda store loads itself on the canvas path (`useAgendaStore` reads the
 * file when it is idle), so nothing here waits for the window.
 *
 * Every TICK_MS it asks `duePreps` which occurrences are due a card, with the
 * lead time the gear chose (5 / 10 / 15 min, or off). An occurrence gets ONE
 * card: its key is remembered in memory and in localStorage, so a reload
 * inside the ten minutes does not put back a card the person already saw (or
 * removed). The card leaves when the meeting ends.
 *
 * The publisher is imported on demand: it pulls the cockpit store, which the
 * canvas's boot graph does not carry (doc 110).
 *
 * @module widgets/agenda/useMeetingPrep
 */
import { useEffect, useRef } from 'react';
import { useAgendaStore } from './agendaStore';
import { readPrepLeadMinutes } from './agendaPrefs';
import { duePreps, type DuePrep } from './meetingPrep';

/** How often the schedule is read. A card is a minute-scale promise. */
export const PREP_TICK_MS = 20_000;
const FIRED_KEY = 'mnemo:agenda-prep-fired';

type T = (key: string, params?: Record<string, string | number>) => string;

/** One card already raised: its occurrence key and when its meeting ends. */
interface Fired {
  key: string;
  end: number;
}

/**
 * How long after its meeting a remembered card is still worth retiring. Past
 * it the cockpit no longer restores the card's snapshot (RESTORE_MAX_AGE_MS,
 * 24 h), so the key is simply forgotten — without loading the publisher's
 * chunk at boot for a card nobody can see.
 */
export const FIRED_FORGET_MS = 24 * 60 * 60_000;

/** The keys raised before whose meeting ended after `cutoff` (epoch ms). */
export function readFired(cutoff: number): Fired[] {
  try {
    const raw = localStorage.getItem(FIRED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((f): f is Fired => !!f && typeof f === 'object'
      && typeof (f as Fired).key === 'string' && typeof (f as Fired).end === 'number'
      && Number.isFinite((f as Fired).end) && (f as Fired).end > cutoff);
  } catch (err) {
    console.warn('[MEETING-PREP] fired list unreadable, starting empty:', err);
    return [];
  }
}

function writeFired(list: Fired[]): void {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify(list));
  } catch (err) {
    // A card may then come back after a reload inside its window. Said, not hidden.
    console.warn('[MEETING-PREP] could not remember a raised card:', err);
  }
}

/**
 * What the hook needs from the publisher, as a seam so the tests drive it.
 * `publish` answers `placed` / `dismissed` (both final) or `refused` (tried
 * again at the next tick).
 */
export interface PrepDeps {
  publish: (due: DuePrep, t: T, lang: string) => Promise<'placed' | 'dismissed' | 'refused'>;
  retire: (key: string) => void;
}

/** The real publisher, loaded on first use. */
async function loadDeps(): Promise<PrepDeps> {
  const m = await import('./meetingPrepPublish');
  return { publish: m.publishMeetingPrep, retire: m.retireMeetingPrep };
}

/**
 * One tick, pure of React: what to raise and what to retire. Exported for the
 * tests, which drive the clock.
 *
 * 🚨 A raised occurrence is only PENDING here. It becomes `fired` (never
 * raised again) once the publisher says the card is placed, or that the human
 * removed it; a refusal, a throw or a chunk that did not load leaves it free
 * for the next tick (`settlePrep`).
 */
export function prepTick(
  events: Parameters<typeof duePreps>[0],
  now: number,
  lead: number | null,
  fired: Map<string, number>,
  live: Map<string, number>,
  pending: Set<string> = new Set(),
): { raise: DuePrep[]; retire: string[] } {
  const raise: DuePrep[] = [];
  for (const due of duePreps(events, now, lead)) {
    if (fired.has(due.key) || pending.has(due.key)) continue;
    pending.add(due.key);
    raise.push(due);
  }
  const retire: string[] = [];
  for (const [key, end] of live) {
    if (now >= end) { live.delete(key); retire.push(key); }
  }
  for (const [key, end] of fired) if (now >= end) fired.delete(key);
  return { raise, retire };
}

/** What a publish outcome does to the books. `undefined` = it failed (a throw). */
export function settlePrep(
  due: DuePrep,
  outcome: 'placed' | 'dismissed' | 'refused' | undefined,
  fired: Map<string, number>,
  live: Map<string, number>,
  pending: Set<string>,
): void {
  pending.delete(due.key);
  if (outcome === 'placed') { fired.set(due.key, due.end); live.set(due.key, due.end); }
  else if (outcome === 'dismissed') fired.set(due.key, due.end);
}

/**
 * The trigger of the meeting card, for the life of the canvas (doc 154 lot 1).
 *
 * @param opts.enabled False on a secondary window: one window raises the card.
 * @param opts.deps    The publisher, injected by the tests; loaded on demand otherwise.
 */

export function useMeetingPrep(opts: { enabled: boolean; t: T; lang: string; deps?: () => Promise<PrepDeps> }): void {
  const { data, status } = useAgendaStore();
  const dataRef = useRef(data);
  const statusRef = useRef(status);
  const tRef = useRef(opts.t);
  const langRef = useRef(opts.lang);
  dataRef.current = data;
  statusRef.current = status;
  tRef.current = opts.t;
  langRef.current = opts.lang;
  const depsLoader = opts.deps ?? loadDeps;
  const tickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!opts.enabled) return;
    let alive = true;
    const remembered = readFired(Date.now() - FIRED_FORGET_MS);
    const fired = new Map(remembered.map((f) => [f.key, f.end] as const));
    /**
     * Cards on the board, retired when their meeting ends. Seeded from the
     * remembered ones: a card raised before a reload is still on the board
     * (pins survive), and nothing else would ever take it off.
     */
    const live = new Map(fired);
    /** Raised and not yet answered by the publisher. */
    const pending = new Set<string>();
    const persist = () => writeFired(Array.from(fired, ([key, end]) => ({ key, end })));
    let deps: Promise<PrepDeps> | null = null;
    const getDeps = () => (deps ??= depsLoader());

    const tick = () => {
      if (!alive || statusRef.current !== 'ready') return;
      const now = Date.now();
      const { raise, retire } = prepTick(dataRef.current.events, now, readPrepLeadMinutes(), fired, live, pending);
      if (retire.length > 0) persist();
      if (raise.length === 0 && retire.length === 0) return;
      void getDeps().then((d) => {
        if (!alive) return;
        for (const key of retire) d.retire(key);
        for (const due of raise) {
          d.publish(due, tRef.current, langRef.current).then(
            (outcome) => { settlePrep(due, outcome, fired, live, pending); if (outcome !== 'refused') persist(); },
            (err: unknown) => {
              console.error('[MEETING-PREP] card not published, tried again next tick:', err instanceof Error ? err.message : err);
              settlePrep(due, undefined, fired, live, pending);
            },
          );
        }
      }, (err: unknown) => {
        console.error('[MEETING-PREP] publisher failed to load, tried again next tick:', err instanceof Error ? err.message : err);
        deps = null;
        for (const due of raise) settlePrep(due, undefined, fired, live, pending);
      });
    };

    tickRef.current = tick;
    tick();
    const id = window.setInterval(tick, PREP_TICK_MS);
    return () => {
      alive = false;
      tickRef.current = null;
      window.clearInterval(id);
    };
  }, [opts.enabled, depsLoader]);

  // The store turning ready must not wait a whole tick: a boot ten minutes
  // before a meeting is when the card matters most.
  useEffect(() => {
    if (status === 'ready') tickRef.current?.();
  }, [status]);
}
