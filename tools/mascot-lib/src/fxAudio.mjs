/**
 * FX Sound Engine for MnemoMascots scenarios.
 * Prefers real CC0-1.0 studio audio samples (`audio/sfx/*.ogg` from GitHub) in browser/WebAudio,
 * and falls back seamlessly to deterministic PCM synthesis (`synthesizeFxPcm`) offline or in Node tests.
 *
 * @module mascot-lib/fxAudio
 */

import { clamp } from './motion.mjs';
import { createSpeakerGuard, getCachedDecodedAudioUrl, loadDecodedAudioUrl } from './musicAudio.mjs';

export const SFX_ASSET_IDS = ['explosion', 'rain', 'sun', 'lightning', 'fire', 'snow', 'sparkles', 'matrix'];
const ONE_SHOT_FX = new Set(['explosion', 'lightning', 'sparkles']);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFromId(id) {
  let h = 2166136261;
  const s = String(id || 'fx');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function fillWhiteNoise(n, rand) {
  const arr = new Float32Array(n);
  for (let i = 0; i < n; i++) arr[i] = rand() * 2 - 1;
  return arr;
}

function lowPassInPlace(samples, sampleRate, cutoffHz) {
  const rc = 1 / (2 * Math.PI * Math.max(20, cutoffHz));
  const dt = 1 / sampleRate;
  const alpha = dt / (rc + dt);
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    prev += alpha * (samples[i] - prev);
    samples[i] = prev;
  }
  return samples;
}

const FX_SYNTHS = {
  explosion(out, sr, dur, rand) {
    const n = out.length;
    const blastT = dur * 0.34;
    const rawNoise = fillWhiteNoise(n, rand);
    const rumble = Float32Array.from(rawNoise);
    lowPassInPlace(rumble, sr, 210);
    const hiss = Float32Array.from(rawNoise);
    lowPassInPlace(hiss, sr, 2400);

    let subPhase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const p = t / dur;
      if (p < 0.34) {
        // Bomb fuse sizzle + accelerating countdown ticks
        const fuseEnv = 0.08 + 0.14 * (p / 0.34);
        const tickPeriod = Math.max(0.11, 0.24 - 0.12 * (p / 0.34));
        const inTick = (t % tickPeriod) < 0.024;
        const tick = inTick ? Math.sin(2 * Math.PI * (880 + 360 * (p / 0.34)) * t) * 0.22 : 0;
        out[i] = hiss[i] * fuseEnv + tick;
      } else {
        // Ignition sub-bass drop + wide blast shockwave
        const bt = t - blastT;
        const remain = Math.max(0.2, dur - blastT);
        const env = Math.exp((-4.4 * bt) / remain);
        const attack = Math.min(1, bt / 0.012);
        const freq = 26 + 96 * Math.exp(-9 * bt);
        subPhase += (2 * Math.PI * freq) / sr;
        const boom = Math.sin(subPhase) * Math.exp(-3.1 * bt) * 0.85;
        const blast = (rumble[i] * 1.65 + hiss[i] * 0.65) * env * attack;
        const crackle = rand() > 0.996 ? (rand() * 2 - 1) * env * 0.35 : 0;
        out[i] = boom + blast + crackle;
      }
    }
  },

  rain(out, sr, dur, rand) {
    const n = out.length;
    const bed = fillWhiteNoise(n, rand);
    lowPassInPlace(bed, sr, 1550);
    const rumble = fillWhiteNoise(n, rand);
    lowPassInPlace(rumble, sr, 130);

    for (let i = 0; i < n; i++) {
      const p = (i / sr) / dur;
      const patter = bed[i] * 0.42;
      const dropPop = rand() > 0.993 ? (rand() * 2 - 1) * 0.22 : 0;
      const thunderEnv = p > 0.28 && p < 0.92 ? Math.sin(((p - 0.28) / 0.64) * Math.PI) : 0;
      const thunder = rumble[i] * 1.4 * thunderEnv;
      out[i] = patter + dropPop + thunder;
    }
  },

  sun(out, sr, dur, rand) {
    const n = out.length;
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    const breeze = fillWhiteNoise(n, rand);
    lowPassInPlace(breeze, sr, 420);

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const p = t / dur;
      const padEnv = Math.sin(Math.PI * p) * 0.14;
      const warmPad = (Math.sin(2 * Math.PI * 261.63 * t) + 0.65 * Math.sin(2 * Math.PI * 392 * t)) * padEnv;
      let chime = 0;
      for (let k = 0; k < notes.length; k++) {
        const nt = k * (dur * 0.17);
        if (t >= nt) {
          const dt = t - nt;
          chime += Math.sin(2 * Math.PI * notes[k] * dt) * Math.exp(-3.4 * dt) * 0.16;
        }
      }
      out[i] = warmPad + chime + breeze[i] * 0.12;
    }
  },

  lightning(out, sr, dur, rand) {
    const n = out.length;
    const snap = fillWhiteNoise(n, rand);
    lowPassInPlace(snap, sr, 3200);
    const rumble = fillWhiteNoise(n, rand);
    lowPassInPlace(rumble, sr, 160);
    const boltT = dur * 0.15;

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const p = t / dur;
      if (p < 0.14) {
        out[i] = snap[i] * 0.08;
      } else {
        const dt = t - boltT;
        const crack = Math.exp(-26 * dt) * snap[i] * 0.95;
        const roll = Math.exp(-2.1 * dt) * (1.8 * rumble[i] + 0.35 * snap[i]);
        const echo = dt > 0.25 ? Math.exp(-3.2 * (dt - 0.25)) * rumble[i] * 1.1 : 0;
        out[i] = crack + roll + echo;
      }
    }
  },

  fire(out, sr, dur, rand) {
    const n = out.length;
    const roar = fillWhiteNoise(n, rand);
    lowPassInPlace(roar, sr, 290);
    let popDecay = 0;
    let popSign = 1;

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      if (rand() > 0.994) {
        popDecay = 0.45 + rand() * 0.5;
        popSign = rand() > 0.5 ? 1 : -1;
      }
      const lfo = 0.78 + 0.22 * Math.sin(t * 7.5);
      const crackle = popDecay * popSign * (rand() * 0.7 + 0.3);
      popDecay *= 0.96;
      out[i] = roar[i] * 0.85 * lfo + crackle * 0.45;
      void dur;
    }
  },

  snow(out, sr, dur, rand) {
    const n = out.length;
    const wind = fillWhiteNoise(n, rand);
    lowPassInPlace(wind, sr, 540);
    const notes = [880, 1174.66, 1318.51, 1567.98];

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const p = t / dur;
      const swell = 0.22 + 0.25 * Math.sin(Math.PI * p) + 0.1 * Math.sin(t * 2.4);
      let crystal = 0;
      for (let k = 0; k < notes.length; k++) {
        const nt = k * (dur * 0.22);
        if (t >= nt) {
          const dt = t - nt;
          crystal += Math.sin(2 * Math.PI * notes[k] * dt) * Math.exp(-4.2 * dt) * 0.12;
        }
      }
      out[i] = wind[i] * swell + crystal;
    }
  },

  sparkles(out, sr, dur) {
    const n = out.length;
    const scale = [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98];
    const step = (dur * 0.75) / scale.length;

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let sum = 0;
      for (let k = 0; k < scale.length; k++) {
        const nt = k * step;
        if (t >= nt) {
          const dt = t - nt;
          const env = Math.exp(-3.8 * dt) * Math.min(1, dt / 0.008);
          sum +=
            (Math.sin(2 * Math.PI * scale[k] * dt) + 0.28 * Math.sin(2 * Math.PI * scale[k] * 2 * dt)) *
            env *
            0.22;
        }
      }
      out[i] = sum;
    }
  },

  matrix(out, sr, dur, rand) {
    const n = out.length;
    const notes = [440, 523.25, 659.25, 783.99, 880, 1046.5];
    const slotDur = 0.085;
    const slotCount = Math.max(1, Math.floor(dur / slotDur));
    const seq = Array.from({ length: slotCount }, () => notes[Math.floor(rand() * notes.length)]);

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const idx = Math.min(slotCount - 1, Math.floor(t / slotDur));
      const dt = t - idx * slotDur;
      const env = dt < 0.068 ? Math.exp(-24 * dt) * Math.min(1, dt / 0.004) : 0;
      const f = seq[idx];
      const tone = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * f * 3 * t);
      out[i] = tone * env * 0.28;
    }
  },

  rust(out, sr, dur) {
    const n = out.length;
    const tickStep = 0.075;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const hum = Math.sin(2 * Math.PI * 82 * t) * 0.18 + Math.sin(2 * Math.PI * 164 * t) * 0.08;
      const phase = t % tickStep;
      const ratchet = phase < 0.018 ? Math.sin(2 * Math.PI * 520 * phase) * Math.exp(-190 * phase) * 0.35 : 0;
      const ramp = Math.sin(Math.PI * Math.min(1, t / Math.max(0.2, dur)));
      out[i] = (hum + ratchet) * (0.55 + 0.45 * ramp);
    }
  },
};

/**
 * Generates deterministic normalized PCM float samples (`[-1, 1]`) for an FX clip.
 */
export function synthesizeFxPcm(fxId = 'explosion', duration = 2.0, sampleRate = 24000, volume = 0.85) {
  const safeDur = clamp(Number(duration) || 2.0, 0.2, 30);
  const safeSr = Math.max(8000, Math.round(Number(sampleRate) || 24000));
  const safeVol = clamp(Number.isFinite(Number(volume)) ? Number(volume) : 0.85, 0, 1.5);
  const n = Math.max(128, Math.round(safeDur * safeSr));
  const samples = new Float32Array(n);
  const synth = FX_SYNTHS[fxId] ?? FX_SYNTHS.sparkles;
  const rand = mulberry32(seedFromId(`${fxId}:${Math.round(safeDur * 10)}`));

  synth(samples, safeSr, safeDur, rand);

  const fadeSamples = Math.min(Math.floor(n / 4), Math.round(safeSr * 0.018));
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let win = 1;
    if (i < fadeSamples) win = i / fadeSamples;
    else if (i >= n - fadeSamples) win = (n - 1 - i) / fadeSamples;
    const v = Math.tanh(samples[i] * safeVol * win);
    samples[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }

  return { sampleRate: safeSr, samples, peak };
}

const audioBufferCache = new WeakMap();

export async function preloadFxSamples(audioCtx, basePath = './audio/sfx') {
  if (!audioCtx) return 0;
  const loaded = await Promise.all(
    SFX_ASSET_IDS.map((id) => loadDecodedAudioUrl(audioCtx, `${basePath}/${id}.ogg`))
  );
  return loaded.filter(Boolean).length;
}

/**
 * Resolves the real decoded CC0 SFX AudioBuffer when available, falling back to procedural PCM.
 */
export function getFxAudioBuffer(audioCtx, fxId = 'explosion', duration = 2.0, basePath = './audio/sfx') {
  if (!audioCtx || typeof audioCtx.createBuffer !== 'function') return null;
  const realBuf = getCachedDecodedAudioUrl(audioCtx, `${basePath}/${fxId}.ogg`);
  if (realBuf) return realBuf;

  let perCtx = audioBufferCache.get(audioCtx);
  if (!perCtx) {
    perCtx = new Map();
    audioBufferCache.set(audioCtx, perCtx);
  }
  const key = `${fxId}:${Math.round(clamp(duration, 0.2, 30) * 10)}`;
  const cached = perCtx.get(key);
  if (cached) return cached;

  const { sampleRate, samples } = synthesizeFxPcm(fxId, duration, Math.min(48000, audioCtx.sampleRate || 24000), 1);
  const buffer = audioCtx.createBuffer(1, samples.length, sampleRate);
  buffer.getChannelData(0).set(samples);
  perCtx.set(key, buffer);
  return buffer;
}

/**
 * Schedules every unmuted FX clip into an export `AudioContext` destination for WebM video muxing.
 */
export function scheduleExportFxAudio(exportAudioCtx, destination, fxClips = [], globalMuted = false) {
  if (globalMuted || !exportAudioCtx || !destination || !Array.isArray(fxClips)) return 0;
  const t0 = exportAudioCtx.currentTime;
  let scheduled = 0;
  for (const fx of fxClips) {
    if (!fx || fx.muted) continue;
    const vol = clamp(fx.volume ?? 0.85, 0, 1.5);
    if (vol <= 0.005) continue;
    const buf = getFxAudioBuffer(exportAudioCtx, fx.fx, fx.duration);
    if (!buf) continue;
    const src = exportAudioCtx.createBufferSource();
    src.buffer = buf;
    const shouldLoop = !ONE_SHOT_FX.has(fx.fx) && fx.duration > buf.duration + 0.05;
    src.loop = shouldLoop;
    const gain = exportAudioCtx.createGain();
    gain.gain.value = vol;
    src.connect(gain);
    gain.connect(destination);
    const playLen = shouldLoop ? fx.duration : Math.min(fx.duration, buf.duration);
    src.start(t0 + Math.max(0, fx.start ?? 0), 0, playLen);
    scheduled += 1;
  }
  return scheduled;
}

/**
 * Stateful live NLE FX audio controller shared by Web Gallery and MascotStudio.
 */
export function createFxAudioPlayer() {
  let ctx = null;
  const activeSources = new Map();
  let lastT = 0;
  let preloadingStarted = false;
  let guard = null;
  let level = 1;

  function ensureContext() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (typeof Ctx !== 'function') return null;
    if (!ctx || ctx.state === 'closed') {
      ctx = new Ctx();
      preloadingStarted = false;
      guard = createSpeakerGuard(ctx);
      guard?.setLevel(level);
    }
    if (!preloadingStarted) {
      preloadingStarted = true;
      void preloadFxSamples(ctx);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch((err) => {
        console.debug('[mascot-fx-audio] waiting for user gesture before resume:', err);
      });
    }
    return ctx;
  }

  function stopClip(id) {
    const entry = activeSources.get(id);
    if (!entry) return;
    try {
      entry.source.stop();
      entry.source.disconnect();
      entry.gain.disconnect();
    } catch (err) {
      console.debug('[mascot-fx-audio] stopClip cleanup note:', err);
    }
    activeSources.delete(id);
  }

  function stopAll() {
    for (const id of [...activeSources.keys()]) stopClip(id);
  }

  function startClip(fx, offsetSec) {
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const buf = getFxAudioBuffer(c, fx.fx, fx.duration);
    if (!buf || buf.duration <= 0.05) return;
    const canLoop = !ONE_SHOT_FX.has(fx.fx) && fx.duration > buf.duration + 0.05;
    const offset = canLoop
      ? ((Math.max(0, offsetSec) % buf.duration) + buf.duration) % buf.duration
      : clamp(offsetSec, 0, Math.max(0, buf.duration - 0.05));
    const remainClip = Math.max(0.05, fx.duration - Math.max(0, offsetSec));
    const playDur = canLoop ? remainClip : Math.max(0.05, Math.min(remainClip, buf.duration - offset));
    if (playDur <= 0.05) return;

    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = canLoop;
      const gain = c.createGain();
      gain.gain.value = clamp(fx.volume ?? 0.85, 0, 1.5);
      src.connect(gain);
      gain.connect(guard?.input ?? c.destination);
      src.onended = () => {
        activeSources.delete(fx.id);
      };
      activeSources.set(fx.id, { source: src, gain });
      src.start(0, offset, playDur);
    } catch (err) {
      console.warn('[mascot-fx-audio] failed to start FX sound:', err);
    }
  }

  return {
    unlock() {
      ensureContext();
    },

    stopAll,

    /** The FX track's level (the mixer), applied on top of each clip's own volume. */
    setLevel(next) {
      level = Number.isFinite(Number(next)) ? Number(next) : 1;
      guard?.setLevel(level);
    },

    sync(activeFx, playing, currentT, globalMuted = false) {
      if (!playing || globalMuted) {
        stopAll();
        lastT = currentT;
        return;
      }

      const jumped = currentT < lastT || Math.abs(currentT - lastT) > 0.35;
      lastT = currentT;
      if (jumped) stopAll();

      const activeIds = new Set(activeFx.map((f) => f.id));
      for (const id of [...activeSources.keys()]) {
        if (!activeIds.has(id)) stopClip(id);
      }

      for (const fx of activeFx) {
        if (fx.muted) {
          stopClip(fx.id);
          continue;
        }
        const live = activeSources.get(fx.id);
        if (live) {
          live.gain.gain.value = clamp(fx.volume ?? 0.85, 0, 1.5);
        } else {
          startClip(fx, fx.localT);
        }
      }
    },

    preview(fxId, duration = 2.0, volume = 0.85) {
      const c = ensureContext();
      if (!c) return;
      stopAll();
      const firePreview = () => {
        void preloadFxSamples(c).then(() => {
          startClip({ id: `__preview__${fxId}`, fx: fxId, duration: Math.min(3.6, duration), volume }, 0);
        });
      };
      if (c.state === 'suspended') {
        c.resume()
          .then(firePreview)
          .catch((err) => {
            console.warn('[mascot-fx-audio] preview audio failed:', err);
          });
        return;
      }
      firePreview();
    },

    dispose() {
      stopAll();
      if (ctx && ctx.state !== 'closed') {
        ctx.close().catch((err) => {
          console.warn('[mascot-fx-audio] close audio context failed:', err);
        });
      }
      ctx = null;
    },
  };
}
