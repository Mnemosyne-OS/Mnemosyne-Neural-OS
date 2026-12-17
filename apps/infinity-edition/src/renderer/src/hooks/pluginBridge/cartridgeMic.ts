// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeMic — the microphone a cartridge RECORDS with, held by the host
 * (doc 249 §18, 2026-11-27, MusicLoop's Voice FX studio).
 *
 * `cartridgeDictation` hands a cartridge words, never audio. A music
 * cartridge needs the sound itself: a voice, a guitar, a beatbox to loop and
 * transform. The frame still never touches the device. It asks the host to
 * ARM the microphone; the host opens it through `openMic` (so the mic light
 * counts it), runs the graph in its own document, and sends back:
 *  - while armed, a level and a small waveform about 20 times a second, as
 *    stream chunks (the cartridge draws its oscilloscope from them);
 *  - on `recordStop`, the recorded take as planar Float32 channels at the
 *    device's own rate, with no echo cancellation, noise suppression or gain
 *    control (three voice treatments that would rewrite a sung note).
 *
 * The rules this module holds:
 *  - The ARM is a stream: its lifetime is the open microphone. When the
 *    cartridge cancels, or its frame is torn down, the bridge aborts the
 *    stream and the device is released. A dead frame cannot keep a mic open.
 *  - One armed cartridge at a time per host window (the slot lives in this
 *    document; a detached window has its own, as for dictation): a second one is told
 *    `MIC_BUSY`, never queued.
 *  - A take stops itself at {@link MAX_TAKE_SECONDS}: 48 kHz stereo Float32 is
 *    about 23 MB a minute, and the take crosses the frame boundary in one
 *    message. What was recorded up to the ceiling is kept.
 *  - The person's "cut every microphone" lever ends the arm: the tracks die,
 *    the next level tick sees it and closes the stream with `ended`.
 *
 * Every dependency is injected so the rules are testable without Web Audio
 * (jsdom has none): the mic, the graph, the device list and the clock.
 * @module cartridgeMic
 */

/** Longest take the host keeps, in seconds. */
export const MAX_TAKE_SECONDS = 300;
/** Below this many frames a take is a click, not a sound. */
export const MIN_TAKE_FRAMES = 64;
/** Points in the waveform sent with each level chunk. */
export const WAVE_POINTS = 128;
/** Minimum gap between two level chunks (about 20 per second). */
export const LEVEL_INTERVAL_MS = 50;

export type CartridgeMicError =
  | 'MIC_BUSY'
  | 'MIC_FAILED'
  | 'NOT_ARMED'
  | 'ALREADY_RECORDING'
  | 'NOT_RECORDING'
  | 'NO_SOUND';

export function micError(code: CartridgeMicError, detail?: string): Error {
  return new Error(detail ? `${code}: ${detail}` : code);
}

/** What the host graph reports for every buffer it reads. */
export interface MicGraph {
  /** Rate the samples really are at, measured on the running context. */
  sampleRate: number;
  /** Channels read from the device: 1 or 2. */
  channels: number;
  /** Route the microphone to the speakers (headphone monitoring) or not. */
  setMonitor(on: boolean): void;
  /** Disconnect every node and close the context. Idempotent. */
  close(): Promise<void>;
}

export interface MicGraphOptions {
  /** Called for every buffer with planar channels. The arrays may be reused: copy them. */
  onBuffer: (channels: readonly Float32Array[]) => void;
  monitor: boolean;
}

export interface CartridgeMicDeps {
  openMic: (label: string, constraints: MediaStreamConstraints) => Promise<MediaStream>;
  openGraph: (stream: MediaStream, opts: MicGraphOptions) => MicGraph;
  listDevices: () => Promise<Array<{ deviceId: string; label: string }>>;
  now?: () => number;
}

export interface ArmOptions {
  deviceId?: string;
  monitor?: boolean;
}

export interface ArmEnd {
  /** Why the microphone closed. */
  reason: 'disarmed' | 'aborted' | 'ended';
}

export interface Take {
  /** Planar channels, one Float32Array each (1 for a mono device, 2 for stereo). */
  channels: Float32Array[];
  sampleRate: number;
  seconds: number;
  /** The ceiling stopped the take before the cartridge did. */
  ceilingHit: boolean;
}

export interface CartridgeMic {
  /**
   * Open the microphone for `pluginId` and stream levels until it closes.
   * Resolves with why it closed. Rejects MIC_BUSY or MIC_FAILED before any
   * chunk is sent.
   */
  arm(pluginId: string, opts: ArmOptions, sendChunk: (text: string) => void, signal?: AbortSignal): Promise<ArmEnd>;
  disarm(pluginId: string): { disarmed: boolean };
  recordStart(pluginId: string): { startedAt: number; maxSeconds: number };
  recordStop(pluginId: string): Take;
  setMonitor(pluginId: string, on: boolean): { monitor: boolean };
  devices(): Promise<Array<{ deviceId: string; label: string }>>;
  status(): { armed: boolean; recording: boolean };
  /** Test seam. */
  active(): { pluginId: string } | null;
}

/** The capture constraints: the chosen device, and no voice treatment. */
export function captureConstraints(deviceId?: string): MediaStreamConstraints {
  const base: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  return { audio: deviceId ? { ...base, deviceId: { exact: deviceId } } : base };
}

/**
 * Peak, RMS and a downsampled waveform of one buffer (first channel), for
 * the cartridge's meter and oscilloscope. Each point is the sample of largest
 * magnitude in its slice, so a transient never disappears between two points.
 */
export function levelOf(channels: readonly Float32Array[], points = WAVE_POINTS): { peak: number; rms: number; wave: number[] } {
  const ch = channels[0];
  if (!ch || ch.length === 0) return { peak: 0, rms: 0, wave: [] };
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < ch.length; i++) {
    const x = ch[i] ?? 0;
    const a = Math.abs(x);
    if (a > peak) peak = a;
    sum += x * x;
  }
  const n = Math.min(points, ch.length);
  const wave: number[] = new Array(n);
  const step = ch.length / n;
  for (let p = 0; p < n; p++) {
    const from = Math.floor(p * step);
    const to = Math.max(from + 1, Math.floor((p + 1) * step));
    let best = 0;
    for (let i = from; i < to && i < ch.length; i++) {
      const x = ch[i] ?? 0;
      if (Math.abs(x) > Math.abs(best)) best = x;
    }
    wave[p] = Math.round(best * 1000) / 1000;
  }
  return { peak: Math.round(peak * 1000) / 1000, rms: Math.round(Math.sqrt(sum / ch.length) * 1000) / 1000, wave };
}

interface Active {
  pluginId: string;
  stream: MediaStream;
  graph: MicGraph | null;
  monitor: boolean;
  recording: boolean;
  ceilingHit: boolean;
  blocks: Float32Array[][];
  frames: number;
  startedAt: number;
  lastLevelAt: number;
  finish: (end: ArmEnd) => void;
}

export function createCartridgeMic(deps: CartridgeMicDeps): CartridgeMic {
  const now = deps.now ?? (() => Date.now());
  let active: Active | null = null;

  /** Release the device and settle the arm stream. Safe to call twice. */
  const close = (a: Active, reason: ArmEnd['reason']): void => {
    if (active === a) active = null;
    for (const t of a.stream.getTracks()) t.stop();
    const g = a.graph;
    a.graph = null;
    if (g) void g.close().catch((err) => console.warn('[cartridge-mic] the audio graph did not close', err));
    a.finish({ reason });
  };

  const owned = (pluginId: string): Active => {
    if (!active || active.pluginId !== pluginId) throw micError('NOT_ARMED');
    return active;
  };

  return {
    async arm(pluginId, opts, sendChunk, signal) {
      if (active) throw micError('MIC_BUSY', active.pluginId === pluginId ? 'already armed' : 'another cartridge holds the microphone');
      if (signal?.aborted) return { reason: 'aborted' };
      let stream: MediaStream;
      try {
        stream = await deps.openMic(`cartridge recording (${pluginId})`, captureConstraints(opts.deviceId));
      } catch (err) {
        throw micError('MIC_FAILED', err instanceof Error ? err.message : String(err));
      }
      // Two arms raced across the await, or the cartridge gave up meanwhile:
      // the device just opened belongs to nobody. Close it.
      if (active || signal?.aborted) {
        for (const t of stream.getTracks()) t.stop();
        if (signal?.aborted) return { reason: 'aborted' };
        throw micError('MIC_BUSY', 'an arm raced this one');
      }

      let finish!: (end: ArmEnd) => void;
      const ended = new Promise<ArmEnd>((resolve) => { finish = resolve; });
      const a: Active = {
        pluginId, stream, graph: null, monitor: opts.monitor === true,
        recording: false, ceilingHit: false, blocks: [], frames: 0,
        startedAt: 0, lastLevelAt: -Infinity, finish,
      };
      active = a;

      const onBuffer = (channels: readonly Float32Array[]): void => {
        if (active !== a || !a.graph) return;
        // The "cut every microphone" lever, an unplugged device: the tracks
        // ended under us. Close instead of streaming silence forever.
        if (a.stream.getTracks().every((t) => t.readyState === 'ended')) { close(a, 'ended'); return; }
        if (a.recording) {
          const maxFrames = MAX_TAKE_SECONDS * a.graph.sampleRate;
          const room = maxFrames - a.frames;
          const take = channels.slice(0, a.graph.channels).map((c) => c.slice(0, Math.max(0, room)));
          const got = take[0]?.length ?? 0;
          if (got > 0) { a.blocks.push(take); a.frames += got; }
          if (a.frames >= maxFrames) {
            a.recording = false;
            a.ceilingHit = true;
            sendChunk(JSON.stringify({ type: 'ceiling', seconds: MAX_TAKE_SECONDS }) + '\n');
          }
        }
        const t = now();
        if (t - a.lastLevelAt >= LEVEL_INTERVAL_MS) {
          a.lastLevelAt = t;
          sendChunk(JSON.stringify({ type: 'level', ...levelOf(channels), recording: a.recording }) + '\n');
        }
      };

      try {
        a.graph = deps.openGraph(stream, { onBuffer, monitor: a.monitor });
      } catch (err) {
        close(a, 'disarmed');
        throw micError('MIC_FAILED', err instanceof Error ? err.message : String(err));
      }
      sendChunk(JSON.stringify({ type: 'armed', sampleRate: a.graph.sampleRate, channels: a.graph.channels }) + '\n');
      signal?.addEventListener('abort', () => close(a, 'aborted'), { once: true });
      return ended;
    },

    disarm(pluginId) {
      if (!active || active.pluginId !== pluginId) return { disarmed: false };
      close(active, 'disarmed');
      return { disarmed: true };
    },

    recordStart(pluginId) {
      const a = owned(pluginId);
      if (a.recording) throw micError('ALREADY_RECORDING');
      a.blocks = [];
      a.frames = 0;
      a.ceilingHit = false;
      a.recording = true;
      a.startedAt = now();
      return { startedAt: a.startedAt, maxSeconds: MAX_TAKE_SECONDS };
    },

    recordStop(pluginId) {
      const a = owned(pluginId);
      // A take the ceiling ended is still waiting for its stop.
      if (!a.recording && !a.ceilingHit) throw micError('NOT_RECORDING');
      a.recording = false;
      const ceilingHit = a.ceilingHit;
      a.ceilingHit = false;
      const blocks = a.blocks;
      const frames = a.frames;
      a.blocks = [];
      a.frames = 0;
      const sampleRate = a.graph?.sampleRate ?? 48_000;
      if (frames < MIN_TAKE_FRAMES) throw micError('NO_SOUND');
      const count = blocks[0]?.length ?? 1;
      const channels: Float32Array[] = [];
      for (let c = 0; c < count; c++) {
        const out = new Float32Array(frames);
        let o = 0;
        for (const b of blocks) { const part = b[c]; if (part) { out.set(part, o); o += part.length; } }
        channels.push(out);
      }
      return { channels, sampleRate, seconds: frames / sampleRate, ceilingHit };
    },

    setMonitor(pluginId, on) {
      const a = owned(pluginId);
      a.monitor = on === true;
      a.graph?.setMonitor(a.monitor);
      return { monitor: a.monitor };
    },

    devices: () => deps.listDevices(),

    status: () => ({ armed: active !== null, recording: active?.recording ?? false }),

    active: () => (active ? { pluginId: active.pluginId } : null),
  };
}

/**
 * The production graph: the microphone into a ScriptProcessor that reads
 * every channel, through a muted sink (a ScriptProcessor only runs while
 * connected), plus a monitor gain to the speakers, off unless asked.
 * Same shape as the Recorder's `musicCapture`, which this app already ships.
 *
 * ⛔ Not seen running in a test: jsdom has no Web Audio.
 */
export function webAudioMicGraph(stream: MediaStream, opts: MicGraphOptions): MicGraph {
  const AudioCtx: typeof AudioContext =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx({ latencyHint: 'interactive' });
  const reported = stream.getAudioTracks()[0]?.getSettings?.().channelCount;
  const channels = reported === 1 ? 1 : 2;
  // A context born suspended never calls onaudioprocess (pcmCapture, 2026-10-05).
  if (ctx.state === 'suspended') {
    void ctx.resume().catch((err) => console.warn('[cartridge-mic] audio context resume failed: no level will arrive', err));
  }
  const src = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(2048, channels, channels);
  const muteSink = ctx.createGain();
  muteSink.gain.value = 0;
  const monitor = ctx.createGain();
  monitor.gain.value = opts.monitor ? 0.8 : 0;

  processor.onaudioprocess = (e) => {
    const data: Float32Array[] = [];
    for (let c = 0; c < channels; c++) data.push(e.inputBuffer.getChannelData(c));
    opts.onBuffer(data);
    for (let c = 0; c < e.outputBuffer.numberOfChannels; c++) e.outputBuffer.getChannelData(c).fill(0);
  };
  src.connect(processor);
  processor.connect(muteSink);
  muteSink.connect(ctx.destination);
  src.connect(monitor);
  monitor.connect(ctx.destination);

  let closed = false;
  return {
    sampleRate: Math.round(ctx.sampleRate),
    channels,
    setMonitor(on) {
      if (closed) return;
      monitor.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.02);
    },
    async close() {
      if (closed) return;
      closed = true;
      processor.onaudioprocess = null;
      try { processor.disconnect(); src.disconnect(); muteSink.disconnect(); monitor.disconnect(); } catch (err) { console.warn('[cartridge-mic] a node was already disconnected', err); }
      await ctx.close();
    },
  };
}
