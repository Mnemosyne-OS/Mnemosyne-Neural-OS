// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeSound — the arcade's shots and explosions, synthesised with Web Audio.
 * No sound file ships: a shot is a short falling square wave, an explosion is
 * filtered noise that dies away.
 *
 * The audio context is created on the first sound, which always follows a key
 * press (the browser only lets a page start audio after a gesture), and closed
 * with `dispose`. Explosions are throttled: a triple shot hitting a cluster
 * must not stack ten bursts into one loud click.
 */

/** Master volume, low: this plays next to whatever the human is listening to. */
export const ARCADE_VOLUME = 0.18;
/** The volume steps offered before a round: quiet, the default, loud (× ARCADE_VOLUME). */
export const VOLUME_STEPS: ReadonlyArray<number> = [0.45, 1, 1.8];
export const DEFAULT_VOLUME_STEP = 1;

/** Two explosions closer than this play as one. */
export const EXPLOSION_GAP_MS = 45;

type AudioCtor = new () => AudioContext;

/** The arcade's sounds, synthesised; every method is silent when Web Audio is not there. */
export interface ArcadeSound {
  shot(): void;
  explosion(): void;
  /** An enemy fires: lower and softer than the ship's own shot. */
  enemyShot(): void;
  /** The ship is hit. */
  hurt(): void;
  /** A pick-up is taken: three rising notes. */
  pickup(): void;
  /** The bomb: a long, low blast. */
  bomb(): void;
  /** The memory coming back out of the vortex: a rising whoosh. */
  vortex(): void;
  /** A boss comes in: a low growl. */
  boss(): void;
  /** A laser beam's tick: a short high zap, softer than a shot. */
  laser(): void;
  /** The coin goes in: two quick rising notes. */
  coin(): void;
  /** One of VOLUME_STEPS' indexes; anything else is ignored. */
  setVolume(step: number): void;
  dispose(): void;
}

/** A sound player; silent (and harmless) where Web Audio does not exist. */
export function createArcadeSound(
  Ctor: AudioCtor | undefined = (globalThis as { AudioContext?: AudioCtor }).AudioContext,
  now: () => number = () => performance.now(),
): ArcadeSound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let lastBoom = -Infinity;
  let broken = false;
  let volume = VOLUME_STEPS[DEFAULT_VOLUME_STEP] ?? 1;

  const ready = (): AudioContext | null => {
    if (broken || !Ctor) return null;
    if (ctx) return ctx;
    try {
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = ARCADE_VOLUME * volume;
      master.connect(ctx.destination);
      // Half a second of white noise, made once and replayed by every explosion.
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    } catch (err) {
      // No sound is a smaller loss than no game: said once, then silent.
      console.warn('[arcade] sound is off, Web Audio did not start:', err);
      broken = true;
      ctx = null;
      return null;
    }
    return ctx;
  };

  /** A short tone from `from` Hz to `to` Hz, starting `delay` seconds from now. */
  const tone = (type: OscillatorType, from: number, to: number, length: number, gain: number, delay = 0) => {
    const c = ready();
    if (!c || !master) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length + 0.01);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + length + 0.02);
  };

  /** Filtered noise, `length` seconds long, its cut-off falling from `from` Hz. */
  const noiseBurst = (from: number, length: number, gain: number) => {
    const c = ready();
    if (!c || !master || !noise) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noise;
    src.loop = length > 0.45;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(60, t + length);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + length + 0.02);
  };

  return {
    enemyShot() { tone('sawtooth', 420, 160, 0.12, 0.18); },
    laser() { tone('sine', 1500, 900, 0.08, 0.12); },
    coin() {
      tone('square', 988, 988, 0.07, 0.5);
      tone('square', 1319, 1319, 0.28, 0.5, 0.07);
    },
    setVolume(step: number) {
      const v = VOLUME_STEPS[step];
      if (v === undefined) return;
      volume = v;
      if (master) master.gain.value = ARCADE_VOLUME * volume;
    },
    hurt() {
      tone('sawtooth', 300, 60, 0.35, 0.4);
      noiseBurst(900, 0.25, 0.5);
    },
    pickup() {
      tone('triangle', 660, 660, 0.07, 0.3);
      tone('triangle', 880, 880, 0.07, 0.3, 0.07);
      tone('triangle', 1320, 1320, 0.1, 0.3, 0.14);
    },
    bomb() { noiseBurst(2400, 1.1, 1); },
    boss() {
      tone('sawtooth', 70, 38, 1.1, 0.45);
      tone('square', 110, 55, 0.8, 0.12, 0.15);
    },
    vortex() {
      tone('sine', 90, 1100, 0.9, 0.35);
      tone('triangle', 180, 2200, 0.9, 0.12);
    },
    shot() {
      const c = ready();
      if (!c || !master) return;
      const t = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.09);
      g.gain.setValueAtTime(0.35, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.11);
    },
    explosion() {
      const at = now();
      if (at - lastBoom < EXPLOSION_GAP_MS) return;
      lastBoom = at;
      const c = ready();
      if (!c || !master || !noise) return;
      const t = c.currentTime;
      const src = c.createBufferSource();
      src.buffer = noise;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, t);
      filter.frequency.exponentialRampToValueAtTime(120, t + 0.35);
      const g = c.createGain();
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + 0.42);
    },
    dispose() {
      const c = ctx;
      ctx = null;
      master = null;
      noise = null;
      if (c) {
        c.close().catch((err: unknown) => { console.warn('[arcade] the audio context did not close:', err); });
      }
    },
  };
}
