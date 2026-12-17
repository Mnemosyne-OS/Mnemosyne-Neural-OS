// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAgendaAlarms — the engine that makes an appointment's reminder arrive.
 *
 * The composer has offered "15 minutes before" since the Agenda was built, the
 * alarm was normalised, validated and written to disk — and nothing ever rang
 * (sweep A1: a control that promised what the binary did not do). This is the
 * engine, on the Todo's rail (doc 96): mounted ONCE at the canvas root, not in
 * the widget, because an alarm that only rings while its own window is open
 * is a label.
 *
 * FOUR CHANNELS, deliberately unequal, none allowed to be the only one:
 *   1. the in-app alert rail — always, and the only one that cannot fail;
 *   2. the chime — best effort;
 *   3. the OS notification — best effort, behind the same switch as the Todo's;
 *   4. the flashing taskbar entry — best effort, SHARED with the Todo's engine
 *      through lib/windowAttention so neither can clear the other's flash.
 *
 * 🚨 TWO QUESTIONS, TWO ANSWERS (doc 96 §3). "Should a ring start?" belongs to
 * the schedule (agendaAlarm.nextAgendaRing). "Is this ring still on?" belongs
 * to the human, and arrives on agendaRingAck. The engine records the ring the
 * moment it starts (`lastFiredKey`), so the schedule says "not due" one second
 * later — which says nothing about whether the person has seen it.
 *
 * 🚨 THE RINGING SET IS NOT PERSISTED. A ring is a moment.
 */
import { useState, useEffect, useRef } from 'react';
import { useAgendaStore } from './agendaStore';
import { markAlarmFired } from './agendaActions';
import { nextAgendaRing } from './agendaAlarm';
import { onAgendaRingAcknowledged } from './agendaRingAck';
import { playRing, stopRing } from '../todo/todoChime';
import { RING_REPEAT_MS, RING_REPEAT_MAX } from '../todo/todoAlarm';
import type { AgendaEvent } from './agendaShared';
import { useNotificationPrefs } from '../../../lib/notificationPrefs';
import { holdWindowAttention } from '../../../lib/windowAttention';

/** How often the schedule is checked — also the countdown's refresh rate. */
const TICK_MS = 1000;

export interface RingingEvent {
  event: AgendaEvent;
  /** The occurrence ringing (`${eventId}:${dayKey}`). */
  key: string;
  /** Epoch ms the occurrence starts. */
  start: number;
  /** Epoch ms this ring started. */
  since: number;
}

interface RingRecord {
  /** The instant the schedule said this ring was DUE — the ring's identity. */
  dueAt: number;
  key: string;
  start: number;
  since: number;
  chimes: number;
  lastChimeAt: number;
}

/** Raises an OS notification; false when the desktop has none to give. */
function notify(title: string, body: string): boolean {
  try {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'denied') return false;
    const n = new Notification(title, { body, silent: true });
    n.onerror = () => { /* the desktop refused it; the in-app alert stands */ };
    return true;
  } catch (err) {
    console.warn('[AgendaAlarm] OS notification unavailable:', err);
    return false;
  }
}

/**
 * The Agenda's alarm engine. `enabled: false` makes it inert, for the same
 * reason as useTodoAlarms: only the primary shell window rings and writes.
 */
export function useAgendaAlarms(labels: { title: string; enabled?: boolean }): {
  ringing: RingingEvent[];
  now: number;
} {
  const { data, status } = useAgendaStore();
  const [now, setNow] = useState(() => Date.now());
  const [ringingIds, setRingingIds] = useState<string[]>([]);
  const records = useRef(new Map<string, RingRecord>());
  /** Event id -> the `dueAt` of the last ring answered for it, so the same
   *  instant is never rung twice while the answering write is in flight. */
  const answered = useRef(new Map<string, number>());
  const ringingIdsRef = useRef<string[]>([]);
  ringingIdsRef.current = ringingIds;
  // Read inside the interval without making the timer depend on them: the tick
  // must not be torn down and rebuilt every time an appointment is edited.
  const dataRef = useRef(data);
  const statusRef = useRef(status);
  const labelsRef = useRef(labels);
  const prefs = useNotificationPrefs();
  const prefsRef = useRef(prefs);
  dataRef.current = data;
  statusRef.current = status;
  labelsRef.current = labels;
  prefsRef.current = prefs;

  useEffect(() => {
    const tick = () => {
      const t = Date.now();
      if (statusRef.current !== 'ready') return;
      if (labelsRef.current.enabled === false) return;

      const events = dataRef.current.events;
      // ⚡ The clock only advances when something on screen counts in seconds.
      if (events.some(e => e.alarm?.enabled) || ringingIdsRef.current.length > 0) {
        setNow(t);
      }
      const stillRinging: string[] = [];
      const liveIds = new Set<string>();

      for (const event of events) {
        liveIds.add(event.id);
        const rec = records.current.get(event.id);

        if (rec) {
          // 🚨 THE CLOCK DOES NOT END A RING. Only the human does (the
          // acknowledgement effect below), or the reminder being switched off
          // or removed — plus deletion, handled after the loop.
          if (!event.alarm?.enabled) {
            records.current.delete(event.id);
            continue;
          }
          stillRinging.push(event.id);
          if (rec.chimes < RING_REPEAT_MAX && t - rec.lastChimeAt >= RING_REPEAT_MS) {
            rec.chimes += 1;
            rec.lastChimeAt = t;
            if (event.alarm.sound) playRing(event.alarm, rec.chimes / RING_REPEAT_MAX);
          }
          continue;
        }

        const ring = nextAgendaRing(event, t);
        if (!ring || t < ring.at) continue;

        // 🚨 THE SAME INSTANT IS NEVER RUNG TWICE while the answer to it is
        // still being written.
        const answeredAt = answered.current.get(event.id);
        if (answeredAt === ring.at) continue;
        if (answeredAt !== undefined) answered.current.delete(event.id);

        // A new ring.
        records.current.set(event.id, {
          dueAt: ring.at, key: ring.key, start: ring.start, since: t, chimes: 1, lastChimeAt: t,
        });
        stillRinging.push(event.id);
        if (event.alarm?.sound) playRing(event.alarm, 0);
        if (prefsRef.current.alarmOsToast) {
          const when = new Date(ring.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          notify(labelsRef.current.title, `${when} · ${event.title}`);
        }
        // Persisting the ring (the occurrence key) is what stops it firing
        // again on the next tick — and after the next reopen.
        void markAlarmFired(event.id, ring.key);
      }

      // Appointments deleted mid-ring are never visited above.
      for (const id of Array.from(records.current.keys())) {
        if (!liveIds.has(id)) records.current.delete(id);
      }
      for (const id of Array.from(answered.current.keys())) {
        if (!liveIds.has(id)) answered.current.delete(id);
      }

      // Identity matters: a new array every second would re-render the rail at 1Hz.
      const prev = ringingIdsRef.current;
      if (stillRinging.length !== prev.length || stillRinging.some((id, i) => id !== prev[i])) {
        // Something was answered or removed: cut the sound (doc 96 §4).
        if (stillRinging.length < prev.length) stopRing();
        ringingIdsRef.current = stillRinging;
        setRingingIds(stillRinging);
        publishRinging(stillRinging);
      }
    };

    tick();
    const id = setInterval(tick, TICK_MS);
    return () => {
      clearInterval(id);
      stopRing();
    };
  }, []);

  // A human answered one: it leaves the screen NOW, not on the next tick.
  useEffect(() => onAgendaRingAcknowledged(eventId => {
    const rec = records.current.get(eventId);
    if (!rec) return;
    records.current.delete(eventId);
    answered.current.set(eventId, rec.dueAt);

    const next = ringingIdsRef.current.filter(id => id !== eventId);
    if (next.length === ringingIdsRef.current.length) return;
    stopRing();
    ringingIdsRef.current = next;
    setRingingIds(next);
    publishRinging(next);
  }), []);

  // The taskbar flash follows the set, through the SHARED holder: on while any
  // appointment rings, released the moment the last one is answered. The
  // switch gates turning it ON, never OFF — a flash already running when the
  // human disables the channel still has to be released.
  const anyRinging = ringingIds.length > 0;
  const flashOn = anyRinging && prefs.alarmTaskbarFlash;
  useEffect(() => {
    holdWindowAttention('agenda', flashOn);
    return () => { if (flashOn) holdWindowAttention('agenda', false); };
  }, [flashOn]);

  const ringing: RingingEvent[] = [];
  for (const event of data.events) {
    if (!ringingIds.includes(event.id)) continue;
    // The record IS the ring: its occurrence key is what snooze and dismiss
    // answer. An id in the set without one is a tick-boundary ghost, and a
    // card carrying an invented key would write an invented snooze.
    const rec = records.current.get(event.id);
    if (!rec) continue;
    ringing.push({ event, key: rec.key, start: rec.start, since: rec.since });
  }

  return { ringing, now };
}

// ── Who is ringing, for everyone else ────────────────────────────────────────

const RINGING_EVENT = 'mnemo:agenda-ringing';
let ringingIdSet: readonly string[] = [];

function publishRinging(ids: readonly string[]): void {
  ringingIdSet = ids;
  window.dispatchEvent(new Event(RINGING_EVENT));
}

export function readAgendaRingingIds(): readonly string[] {
  return ringingIdSet;
}

/** Subscribe to the ringing set from anywhere (the widget rows). */
export function useAgendaRingingIds(): readonly string[] {
  const [ids, setIds] = useState<readonly string[]>(readAgendaRingingIds);
  useEffect(() => {
    const sync = () => setIds(readAgendaRingingIds());
    window.addEventListener(RINGING_EVENT, sync);
    sync();
    return () => window.removeEventListener(RINGING_EVENT, sync);
  }, []);
  return ids;
}
