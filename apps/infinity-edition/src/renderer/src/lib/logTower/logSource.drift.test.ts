// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * logSource.drift.test.ts — the tables that name a window stay true to the code.
 *
 * `logSource` gives an error to a window by where its stack points: a folder of
 * `components/widgets/`, or the name a window is lazy-loaded under. Both are
 * hand-written tables, and a window added without a row would have its errors
 * filed as "unattributed" from its first day, with nothing red anywhere.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_BUILTIN_ITEMS } from '../dockConfig';
import {
  WIDGET_FOLDER_OWNER, SHARED_WIDGET_FOLDERS, WIDGET_COMPONENT_OWNER, windowOfWidgetId, sourceFromId,
} from './logSource';
import { faceOf } from './sourceFace';
import { translate, setLang } from '../../i18n/useI18n';

const RENDERER = join(__dirname, '..', '..');
const WIDGETS = join(RENDERER, 'components', 'widgets');

describe('logSource tables', () => {
  it('give every folder of components/widgets an owner, or list it as shared', () => {
    const folders = readdirSync(WIDGETS).filter(name => statSync(join(WIDGETS, name)).isDirectory());
    const unowned = folders.filter(f => WIDGET_FOLDER_OWNER[f] === undefined && !SHARED_WIDGET_FOLDERS.has(f));
    expect(unowned).toEqual([]);
    // And no row for a folder that is gone: a stale row hides a rename.
    const stale = [...Object.keys(WIDGET_FOLDER_OWNER), ...SHARED_WIDGET_FOLDERS].filter(f => !folders.includes(f));
    expect(stale).toEqual([]);
  });

  it('know every window the canvas lazy-loads', () => {
    const registry = readFileSync(join(RENDERER, 'components', 'canvas', 'CanvasWidgets.tsx'), 'utf8');
    const names = [...registry.matchAll(/lazyWithRetry\([\s\S]*?\{\s*name:\s*'([A-Za-z0-9_]+)'/g)].map(m => m[1] ?? '');
    expect(names.length).toBeGreaterThan(40);
    // PluginWidget is the host frame of a cartridge: named in logSource, owned by none.
    const unknown = names.filter(n => n !== 'PluginWidget' && WIDGET_COMPONENT_OWNER[n] === undefined);
    expect(unknown).toEqual([]);
  });

  it('recognise every window of the dock catalogue as a window', () => {
    // `webcapture` opens the capture browser, which is not a widget component.
    const unknown = ALL_BUILTIN_ITEMS.map(i => i.id).filter(id => windowOfWidgetId(id) === null);
    expect(unknown).toEqual([]);
  });

  it('name every window they can give a line to: the dock label, or a title key that exists', () => {
    // Every id written in logSource.ts, in a table or in a `windowSource('…')` call.
    const source = readFileSync(join(__dirname, 'logSource.ts'), 'utf8');
    const ids = new Set<string>([
      ...Object.values(WIDGET_FOLDER_OWNER),
      ...Object.values(WIDGET_COMPONENT_OWNER),
      ...[...source.matchAll(/windowSource\('([a-z0-9-]+)'\)/g)].map(m => m[1] ?? ''),
    ]);
    expect(ids.size).toBeGreaterThan(30);
    setLang('en');
    // A name made up from the id (`Dev station`) is English on every screen:
    // three windows wore one until 2026-11-18.
    const unnamed = [...ids].filter(id => {
      const face = faceOf(sourceFromId(`window:${id}`), new Map());
      if (face.icon.type === 'dock') return false;
      return face.labelKey === undefined || translate(face.labelKey) === face.labelKey;
    });
    expect(unnamed).toEqual([]);
  });
});
