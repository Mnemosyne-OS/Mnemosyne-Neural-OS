// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTodoAlarms — the engine that makes a reminder actually arrive.
 *
 * Mounted ONCE at the canvas root, not in the widget: an alarm that only rings
 * while its own window happens to be open is not an alarm, it is a label. The
 * todo widget is closed most of the time; the canvas is never closed.
 *
 * FOUR CHANNELS, deliberately unequal:
 *   1. the in-app alert — always, and the only one that cannot fail;
 *   2. the chime — best effort (autoplay policy, no output device);
 *   3. the OS notification — best effort (a desktop may refuse them);
 *   4. the flashing taskbar entry — best effort, and never a raised window.
 * Three of the four are allowed to be missing. None of them is allowed to be
 * the ONLY one, which is why the alert on screen is not optional.
 *
 * 🚨 TWO QUESTIONS, TWO ANSWERS. "Should a ring start?" belongs to the schedule.
 * "Is this ring still on?" does NOT — it belongs to the human, and arrives on
 * the todoRingAck channel. Letting the schedule answer both is what made the
 * first build's alert last exactly one tick: the engine moves the schedule
 * forward the instant it rings, so "no longer due" became true a second later
 * and was read as "dealt with".
 *
 * 🚨 A RING IS RECORDED THE MOMENT IT STARTS, not when it is acknowledged. The
 * cadence counts from the ring; if it counted from the answer, a reminder left
 * unattended for an hour would fire again the second it was dismissed.
 *
 * 🚨 THE RINGING SET IS NOT PERSISTED. A ring is a moment. Storing it would mean
 * an app reopened next week greets the user with Tuesday's alarm still lit —
 * and the schedule already handles that correctly on its own: the next ring is
 * simply overdue, so it rings once, now, for a reason that is true now.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useTodoStore } from './todoStore';
import { markAlarmFired } from './todoActions';
import { nextRingAt, RING_REPEAT_MS, RING_REPEAT_MAX } from './todoAlarm';
import { onRingAcknowledged } from './todoRingAck';
import { playRing, stopRing } from './todoChime';
import { allTasks, type Task, type TabKey } from './todoShared';
import { useNotificationPrefs } from '../../../lib/notificationPrefs';
import { holdWindowAttention } from '../../../lib/windowAttention';

/** How often the schedule is checked. Also the countdown's refresh rate — one
 *  timer for both, so what a card shows and what the engine decides can never
 *  be a second apart. */
const TICK_MS = 1000;

export interface RingingTask {
  tab: TabKey;
  task: Task;
  /** Epoch ms this ring started. */
  since: number;
}

interface RingRecord {
  /**
   * The instant the schedule said this ring was DUE — the ring's identity.
   *
   * It is not `since` (the tick that noticed it, up to a second later) and it is
   * not read from the alarm afterwards: the engine moves the alarm forward the
   * moment it rings, so this is the only stable name the ring has.
   */
  dueAt: number;
  /** Epoch ms this ring started. */
  since: number;
  chimes: number;
  lastChimeAt: number;
}

/** Raises an OS notification. Returns false when the desktop has none to give —
 *  the caller does not care, but a silent try/catch that swallows the reason
 *  would make a missing toast indistinguishable from a broken alarm in the log. */
function notify(title: string, body: string): boolean {
  try {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'denied') return false;
    const n = new Notification(title, { body, silent: true });
    // Clicking it should not steal focus either — the alert is already on the
    // canvas, and the taskbar flash is what points at it.
    n.onerror = () => { /* the desktop refused it; the in-app alert stands */ };
    return true;
  } catch (err) {
    console.warn('[TodoAlarm] OS notification unavailable:', err);
    return false;
  }
}

/** What every step of a tick reads and writes; refs only, stable for the life of the hook. */
interface AlarmEngine {
  records: { current: Map<string, RingRecord> };
  answered: { current: Map<string, number> };
  prefsRef: { current: { alarmOsToast: boolean } };
  labelsRef: { current: { title: string; enabled?: boolean } };
}

/** One task at one tick: whether it is ringing after this tick. */
function ringStep(engine: AlarmEngine, task: Task, t: number): boolean {
  const rec = engine.records.current.get(task.id);
  if (rec) return continueRing(engine.records.current, rec, task, t);
  return startRingIfDue(engine, task, t);
}

/**
 * A ring already on: it ends only when the task is finished or its alarm is
 * off (or a human answered it, or it was deleted, both handled elsewhere).
 */
function continueRing(records: Map<string, RingRecord>, rec: RingRecord, task: Task, t: number): boolean {
  // 🚨 THE CLOCK DOES NOT END A RING. Only three things do: the task is
  // finished, its alarm was switched off or removed, or a human answered
  // it (the acknowledgement effect below) — plus deletion, handled after
  // the loop.
  //
  // This used to also end when the schedule was no longer due, which
  // reads as "snoozed or dismissed" and is not: the engine pushes the
  // schedule forward ITSELF the instant it rings, so the condition was
  // true one second after every alert appeared and took it back off the
  // screen. The reminder was real, lasted a tick, and left the person
  // wondering what they had just seen.
  if (task.completed || !task.alarm?.enabled) {
    records.delete(task.id);
    return false;
  }
  if (rec.chimes < RING_REPEAT_MAX && t - rec.lastChimeAt >= RING_REPEAT_MS) {
    rec.chimes += 1;
    rec.lastChimeAt = t;
    if (task.alarm.sound) playRing(task.alarm, rec.chimes / RING_REPEAT_MAX);
  }
  return true;
}

/** A task not ringing: starts a ring when its schedule is due and that instant was not answered. */
function startRingIfDue(engine: AlarmEngine, task: Task, t: number): boolean {
  const dueAt = task.completed ? null : nextRingAt(task.alarm);
  if (dueAt === null || t < dueAt) return false;

  // 🚨 THE SAME INSTANT IS NEVER RUNG TWICE. Every answer to a ring is an
  // async write, and until it lands the alarm still says it is due for the
  // instant that was just answered — so without this a snooze would put
  // the alert straight back on screen on the next tick.
  const answeredAt = engine.answered.current.get(task.id);
  if (answeredAt === dueAt) return false;
  if (answeredAt !== undefined) engine.answered.current.delete(task.id);

  // A new ring.
  engine.records.current.set(task.id, { dueAt, since: t, chimes: 1, lastChimeAt: t });
  if (task.alarm?.sound) playRing(task.alarm, 0);
  // The desktop toast is one of the three channels allowed to be absent
  // (doc 96). The on-screen alert below is not, and has no switch.
  if (engine.prefsRef.current.alarmOsToast) notify(engine.labelsRef.current.title, task.text);
  // Persisting the ring is what stops it firing again on the next tick.
  void markAlarmFired(task.id, t);
  return true;
}

/** Drops what tasks gone from the list left behind. */
function dropVanished(engine: AlarmEngine, liveIds: Set<string>): void {
  for (const id of Array.from(engine.records.current.keys())) {
    if (!liveIds.has(id)) engine.records.current.delete(id);
  }
  for (const id of Array.from(engine.answered.current.keys())) {
    if (!liveIds.has(id)) engine.answered.current.delete(id);
  }
}

/** Publishes the ringing set when it changed; a shorter set cuts the sound. */
function publishIfChanged(
  ringingIdsRef: { current: string[] },
  stillRinging: string[],
  setRingingIds: (ids: string[]) => void,
): void {
  // Identity matters: a new array every second would re-render the alert
  // rail and every pinned card at 1Hz for no change at all.
  const prev = ringingIdsRef.current;
  if (stillRinging.length === prev.length && !stillRinging.some((id, i) => id !== prev[i])) return;
  // 🚨 Something was ANSWERED — snoozed, dismissed, ticked off, switched
  // off. Cut the sound. At half a second this never mattered; a ring can
  // now be twenty seconds long, and one that keeps going after the person
  // dealt with it is the hostage situation the visual/audio split exists
  // to avoid.
  //
  // ⚖️ It silences the whole ring, not just that task's share of it: the
  // notes are already scheduled in one context and there is no per-task
  // handle to pull. Anything still ringing chimes again on its own repeat,
  // which is the right side to err on — a moment of quiet after you acted,
  // rather than a sound that ignores you.
  if (stillRinging.length < prev.length) stopRing();
  ringingIdsRef.current = stillRinging;
  setRingingIds(stillRinging);
  publishRinging(stillRinging);
}

/**
 * The alarm engine for the To-do: rings a due reminder on four channels and
 * reports what is ringing.
 *
 * 🚨 `enabled: false` makes it inert (no ring, no write): the canvas mounts in
 * EVERY shell window, and a second window on another display would otherwise
 * ring the same reminder twice and write the file from its own stale copy
 * (verification pass 2026-09-28). Only the primary window runs it.
 */
export function useTodoAlarms(labels: { title: string; enabled?: boolean }): {
  ringing: RingingTask[];
  now: number;
} {
  const { data, status } = useTodoStore();
  const [now, setNow] = useState(() => Date.now());
  const [ringingIds, setRingingIds] = useState<string[]>([]);
  const records = useRef(new Map<string, RingRecord>());
  /** Task id -> the `dueAt` of the last ring answered for it. Dropped as soon as
   *  the schedule actually moves, so it can never silence a later reminder. */
  const answered = useRef(new Map<string, number>());
  // Compared inside the tick without making the timer depend on the state.
  const ringingIdsRef = useRef<string[]>([]);
  ringingIdsRef.current = ringingIds;
  // Read inside the interval without making the timer depend on the data: the
  // tick must not be torn down and rebuilt every time a task is edited.
  const dataRef = useRef(data);
  const statusRef = useRef(status);
  const labelsRef = useRef(labels);
  // Same reason as the three above: the interval must SEE a switch flipped in
  // Settings, without the timer being torn down and rebuilt to learn about it.
  const prefs = useNotificationPrefs();
  const prefsRef = useRef(prefs);
  dataRef.current = data;
  statusRef.current = status;
  labelsRef.current = labels;
  prefsRef.current = prefs;

  useEffect(() => {
    const engine: AlarmEngine = { records, answered, prefsRef, labelsRef };
    const tick = () => {
      const t = Date.now();
      if (statusRef.current !== 'ready') return;
      if (labelsRef.current.enabled === false) return;

      const live = allTasks(dataRef.current);
      // ⚡ The clock only advances when something on screen counts in seconds.
      // This hook sits at the canvas root; publishing a new `now` every second
      // regardless would re-render that subtree at 1Hz forever, on a board where
      // nobody has ever set a reminder.
      if (live.some(({ task }) => task.alarm?.enabled) || ringingIdsRef.current.length > 0) {
        setNow(t);
      }
      const stillRinging: string[] = [];
      const liveIds = new Set<string>();

      for (const { task } of live) {
        liveIds.add(task.id);
        if (ringStep(engine, task, t)) stillRinging.push(task.id);
      }

      // Tasks that vanished mid-ring (deleted from the widget) are never
      // visited above, so nothing else would ever drop what they left behind.
      dropVanished(engine, liveIds);
      publishIfChanged(ringingIdsRef, stillRinging, setRingingIds);
    };

    tick();
    const id = setInterval(tick, TICK_MS);
    return () => {
      clearInterval(id);
      // The canvas is going away mid-ring (a reload, a quit). A twenty-second
      // ring outliving the window that explains it is a sound with no alert
      // attached to it.
      stopRing();
    };
  }, []);

  // A human answered one. It leaves the screen NOW rather than on the next
  // tick: up to a second of "did my click do anything?" is exactly the doubt an
  // alarm must not create, and the person is already looking straight at it.
  useEffect(() => onRingAcknowledged(taskId => {
    const rec = records.current.get(taskId);
    if (!rec) return;
    records.current.delete(taskId);
    // Which ring was answered, so the tick does not immediately start it again
    // while the write that moves the schedule is still in flight.
    answered.current.set(taskId, rec.dueAt);

    const next = ringingIdsRef.current.filter(id => id !== taskId);
    if (next.length === ringingIdsRef.current.length) return;
    stopRing();
    ringingIdsRef.current = next;
    setRingingIds(next);
    publishRinging(next);
  }), []);

  // The taskbar flash follows the set: on while anything rings, off the moment
  // the last one is answered. Paired in the cleanup too — an app closed mid-ring
  // must not leave a blinking entry behind.
  // 🚨 The switch gates the flash being TURNED ON, never turned off: a flash
  // already running when the human disables the channel still has to be cleared,
  // or the taskbar keeps blinking with nothing left to stop it.
  // Through the SHARED holder (lib/windowAttention): the Agenda's engine flashes
  // the same taskbar entry, and whichever fell silent first used to clear the
  // other's flash.
  const anyRinging = ringingIds.length > 0;
  const flashOn = anyRinging && prefs.alarmTaskbarFlash;
  useEffect(() => {
    holdWindowAttention('todo', flashOn);
    return () => { if (flashOn) holdWindowAttention('todo', false); };
  }, [flashOn]);

  const ringing: RingingTask[] = [];
  for (const { tab, task } of allTasks(data)) {
    if (!ringingIds.includes(task.id)) continue;
    ringing.push({ tab, task, since: records.current.get(task.id)?.since ?? now });
  }

  return { ringing, now };
}

// ── Who is ringing, for everyone else ────────────────────────────────────────
//
// The engine runs once, on the canvas. The widget's rows want to show the same
// red as the card on the plane — and the ONLY thing worse than a row that does
// not know is a second engine mounted in the widget to find out, which would
// double every ring the moment the window is opened.

const RINGING_EVENT = 'mnemo:todo-ringing';
let ringingIdSet: readonly string[] = [];

function publishRinging(ids: readonly string[]): void {
  ringingIdSet = ids;
  window.dispatchEvent(new Event(RINGING_EVENT));
}

export function readRingingIds(): readonly string[] {
  return ringingIdSet;
}

/** Subscribe to the ringing set from anywhere (the widget rows). */
export function useRingingIds(): readonly string[] {
  const [ids, setIds] = useState<readonly string[]>(readRingingIds);
  useEffect(() => {
    const sync = () => setIds(readRingingIds());
    window.addEventListener(RINGING_EVENT, sync);
    sync();
    return () => window.removeEventListener(RINGING_EVENT, sync);
  }, []);
  return ids;
}

/**
 * A 1s clock for anything that shows a countdown without driving the engine.
 *
 * `active` exists so a widget with no reminder in it does not re-render once a
 * second forever. It is not a micro-optimisation on this board: everything that
 * ticks here is inside a canvas whose cost is measured as a percentage of the
 * frame, and a timer nobody is reading is the easiest kind to forget.
 */
export function useNowTick(active = true, everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [active, everyMs]);
  return now;
}

/** Convenience for the widget: is this task ringing right now? */
export function useIsRinging(ringing: RingingTask[]): (id: string) => boolean {
  return useCallback((id: string) => ringing.some(r => r.task.id === id), [ringing]);
}
