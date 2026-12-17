// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shaderMotion — everything a shader skin moves between two frames, kept out
 * of the GPU so it can be tested: the phase weights, the skin's clock, her
 * voice (level + syllable onsets, read by auraVoice like the aura does), the
 * lava drops on their springs, the prism's ring and the eased palette.
 *
 * One state per mounted orb: two orbs on screen never share their drop objects.
 * The first state uses no random number, so a still thumbnail paints the same
 * frame every time. The seed only orders which drop a syllable ejects, and
 * OrbShaderSkin passes none: every orb runs on the default one.
 *
 * @module shell/voice/shader/shaderMotion
 */
import { createVoiceState, stepVoice, type VoiceState } from '../aura/auraVoice';
import { CYAN, PINK, ease, hexToRgb, seeded } from '../aura/auraKit';
import { ORB_PHASE_SPEED, type OrbPhase } from '../orbPhaseTime';
import type { OrbShaderSkinId } from '../orbFaceConfig';
import { SHADER_BODY_RADIUS } from './shaderSources';

export type Rgb = [number, number, number];

export interface ShaderPalette { c1: Rgb; c2: Rgb; c3: Rgb }

export interface LavaDrop { x: number; y: number; vx: number; vy: number; r: number; ang: number; seed: number }

export interface ShaderMotion {
  /** Phase-scaled clock (uTime). */
  t: number;
  /** Real seconds since the orb mounted. */
  rt: number;
  /** Eased weights of idle, listening, thinking, speaking (uW). */
  w: [number, number, number, number];
  voice: VoiceState;
  /** Attentive pulse while listening, 0..1 (uListen). */
  listen: number;
  /** Prism's ring of light: radius and strength. */
  ring: { r: number; a: number };
  /** Lava: drop 0 is the mother, 1-6 orbit her. */
  drops: LavaDrop[];
  /** x, y, r of each drop, as the shader's uB[7] reads them. */
  dropBuf: Float32Array;
  palette: ShaderPalette;
  rnd: () => number;
}

/**
 * How many drops the lava skin moves: the mother and the ones that orbit her.
 * The shader writes the same 7 as a literal (`uB[7]`): change both together.
 */
export const LAVA_DROPS = 7;

/** Slot of a phase in the weight vector: greeting and loading move like rest. */
export function phaseSlot(phase: OrbPhase): 0 | 1 | 2 | 3 {
  switch (phase) {
    case 'listening': return 1;
    case 'thinking': return 2;
    case 'speaking': return 3;
    default: return 0;
  }
}

const unit = (hex: string): Rgb => hexToRgb(hex).map(v => v / 255) as Rgb;

/**
 * The state colour, then the house pink and cyan the SVG skins pair with it.
 * Hues derived from the state colour turned amber into lime and red (sheet
 * 2026-11-16); the fixed pair keeps every phase in the orbs' family.
 */
export function shaderPalette(color: string): ShaderPalette {
  return { c1: unit(color), c2: unit(PINK), c3: unit(CYAN) };
}

/**
 * Canvas and zoom of a shader orb of `size` CSS px. Big orbs get a canvas 1.6×
 * wider than their box so spikes, drops and glow can leave it (the SVG skins
 * already draw with overflow visible); small glyphs stay close to their box.
 * Either way the body at rest has the SVG skins' radius: r 52 in a 120 box.
 */
export function shaderOrbLayout(skin: OrbShaderSkinId, size: number): { pad: number; zoom: number } {
  const pad = size >= 72 ? 1.6 : 1.15;
  const bodyShare = 52 / 120; // body radius / box side
  const target = (bodyShare * 2) / pad; // body radius in the canvas's -1..1 units
  return { pad, zoom: SHADER_BODY_RADIUS[skin] / target };
}

function writeDrops(m: ShaderMotion): void {
  m.drops.forEach((d, i) => { m.dropBuf[i * 3] = d.x; m.dropBuf[i * 3 + 1] = d.y; m.dropBuf[i * 3 + 2] = d.r; });
}

/**
 * A fresh motion state: the weights on `phase`, the drops at their rest layout, the palette from `color`.
 * Nothing in it is random, so a still thumbnail paints the same frame every time.
 * The seed only picks which drop a syllable ejects.
 */
export function createShaderMotion(phase: OrbPhase, color: string, seed = 11): ShaderMotion {
  const w: [number, number, number, number] = [0, 0, 0, 0];
  w[phaseSlot(phase)] = 1;
  const drops: LavaDrop[] = Array.from({ length: LAVA_DROPS }, (_, i) => {
    const ang = (i - 1) * (Math.PI * 2 / 6);
    return {
      x: i ? Math.cos(ang) * 0.44 : 0, y: i ? Math.sin(ang) * 0.44 * 0.65 : 0,
      vx: 0, vy: 0, r: i ? 0.12 : 0.34, ang, seed: i * 1.37 + 0.5,
    };
  });
  const m: ShaderMotion = {
    t: 2.5, rt: 0, w, voice: createVoiceState(), listen: 0, ring: { r: 2, a: 0 },
    drops, dropBuf: new Float32Array(LAVA_DROPS * 3), palette: shaderPalette(color), rnd: seeded(seed),
  };
  writeDrops(m);
  return m;
}

function spring(d: LavaDrop, tx: number, ty: number, dt: number, k: number, c: number): void {
  d.vx += (k * (tx - d.x) - c * d.vx) * dt;
  d.vy += (k * (ty - d.y) - c * d.vy) * dt;
  d.x += d.vx * dt;
  d.y += d.vy * dt;
}

/**
 * Lava's choreography: at rest the drops drift and merge like a lava lamp;
 * listening pulls them all into the mother; thinking throws them into a fast
 * ring; speaking pushes them out with her loudness and ejects one on each
 * syllable, which its spring brings back.
 */
function stepLava(m: ShaderMotion, dt: number): void {
  const [wi, wl, wt, ws] = m.w;
  const L = m.voice.level * ws, Li = m.listen * wl;
  const mother = m.drops[0];
  if (!mother) return;
  const mr = wi * (0.34 + 0.02 * Math.sin(m.rt * 1.3)) + wl * (0.40 + 0.07 * Li) + wt * 0.27 + ws * (0.31 + 0.08 * L);
  mother.r += (mr - mother.r) * ease(8, dt);
  spring(mother, 0.04 * Math.sin(m.rt * 0.5) * wi, 0.05 * Math.sin(m.rt * 0.37) * wi, dt, 30, 7);
  const omega = wi * 0.35 + wl * 0.9 + wt * 2.8 + ws * 0.7;
  for (let i = 1; i < LAVA_DROPS; i++) {
    const d = m.drops[i];
    if (!d) continue;
    d.ang += dt * omega * (1 + 0.35 * Math.sin(i * 2.1) * wi);
    const orbit = wi * (0.44 + 0.1 * Math.sin(m.rt * 0.6 + d.seed)) + wl * 0.08 + wt * 0.56 + ws * (0.32 + 0.30 * L);
    const bob = wi * 0.12 * Math.sin(m.rt * 0.8 + d.seed * 2);
    spring(d, Math.cos(d.ang) * orbit, Math.sin(d.ang) * orbit * (1 - 0.35 * wi) + bob, dt, 26, 5.5);
    const tr = wi * (0.12 + 0.04 * Math.sin(d.seed * 3)) + wl * 0.09 + wt * 0.085 + ws * (0.11 + 0.05 * L);
    d.r += (tr - d.r) * ease(6, dt);
  }
  if (m.voice.onsetFired && ws > 0.5) {
    const d = m.drops[1 + Math.floor(m.rnd() * (LAVA_DROPS - 1))];
    if (d) {
      const a = Math.atan2(d.y, d.x);
      const kick = 1.0 + 0.9 * m.voice.onset;
      d.vx += Math.cos(a) * kick;
      d.vy += Math.sin(a) * kick;
    }
  }
  writeDrops(m);
}

/** Prism's ring: a strong syllable starts one, never over a ring still bright. */
function stepRing(m: ShaderMotion, dt: number): void {
  if (m.voice.onsetFired && m.w[3] > 0.4 && m.ring.a < 0.25) {
    m.ring.r = 0.04;
    m.ring.a = 0.55 + 0.45 * m.voice.onset;
  }
  m.ring.r += dt * 1.1;
  m.ring.a *= Math.exp(-dt * 2.4);
}

/**
 * Advances one frame.
 *
 * @param rawLevel - Her loudness this frame, 0..1, read only while she speaks.
 * @param color - The state colour now; the palette eases toward it, so the
 *   orb does not snap from blue to amber when listening turns into thinking.
 */
export function stepShaderMotion(m: ShaderMotion, phase: OrbPhase, rawLevel: number, color: string, dt: number): void {
  const k = ease(4.5, dt);
  const slot = phaseSlot(phase);
  for (let i = 0; i < 4; i++) m.w[i] = (m.w[i] ?? 0) + ((i === slot ? 1 : 0) - (m.w[i] ?? 0)) * k;
  m.t += dt * ORB_PHASE_SPEED[phase];
  m.rt += dt;
  stepVoice(m.voice, phase === 'speaking' ? rawLevel : 0, null, dt);
  // No microphone meter reaches the orb: listening is an even pulse, never a fake voice.
  m.listen = 0.35 + 0.25 * Math.sin(m.rt * 2.4);
  const target = shaderPalette(color);
  const kc = ease(5, dt);
  (['c1', 'c2', 'c3'] as const).forEach(key => {
    const cur = m.palette[key], to = target[key];
    for (let i = 0; i < 3; i++) cur[i] = (cur[i] ?? 0) + ((to[i] ?? 0) - (cur[i] ?? 0)) * kc;
  });
  stepLava(m, dt);
  stepRing(m, dt);
}
