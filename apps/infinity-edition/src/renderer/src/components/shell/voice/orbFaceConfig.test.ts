// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbFaceConfig.test — the appearance personalization engine's pure core: a
 * preset round-trips to its name (face combos AND abstract orbs), a custom
 * combo reports 'custom', the per-family sizes never affect preset matching,
 * and a malformed/legacy stored value coerces back to safe defaults (never
 * crashes the orb).
 */
import { describe, it, expect } from 'vitest';
import {
  ORB_FACE_PRESETS, FACE_PRESET_IDS, ORB_PRESET_IDS, matchPreset, coerceOrbFace,
  DEFAULT_ORB_FACE, ORB_SCALE_MIN, ORB_SCALE_MAX, ORB_AURA_IDS, type OrbLook,
} from './orbFaceConfig';

describe('preset families', () => {
  it('splits every preset into exactly one family', () => {
    const all = Object.keys(ORB_FACE_PRESETS).sort();
    expect([...FACE_PRESET_IDS, ...ORB_PRESET_IDS].sort()).toEqual(all);
    for (const id of FACE_PRESET_IDS) expect(ORB_FACE_PRESETS[id]?.skin).toBe('face');
    for (const id of ORB_PRESET_IDS) expect(ORB_FACE_PRESETS[id]?.skin).not.toBe('face');
  });
});

describe('matchPreset', () => {
  it('names each built-in preset', () => {
    for (const [id, cfg] of Object.entries(ORB_FACE_PRESETS)) {
      expect(matchPreset(cfg)).toBe(id);
    }
  });

  it('reports a hand-tweaked face combo as custom', () => {
    const custom: OrbLook = { ...(ORB_FACE_PRESETS.minimal as OrbLook), cheeks: true };
    expect(matchPreset(custom)).toBe('custom');
  });

  it('names an abstract orb even when its carried face fields were tweaked', () => {
    const cfg: OrbLook = { ...(ORB_FACE_PRESETS.aurora as OrbLook), eyes: 'dot', cheeks: true };
    expect(matchPreset(cfg)).toBe('aurora');
  });

  it('ignores the size multipliers entirely', () => {
    const sized = { ...(ORB_FACE_PRESETS.kawaii as OrbLook), faceScale: 2, orbScale: 0.8 };
    expect(matchPreset(sized)).toBe('kawaii');
  });
});

describe('coerceOrbFace', () => {
  it('migrates a legacy stored value (no skin, no scales, no full flags) to safe defaults', () => {
    const legacy = coerceOrbFace({ eyes: 'dot', brows: false, cheeks: false, volume: false });
    expect(legacy.skin).toBe('face');
    expect(legacy.faceScale).toBe(DEFAULT_ORB_FACE.faceScale);
    expect(legacy.orbScale).toBe(DEFAULT_ORB_FACE.orbScale);
    expect(legacy.faceFull).toBe(false);
    expect(legacy.orbFull).toBe(false);
    expect(matchPreset(legacy)).toBe('minimal');
  });

  it('keeps the full-screen flags per family and coerces garbage to off', () => {
    expect(coerceOrbFace({ orbFull: true }).orbFull).toBe(true);
    expect(coerceOrbFace({ orbFull: true }).faceFull).toBe(false);
    expect(coerceOrbFace({ faceFull: 'yes' }).faceFull).toBe(false);
  });

  it('falls back to the face skin on an unknown skin id', () => {
    expect(coerceOrbFace({ skin: 'disco-ball' }).skin).toBe('face');
  });

  it('accepts every abstract orb id', () => {
    for (const skin of ORB_PRESET_IDS) {
      expect(coerceOrbFace({ skin }).skin).toBe(skin);
    }
  });

  it('clamps out-of-range or garbage scales', () => {
    expect(coerceOrbFace({ faceScale: 99 }).faceScale).toBe(ORB_SCALE_MAX);
    expect(coerceOrbFace({ orbScale: 0 }).orbScale).toBe(ORB_SCALE_MIN);
    expect(coerceOrbFace({ faceScale: Number.NaN }).faceScale).toBe(DEFAULT_ORB_FACE.faceScale);
    expect(coerceOrbFace({ orbScale: 'big' }).orbScale).toBe(DEFAULT_ORB_FACE.orbScale);
  });
});

describe('DEFAULT_ORB_FACE', () => {
  it('is the wave (Aurora), not a face, and a real, complete config', () => {
    expect(DEFAULT_ORB_FACE.skin).toBe('aurora');
    expect(['sparkle', 'round', 'dot']).toContain(DEFAULT_ORB_FACE.eyes);
    expect(typeof DEFAULT_ORB_FACE.brows).toBe('boolean');
    expect(typeof DEFAULT_ORB_FACE.cheeks).toBe('boolean');
    expect(typeof DEFAULT_ORB_FACE.volume).toBe('boolean');
  });

  it('sizes both families within the slider range, orbs bigger than the face', () => {
    for (const s of [DEFAULT_ORB_FACE.faceScale, DEFAULT_ORB_FACE.orbScale]) {
      expect(s).toBeGreaterThanOrEqual(ORB_SCALE_MIN);
      expect(s).toBeLessThanOrEqual(ORB_SCALE_MAX);
    }
    expect(DEFAULT_ORB_FACE.orbScale).toBeGreaterThan(DEFAULT_ORB_FACE.faceScale);
  });
});

describe('the aura (light behind the orb)', () => {
  it('gives a stored config written before the aura existed the default look', () => {
    const legacy = coerceOrbFace({ skin: 'aurora', orbScale: 1.4 });
    expect(legacy.aura).toBe(DEFAULT_ORB_FACE.aura);
    expect(legacy.aura).toBe('neural');
  });

  it('keeps every known aura and refuses an unknown one', () => {
    for (const aura of ORB_AURA_IDS) expect(coerceOrbFace({ aura }).aura).toBe(aura);
    expect(coerceOrbFace({ aura: 'disco' }).aura).toBe(DEFAULT_ORB_FACE.aura);
    expect(coerceOrbFace({ aura: 3 }).aura).toBe(DEFAULT_ORB_FACE.aura);
  });

  it('offers a way to turn it off', () => {
    expect(ORB_AURA_IDS).toContain('none');
  });

  it('is never part of a preset, so picking a look keeps it', () => {
    for (const p of Object.values(ORB_FACE_PRESETS)) expect('aura' in p).toBe(false);
    const mine = { ...DEFAULT_ORB_FACE, aura: 'warp' as const };
    const picked = { ...mine, ...ORB_FACE_PRESETS.nebula };
    expect(picked.aura).toBe('warp');
    expect(matchPreset(picked)).toBe('nebula');
  });
});

describe('the light at rest on the board', () => {
  it('is off unless someone turned it on', () => {
    expect(DEFAULT_ORB_FACE.auraAtRest).toBe(false);
    expect(coerceOrbFace({ skin: 'aurora', aura: 'neural' }).auraAtRest).toBe(false);
    expect(coerceOrbFace({ auraAtRest: 'yes' }).auraAtRest).toBe(false);
    expect(coerceOrbFace({ auraAtRest: true }).auraAtRest).toBe(true);
  });

  it('survives a look change', () => {
    for (const p of Object.values(ORB_FACE_PRESETS)) expect('auraAtRest' in p).toBe(false);
  });
});
