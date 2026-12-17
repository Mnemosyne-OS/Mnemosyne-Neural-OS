// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardDetector.ts — when a noise is a trigger, and when triggers
 * are one incident (doc 152 §4.3).
 *
 * Pure: 50 ms windows in, events out. The clock is the STREAM's own (ms of
 * audio received), never the wall clock, so a test feeds an hour of windows
 * in a millisecond and gets the answer the room would have given.
 *
 *  - A TRIGGER = the level stayed at or above the threshold for at least
 *    `minAboveMs`, counted over the last second. After a trigger the next one
 *    waits a full second, so one long noise gives one trigger per second at most.
 *  - An INCIDENT opens on its first trigger. Its clip closes `postMs` after
 *    that trigger (10 s before + 15 s after), and the incident is REPORTED
 *    then: one incident, one send. It stays open, swallowing later triggers,
 *    until `quietMs` pass without one; the next trigger opens a new incident.
 *  - A trigger may also come from elsewhere than the microphone (doc 152
 *    §21.5, §21.6): a movement the camera saw, a hand on the locked screen.
 *    {@link GuardDetector.external} puts it in the same incident logic, on
 *    the same stream clock: one incident, one send, whatever opened it.
 *
 * @module lib/guard/guardDetector
 */
import { WINDOW_MS, type LevelWindow } from './guardSignal';

export interface DetectorConfig {
  thresholdDb: number;
  minAboveMs: number;
  /** Clip length after the first trigger. */
  postMs: number;
  /** Silence (no trigger) that closes an incident. */
  quietMs: number;
}

export const DEFAULT_POST_MS = 15_000;
export const DEFAULT_QUIET_MS = 30_000;
const SPAN_MS = 1_000;

/** What made a trigger. */
export type TriggerSource = 'sound' | 'motion' | 'touch';

export interface Trigger {
  /** Stream time of the trigger, ms. */
  atMs: number;
  source: TriggerSource;
  /** Loudest window of the second that triggered, dBFS. */
  peakDb: number;
  /** Time above the threshold in that second, ms. */
  aboveMs: number;
}

export type DetectorEvent =
  | { kind: 'incident-open'; trigger: Trigger }
  | { kind: 'trigger'; trigger: Trigger }
  | { kind: 'incident-report'; startMs: number; triggers: Trigger[]; peakDb: number }
  | { kind: 'incident-close'; atMs: number };

/** Turns 50 ms windows into triggers and incidents, on the stream's own clock. */
export class GuardDetector {
  private recent: LevelWindow[] = [];
  private lastTriggerMs = -Infinity;
  private incident: { startMs: number; triggers: Trigger[]; reported: boolean; lastTriggerMs: number } | null = null;

  constructor(private readonly cfg: DetectorConfig) {}

  /** True while an incident is open (reported or not). */
  get open(): boolean {
    return this.incident !== null;
  }

  /** True while an open incident has not been reported yet. */
  get pending(): boolean {
    return this.incident !== null && !this.incident.reported;
  }

  feed(w: LevelWindow): DetectorEvent[] {
    const events: DetectorEvent[] = [];
    this.recent.push(w);
    while (this.recent.length > 0 && w.atMs - (this.recent[0]?.atMs ?? 0) >= SPAN_MS) this.recent.shift();

    const above = this.recent.filter(x => x.db >= this.cfg.thresholdDb);
    const aboveMs = above.length * WINDOW_MS;
    if (aboveMs >= this.cfg.minAboveMs && w.atMs - this.lastTriggerMs >= SPAN_MS) {
      const trigger: Trigger = {
        atMs: w.atMs,
        source: 'sound',
        peakDb: Math.max(...this.recent.map(x => x.db)),
        aboveMs,
      };
      this.recent = [];
      this.lastTriggerMs = w.atMs; // one trigger per second at most
      events.push(this.take(trigger));
    }

    const inc = this.incident;
    if (inc && !inc.reported && w.atMs - inc.startMs >= this.cfg.postMs) {
      inc.reported = true;
      events.push(this.report(inc));
    }
    if (inc && inc.reported && w.atMs - inc.lastTriggerMs >= this.cfg.quietMs) {
      this.incident = null;
      events.push({ kind: 'incident-close', atMs: w.atMs });
    }
    return events;
  }

  /**
   * A trigger that did not come from the microphone, at `atMs` on the stream
   * clock. `db` is the room's level at that moment (a touch is silent; the
   * level still says what the room sounded like). The report and the close
   * stay driven by {@link feed}: the sound keeps flowing while armed.
   */
  external(atMs: number, source: Exclude<TriggerSource, 'sound'>, db: number): DetectorEvent[] {
    if (atMs - this.lastTriggerMs < SPAN_MS) return [];
    this.lastTriggerMs = atMs;
    return [this.take({ atMs, source, peakDb: db, aboveMs: 0 })];
  }

  /** A trigger opens the incident, or joins the one open. */
  private take(trigger: Trigger): DetectorEvent {
    if (!this.incident) {
      this.incident = { startMs: trigger.atMs, triggers: [trigger], reported: false, lastTriggerMs: trigger.atMs };
      return { kind: 'incident-open', trigger };
    }
    this.incident.triggers.push(trigger);
    this.incident.lastTriggerMs = trigger.atMs;
    return { kind: 'trigger', trigger };
  }

  /**
   * Report the open incident NOW (a disarm while it was still capturing):
   * the clip so far is better than none. Null when nothing is pending.
   */
  flush(): Extract<DetectorEvent, { kind: 'incident-report' }> | null {
    const inc = this.incident;
    if (!inc || inc.reported) return null;
    inc.reported = true;
    return this.report(inc);
  }

  private report(inc: { startMs: number; triggers: Trigger[] }): Extract<DetectorEvent, { kind: 'incident-report' }> {
    return {
      kind: 'incident-report',
      startMs: inc.startMs,
      triggers: inc.triggers.slice(),
      peakDb: Math.max(...inc.triggers.map(t => t.peakDb)),
    };
  }
}
