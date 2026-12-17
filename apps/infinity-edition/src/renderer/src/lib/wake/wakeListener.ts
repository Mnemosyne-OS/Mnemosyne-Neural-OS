// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * wakeListener — the wake word's listener in the primary window (doc 165 §6-7).
 *
 * It holds the microphone ONLY while `wakeBlock` says nothing stands in the
 * way, sends the sound to the engine in main, keeps the last 20 s in a ring,
 * and on a wake asks the orb's own LOCAL transcription whether the sentence
 * opens with the name (stage 3). A confirmed wake hands the whole sentence to
 * the orb; any other verdict is counted as a false wake and nothing leaves.
 *
 * Every fact comes through `deps`, so the rules are testable without a
 * microphone, an engine or a window.
 *
 * @module lib/wake/wakeListener
 */
import { WakeRing, toInt16Pcm } from './wakeRing';
import { wakeBlock, wakeVerdict, type WakeBlock, type WakeFacts } from './wakeModel';
import { withDeadlineCode } from '../ipcTimeout';

/** A chunk every 256 ms: the engine's VAD frames are 32 ms, eight of them. */
export const WAKE_CHUNK = 4096;
/**
 * Rule 9: the local transcription of a woken sentence never waits longer. 30 s,
 * not 15: the first wake of a session pays the local model's load.
 */
export const CONFIRM_MS = 30_000;
/** How often a listening listener asks again which engine transcribes (Settings may move it to the cloud). */
export const STT_RECHECK_MS = 30_000;

/** What the listener is doing, for the live test. */
export type WakeListenerPhase = 'idle' | 'starting' | 'listening' | 'confirming' | 'failed';

/** The listener's state, published to the Settings section (wakeStateStore). */
export interface WakeListenerState {
  phase: WakeListenerPhase;
  /** Why the microphone is not held (null while listening); 'pending' while asking. */
  block: WakeBlock | 'pending' | null;
  /** A start or capture failure, by code (MIC_REFUSED, NO_MIC, MIC_BUSY, ENGINE_EXITED, …). */
  error: string | null;
  /** The engine hears speech right now (the live test's bar). */
  speech: boolean;
  /** The phrases the engine listens for, and the words its vocabulary lacks. */
  names: string[] | null;
  missing: string[];
  /** The last wake and its verdict, for the live test. Counts only, never words. */
  lastWake: { at: number; outcome: 'confirmed' | 'notFirst' | 'empty' | 'unconfirmed' } | null;
}

interface Capture { stop(): void }

/** Every fact and action the listener needs, so its rules run without a microphone. */
export interface WakeListenerDeps {
  api: Pick<Window['mnemo']['wake'], 'start' | 'stop' | 'set' | 'report' | 'pushAudio'>;
  /** Opens the microphone under the `wake` label; samples are 16 kHz mono. */
  openCapture: (h: { onSamples(s: Float32Array): void; onEnded(): void }) => Promise<Capture>;
  /** Labels of the microphones open in this window. */
  openMics: () => readonly string[];
  /** The orb is in a conversation (its mic, or its voice): the listener must not hear her. */
  orbBusy: () => boolean;
  /** The orb's transcription engine, as the orb itself resolves it. */
  resolveStt: () => Promise<'stream' | 'local' | 'cloud' | null>;
  /** The orb's LOCAL transcription of a 16 kHz clip. Never the cloud (rule 2). */
  transcribe: (pcm: Float32Array) => Promise<string>;
  /** The tolerant reading of the name (`matchWakeName`), with the sentence to hand on. */
  opening: (text: string) => { rest: string; sentence?: string } | null;
  /** Gives the confirmed sentence to the orb, and summons her. */
  handOff: (sentence: string | undefined) => void;
  /** Read when the lever writes the switch off: the spelling must survive the lever (doc 165 §6). */
  spokenAs: () => string;
  onState: (s: WakeListenerState) => void;
  now?: () => number;
}

/** The wake word's listener: holds the microphone only when nothing stands in the way. */
export class WakeListener {
  private facts: WakeFacts = {
    enabled: false, installed: null, failed: false, stt: undefined,
    names: null, locked: false, held: false, openMics: [],
  };
  /** The engine was started for this window and not released since: a stop is owed. */
  private engineHeld = false;
  /** When the orb's transcription engine was last asked. */
  private sttAskedAt = 0;
  private state: WakeListenerState = { phase: 'idle', block: 'off', error: null, speech: false, names: null, missing: [], lastWake: null };
  private ring = new WakeRing();
  private capture: Capture | null = null;
  private chunk = new Float32Array(WAKE_CHUNK);
  private filled = 0;
  /** Bumps on every begin/end, so a late answer from an earlier one is dropped. */
  private epoch = 0;
  private disposed = false;

  constructor(private readonly deps: WakeListenerDeps) {}

  get current(): WakeListenerState { return this.state; }

  /** New facts from the host (settings, install, lock, stt). Re-decides at once. */
  update(partial: Partial<WakeFacts>): void {
    this.facts = { ...this.facts, ...partial };
    if (partial.enabled === true || partial.installed === true) this.facts.failed = false;
    void this.decide();
  }

  /** Called on every microphone change and every second: cheap, decides again. */
  tick(): void { void this.decide(); }

  /**
   * The phrases changed (a new name in Settings › Profile, a new spelling):
   * the engine needs a new grammar, so the listen starts over.
   */
  restart(): void {
    if (this.capture) this.endCapture();
    this.facts.names = null;
    if (this.state.phase !== 'failed') this.set({ phase: 'idle' });
    void this.decide();
  }

  private set(patch: Partial<WakeListenerState>): void {
    // Told only on a change: the one-second tick must not wake every subscriber.
    const keys = Object.keys(patch) as Array<keyof WakeListenerState>;
    if (keys.every(k => Object.is(this.state[k], patch[k]))) return;
    this.state = { ...this.state, ...patch };
    this.deps.onState(this.state);
  }

  private async decide(): Promise<void> {
    if (this.disposed) return;
    // Asked once per read of main's status (the host reads it again on a refresh);
    // confirm() asks again just before any transcription, which is what rule 2 needs.
    const now = (this.deps.now ?? Date.now)();
    // Asked again while listening: an orb moved to the cloud in Settings must
    // shut the microphone, not keep a listener that could never confirm.
    if (this.capture && now - this.sttAskedAt > STT_RECHECK_MS) this.facts.stt = undefined;
    if (this.facts.enabled && this.facts.stt === undefined) {
      const epoch = this.epoch;
      try {
        this.sttAskedAt = now;
        const stt = await this.deps.resolveStt();
        if (this.disposed || epoch !== this.epoch) return;
        this.facts.stt = stt;
      } catch (err) {
        console.warn('[wake] could not tell which engine transcribes — the listener waits:', err instanceof Error ? err.message : err);
        return;
      }
    }
    // The orb in a conversation counts as an owner: she may be speaking with no
    // microphone open, and a listener that heard her say the name would wake her.
    const mics = this.deps.openMics();
    const facts: WakeFacts = { ...this.facts, openMics: this.deps.orbBusy() ? [...mics, 'orb'] : mics };
    const block = wakeBlock(facts);
    if (block === null) {
      if (!this.capture && this.state.phase !== 'starting' && this.state.phase !== 'confirming') await this.begin();
      else if (this.state.block !== null) this.set({ block: null });
      return;
    }
    // Ends a capture, and cancels a start still in flight: its answer, when it
    // comes, belongs to an epoch that is over (review, 2026-10-22: without this
    // a start answering after the switch went off opened the microphone).
    if (this.capture) this.endCapture();
    else this.epoch += 1;
    // The engine is released when the switch is off or the listen cannot happen;
    // a yield keeps it, so the next listen starts at once (main releases it
    // itself on a lock). Released ONCE, on the transition: the tick runs every
    // second and must not send an IPC each time.
    if (this.engineHeld && (block === 'off' || block === 'notInstalled' || block === 'cloudStt' || block === 'noStt')) {
      this.engineHeld = false;
      void this.deps.api.stop().catch((err: unknown) => console.warn('[wake] stop failed:', err));
    }
    this.set({ block, phase: this.state.phase === 'failed' ? 'failed' : 'idle', speech: false });
  }

  private async begin(): Promise<void> {
    const epoch = ++this.epoch;
    this.set({ phase: 'starting', block: null, error: null });
    let r: Awaited<ReturnType<WakeListenerDeps['api']['start']>>;
    try {
      r = await this.deps.api.start();
    } catch (err) {
      if (this.disposed || epoch !== this.epoch) return;
      console.warn('[wake] the engine did not start:', err instanceof Error ? err.message : err);
      this.facts.failed = true;
      this.set({ phase: 'failed', error: 'START_FAILED' });
      return;
    }
    if (this.disposed) return;
    if (epoch !== this.epoch) {
      // A start that answers after the way closed: main holds an engine for this
      // window that nobody listens to. Decide again, which releases it.
      if (r.success) { this.engineHeld = true; void this.decide(); }
      return;
    }
    if (!r.success || !r.data) {
      const code = r.error ?? 'START_FAILED';
      // Transient: the facts will move and decide again. RELEASED = main stopped
      // the engine while it booted (a lock, the switch), never an engine fault.
      if (code === 'WAKE_OFF' || code === 'LOCKED' || code === 'HELD' || code === 'NOT_OWNER' || code === 'RELEASED') { this.set({ phase: 'idle' }); return; }
      this.facts.failed = true;
      this.set({ phase: 'failed', error: code });
      return;
    }
    this.engineHeld = true;
    this.facts.names = r.data.names;
    this.set({ names: r.data.names, missing: r.data.missing });
    if (r.data.names.length === 0) { void this.decide(); return; }
    this.ring.reset();
    this.filled = 0;
    try {
      const cap = await this.deps.openCapture({
        onSamples: (s) => this.onSamples(s, epoch),
        onEnded: () => { if (epoch === this.epoch) { this.endCapture(); void this.decide(); } },
      });
      if (this.disposed || epoch !== this.epoch) { cap.stop(); return; }
      this.capture = cap;
      this.set({ phase: 'listening' });
      // Opening the microphone may have changed the picture (another owner meanwhile).
      void this.decide();
    } catch (err) {
      if (epoch !== this.epoch) return;
      const code = (err as { code?: unknown })?.code;
      this.facts.failed = true;
      this.set({ phase: 'failed', error: typeof code === 'string' ? code : 'MIC_FAILED' });
    }
  }

  private onSamples(samples: Float32Array, epoch: number): void {
    if (epoch !== this.epoch || !this.capture) return;
    this.ring.push(samples);
    let i = 0;
    while (i < samples.length) {
      const n = Math.min(WAKE_CHUNK - this.filled, samples.length - i);
      this.chunk.set(samples.subarray(i, i + n), this.filled);
      this.filled += n;
      i += n;
      if (this.filled === WAKE_CHUNK) {
        this.deps.api.pushAudio(toInt16Pcm(this.chunk));
        this.filled = 0;
      }
    }
  }

  private endCapture(): void {
    this.epoch += 1;
    const cap = this.capture;
    this.capture = null;
    this.filled = 0;
    try { cap?.stop(); } catch (err) {
      console.warn('[wake] the microphone did not stop cleanly:', err instanceof Error ? err.message : err);
    }
  }

  /** An event from the engine (forwarded by main to this window only). */
  onEngine(ev: WakeEngineEventDTO): void {
    if (this.disposed) return;
    if (ev.kind === 'speech') { if (this.capture) this.set({ speech: ev.on }); return; }
    if (ev.kind === 'exited') {
      // Stopped by the lever in Diagnostics, or a crash: said, never undone in silence.
      if (this.capture) this.endCapture();
      this.facts.failed = true;
      this.set({ phase: 'failed', error: ev.detail === 'unloaded' ? 'ENGINE_UNLOADED' : 'ENGINE_EXITED', speech: false });
      return;
    }
    if (ev.kind === 'error') return; // logged in main; the stream goes on
    if (ev.kind === 'wake' && this.capture && this.state.phase === 'listening') void this.confirm(ev.start, ev.end);
  }

  /** Stage 3: the orb's own transcription says whether the name opened the sentence. */
  private async confirm(start: number, end: number): Promise<void> {
    const clip = this.ring.slice(start, end);
    const now = this.deps.now ?? Date.now;
    if (!clip) {
      console.warn(`[wake] the woken sentence is no longer in the ring (${start}-${end}, ring at ${this.ring.total}) — not confirmed`);
      return;
    }
    // 🚨 Rule 2, at the moment it matters: the orb's engine may have moved to
    // the cloud since the listener started. Nothing is sent then.
    let stt: Awaited<ReturnType<WakeListenerDeps['resolveStt']>>;
    try { stt = await this.deps.resolveStt(); } catch (err) {
      console.warn('[wake] could not tell which engine transcribes — the wake is dropped:', err instanceof Error ? err.message : err);
      return;
    }
    if (stt !== 'stream' && stt !== 'local') { this.facts.stt = stt; void this.decide(); return; }
    this.set({ phase: 'confirming' });
    let text = '';
    let failed = false;
    try {
      text = await withDeadlineCode(this.deps.transcribe(clip), 'CONFIRM_TIMEOUT', CONFIRM_MS);
    } catch (err) {
      failed = true;
      console.warn('[wake] the orb could not transcribe the woken sentence — not confirmed:', err instanceof Error ? err.message : err);
    }
    if (this.disposed) return;
    // Said on the live test: a wake that could not be checked is neither a wake nor a false one.
    if (failed) { this.set({ phase: this.capture ? 'listening' : 'idle', lastWake: { at: now(), outcome: 'unconfirmed' } }); return; }
    const verdict = wakeVerdict(text, this.deps.opening);
    void this.deps.api.report(verdict.kind).catch((err: unknown) => console.warn('[wake] report failed:', err));
    this.set({ phase: this.capture ? 'listening' : 'idle', lastWake: { at: now(), outcome: verdict.kind } });
    if (verdict.kind === 'confirmed') this.deps.handOff(verdict.rest ? verdict.sentence : undefined);
  }

  /**
   * The panic lever next to the title-bar light (`cutAllMics`): it turns the
   * wake word OFF and writes it (doc 165 §6, decided in autonomy on 2026-10-22).
   * A listener that came back two seconds later would disobey the lever.
   */
  onMicsCut(): void {
    if (!this.facts.enabled) return;
    this.endCapture();
    this.facts.enabled = false;
    void this.deps.api.set({ enabled: false, spokenAs: this.deps.spokenAs() })
      .catch((err: unknown) => console.warn('[wake] the lever could not write the switch off:', err));
    this.set({ phase: 'idle', block: 'off', speech: false });
  }

  /** Final: a disposed listener answers nothing. The host makes a new one per mount. */
  dispose(): void {
    this.disposed = true;
    this.endCapture();
  }
}
