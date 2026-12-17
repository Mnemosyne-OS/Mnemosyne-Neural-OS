// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * gestureDescriptions.test.ts — a remapped gesture is described by its new
 * pose on every surface, and the keys exist in every language.
 */
import { describe, it, expect } from 'vitest';
import { hudRows, planeBlock, rowBlocked, handsKey, appHudRows, withEffect } from './gestureDescriptions';
import { DEFAULT_GESTURE_ASSIGNMENTS, type GestureAssignments } from '../../../../../shared/gesture/gestureSettingsModel';
import fr from '../../../i18n/locales/fr.json';
import en from '../../../i18n/locales/en.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';

const ONE: GestureAssignments = { recenter: 'oneHand', desktopSwitch: 'oneHand', select: 'openHand' };

const keyOf = (rows: ReturnType<typeof hudRows>, id: string) => rows.find((r) => r.id === id)?.labelKey;

describe('the cheat-sheet follows the remap', () => {
  it('names the default poses', () => {
    const rows = hudRows(DEFAULT_GESTURE_ASSIGNMENTS);
    expect(keyOf(rows, 'recenter')).toBe('gestures.hud.recenter');
    expect(keyOf(rows, 'desktop')).toBe('gestures.hud.desktop');
    expect(keyOf(rows, 'select')).toBe('gestures.hud.select');
  });

  it('names the one-hand and open-hand poses once remapped', () => {
    const rows = hudRows(ONE);
    expect(keyOf(rows, 'recenter')).toBe('gestures.hud.recenterOne');
    expect(keyOf(rows, 'desktop')).toBe('gestures.hud.desktopOne');
    expect(keyOf(rows, 'select')).toBe('gestures.hud.selectOpen');
    expect(rows.find((r) => r.id === 'recenter')?.icon).toBe('✋');
  });

  it('each remap moves only its own row', () => {
    const rows = hudRows({ ...DEFAULT_GESTURE_ASSIGNMENTS, desktopSwitch: 'oneHand' });
    expect(keyOf(rows, 'recenter')).toBe('gestures.hud.recenter');
    expect(keyOf(rows, 'desktop')).toBe('gestures.hud.desktopOne');
  });

  it('has a row for every gesture, close included (mutant X48)', () => {
    expect(hudRows(DEFAULT_GESTURE_ASSIGNMENTS).map(r => r.id)).toContain('close');
    expect(hudRows(DEFAULT_GESTURE_ASSIGNMENTS)).toHaveLength(10);
  });
});

describe('every key exists in every language', () => {
  const locales = { fr, en, es, de, pt, ru, zh } as Record<string, unknown>;
  const read = (o: unknown, path: string) =>
    path.split('.').reduce<unknown>((acc, p) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[p] : undefined), o);
  const keys = new Set([
    'gestures.hud.planeLocked', 'gestures.hud.planeFullscreen',
    'gestures.hud.didRecenterBlocked', 'gestures.hud.didDesktopNone',
    ...[0, 1, 2].map(n => handsKey(n as 0 | 1 | 2) as string),
    ...hudRows(DEFAULT_GESTURE_ASSIGNMENTS).map((r) => r.labelKey), ...hudRows(ONE).map((r) => r.labelKey),
  ]);
  for (const [lang, file] of Object.entries(locales)) {
    it(lang, () => {
      for (const k of keys) expect(typeof read(file, k), `${lang}:${k}`).toBe('string');
    });
  }
});

describe('when the plane cannot move', () => {
  it('a locked canvas blocks it, and is named before a fullscreen window', () => {
    expect(planeBlock(false, false)).toBe('locked');
    expect(planeBlock(false, true)).toBe('locked');
    expect(planeBlock(true, true)).toBe('fullscreen');
    expect(planeBlock(true, false)).toBeNull();
  });

  it('nothing blocks while the fullscreen neural map owns the gestures', () => {
    expect(planeBlock(false, true, true)).toBeNull();
    expect(planeBlock(true, true, true)).toBeNull();
  });

  it('a locked canvas dims pan, zoom and recentre', () => {
    expect(rowBlocked('pan', 'locked')).toBe(true);
    expect(rowBlocked('zoom', 'locked')).toBe(true);
    expect(rowBlocked('recenter', 'locked')).toBe(true);
    expect(rowBlocked('desktop', 'locked')).toBe(false);
    expect(rowBlocked('select', 'locked')).toBe(false);
  });

  it('a fullscreen window dims pan and zoom only', () => {
    expect(rowBlocked('pan', 'fullscreen')).toBe(true);
    expect(rowBlocked('zoom', 'fullscreen')).toBe(true);
    expect(rowBlocked('recenter', 'fullscreen')).toBe(false);
  });

  it('nothing is dimmed when the plane moves', () => {
    expect(rowBlocked('pan', null)).toBe(false);
  });
});

describe('the hand count', () => {
  it('names 0, 1 and 2, and says nothing when no camera runs', () => {
    expect(handsKey(0)).toBe('gestures.hud.hands0');
    expect(handsKey(1)).toBe('gestures.hud.hands1');
    expect(handsKey(2)).toBe('gestures.hud.hands2');
    expect(handsKey(null)).toBeNull();
  });
});

describe("an app's own words for a standard gesture (§32.14)", () => {
  const client = (labels?: Record<string, Record<string, string>>) => ({
    takes: ['zoom', 'orbit'] as const,
    appId: '@x/atlas',
    actions: [],
    describe: { name: 'Atlas', actions: [], labels },
    receive: () => true,
  });

  it("the line keeps the host's pose and says the app's effect", () => {
    expect(withEffect('Pincer à deux mains → zoomer', 'éclater le corps')).toBe('Pincer à deux mains → éclater le corps');
    expect(withEffect('no arrow here', 'open')).toBe('open');
  });

  it("the cheat-sheet row of a relabelled gesture carries the effect in the reader's language", () => {
    const rows = appHudRows(client({ zoom: { en: 'open the body', fr: 'éclater le corps' } }) as never, {}, 'fr')!.rows;
    expect(rows.find(r => r.key === 'zoom')?.effect).toBe('éclater le corps');
    // A gesture the app did not relabel keeps the host's line alone.
    expect(rows.find(r => r.key === 'orbit')?.effect).toBeUndefined();
  });

  it('a language the app did not write falls back to English', () => {
    const rows = appHudRows(client({ zoom: { en: 'open the body' } }) as never, {}, 'de')!.rows;
    expect(rows.find(r => r.key === 'zoom')?.effect).toBe('open the body');
  });
});
