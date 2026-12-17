// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useEveningJournal — the trigger of the evening journal (doc 154 lot 6).
 *
 * On the CANVAS (DailyAssistantCanvas, primary window only), like the morning
 * briefing, and with the SAME due rule and the same two marks (`briefingDue`,
 * dailyPrefs per moment): due once the chosen hour is reached and today was
 * neither delivered nor skipped by the setting; a day the app was closed
 * through is never caught up; the day is recorded as given once the card is
 * on the board (or the person had removed it), never before.
 *
 * It only PROPOSES: a card with « Relire et écrire ». It never speaks, never
 * writes a vault, never calls a model. The editor does what the person asks.
 *
 * @module widgets/agenda/useEveningJournal
 */
import { useEffect, useRef } from 'react';
import { useAgendaStore } from './agendaStore';
import { readTodoState, useTodoStore } from '../todo/todoStore';
import { readDailyPrefs, readGivenDay, readSkippedDay, writeGivenDay } from './dailyPrefs';
import { briefingDue, type StoreRead } from './briefingModel';
import { buildJournal, journalLines, type Journal, type JournalInput, type JournalRecording } from './journalModel';
import { storeRead, STORE_WAIT_MS } from './useMorningBriefing';
import type { AgendaEvent } from './agendaShared';
import type { TodoData } from '../todo/todoShared';
import type { JournalOutcome } from './journalPublish';

const JOURNAL_TICK_MS = 30_000;

type T = (key: string, params?: Record<string, string | number>) => string;

/** What the hook needs from the publisher, as a seam so the tests drive it. */
export interface JournalDeps {
  agents: (now: number) => string[];
  recordings: () => Promise<StoreRead<readonly JournalRecording[]>>;
  card: (j: Journal, lines: string[], status: string, now: number) => Record<string, unknown>;
  publish: (day: string, card: Record<string, unknown>) => JournalOutcome;
  retireOld: (today: string) => void;
}

async function loadDeps(): Promise<JournalDeps> {
  const m = await import('./journalPublish');
  return { agents: m.readFinishedAgents, recordings: m.listRecordings, card: m.journalCard, publish: m.publishJournal, retireOld: m.retireOldJournals };
}

/**
 * Gathers the day as the journal reads it. Null while a store still loads and
 * less than {@link STORE_WAIT_MS} has passed since the journal was first due;
 * past that, a store still loading is said UNREAD, never read as empty.
 */
export function gatherJournal(
  agenda: { status: string; events: readonly AgendaEvent[] },
  todo: { status: string; data: TodoData },
  recordings: StoreRead<readonly JournalRecording[]>,
  agents: string[],
  now: number, lang: string, waitedMs: number,
): JournalInput | null {
  let a = storeRead<readonly AgendaEvent[]>(agenda.status, agenda.events);
  let d = storeRead<TodoData>(todo.status, todo.data);
  if (!a || !d) {
    if (waitedMs < STORE_WAIT_MS) return null;
    a ??= { status: 'unread' };
    d ??= { status: 'unread' };
  }
  return { now, lang, agenda: a, todo: d, recordings, agents };
}

/**
 * The journal's trigger, for the life of the canvas.
 *
 * @param opts.enabled False on a secondary window: one window proposes the journal.
 */
export function useEveningJournal(opts: {
  enabled: boolean;
  t: T;
  lang: string;
  deps?: () => Promise<JournalDeps>;
  now?: () => number;
}): void {
  const agenda = useAgendaStore();
  const agendaRef = useRef(agenda);
  agendaRef.current = agenda;
  const todoStatus = useTodoStore().status;
  const tickRef = useRef<(() => void) | null>(null);
  const tRef = useRef(opts.t);
  tRef.current = opts.t;
  const langRef = useRef(opts.lang);
  langRef.current = opts.lang;
  const nowRef = useRef(opts.now ?? Date.now);
  nowRef.current = opts.now ?? Date.now;
  const depsLoader = opts.deps ?? loadDeps;

  useEffect(() => {
    if (!opts.enabled) return;
    let alive = true;
    let busy = false;
    const firstSeen = new Map<string, number>();
    let deps: Promise<JournalDeps> | null = null;

    const deliver = async (day: string, since: number): Promise<void> => {
      const d = await (deps ??= depsLoader());
      if (!alive) return;
      const now = nowRef.current();
      const recordings = await d.recordings();
      if (!alive) return;
      const a = agendaRef.current;
      const input = gatherJournal({ status: a.status, events: a.data.events }, readTodoState(), recordings, d.agents(now), now, langRef.current, now - since);
      if (!input) return;
      const t = tRef.current;
      const j = buildJournal(input, t);
      d.retireOld(day);
      const outcome = d.publish(day, d.card(j, journalLines(j, t), t('journal.status.proposed'), now));
      if (outcome === 'refused') return;
      writeGivenDay(day, 'journal');
    };

    const tick = () => {
      if (!alive || busy) return;
      const now = nowRef.current();
      const due = briefingDue(now, readDailyPrefs().journalTime, readGivenDay('journal'), readSkippedDay('journal'));
      if (!due) return;
      let since = firstSeen.get(due.day);
      if (since === undefined) { since = now; firstSeen.set(due.day, now); }
      busy = true;
      void deliver(due.day, since)
        .catch((err: unknown) => {
          console.error('[JOURNAL] not proposed, tried again next tick:', err instanceof Error ? err.message : err);
          deps = null;
        })
        .finally(() => { busy = false; });
    };

    tickRef.current = tick;
    tick();
    const id = window.setInterval(tick, JOURNAL_TICK_MS);
    return () => {
      alive = false;
      tickRef.current = null;
      window.clearInterval(id);
    };
  }, [opts.enabled, depsLoader]);

  // A store settling must not wait a whole tick.
  useEffect(() => {
    tickRef.current?.();
  }, [agenda.status, todoStatus]);
}
