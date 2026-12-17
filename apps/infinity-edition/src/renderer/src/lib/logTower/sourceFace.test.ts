// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sourceFace.test.ts — a journal source is shown under the name and the icon
 * the person already knows it by.
 */
import { describe, it, expect } from 'vitest';
import { faceOf, faceName, compactCount, shortFile, type CartridgeFace } from './sourceFace';
import { sourceFromId, UNKNOWN_SOURCE, ENGINE_FAMILIES } from './logSource';
import { PANEL_ORDER } from './towerView';
import { translate, setLang } from '../../i18n/useI18n';

setLang('en');

const none = new Map<string, CartridgeFace>();
const t = (key: string) => `t(${key})`;

describe('faceOf', () => {
  it("gives a window the dock's own item: its catalogue label and its icon", () => {
    const face = faceOf(sourceFromId('window:review'), none);
    expect(face.label).toBe('Review');
    expect(face.icon).toMatchObject({ type: 'dock', item: { id: 'review', type: 'builtin' } });
  });

  it('names a window that is not in the dock catalogue through its own title key', () => {
    const face = faceOf(sourceFromId('window:settings'), none);
    expect(faceName(face, t)).toBe('t(nav.settings)');
    expect(face.icon).toEqual({ type: 'system', key: 'sys-settings', glyph: '⚙' });
  });

  it('names the three windows the dock does not list under the title each one wears', () => {
    const key = (id: string) => faceName(faceOf(sourceFromId(`window:${id}`), none), t);
    expect(key('dev-station')).toBe('t(devStation.title)');
    expect(key('night-translate')).toBe('t(nightTranslate.title)');
    expect(key('data-widget')).toBe('t(dataWidget.untitled)');
  });

  it('makes a window id nobody named readable rather than hiding it', () => {
    expect(faceOf(sourceFromId('window:some-new-window'), none).label).toBe('Some new window');
  });

  it("shows a cartridge under its manifest's name and its own picture", () => {
    const installed = new Map<string, CartridgeFace>([
      ['@mnemosyne-plugins/mnemo-resto', { name: 'MnemoResto', iconUrl: 'data:image/svg+xml,x' }],
    ]);
    const face = faceOf(sourceFromId('cartridge:@mnemosyne-plugins/mnemo-resto'), installed);
    expect(face.label).toBe('MnemoResto');
    expect(face.icon).toMatchObject({
      type: 'dock',
      // The id usePinToDock gives it: the derived hue matches its dock icon.
      item: { id: 'plugin-@mnemosyne-plugins/mnemo-resto', type: 'plugin', iconUrl: 'data:image/svg+xml,x' },
    });
  });

  it('falls back to the last segment of the id for a cartridge it knows nothing about', () => {
    const face = faceOf(sourceFromId('cartridge:@local/benchq'), none);
    expect(face.label).toBe('benchq');
    expect(face.icon).toMatchObject({ type: 'dock', item: { icon: '🧩' } });
  });

  it('names an engine through the locale, and prints a raw tag as the tag it is', () => {
    expect(faceName(faceOf(sourceFromId('engine:vault'), none), t)).toBe('t(devLogs.source.vault)');
    expect(faceOf(sourceFromId('tag:SITH'), none)).toEqual({ label: '[SITH]', icon: { type: 'tag' } });
    expect(faceName(faceOf(UNKNOWN_SOURCE, none), t)).toBe('t(devLogs.source.unknown)');
  });
});

describe('the names the locale has to carry', () => {
  // These keys are BUILT (`devLogs.source.${family}`), so the scan that holds
  // every literal t() key to en.json never sees them. A family added without
  // its name would print the raw key on a tile.
  it('has a name for every engine family, for the unattributed bucket, the panels and the two sides', () => {
    const keys = [
      ...ENGINE_FAMILIES.map(f => `devLogs.source.${f}`),
      'devLogs.source.unknown',
      ...PANEL_ORDER.map(p => `devLogs.panel.${p}`),
      'devLogs.side.main', 'devLogs.side.renderer',
    ];
    const raw = keys.filter(k => translate(k) === k);
    expect(raw).toEqual([]);
    expect(keys).toHaveLength(ENGINE_FAMILIES.length + PANEL_ORDER.length + 3);
  });

  it('never gives two sources the same name, or two tiles could not be told apart', () => {
    const names = [...ENGINE_FAMILIES.map(f => translate(`devLogs.source.${f}`)), translate('devLogs.side.renderer'), translate('devLogs.side.main')];
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('sourceFromId', () => {
  it('round-trips every kind, and refuses an engine family that does not exist', () => {
    for (const id of ['window:review', 'cartridge:@a/b', 'engine:voice', 'tag:LAW', 'unknown']) {
      expect(sourceFromId(id).id).toBe(id);
    }
    expect(sourceFromId('engine:nope')).toBe(UNKNOWN_SOURCE);
    expect(sourceFromId('garbage')).toBe(UNKNOWN_SOURCE);
  });
});

describe('compactCount', () => {
  it('is exact under a thousand and rounds DOWN above it', () => {
    expect(compactCount(0)).toBe('0');
    expect(compactCount(999)).toBe('999');
    expect(compactCount(1663)).toBe('1.6k');
    expect(compactCount(21_823)).toBe('21k');
    expect(compactCount(2_170_000)).toBe('2.1M');
  });

  it('is a dash for a number nobody measured', () => {
    expect(compactCount(Number.NaN)).toBe('—');
    expect(compactCount(-1)).toBe('—');
  });
});

describe('shortFile', () => {
  it('keeps the folder and the file', () => {
    expect(shortFile('components/widgets/review/FilmPage.tsx')).toBe('review/FilmPage.tsx');
    expect(shortFile('index.js')).toBe('index.js');
  });
});
