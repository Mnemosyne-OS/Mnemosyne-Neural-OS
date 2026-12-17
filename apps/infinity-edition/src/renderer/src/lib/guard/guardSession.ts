// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardSession.ts — one armed period, from the microphone to the
 * incident report (doc 152 §4, §5.1). No React: the capture, the report and
 * the clock are injected, so a test plays a whole night in a few lines.
 *
 *  - During the exit delay the ring fills but nothing triggers.
 *  - Armed: each 50 ms window goes to the detector. On an incident's first
 *    trigger, the ring's last 10 s become the start of the clip, and the
 *    clip grows until the detector says "report" (15 s after) — then ONE
 *    report goes to main, which decides whether it is sent.
 *  - A disarm while an incident is still capturing reports what was captured
 *    first ({@link GuardSession.flush}).
 *  - The track ending on its own (unplugged, cut from the title bar) is a
 *    disarm with the cause "mic": never a Guard that silently stopped hearing.
 *    Under the lock it is not (Tony, 2026-11-06): {@link GuardSession.continueWithoutSound}
 *    keeps the stream clock running on silence, so touches and movements still
 *    open, report and close incidents; their clip carries no sound.
 *
 * @module lib/guard/guardSession
 */
import { GuardDetector, DEFAULT_POST_MS, DEFAULT_QUIET_MS, type Trigger, type TriggerSource, type DetectorEvent } from './guardDetector';
import { CLIP_RATE, LevelWindows, PcmRing, WINDOW_MS, float32ToInt16, int16ToBytes } from './guardSignal';
import type { GuardCapture, GuardCaptureHandlers } from './guardCapture';

/** Seconds of sound kept BEFORE the first trigger. */
export const PRE_SECONDS = 10;

export interface GuardSessionDeps {
  startCapture(h: GuardCaptureHandlers): Promise<GuardCapture>;
  report(input: GuardIncidentInput): Promise<void>;
  /** The track ended without being asked to. */
  onMicLost(): void;
  /** Wall clock, epoch ms. */
  now(): number;
  caption(startedAt: number, peakDb: number, aboveMs: number, source: TriggerSource): string;
  /** Why the incident carries no photo (given how many it has), or null. */
  photoNote(photoCount: number): string | null;
  /**
   * The photos taken for the incident being reported, awaited at report time
   * (they are taken while the clip is still recording). Absent = no photo.
   */
  collectPhotos?(): Promise<Uint8Array[]>;
  /** The video clip of the incident being reported (doc 152 §21.5), awaited at report time. Absent = none. */
  collectVideo?(): Promise<{ bytes: Uint8Array; mime: 'video/mp4' | 'video/webm' } | null>;
  /** An incident just opened: the moment to speak and show the alert. */
  onIncidentOpen?(source: TriggerSource): void;
  /** A later trigger of the incident already open (the Sentinel screen reacts again, doc 152 §21.4). */
  onTrigger?(source: TriggerSource): void;
}

export interface GuardSessionConfig {
  thresholdDb: number;
  minAboveMs: number;
  postMs?: number;
  quietMs?: number;
}

/**
 * What the Settings page shows while the Guard listens (field 2026-10-14: a
 * noise that did not trigger said NOTHING, so the margin could not be tuned).
 * `maxDb` and `maxAboveMs` are measured since the armed state began.
 */
export interface GuardLevel {
  db: number;
  maxDb: number;
  /** Most time above the threshold within one second, ms. */
  maxAboveMs: number;
  thresholdDb: number;
}

export class GuardSession {
  private capture: GuardCapture | null = null;
  private readonly ring = new PcmRing(PRE_SECONDS);
  private readonly windows = new LevelWindows();
  private readonly detector: GuardDetector;
  private armed = false;
  private clip: Int16Array[] | null = null;
  private clipPreMs = 0;
  private startedAt = 0;
  private stopped = false;
  private lastDb = -Infinity;
  private maxDb = -Infinity;
  private maxAboveMs = 0;
  private lastSecond: number[] = [];
  private quietUntil = 0;
  private streamMs = 0;
  private reporting: Promise<void> = Promise.resolve();
  private silentTimer: ReturnType<typeof setInterval> | null = null;
  private soundless = false;
  private incidentSoundless = false;

  constructor(private readonly deps: GuardSessionDeps, private readonly cfg: GuardSessionConfig) {
    this.detector = new GuardDetector({
      thresholdDb: cfg.thresholdDb,
      minAboveMs: cfg.minAboveMs,
      postMs: cfg.postMs ?? DEFAULT_POST_MS,
      quietMs: cfg.quietMs ?? DEFAULT_QUIET_MS,
    });
  }

  async start(): Promise<string> {
    const cap = await this.deps.startCapture({
      onSamples: s => this.onSamples(s),
      onEnded: () => {
        if (!this.stopped && !this.soundless) this.deps.onMicLost();
      },
    });
    if (this.stopped) {
      cap.stop(); // stopped while the microphone was opening
      return cap.deviceLabel;
    }
    this.capture = cap;
    return cap.deviceLabel;
  }

  /**
   * No microphone any more, and the Guard goes on (under the lock). The clock
   * runs on 100 ms of silence every 100 ms: the detector hears nothing, the
   * other triggers still open, report and close incidents.
   */
  continueWithoutSound(): void {
    if (this.stopped || this.soundless) return;
    this.soundless = true;
    this.capture?.stop();
    this.capture = null;
    const silence = new Float32Array(CLIP_RATE / 10);
    this.silentTimer = setInterval(() => this.onSamples(silence), 100);
  }

  /** True once the session goes on without a microphone. */
  get earless(): boolean {
    return this.soundless;
  }

  /** The exit delay ends (true) — or a session re-armed after a restart of the window. */
  setArmed(armed: boolean): void {
    if (armed && !this.armed) {
      this.maxDb = -Infinity;
      this.maxAboveMs = 0;
    }
    this.armed = armed;
  }

  /**
   * Sentinel is speaking: its own voice must not trigger it (doc 152 §4.4).
   * `true` holds the detector deaf; `false` keeps it deaf one more second,
   * for the tail of the sound still in the room.
   */
  setQuiet(quiet: boolean): void {
    this.quietUntil = quiet ? Number.POSITIVE_INFINITY : this.streamMs + 1_000;
  }

  level(): GuardLevel {
    return { db: this.lastDb, maxDb: this.maxDb, maxAboveMs: this.maxAboveMs, thresholdDb: this.cfg.thresholdDb };
  }

  private onSamples(s: Float32Array): void {
    if (this.stopped || s.length === 0) return;
    this.ring.push(s);
    if (this.clip) this.clip.push(float32ToInt16(s));
    for (const raw of this.windows.push(s)) {
      this.lastDb = raw.db;
      this.streamMs = raw.atMs;
      if (!this.armed) continue;
      // Deaf while the app speaks, but the clock keeps running: the report still
      // leaves 15 s after the noise, never 15 s after the app's own sound.
      const w = raw.atMs < this.quietUntil ? { atMs: raw.atMs, db: -Infinity } : raw;
      if (w.db > this.maxDb) this.maxDb = w.db;
      this.lastSecond.push(w.db);
      if (this.lastSecond.length > 1000 / WINDOW_MS) this.lastSecond.shift();
      const above = this.lastSecond.filter(d => d >= this.cfg.thresholdDb).length * WINDOW_MS;
      if (above > this.maxAboveMs) this.maxAboveMs = above;
      this.handle(this.detector.feed(w));
    }
  }

  /**
   * A trigger from the eyes or from a hand on the locked screen (doc 152
   * §21.5, §21.6). Armed only, never while the exit delay runs. Not silenced
   * by the app's own sound: that deafness is for the ears. False when it did
   * not count (not armed, stopped, or less than a second after the last one).
   */
  trigger(source: Exclude<TriggerSource, 'sound'>): boolean {
    if (!this.armed || this.stopped) return false;
    const db = Number.isFinite(this.lastDb) ? Math.max(-160, Math.min(0, this.lastDb)) : -160;
    const events = this.detector.external(this.streamMs, source, db);
    this.handle(events);
    return events.length > 0;
  }

  private handle(events: DetectorEvent[]): void {
    for (const ev of events) {
      if (ev.kind === 'incident-open') {
        this.startedAt = this.deps.now();
        this.incidentSoundless = this.soundless;
        // The ring already holds this chunk: the clip starts from the ring,
        // and only LATER chunks are appended.
        const pre = this.ring.snapshot();
        this.clip = [pre];
        this.clipPreMs = Math.round((pre.length * 1000) / CLIP_RATE);
        try {
          this.deps.onIncidentOpen?.(ev.trigger.source);
        } catch (err) {
          console.error('[guard] incident-open handler failed:', err);
        }
      } else if (ev.kind === 'trigger') {
        try {
          this.deps.onTrigger?.(ev.trigger.source);
        } catch (err) {
          console.error('[guard] trigger handler failed:', err);
        }
      } else if (ev.kind === 'incident-report') {
        this.sendReport(ev.triggers, ev.startMs, ev.peakDb);
      }
    }
  }

  private sendReport(triggers: Trigger[], startMs: number, peakDb: number): void {
    const parts = this.clip ?? [];
    this.clip = null;
    const total = parts.reduce((n, p) => n + p.length, 0);
    const pcm = new Int16Array(total);
    let o = 0;
    for (const p of parts) {
      pcm.set(p, o);
      o += p.length;
    }
    const first = triggers[0];
    const input: GuardIncidentInput = {
      startedAt: this.startedAt,
      peakDb,
      triggers: triggers.map(t => ({ atMs: Math.max(0, Math.round(t.atMs - startMs)), peakDb: t.peakDb, aboveMs: t.aboveMs })),
      // An incident opened without a microphone carries no sound: silence is not a clip.
      pcm: this.incidentSoundless ? new Uint8Array(0) : int16ToBytes(pcm),
      triggerOffsetMs: this.incidentSoundless ? 0 : this.clipPreMs,
      photos: [],
      photoNote: null,
      caption: this.deps.caption(this.startedAt, peakDb, first?.aboveMs ?? 0, first?.source ?? 'sound'),
      source: first?.source ?? 'sound',
    };
    const collect = this.deps.collectPhotos;
    const collectVideo = this.deps.collectVideo;
    this.reporting = this.reporting
      .then(async () => {
        let photos: Uint8Array[] = [];
        if (collect) {
          try {
            photos = await collect();
          } catch (err) {
            console.warn('[guard] photos unavailable for this incident:', err);
          }
        }
        input.photos = photos.slice(0, 2);
        input.photoNote = this.deps.photoNote(input.photos.length);
        if (collectVideo) {
          try {
            input.video = await collectVideo();
          } catch (err) {
            console.warn('[guard] the video clip is unavailable for this incident:', err);
          }
        }
        await this.deps.report(input);
      })
      .catch(err => console.error('[guard] incident report failed:', err));
  }

  /** Report the incident still capturing, and wait for every report in flight. */
  async flush(): Promise<void> {
    const ev = this.detector.flush();
    if (ev) this.sendReport(ev.triggers, ev.startMs, ev.peakDb);
    await this.reporting;
  }

  stop(): void {
    this.stopped = true;
    if (this.silentTimer !== null) clearInterval(this.silentTimer);
    this.silentTimer = null;
    this.capture?.stop();
    this.capture = null;
  }
}
