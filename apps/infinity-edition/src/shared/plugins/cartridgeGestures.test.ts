// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeGestures.test.ts — the gestures block of a manifest, one check for
 * install and subscription (doc 106 §32).
 */
import { describe, it, expect } from 'vitest';
import { validateTakes, validateActions, actionLabel, gesturesFromManifest, gestureManifestProblem } from './cartridgeGestures';

const OK = { permissions: ['gesture:receive'], gestures: { takes: ['orbit', 'depth'] } };

describe('validateTakes', () => {
  it('keeps known names, once each', () => {
    expect(validateTakes(['orbit', 'depth', 'orbit'])).toEqual({ ok: true, takes: ['orbit', 'depth'] });
  });
  it('refuses an unknown name, orbit with pan, and a non-list', () => {
    expect(validateTakes(['fly']).ok).toBe(false);
    expect(validateTakes(['orbit', 'pan']).ok).toBe(false);
    expect(validateTakes('orbit').ok).toBe(false);
    expect(validateTakes(['close']).ok).toBe(false);
  });
});

describe('gesturesFromManifest (the subscription)', () => {
  it('needs the permission AND a non-empty valid list', () => {
    expect(gesturesFromManifest(OK)).toEqual({ ok: true, takes: ['orbit', 'depth'], actions: [], labels: {} });
    expect(gesturesFromManifest({ gestures: { takes: ['orbit'] } }).ok).toBe(false);
    expect(gesturesFromManifest({ permissions: ['gesture:receive'] }).ok).toBe(false);
    expect(gesturesFromManifest({ permissions: ['gesture:receive'], gestures: { takes: [] } }).ok).toBe(false);
  });
});

describe('gestureManifestProblem (the install)', () => {
  it('a manifest that says nothing about gestures is fine', () => {
    expect(gestureManifestProblem({ permissions: ['vault:read'] })).toBeNull();
    expect(gestureManifestProblem({})).toBeNull();
    expect(gestureManifestProblem(null)).toBeNull();
  });
  it('a whole block is fine', () => {
    expect(gestureManifestProblem(OK)).toBeNull();
  });
  it('a half-declared block is refused, with the reason', () => {
    expect(gestureManifestProblem({ gestures: { takes: ['orbit'] } })).toContain('gesture:receive');
    expect(gestureManifestProblem({ permissions: ['gesture:receive'] })).toContain('gestures.takes');
    expect(gestureManifestProblem({ permissions: ['gesture:receive'], gestures: { takes: ['fly'] } })).toContain('fly');
  });
});

describe("the app's own actions (lot 2)", () => {
  const EXPLODE = { id: 'explode', label: { en: 'Exploded view', fr: 'Vue éclatée' } };
  it('a valid list is kept, with its labels', () => {
    expect(validateActions([EXPLODE])).toEqual({ ok: true, actions: [EXPLODE] });
    expect(validateActions(undefined)).toEqual({ ok: true, actions: [] });
  });
  it('refuses a bad id, a twice-declared id, a missing or empty label, and too many actions', () => {
    expect(validateActions([{ id: 'Explode!', label: { en: 'x' } }]).ok).toBe(false);
    expect(validateActions([EXPLODE, EXPLODE]).ok).toBe(false);
    expect(validateActions([{ id: 'a', label: {} }]).ok).toBe(false);
    expect(validateActions([{ id: 'a', label: { en: '  ' } }]).ok).toBe(false);
    expect(validateActions([{ id: 'a' }]).ok).toBe(false);
    expect(validateActions(Array.from({ length: 9 }, (_, i) => ({ id: `a${i}`, label: { en: 'x' } }))).ok).toBe(false);
    expect(validateActions('explode').ok).toBe(false);
  });
  it('actions alone are a valid block; neither takes nor actions is not', () => {
    const base = { permissions: ['gesture:receive'] };
    expect(gesturesFromManifest({ ...base, gestures: { takes: [], actions: [EXPLODE] } })).toEqual({ ok: true, takes: [], actions: [EXPLODE], labels: {} });
    expect(gesturesFromManifest({ ...base, gestures: { takes: [] } }).ok).toBe(false);
    expect(gestureManifestProblem({ ...base, gestures: { takes: ['orbit'], actions: [{ id: 'X' }] } })).toContain('actions');
  });
  it('the label follows the language, then English, then the first one', () => {
    expect(actionLabel(EXPLODE, 'fr')).toBe('Vue éclatée');
    expect(actionLabel(EXPLODE, 'de')).toBe('Exploded view');
    expect(actionLabel({ id: 'x', label: { es: 'Explosión' } }, 'de')).toBe('Explosión');
  });
});

describe("the app's own words for a standard gesture (§32.14)", () => {
  it('keeps a label per language for a gesture the app takes', () => {
    const r = gesturesFromManifest({
      permissions: ['gesture:receive'],
      gestures: { takes: ['zoom', 'orbit'], labels: { zoom: { en: 'open the body', fr: 'éclater le corps' } } },
    });
    expect(r.ok && r.labels).toEqual({ zoom: { en: 'open the body', fr: 'éclater le corps' } });
  });

  it('refuses a label for a gesture the app does not take, never ignores it', () => {
    const r = gesturesFromManifest({
      permissions: ['gesture:receive'],
      gestures: { takes: ['orbit'], labels: { zoom: { en: 'open the body' } } },
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('not in takes: zoom');
  });

  it('refuses an empty, overlong or non-text label', () => {
    const block = (labels: unknown) => gesturesFromManifest({ permissions: ['gesture:receive'], gestures: { takes: ['zoom'], labels } });
    expect(block({ zoom: { en: '' } }).ok).toBe(false);
    expect(block({ zoom: { en: 'x'.repeat(41) } }).ok).toBe(false);
    expect(block({ zoom: { en: 3 } }).ok).toBe(false);
    expect(block({ zoom: {} }).ok).toBe(false);
    expect(block(['zoom']).ok).toBe(false);
  });

  it('no labels block is still a valid manifest, with no labels', () => {
    const r = gesturesFromManifest({ permissions: ['gesture:receive'], gestures: { takes: ['zoom'] } });
    expect(r.ok && r.labels).toEqual({});
  });
});
