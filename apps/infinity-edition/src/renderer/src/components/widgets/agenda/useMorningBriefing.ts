// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMorningBriefing — the trigger of the morning briefing (doc 154 lot 3).
 *
 * 🚨 Mounted on the CANVAS (DailyAssistantCanvas, primary window only), never
 * in a widget: a briefing that only comes while the Agenda is open is a label.
 *
 * Every TICK_MS it asks `briefingDue` whether today's briefing is due: the
 * hour chosen in Settings is reached, and today was not given yet. A day the
 * app was closed through is never caught up (only today is ever due), and a
 * day is recorded as given once its card is on the board (or the person had
 * removed it), never before: a refused card is tried again at the next tick.
 *
 * 🚨 SPOKEN only when it comes on time. Seen due more than LATE_GRACE_MS after
 * the hour (the app opened at 11:00, the machine woke from sleep), it is
 * PROPOSED: the card, with its « Écouter » button, and no voice unasked.
 *
 * The voice is the orb's (Réglages › Voix), handed in by the component that
 * holds it. It waits while the orb's conversation is open. Unavailable, the
 * card says so and is the briefing.
 *
 * Telegram: only with the switch AND the person's confirmation (dailyPrefs),
 * through Hermes, and main refuses unless the gateway already runs.
 *
 * No model is called: the text is assembled by `briefingModel` from `t()`.
 *
 * @module widgets/agenda/useMorningBriefing
 */
import { useEffect, useRef } from 'react';
import { useAgendaStore } from './agendaStore';
import { readTodoState, useTodoStore } from '../todo/todoStore';
import { readDailyPrefs, readGivenDay, readMyDayShownDay, readSkippedDay, writeGivenDay, writeMyDayShownDay } from './dailyPrefs';
import { autoOpenDue } from './myDay/myDayModel';
import {
  briefingDue, briefingLines, buildBriefing, spokenBriefing, telegramBriefing,
  type Briefing, type BriefingInput, type StoreRead,
} from './briefingModel';
import type { AgendaEvent } from './agendaShared';
import { dayKey, type TodoData } from '../todo/todoShared';
import type { BriefingOutcome } from './briefingPublish';
import { orbConversationOpen } from '../../../lib/notificationPrefs';
import { BRIEFING_SPEAK_EVENT, briefingDayFromEvent } from '../../../lib/briefingSpeech';
import { openMyDay } from '../../../lib/plannerDeepLink';

/** How often the hour is checked. The briefing is a minute-scale promise. */
const BRIEFING_TICK_MS = 30_000;
/** How long a store still loading may hold a due briefing back before it goes without it. */
export const STORE_WAIT_MS = 120_000;
/** How often a held voice looks again (the orb's conversation, lot 4's quiet). */
const HOLD_POLL_MS = 5_000;

type T = (key: string, params?: Record<string, string | number>) => string;

/** What the voice did with a request. */
export type VoiceOutcome = 'spoken' | 'silent' | 'unavailable';

/** The orb's voice, as the component that holds it hands it over. */
export interface BriefingVoice {
  available: () => boolean;
  /** Speak; resolves once the voice was heard starting, or not. */
  speak: (key: string, text: string) => Promise<VoiceOutcome>;
}

/** What the hook needs from the publisher, as a seam so the tests drive it. */
export interface BriefingDeps {
  readBoard: () => Pick<BriefingInput, 'agents' | 'clima'>;
  /** The inbox peek (lot 8): null = not set up or not ticked. Absent in older test seams. */
  readMail?: () => Promise<BriefingInput['mail']>;
  card: (b: Briefing, lines: string[], status: string, more: (n: number) => string, now: number) => Record<string, unknown>;
  publish: (day: string, card: Record<string, unknown>) => BriefingOutcome;
  restatus: (day: string, card: Record<string, unknown>, status: string) => void;
  retireOld: (today: string) => void;
  telegram: (text: string) => Promise<string | null>;
}

async function loadDeps(): Promise<BriefingDeps> {
  const m = await import('./briefingPublish');
  return {
    readBoard: m.readBoard,
    readMail: m.readMail,
    card: m.briefingCard,
    publish: m.publishBriefing,
    restatus: m.restatusBriefing,
    retireOld: m.retireOldBriefings,
    telegram: m.sendBriefingTelegram,
  };
}

/** A store's status, as the briefing reads it. `null` = still loading. */
export function storeRead<D>(status: string, data: D): StoreRead<D> | null {
  if (status === 'ready') return { status: 'ready', data };
  if (status === 'noVault') return { status: 'absent' };
  if (status === 'error') return { status: 'unread' };
  return null;
}

/** The voice part of the card's status line. */
export function voiceStatus(outcome: VoiceOutcome | 'proposed' | 'waiting', t: T, at: number, lang: string): string {
  switch (outcome) {
    case 'proposed': return t('briefing.status.proposed');
    case 'waiting': return t('briefing.status.waitingOrb');
    case 'unavailable': return t('briefing.status.noVoice');
    case 'silent': return t('briefing.status.voiceSilent');
    case 'spoken': return t('briefing.status.spoken', { time: new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) });
  }
}

/** The Telegram part of the card's status line; null = the switch is off. */
export function telegramStatus(state: 'sending' | null | string | undefined, t: T): string | null {
  if (state === undefined) return null;
  if (state === 'sending') return t('briefing.telegram.sending');
  if (state === null) return t('briefing.telegram.sent');
  const known = ['GATEWAY_NOT_RUNNING', 'NO_TELEGRAM', 'NOT_INSTALLED'];
  return known.includes(state) ? t(`briefing.telegram.${state}`) : t('briefing.telegram.failed', { code: state });
}

/**
 * The voice part of the card's status line before the voice has answered:
 * what is ABOUT to happen.
 */
function startingVoicePart(late: boolean, speaks: boolean, t: T, now: number, lang: string): string {
  return late ? voiceStatus('proposed', t, now, lang)
    : !speaks ? voiceStatus('unavailable', t, now, lang)
      : orbConversationOpen() ? voiceStatus('waiting', t, now, lang)
        : t('briefing.status.starting');
}

/** Today's card once delivered, and the two halves of its status line. */
interface DayCard {
  card: Record<string, unknown>;
  voicePart: string;
  telegramPart: string | null | undefined;
  d: BriefingDeps;
}

/** One automatic reading: the delivery it belongs to, as it was when delivered. */
interface Reading {
  d: BriefingDeps;
  st: DayCard;
  day: string;
  b: Briefing;
  firstSeen: number;
  t: T;
  voice: BriefingVoice;
  now: number;
}

/**
 * The briefing's trigger, for the life of the canvas.
 *
 * @param opts.enabled False on a secondary window: one window gives the briefing.
 * @param opts.voice   The orb's voice.
 * @param opts.quiet   True while the app keeps quiet (lot 4): the briefing waits.
 * @param opts.deps    The publisher, injected by the tests; loaded on demand otherwise.
 */
export function useMorningBriefing(opts: {
  enabled: boolean;
  t: T;
  lang: string;
  voice: BriefingVoice;
  quiet?: () => boolean;
  deps?: () => Promise<BriefingDeps>;
  now?: () => number;
}): void {
  const agenda = useAgendaStore();
  const agendaRef = useRef(agenda);
  agendaRef.current = agenda;
  // Mounting the store is what asks for the file: the To-do is read on the
  // canvas path even when no To-do window exists.
  const todoStatus = useTodoStore().status;
  const tickRef = useRef<(() => void) | null>(null);
  const tRef = useRef(opts.t);
  tRef.current = opts.t;
  const langRef = useRef(opts.lang);
  langRef.current = opts.lang;
  const voiceRef = useRef(opts.voice);
  voiceRef.current = opts.voice;
  const quietRef = useRef(opts.quiet);
  quietRef.current = opts.quiet;
  const nowRef = useRef(opts.now ?? Date.now);
  nowRef.current = opts.now ?? Date.now;
  const depsLoader = opts.deps ?? loadDeps;

  useEffect(() => {
    if (!opts.enabled) return;
    let alive = true;
    let busy = false;
    /** Per day: whether it was first seen late, and when it was first seen due. */
    const seen = new Map<string, { late: boolean; at: number }>();
    let deps: Promise<BriefingDeps> | null = null;
    const getDeps = () => (deps ??= depsLoader());
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const sleep = (ms: number) => new Promise<void>((resolve) => {
      const id = setTimeout(() => { timers.delete(id); resolve(); }, ms);
      timers.add(id);
    });
    const quietNow = () => quietRef.current?.() === true;

    /** The inbox as read ONCE per day's delivery (one IMAP connection per briefing). */
    const mailByDay = new Map<string, BriefingInput['mail']>();

    /** Today's input from the stores and the board; null while a store still loads. */
    const gather = (d: BriefingDeps, now: number, firstSeen: number): BriefingInput | null => {
      const a = agendaRef.current;
      const todo = readTodoState();
      let agendaRead = storeRead<readonly AgendaEvent[]>(a.status, a.data.events);
      let todoRead = storeRead<TodoData>(todo.status, todo.data);
      if (!agendaRead || !todoRead) {
        if (now - firstSeen < STORE_WAIT_MS) return null;
        // Waited long enough: what is still loading is said as unread, never as empty.
        agendaRead ??= { status: 'unread' };
        todoRead ??= { status: 'unread' };
      }
      const mail = mailByDay.get(dayKey(now)) ?? null;
      return { now, lang: langRef.current, agenda: agendaRead, todo: todoRead, ...d.readBoard(), ...(mail ? { mail } : {}) };
    };

    /** Builds today's briefing as it reads NOW (the button's text is fresh, not the morning's). */
    const compose = (d: BriefingDeps, now: number, firstSeen: number) => {
      const input = gather(d, now, firstSeen);
      return input ? buildBriefing(input, tRef.current) : null;
    };

    /**
     * Today's card, once delivered: kept so a later answer (the voice, Telegram,
     * « Écouter ») can restate it, and so the card can be republished with the
     * text that is actually read.
     */
    const today = new Map<string, DayCard>();
    /** Days the person already listened to through « Écouter », with the time it was heard. */
    const listened = new Map<string, number>();

    const statusOf = (day: string): string => {
      const st = today.get(day);
      return st ? [st.voicePart, telegramStatus(st.telegramPart, tRef.current)].filter(Boolean).join(' · ') : '';
    };
    const restatus = (day: string) => {
      const st = today.get(day);
      if (alive && st) st.d.restatus(day, st.card, statusOf(day));
    };
    const more = (count: number) => tRef.current('briefing.more', { count });

    const deliver = async (day: string, late: boolean, firstSeen: number): Promise<void> => {
      const d = await getDeps();
      if (!alive) return;
      // The inbox, read once for this delivery (lot 8), BEFORE the text is composed.
      if (d.readMail && !mailByDay.has(day)) {
        const read = await d.readMail().catch((err: unknown) => {
          console.warn('[BRIEFING] inbox not read:', err instanceof Error ? err.message : err);
          return { status: 'unread' as const };
        });
        if (!alive) return;
        mailByDay.set(day, read ?? null);
      }
      const now = nowRef.current();
      const b = compose(d, now, firstSeen);
      if (!b) return;
      const t = tRef.current;
      const prefs = readDailyPrefs();
      const voice = voiceRef.current;
      const speaks = !late && voice.available();
      // Until the voice has answered, the line says what is ABOUT to happen.
      const voicePart: string = startingVoicePart(late, speaks, t, now, langRef.current);
      const st: DayCard = { card: {} as Record<string, unknown>, voicePart, telegramPart: (prefs.briefingTelegram ? 'sending' : undefined) as string | null | undefined, d };
      today.set(day, st);
      st.card = d.card(b, briefingLines(b, t), statusOf(day), more, now);
      d.retireOld(day);
      const outcome = d.publish(day, st.card);
      if (outcome === 'refused') { today.delete(day); return; }
      writeGivenDay(day);
      if (outcome === 'dismissed') { today.delete(day); return; }
      // Doc 282 §12.2 (Tony, 2026-12-01): when no voice reads it (late, or no
      // voice), the My Day screen opens at the briefing's hour instead, as the
      // card used to appear. When the voice reads it, nothing more opens.
      if (!speaks && autoOpenDue(prefs.myDayAutoOpen, day, readMyDayShownDay())) {
        // Same door as the first opening of the day: the setting holds, and a screen
        // already shown today (then closed) is not opened again.
        writeMyDayShownDay(day);
        openMyDay();
      }

      const sends: Array<Promise<void>> = [];
      if (prefs.briefingTelegram) {
        sends.push(d.telegram(telegramBriefing(b, t)).then((err) => { st.telegramPart = err; restatus(day); }));
      }
      if (speaks) sends.push(readAloud({ d, st, day, b, firstSeen, t, voice, now }));
      await Promise.all(sends);
    };

    /** The automatic reading of a delivered briefing, once the orb and the quiet let it. */
    const readAloud = async (r: Reading): Promise<void> => {
      const { d, st, day, b, firstSeen, t, voice, now } = r;
      // The orb's conversation (and lot 4's quiet) holds the voice, not the card.
      if (orbConversationOpen()) { st.voicePart = voiceStatus('waiting', t, now, langRef.current); restatus(day); }
      while (alive && (orbConversationOpen() || quietNow())) await sleep(HOLD_POLL_MS);
      if (!alive) return;
      // ⚖️ Already heard through « Écouter » (during the meeting, say): not read twice.
      const heard = listened.get(day);
      if (heard !== undefined) { st.voicePart = voiceStatus('spoken', t, heard, langRef.current); restatus(day); return; }
      // 🚨 Recomposed NOW: an hour held by a meeting must not read « 09:00 Point » at 10:00.
      // The card is republished with the same text, so what is read and what is shown agree.
      const fresh = compose(d, nowRef.current(), firstSeen) ?? b;
      st.card = d.card(fresh, briefingLines(fresh, t), statusOf(day), more, nowRef.current());
      restatus(day);
      const said = await voice.speak(`briefing:${day}`, spokenBriefing(fresh, t));
      st.voicePart = voiceStatus(said, t, nowRef.current(), langRef.current);
      restatus(day);
    };

    const tick = () => {
      if (!alive || busy) return;
      const now = nowRef.current();
      const due = briefingDue(now, readDailyPrefs().briefingTime, readGivenDay(), readSkippedDay());
      if (!due) return;
      // First sight is recorded BEFORE the quiet check: a briefing due at 8:00
      // and held by a meeting until 9:30 was on time, and is spoken at 9:30.
      let first = seen.get(due.day);
      if (!first) { first = { late: due.late, at: now }; seen.set(due.day, first); }
      // Lot 4: a briefing that falls during a meeting waits for its end.
      if (quietNow()) return;
      busy = true;
      void deliver(due.day, first.late, first.at)
        .catch((err: unknown) => {
          console.error('[BRIEFING] not delivered, tried again next tick:', err instanceof Error ? err.message : err);
          deps = null;
        })
        .finally(() => { busy = false; });
    };

    /**
     * « Écouter » on the card: always served, whatever the hour or the quiet,
     * and only for TODAY's card (a card restored from another day reads
     * nothing). ⚖️ Heard this way, today counts as read: the automatic reading
     * at the end of a meeting does not read it a second time.
     */
    const onSpeak = (e: Event) => {
      const day = briefingDayFromEvent(e);
      if (!day) return;
      void getDeps().then(async (d) => {
        if (!alive) return;
        const now = nowRef.current();
        const b = compose(d, now, 0);
        if (!b || b.day !== day) return;
        const voice = voiceRef.current;
        if (!voice.available()) { console.warn('[BRIEFING] no voice to read the briefing'); return; }
        const said = await voice.speak(`briefing:${day}`, spokenBriefing(b, tRef.current));
        if (said !== 'spoken' || !alive) return;
        const at = nowRef.current();
        listened.set(day, at);
        const st = today.get(day);
        if (st) { st.voicePart = voiceStatus('spoken', tRef.current, at, langRef.current); restatus(day); }
      }).catch((err: unknown) => {
        console.error('[BRIEFING] « Écouter » not served:', err instanceof Error ? err.message : err);
        deps = null;
      });
    };
    window.addEventListener(BRIEFING_SPEAK_EVENT, onSpeak);

    tickRef.current = tick;
    tick();
    const id = window.setInterval(tick, BRIEFING_TICK_MS);
    return () => {
      alive = false;
      tickRef.current = null;
      window.clearInterval(id);
      window.removeEventListener(BRIEFING_SPEAK_EVENT, onSpeak);
      for (const tm of timers) clearTimeout(tm);
      timers.clear();
    };
  }, [opts.enabled, depsLoader]);

  // A store settling must not wait a whole tick: the hour may already be past.
  useEffect(() => {
    tickRef.current?.();
  }, [agenda.status, todoStatus]);
}
