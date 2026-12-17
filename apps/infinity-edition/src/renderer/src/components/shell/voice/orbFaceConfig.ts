// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbFace — the voice orb's appearance PERSONALIZATION engine.
 *
 * A small persisted config drives what the orb looks like. Two distinct
 * families: the expressive FACE (skin 'face' — eye style, eyebrows, cheeks,
 * 3D volume, rendered by OrbFace) and ABSTRACT living orbs (any other skin —
 * glowing animated spheres rendered by OrbSkin: aurora ribbons, nebula clouds,
 * plasma core, halo ring, constellation). Each family keeps its OWN full-screen
 * size multiplier (orbs read better bigger), preserved across preset picks.
 * The AURA is the light behind the orb (OrbAura), reacting to her voice; like
 * the sizes it is not part of a preset, so picking a look never resets it.
 * Stored in localStorage and synced across same-window listeners (custom event)
 * + windows (native storage event) — the exact pattern as theme/useIconPack.
 */
import { useCallback, useEffect, useState } from 'react';

export type OrbEyeStyle = 'sparkle' | 'round' | 'dot';
/** The skins drawn by a fragment shader (OrbShaderSkin) instead of SVG. */
export type OrbShaderSkinId = 'mercury' | 'prism' | 'lava';
export type OrbSkinId = 'face' | 'aurora' | 'nebula' | 'plasma' | 'halo' | 'constellation' | 'storm' | 'particles' | OrbShaderSkinId;

export const ORB_SHADER_SKIN_IDS: readonly OrbShaderSkinId[] = ['mercury', 'prism', 'lava'];

/** Every skin a stored look may name. A stored id missing here coerces to the face. */
const ORB_SKIN_IDS: readonly OrbSkinId[] = ['face', 'aurora', 'nebula', 'plasma', 'halo', 'constellation', 'storm', 'particles', ...ORB_SHADER_SKIN_IDS];

export function isShaderSkin(id: string): id is OrbShaderSkinId {
  return (ORB_SHADER_SKIN_IDS as readonly string[]).includes(id);
}
/** The light behind the orb. 'none' paints nothing and runs no loop. */
export type OrbAuraId = 'neural' | 'spectrum' | 'vortex' | 'warp' | 'corona' | 'particles' | 'none';

/** Every aura, in the order the settings gallery shows them. */
export const ORB_AURA_IDS: readonly OrbAuraId[] = ['neural', 'spectrum', 'vortex', 'warp', 'corona', 'particles', 'none'];

/** The LOOK: which family renders + its knobs. Presets carry exactly this. */
export interface OrbLook {
  skin: OrbSkinId;     // 'face' = the expressive face; anything else = an abstract living orb
  eyes: OrbEyeStyle;   // 'sparkle' big w/ double catchlight · 'round' medium · 'dot' minimal
  brows: boolean;      // expressive eyebrows (raise happy, furrow negative)
  cheeks: boolean;     // soft blush, warmer while happy
  volume: boolean;     // shaded sphere (top glow + rim light) vs a flat disc
}

/** Look + the per-family full-screen size — picking a preset never resets it. */
export interface OrbFaceConfig extends OrbLook {
  faceScale: number;   // full-screen size multiplier while the face family renders
  orbScale: number;    // idem for the abstract orbs
  faceFull: boolean;   // face family swallows the whole viewport (scale ignored)
  orbFull: boolean;    // idem for the abstract orbs
  aura: OrbAuraId;     // the light behind the orb, whatever the family
  auraAtRest: boolean; // also behind the board's orb outside a conversation
}

export const ORB_SCALE_MIN = 0.7;
export const ORB_SCALE_MAX = 2.2;

// Face fields carried by the abstract presets (unused while abstract) so
// switching back to a face preset is lossless and coerce stays total.
const FACE_SOFT = { eyes: 'round' as OrbEyeStyle, brows: false, cheeks: false, volume: true };

/** Named starting points shown in the settings picker, split per family. */
export const ORB_FACE_PRESETS: Record<string, OrbLook> = {
  minimal:  { skin: 'face', eyes: 'dot',     brows: false, cheeks: false, volume: false },
  soft:     { skin: 'face', eyes: 'round',   brows: false, cheeks: false, volume: true  },
  mascotte: { skin: 'face', eyes: 'sparkle', brows: true,  cheeks: false, volume: true  },
  kawaii:   { skin: 'face', eyes: 'sparkle', brows: true,  cheeks: true,  volume: true  },
  aurora:        { skin: 'aurora',        ...FACE_SOFT },
  nebula:        { skin: 'nebula',        ...FACE_SOFT },
  plasma:        { skin: 'plasma',        ...FACE_SOFT },
  halo:          { skin: 'halo',          ...FACE_SOFT },
  constellation: { skin: 'constellation', ...FACE_SOFT },
  // [DOC-31 §14.14] Arcs in while she listens, out while she speaks, gyro rings.
  storm:         { skin: 'storm',         ...FACE_SOFT },
  // The backdrop woman's particles as an orb: her voice makes it bristle (orbParticles).
  particles:     { skin: 'particles',     ...FACE_SOFT },
  // Drawn by a shader (OrbShaderSkin): liquid chrome that bristles with spikes
  // as she speaks, a glass marble of swirling ink, neon drops that merge and split.
  mercury:       { skin: 'mercury',       ...FACE_SOFT },
  prism:         { skin: 'prism',         ...FACE_SOFT },
  lava:          { skin: 'lava',          ...FACE_SOFT },
};

const presetIds = (family: 'face' | 'orb'): string[] =>
  Object.entries(ORB_FACE_PRESETS)
    .filter(([, p]) => (family === 'face') === (p.skin === 'face'))
    .map(([id]) => id);

export const FACE_PRESET_IDS = presetIds('face');
export const ORB_PRESET_IDS = presetIds('orb');

/** The wave by default (Tony, 2026-10-30: « l'orbe par défaut, pas un visage :
 *  l'onde »): Aurora's ribbons move with her voice. The faces stay one pick away.
 *  Orbs default bigger — an abstract sphere at face size reads tiny in the
 *  full-screen assistant. A look already chosen is kept (it is stored). */
export const DEFAULT_ORB_FACE: OrbFaceConfig = {
  ...(ORB_FACE_PRESETS.aurora as OrbLook),
  faceScale: 1,
  orbScale: 1.5,
  faceFull: false,
  orbFull: false,
  // Her neural map behind her: the look the canvas background gave by accident
  // (field 2026-10-14), now attached to the orb and alive only while it is open.
  aura: 'neural',
  // Off: at rest the light read as strange on the board (field 2026-10-14,
  // the same evening it was turned on). An option for whoever wants it.
  auraAtRest: false,
};

const LS_KEY = 'mnemo:orb_face';
const CHANGED_EVENT = 'mnemo:orb-face-changed';

function isEyeStyle(v: unknown): v is OrbEyeStyle {
  return v === 'sparkle' || v === 'round' || v === 'dot';
}

function isSkinId(v: unknown): v is OrbSkinId {
  return typeof v === 'string' && (ORB_SKIN_IDS as readonly string[]).includes(v);
}

function isAuraId(v: unknown): v is OrbAuraId {
  return typeof v === 'string' && (ORB_AURA_IDS as readonly string[]).includes(v);
}

function clampScale(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(ORB_SCALE_MAX, Math.max(ORB_SCALE_MIN, v));
}

/** Total coercion of a stored value — a legacy config (no `skin`, no scales) or
 *  an unknown skin falls back to safe defaults, never crashes the orb. */
export function coerceOrbFace(raw: unknown): OrbFaceConfig {
  const o = (raw ?? {}) as Partial<OrbFaceConfig>;
  return {
    // A stored look without a known skin was saved in the face era: it stays a
    // face. Only an install with nothing stored gets the default (the wave).
    skin: isSkinId(o.skin) ? o.skin : 'face',
    eyes: isEyeStyle(o.eyes) ? o.eyes : DEFAULT_ORB_FACE.eyes,
    brows: typeof o.brows === 'boolean' ? o.brows : DEFAULT_ORB_FACE.brows,
    cheeks: typeof o.cheeks === 'boolean' ? o.cheeks : DEFAULT_ORB_FACE.cheeks,
    volume: typeof o.volume === 'boolean' ? o.volume : DEFAULT_ORB_FACE.volume,
    faceScale: clampScale(o.faceScale, DEFAULT_ORB_FACE.faceScale),
    orbScale: clampScale(o.orbScale, DEFAULT_ORB_FACE.orbScale),
    faceFull: typeof o.faceFull === 'boolean' ? o.faceFull : DEFAULT_ORB_FACE.faceFull,
    orbFull: typeof o.orbFull === 'boolean' ? o.orbFull : DEFAULT_ORB_FACE.orbFull,
    aura: isAuraId(o.aura) ? o.aura : DEFAULT_ORB_FACE.aura,
    auraAtRest: typeof o.auraAtRest === 'boolean' ? o.auraAtRest : DEFAULT_ORB_FACE.auraAtRest,
  };
}

export function readOrbFace(): OrbFaceConfig {
  try {
    const v = localStorage.getItem(LS_KEY);
    if (v) return coerceOrbFace(JSON.parse(v));
  } catch { /* fall through to default */ }
  return { ...DEFAULT_ORB_FACE };
}

/**
 * Saves the look and tells every listener. A refused write still applies to this
 * session, and says so: silent, the choice simply did not survive the reload.
 */
export function writeOrbFace(config: OrbFaceConfig): boolean {
  let saved = true;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(config));
  } catch (err) {
    saved = false;
    console.warn('[orb] look not saved, it will not survive a reload:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
  return saved;
}

/** Name of the preset whose LOOK equals `config`, or 'custom'. An abstract
 *  skin IS its preset (its carried face fields don't matter while abstract),
 *  and the size multipliers never affect the match. */
export function matchPreset(config: OrbLook): string {
  for (const [id, p] of Object.entries(ORB_FACE_PRESETS)) {
    if (p.skin !== config.skin) continue;
    if (config.skin !== 'face') return id;
    if (p.eyes === config.eyes && p.brows === config.brows && p.cheeks === config.cheeks && p.volume === config.volume) return id;
  }
  return 'custom';
}

export function useOrbFace(): { face: OrbFaceConfig; setFace: (c: OrbFaceConfig) => void } {
  const [face, setFaceState] = useState<OrbFaceConfig>(readOrbFace);

  useEffect(() => {
    const onLocal = () => setFaceState(readOrbFace());
    const onStorage = (e: StorageEvent) => { if (e.key === LS_KEY) setFaceState(readOrbFace()); };
    window.addEventListener(CHANGED_EVENT, onLocal);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGED_EVENT, onLocal);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setFace = useCallback((c: OrbFaceConfig) => { setFaceState(c); writeOrbFace(c); }, []);
  return { face, setFace };
}
