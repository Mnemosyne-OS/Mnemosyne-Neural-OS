// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * forgeAudio — what the voice studio draws and plays from a take (doc 181 §10):
 * the take's own waveform, read from its PCM, and a player whose analyser
 * feeds the stage while it plays. Nothing on the stage moves on invented
 * data: a waveform is the take's samples, a spectrum is the playing audio.
 *
 * @module widgets/avatarStudio/forgeAudio
 */

/** The PCM of a 16-bit WAV (any channel count: the first channel is read). Null when it is not one. */
export function wavPcm16(bytes: Uint8Array): { samples: Int16Array; rate: number; channels: number } | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let rate = 0; let channels = 0; let bits = 0; let off = 12;
  while (off + 8 <= bytes.length) {
    const id = tag(off); const size = v.getUint32(off + 4, true);
    if (id === 'fmt ' && off + 24 <= bytes.length) { channels = v.getUint16(off + 10, true); rate = v.getUint32(off + 12, true); bits = v.getUint16(off + 22, true); }
    if (id === 'data') {
      if (bits !== 16 || !channels || !rate) return null;
      const start = off + 8;
      const end = size > 0 && size !== 0xffffffff ? Math.min(bytes.length, start + size) : bytes.length;
      const frames = Math.floor((end - start) / (2 * channels));
      const samples = new Int16Array(frames);
      for (let i = 0; i < frames; i++) samples[i] = v.getInt16(start + i * 2 * channels, true);
      return { samples, rate, channels };
    }
    off += 8 + size + (size % 2);
  }
  return null;
}

/** The bytes of a take as main sends it (a base64 WAV), for the RIFF reader and the decoder. */
export function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The take's envelope in `buckets` bars, 0..1: the loudest sample of each
 * slice, scaled to the loudest of the take so a quiet voice still draws.
 * Empty when there is no audio. Pure.
 */
export function wavPeaks(b64: string, buckets: number): Float32Array {
  const pcm = b64 ? wavPcm16(base64Bytes(b64)) : null;
  const out = new Float32Array(Math.max(0, buckets));
  if (!pcm || pcm.samples.length === 0 || buckets <= 0) return out;
  const per = pcm.samples.length / buckets;
  let top = 0;
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    const from = Math.floor(b * per); const to = Math.min(pcm.samples.length, Math.floor((b + 1) * per));
    for (let i = from; i < to; i++) { const a = Math.abs(pcm.samples[i] ?? 0); if (a > m) m = a; }
    out[b] = m; if (m > top) top = m;
  }
  if (top > 0) for (let b = 0; b < buckets; b++) out[b] = (out[b] ?? 0) / top;
  return out;
}

/**
 * Plays one take at a time through an analyser the stage reads. The context
 * is created on the first play (a click) and closed by `dispose`, which the
 * owner calls on unmount. A play still decoding when another starts, or when
 * the owner is gone, never starts: only the last asked plays, and nothing
 * plays after `dispose`.
 */
export class ForgePlayer {
  private ctx: AudioContext | null = null;
  private src: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private duration = 0;
  /** Bumped by every play, stop and dispose: a decode that returns to an older number is dropped. */
  private turn = 0;
  private disposed = false;
  /** The analyser of the take playing now, or null. */
  analyser: AnalyserNode | null = null;
  /** The id of the take playing now, or null. */
  playing: string | null = null;

  constructor(private readonly onChange: (playing: string | null) => void) {}

  /** Play `b64` under `id`; stops whatever played. Resolves when it starts, or when a later call took its place. */
  async play(id: string, b64: string): Promise<void> {
    if (this.disposed) return;
    this.stop();
    const turn = ++this.turn;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) throw new Error('NO_AUDIO_CONTEXT');
    this.ctx ??= new Ctx();
    const ctx = this.ctx;
    if (ctx.state === 'suspended') await ctx.resume();
    const bytes = base64Bytes(b64);
    const buf = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    if (turn !== this.turn || this.disposed || ctx !== this.ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const an = ctx.createAnalyser();
    an.fftSize = 512; an.smoothingTimeConstant = 0.72;
    src.connect(an); an.connect(ctx.destination);
    src.onended = () => { if (this.src === src) { this.src = null; this.analyser = null; this.playing = null; this.onChange(null); } };
    this.src = src; this.analyser = an; this.playing = id;
    this.duration = buf.duration; this.startedAt = ctx.currentTime;
    src.start();
    this.onChange(id);
  }

  /** Where the playing take is, 0..1, or null when nothing plays. */
  progress(): number | null {
    if (!this.ctx || !this.src || this.duration <= 0) return null;
    return Math.min(1, (this.ctx.currentTime - this.startedAt) / this.duration);
  }

  /** Stop the take playing, and drop a play still decoding. */
  stop(): void {
    this.turn += 1;
    const s = this.src;
    this.src = null; this.analyser = null;
    if (s) {
      try { s.stop(); } catch (err) { console.warn('[forge] stop of a take that had ended:', err); }
      this.playing = null; this.onChange(null);
    }
  }

  /**
   * The owner mounted (again): plays are accepted. StrictMode unmounts and
   * remounts every effect once in development, so an owner that disposes in
   * its cleanup calls this in the same effect's body.
   */
  revive(): void {
    this.disposed = false;
  }

  /** The owner is gone: stop, close the audio context, and refuse every play until `revive`. */
  dispose(): void {
    this.disposed = true;
    this.stop();
    const ctx = this.ctx; this.ctx = null;
    if (ctx) void ctx.close().catch((err: unknown) => console.warn('[forge] audio context close failed:', err));
  }
}
