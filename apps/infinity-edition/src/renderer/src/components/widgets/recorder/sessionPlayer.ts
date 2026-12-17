// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sessionPlayer — plays a whole recording, one player for the whole Recorder.
 *
 * A module store rather than a hook: the list row, the open recording and the
 * transcript all show the SAME player, and starting one recording stops the
 * other. Components read it through `useSyncExternalStore`
 * (`subscribe` / `getSnapshot`) and keep it alive with `retain()`.
 *
 * The audio comes in one-minute slices through the `recorder:excerpt` door
 * (see sessionPlayerModel): the slice under the playhead is decoded and
 * scheduled, the next one is fetched as soon as the current one starts, so a
 * minute of audio covers the fetch of the next. Both tracks of a conversation
 * are scheduled at the same instant, which is the mix.
 *
 * 🚨 Nothing outlives its last viewer (rule 10): when the last retained
 * component unmounts, sources stop and the AudioContext is closed. The release
 * waits one tick, so going from the list to the open recording (one unmounts,
 * the other mounts) does not cut the audio.
 *
 * @module widgets/recorder/sessionPlayer
 */
import {
  SLICE_MS, clampPosition, levelFromBytes, playableDurationMs, playableTracks, playheadMs,
  sliceIndexAt, sliceStartMs, type PlayerTrack,
} from './sessionPlayerModel';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import type { OwnedBytes } from '../../../../../shared/lib/ownedBuffer';

/** Rule 9: reading and decoding a local slice is fast or it is broken. */
const SLICE_TIMEOUT_MS = 15_000;
/** Rule 9 again: an audio engine that will not start must say so, not spin. */
const RESUME_TIMEOUT_MS = 5_000;
/**
 * How long the player waits, once its last viewer is gone, before it stops.
 * Opening a row hands the sound from the list to the open recording, whose
 * panel is a lazy chunk: the first time, it mounts only after that chunk has
 * loaded, and a shorter wait cut the audio in the hand-over.
 */
const RELEASE_GRACE_MS = 1_500;
/** How far ahead of "now" a source is started, so it never starts in the past. */
const LEAD_S = 0.05;
/** The playhead refresh while playing. Ten a second is enough for a clock. */
const TICK_MS = 100;
/** Slices kept decoded. The current one, the next, and the one just left. */
const CACHE_SLICES = 3;

export type PlayerState = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';

export interface PlayerSnapshot {
  /** The recording this player is on, or null. */
  sessionId: string | null;
  state: PlayerState;
  positionMs: number;
  /** Null when no track has a measured duration. */
  durationMs: number | null;
  /** Why the last attempt produced no sound. */
  error: string | null;
}

export interface PlayableSession {
  id: string;
  tracks: Partial<Record<PlayerTrack, { durationMs: number } | undefined>>;
}

interface SliceAudio {
  buffers: AudioBuffer[];
  /** 0 = past the end of every track. */
  durationMs: number;
}

const IDLE: PlayerSnapshot = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };

let snap: PlayerSnapshot = IDLE;
const listeners = new Set<() => void>();

let ctx: AudioContext | null = null;
let gain: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let levelBuf: OwnedBytes | null = null;

let current: { id: string; tracks: PlayerTrack[] } | null = null;
/** Bumped by every start, pause, seek and stop: an answer for an older ticket is dropped. */
let ticket = 0;
let sources: AudioBufferSourceNode[] = [];
let anchor = { ctxTime: 0, posMs: 0 };
let scheduledUntilMs = 0;
/** Where the recording ends, once a short or empty slice has said so. */
let endMs: number | null = null;
/** The slice to fetch once the playhead reaches the start of the one before it. */
let pendingNext: number | null = null;
let tick: ReturnType<typeof setInterval> | null = null;
const cache = new Map<number, Promise<SliceAudio>>();

let holders = 0;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;

function emit(patch: Partial<PlayerSnapshot>): void {
  snap = { ...snap, ...patch };
  for (const l of listeners) l();
}

/** `useSyncExternalStore`'s subscribe: called on every change of the snapshot. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The current state. A new object on every change, the same one between. */
export function getSnapshot(): PlayerSnapshot {
  return snap;
}

/** The voice level of what is playing right now, 0..1. 0 when nothing plays. */
export function getLevel(): number {
  if (!analyser || snap.state !== 'playing') return 0;
  if (!levelBuf || levelBuf.length !== analyser.fftSize) levelBuf = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(levelBuf);
  return levelFromBytes(levelBuf);
}

function ensureContext(): AudioContext {
  if (ctx) return ctx;
  ctx = new AudioContext();
  gain = ctx.createGain();
  analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  gain.connect(analyser);
  analyser.connect(ctx.destination);
  return ctx;
}

function stopSources(): void {
  for (const s of sources) {
    s.onended = null;
    try { s.stop(); } catch (err) {
      // Every source is started when it is made, so this is not expected.
      console.warn('[RECORDER] a playing slice would not stop:', err);
    }
    s.disconnect();
  }
  sources = [];
}

function stopTick(): void {
  if (tick !== null) { clearInterval(tick); tick = null; }
}

async function fetchSlice(id: string, tracks: PlayerTrack[], index: number): Promise<SliceAudio> {
  const c = ensureContext();
  const fromMs = sliceStartMs(index);
  const buffers = await Promise.all(tracks.map(async (track) => {
    const res = await withDeadlineCode(window.mnemo.recorder.excerpt(id, track, fromMs, SLICE_MS), 'SLICE_TIMEOUT', SLICE_TIMEOUT_MS);
    if (!res.success || !res.data) throw new Error(res.error ?? 'SLICE_FAILED');
    // 🎭 A header with no samples is the end of that track, not a failure.
    if (res.data.wav.byteLength <= 44) return null;
    // decodeAudioData detaches what it is given; the copy keeps the IPC buffer intact.
    return withDeadlineCode(c.decodeAudioData(res.data.wav.slice(0)), 'DECODE_TIMEOUT', SLICE_TIMEOUT_MS);
  }));
  const kept = buffers.filter((b): b is AudioBuffer => b !== null);
  const durationMs = kept.reduce((m, b) => Math.max(m, b.duration * 1000), 0);
  return { buffers: kept, durationMs };
}

function getSlice(index: number): Promise<SliceAudio> {
  const hit = cache.get(index);
  if (hit) return hit;
  if (!current) return Promise.reject(new Error('NO_SESSION'));
  const p = fetchSlice(current.id, current.tracks, index);
  // A failed fetch is never kept: the next attempt must ask again.
  p.catch(() => { if (cache.get(index) === p) cache.delete(index); });
  cache.set(index, p);
  for (const k of [...cache.keys()]) {
    if (cache.size <= CACHE_SLICES) break;
    if (k !== index && k !== index - 1) cache.delete(k);
  }
  return p;
}

function schedule(slice: SliceAudio, when: number, offsetMs: number): void {
  const c = ctx;
  const out = gain;
  if (!c || !out) return;
  for (const buffer of slice.buffers) {
    const offset = offsetMs / 1000;
    if (offset >= buffer.duration) continue;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    src.onended = () => { sources = sources.filter(s => s !== src); };
    src.start(when, offset);
    sources.push(src);
  }
}

function fail(err: unknown): void {
  stopSources();
  stopTick();
  emit({ state: 'error', error: err instanceof Error ? err.message : String(err) });
}

function onTick(): void {
  if (!ctx) return;
  const head = playheadMs(anchor, ctx.currentTime, scheduledUntilMs);
  if (endMs !== null && head >= endMs - 20) {
    ticket += 1;
    stopSources();
    stopTick();
    emit({ state: 'ended', positionMs: endMs });
    return;
  }
  if (pendingNext !== null && head >= sliceStartMs(pendingNext - 1)) {
    const next = pendingNext;
    pendingNext = null;
    queue(next, ticket);
  }
  // The audio ran out before the next minute arrived: say so, do not pretend.
  const starved = head >= scheduledUntilMs - 1 && endMs === null;
  emit({ positionMs: head, state: starved ? 'loading' : 'playing' });
}

function startTick(): void {
  stopTick();
  tick = setInterval(onTick, TICK_MS);
}

function queue(index: number, mine: number): void {
  getSlice(index).then((slice) => {
    if (mine !== ticket || !ctx) return;
    const start = sliceStartMs(index);
    if (slice.durationMs === 0) { endMs = start; return; }
    let when = anchor.ctxTime + (start - anchor.posMs) / 1000;
    if (when < ctx.currentTime + 0.01) {
      // Late: the previous minute already finished. Start now and re-anchor,
      // so the playhead names the audio that is actually heard.
      when = ctx.currentTime + LEAD_S;
      anchor = { ctxTime: when, posMs: start };
    }
    schedule(slice, when, 0);
    scheduledUntilMs = start + slice.durationMs;
    if (slice.durationMs < SLICE_MS - 1) endMs = scheduledUntilMs;
    else pendingNext = index + 1;
  }, (err) => { if (mine === ticket) fail(err); });
}

async function startAt(posMs: number): Promise<void> {
  ticket += 1;
  const mine = ticket;
  stopSources();
  stopTick();
  pendingNext = null;
  emit({ state: 'loading', positionMs: posMs, error: null });
  try {
    // Inside the try: an engine that cannot make a context is a failure the
    // bar says, never an unhandled rejection under a spinning button.
    const c = ensureContext();
    // A context made outside a gesture starts suspended (autoplay policy).
    if (c.state === 'suspended') await withDeadlineCode(c.resume(), 'AUDIO_RESUME_TIMEOUT', RESUME_TIMEOUT_MS);
    const index = sliceIndexAt(posMs);
    const offset = posMs - sliceStartMs(index);
    const slice = await getSlice(index);
    if (mine !== ticket) return;
    if (slice.durationMs === 0 || offset >= slice.durationMs) {
      endMs = sliceStartMs(index) + slice.durationMs;
      emit({ state: 'ended', positionMs: snap.durationMs ?? posMs });
      return;
    }
    const when = c.currentTime + LEAD_S;
    schedule(slice, when, offset);
    anchor = { ctxTime: when, posMs };
    scheduledUntilMs = sliceStartMs(index) + slice.durationMs;
    if (slice.durationMs < SLICE_MS - 1) endMs = scheduledUntilMs;
    else pendingNext = index + 1;
    emit({ state: 'playing' });
    startTick();
  } catch (err) {
    if (mine === ticket) fail(err);
  }
}

/**
 * Play a recording: from `fromMs` when given, else from where this player
 * stopped on it, else from the start. Another recording playing is stopped.
 */
export function play(session: PlayableSession, fromMs?: number): void {
  if (snap.sessionId !== session.id || !current) {
    stop();
    current = { id: session.id, tracks: playableTracks(session.tracks) };
    cache.clear();
    endMs = null;
    emit({ sessionId: session.id, durationMs: playableDurationMs(session.tracks), positionMs: 0 });
  }
  if (current.tracks.length === 0) {
    emit({ state: 'error', error: 'NO_TRACK' });
    return;
  }
  const from = fromMs ?? (snap.state === 'ended' ? 0 : snap.positionMs);
  void startAt(clampPosition(from, snap.durationMs));
}

/** Stop the sound and keep the place. */
export function pause(): void {
  if (snap.state !== 'playing' && snap.state !== 'loading') return;
  const head = ctx ? playheadMs(anchor, ctx.currentTime, scheduledUntilMs) : snap.positionMs;
  ticket += 1;
  stopSources();
  stopTick();
  pendingNext = null;
  emit({ state: 'paused', positionMs: snap.state === 'loading' ? snap.positionMs : head });
}

/** Move the playhead. Playing keeps playing from there; anything else waits there. */
export function seek(session: PlayableSession, ms: number): void {
  if (snap.sessionId !== session.id) {
    play(session, ms);
    pause();
    emit({ positionMs: clampPosition(ms, snap.durationMs) });
    return;
  }
  const pos = clampPosition(ms, snap.durationMs);
  if (snap.state === 'playing' || snap.state === 'loading') { void startAt(pos); return; }
  ticket += 1;
  // Moving the playhead after an end or a failure is a fresh start from there:
  // never an « error » state left standing with no error to show.
  emit({ positionMs: pos, state: 'paused', error: null });
}

/** Stop everything and forget the recording. */
export function stop(): void {
  ticket += 1;
  stopSources();
  stopTick();
  pendingNext = null;
  current = null;
  cache.clear();
  endMs = null;
  scheduledUntilMs = 0;
  emit({ ...IDLE });
}

/**
 * Keep the player alive while a component shows it. Returns the release.
 * The last release closes the audio context one tick later, unless somebody
 * took it back in between.
 */
export function retain(): () => void {
  holders += 1;
  if (releaseTimer !== null) { clearTimeout(releaseTimer); releaseTimer = null; }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders > 0) return;
    releaseTimer = setTimeout(() => {
      releaseTimer = null;
      if (holders > 0) return;
      stop();
      const c = ctx;
      ctx = null; gain = null; analyser = null; levelBuf = null;
      if (c) void c.close().catch((err: unknown) => console.warn('[RECORDER] audio context close failed:', err));
    }, RELEASE_GRACE_MS);
  };
}
