/**
 * Shared Web Audio loader + Bass/Groove Backing Track Engine (`M1`) for MnemoMascots.
 * Loads real CC0-1.0 studio audio samples (or custom user tracks), extracts waveform peaks,
 * plays synced looping groove audio with real-time voice ducking, and muxes automated stems into WebM exports.
 *
 * @module mascot-lib/musicAudio
 */

import { clamp } from './motion.mjs';

export const MUSIC_TRACKS = [
  { id: 'none', label: 'Aucune musique', bpm: 0, mood: 'Silence', url: '' },
  { id: 'bass-cartoon', label: 'Slap Bass Cartoon', bpm: 118, mood: 'Basse slap & groove', url: './audio/music/bass-cartoon.ogg' },
  { id: 'funk-groove', label: 'Funk Bass & Drums', bpm: 110, mood: 'Basse funk & punch', url: './audio/music/funk-groove.ogg' },
  { id: 'lofi-bass', label: 'Lo-Fi Sub Bass', bpm: 85, mood: 'Chill & sub basse', url: './audio/music/lofi-bass.ogg' },
  { id: 'jazz-walking', label: 'Walking Bass Jazz', bpm: 124, mood: 'Contrebasse malicieuse', url: './audio/music/jazz-walking.ogg' },
  { id: 'electro-bass', label: 'Electro Synth Bass', bpm: 125, mood: 'Synthé basse club', url: './audio/music/electro-bass.ogg' },
  { id: 'arcade-loop', label: 'Arcade Cartoon', bpm: 130, mood: 'Boucle jeu rétro', url: './audio/music/arcade-loop.ogg' },
];

export const MUSIC_TRACK_IDS = MUSIC_TRACKS.map((m) => m.id);

export function normalizeMusicTrack(raw = {}) {
  const trackId = typeof raw?.trackId === 'string' && raw.trackId.trim() ? raw.trackId.trim() : 'none';
  const rawVol = Number(raw?.volume);
  const volume = Number.isFinite(rawVol) ? clamp(Math.round(rawVol * 100) / 100, 0, 1.2) : 0.38;
  return {
    trackId,
    volume,
    duckUnderVoice: raw?.duckUnderVoice !== false,
    muted: Boolean(raw?.muted),
  };
}

/** Level of each sound track before the clips' own volumes: the montage's mixer. */
export const DEFAULT_MIX = Object.freeze({ voice: 1, fx: 0.8 });
const MIX_MAX = 1.5;

function mixLevel(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) ? clamp(Math.round(n * 100) / 100, 0, MIX_MAX) : fallback;
}

/** Normalizes a montage's mixer: voice and FX track levels, 0 to 1.5 (1 = as recorded). */
export function normalizeMix(raw = {}) {
  return {
    voice: mixLevel(raw?.voice, DEFAULT_MIX.voice),
    fx: mixLevel(raw?.fx, DEFAULT_MIX.fx),
  };
}

/**
 * A level bus ending in a limiter: what goes through it never passes about -3 dBFS, so a loud
 * sample or several sounds at once cannot reach the speakers at full scale.
 * Returns `{ input, setLevel }`; `input` is where sources connect.
 */
export function createSpeakerGuard(audioCtx, destination = audioCtx?.destination) {
  if (!audioCtx || typeof audioCtx.createGain !== 'function' || !destination) return null;
  const input = audioCtx.createGain();
  let tail = input;
  if (typeof audioCtx.createDynamicsCompressor === 'function') {
    const limiter = audioCtx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    input.connect(limiter);
    tail = limiter;
  }
  tail.connect(destination);
  return {
    input,
    setLevel(level) {
      const v = clamp(Number(level) || 0, 0, MIX_MAX);
      if (Math.abs(input.gain.value - v) > 0.001) input.gain.value = v;
    },
  };
}

const decodedUrlCache = new WeakMap();
const inflightUrlCache = new WeakMap();

/**
 * Fetches and decodes any relative audio URL once per AudioContext.
 * Returns null cleanly in headless/offline environments where fetch or AudioContext is unavailable.
 */
export async function loadDecodedAudioUrl(audioCtx, url) {
  if (!audioCtx || !url || typeof fetch !== 'function' || typeof audioCtx.decodeAudioData !== 'function') {
    return null;
  }
  let perCtx = decodedUrlCache.get(audioCtx);
  if (!perCtx) {
    perCtx = new Map();
    decodedUrlCache.set(audioCtx, perCtx);
  }
  if (perCtx.has(url)) return perCtx.get(url);

  let pending = inflightUrlCache.get(audioCtx);
  if (!pending) {
    pending = new Map();
    inflightUrlCache.set(audioCtx, pending);
  }
  if (pending.has(url)) return pending.get(url);

  const task = (async () => {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const arr = await resp.arrayBuffer();
      const buf = await audioCtx.decodeAudioData(arr);
      perCtx.set(url, buf);
      return buf;
    } catch (err) {
      console.debug('[mascot-audio] sample load skipped:', url, err);
      return null;
    } finally {
      pending.delete(url);
    }
  })();

  pending.set(url, task);
  return task;
}

export function getCachedDecodedAudioUrl(audioCtx, url) {
  if (!audioCtx || !url) return null;
  return decodedUrlCache.get(audioCtx)?.get(url) ?? null;
}

/**
 * Extracts normalized waveform peak bars `[0..1]` across an AudioBuffer.
 */
export function extractAudioPeaks(audioBuffer, buckets = 96) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function' || audioBuffer.length <= 0) {
    return [];
  }
  const ch = audioBuffer.getChannelData(0);
  const step = Math.max(1, Math.floor(ch.length / buckets));
  const peaks = [];
  for (let i = 0; i < buckets; i++) {
    const start = i * step;
    const end = Math.min(ch.length, start + step);
    let max = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(ch[j] || 0);
      if (v > max) max = v;
    }
    peaks.push(Math.min(1, max));
  }
  return peaks;
}

export async function preloadMusicTrack(audioCtx, trackId, basePath = './audio/music') {
  if (!trackId || trackId === 'none' || trackId === '__custom__') return null;
  const meta = MUSIC_TRACKS.find((m) => m.id === trackId);
  const url = meta?.url ? meta.url.replace('./audio/music', basePath) : `${basePath}/${trackId}.ogg`;
  const buffer = await loadDecodedAudioUrl(audioCtx, url);
  if (!buffer) return null;
  return { buffer, peaks: extractAudioPeaks(buffer, 96) };
}

/**
 * Computes merged speech intervals `[start, end]` where character voices play.
 */
function collectDialogueIntervals(timeline) {
  const spans = [];
  for (const tr of timeline?.tracks ?? []) {
    for (const c of tr?.clips ?? []) {
      const hasSpeech = Boolean((c.caption && c.caption.trim()) || (c.voiceEnvelope && c.voiceEnvelope.length > 0));
      if (!hasSpeech) continue;
      const start = Math.max(0, Number(c.start) || 0);
      const dur = Math.max(0.1, Number(c.voiceDuration) || Number(c.duration) || 0);
      spans.push([start, start + dur]);
    }
  }
  if (spans.length === 0) return [];
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [spans[0]];
  for (let i = 1; i < spans.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = spans[i];
    if (cur[0] <= prev[1] + 0.25) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

/**
 * Schedules a normalized looping backing music/bass track into an export AudioContext destination
 * with time-automated smooth gain ducking underneath character dialogue clips.
 */
export function scheduleExportMusicAudio(exportAudioCtx, destination, timeline, musicBuffer) {
  const music = normalizeMusicTrack(timeline?.music);
  if (!exportAudioCtx || !destination || !musicBuffer || music.muted || music.trackId === 'none' || music.volume <= 0.005) {
    return false;
  }

  const total = Math.max(0.4, Number(timeline?.totalDuration) || 4);
  const t0 = exportAudioCtx.currentTime;
  const src = exportAudioCtx.createBufferSource();
  src.buffer = musicBuffer;
  src.loop = true;

  const gain = exportAudioCtx.createGain();
  const baseVol = clamp(music.volume, 0, 1.2);
  const duckVol = baseVol * 0.34;
  gain.gain.setValueAtTime(baseVol, t0);

  if (music.duckUnderVoice) {
    const spans = collectDialogueIntervals(timeline);
    for (const [s, e] of spans) {
      const duckStart = Math.max(0, s - 0.08);
      const duckEnd = Math.min(total, e + 0.12);
      if (duckEnd <= duckStart) continue;
      gain.gain.setValueAtTime(baseVol, t0 + Math.max(0, duckStart - 0.04));
      gain.gain.linearRampToValueAtTime(duckVol, t0 + duckStart + 0.08);
      gain.gain.setValueAtTime(duckVol, t0 + Math.max(duckStart + 0.08, duckEnd - 0.06));
      gain.gain.linearRampToValueAtTime(baseVol, t0 + duckEnd + 0.12);
    }
  }

  // Gentle end fade-out for exported clips
  const fadeOutStart = Math.max(0, total - 0.2);
  gain.gain.setValueAtTime(baseVol, t0 + fadeOutStart);
  gain.gain.linearRampToValueAtTime(0, t0 + total);

  src.connect(gain);
  gain.connect(destination);
  src.start(t0, 0, total);
  return true;
}

/**
 * Stateful live backing-track player with automatic voice ducking & seamless looping.
 */
export function createMusicPlayer() {
  let ctx = null;
  let active = null; // { trackId, source, gain }
  let customBuffer = null;
  let lastTrackRequested = '';
  let lastT = 0;
  let previewTimer = 0;
  let guard = null;

  function ensureContext() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (typeof Ctx !== 'function') return null;
    if (!ctx || ctx.state === 'closed') {
      ctx = new Ctx();
      guard = createSpeakerGuard(ctx);
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch((err) => {
        console.debug('[mascot-music] waiting for user gesture before resume:', err);
      });
    }
    return ctx;
  }

  function stop() {
    if (previewTimer) {
      clearTimeout(previewTimer);
      previewTimer = 0;
    }
    if (!active) return;
    try {
      active.source.stop();
      active.source.disconnect();
      active.gain.disconnect();
    } catch (err) {
      console.debug('[mascot-music] stop cleanup note:', err);
    }
    active = null;
  }

  function resolveBuffer(c, trackId) {
    if (!c || !trackId || trackId === 'none') return null;
    if (trackId === '__custom__') return customBuffer;
    const meta = MUSIC_TRACKS.find((m) => m.id === trackId);
    if (!meta?.url) return null;
    const cached = getCachedDecodedAudioUrl(c, meta.url);
    if (!cached && lastTrackRequested !== trackId) {
      lastTrackRequested = trackId;
      void preloadMusicTrack(c, trackId);
    }
    return cached;
  }

  function startTrack(c, trackId, offsetSec, volume) {
    if (!c || c.state !== 'running') return;
    const buf = resolveBuffer(c, trackId);
    if (!buf || buf.duration <= 0.1) return;

    try {
      stop();
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = c.createGain();
      gain.gain.value = clamp(volume, 0, 1.2);
      src.connect(gain);
      gain.connect(guard?.input ?? c.destination);
      const offset = ((offsetSec % buf.duration) + buf.duration) % buf.duration;
      src.start(0, offset);
      active = { trackId, source: src, gain };
    } catch (err) {
      console.warn('[mascot-music] playback start failed:', err);
    }
  }

  return {
    unlock() {
      return ensureContext();
    },

    stop,

    async loadTrack(trackId) {
      const c = ensureContext();
      if (!c) return null;
      if (trackId === '__custom__' && customBuffer) {
        return { buffer: customBuffer, peaks: extractAudioPeaks(customBuffer, 96) };
      }
      return preloadMusicTrack(c, trackId);
    },

    setCustomBuffer(buf) {
      customBuffer = buf || null;
    },

    getCustomBuffer() {
      return customBuffer;
    },

    sync(rawMusic, playing, currentT, isDialogueActive = false) {
      const music = normalizeMusicTrack(rawMusic);
      if (!playing || music.muted || music.trackId === 'none' || music.volume <= 0.005) {
        stop();
        lastT = currentT;
        return;
      }
      const c = ensureContext();
      if (!c || c.state !== 'running') {
        lastT = currentT;
        return;
      }

      const targetVol = isDialogueActive && music.duckUnderVoice ? music.volume * 0.34 : music.volume;
      const jumped = currentT < lastT || Math.abs(currentT - lastT) > 0.35;
      lastT = currentT;

      if (!active || active.trackId !== music.trackId || jumped) {
        startTrack(c, music.trackId, currentT, targetVol);
        return;
      }

      active.gain.gain.setTargetAtTime(targetVol, c.currentTime, 0.07);
    },

    async preview(trackId, volume = 0.38) {
      const c = ensureContext();
      if (!c || !trackId || trackId === 'none') {
        stop();
        return;
      }
      if (c.state === 'suspended') {
        try {
          await c.resume();
        } catch {
          return;
        }
      }
      if (trackId !== '__custom__') {
        await preloadMusicTrack(c, trackId);
      }
      startTrack(c, trackId, 0, volume);
      previewTimer = setTimeout(() => {
        stop();
      }, 4500);
    },

    dispose() {
      stop();
      customBuffer = null;
      if (ctx && ctx.state !== 'closed') {
        ctx.close().catch((err) => {
          console.warn('[mascot-music] close audio context failed:', err);
        });
      }
      ctx = null;
    },
  };
}
