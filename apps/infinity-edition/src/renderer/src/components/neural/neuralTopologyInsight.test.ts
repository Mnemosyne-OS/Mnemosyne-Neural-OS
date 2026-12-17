// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getTopologyInsight } from './neuralTopologyInsight';
import en from '../../i18n/locales/en.json';
import fr from '../../i18n/locales/fr.json';
import es from '../../i18n/locales/es.json';
import de from '../../i18n/locales/de.json';
import pt from '../../i18n/locales/pt.json';
import ru from '../../i18n/locales/ru.json';
import zh from '../../i18n/locales/zh.json';

const TOPOLOGIES = ['brain','spherical','toroidal','flat','mobius','klein','lorenz','double_helix','trefoil','rossler','dini','seashell','torus_knot','borromean','astroid','enneper','saddle','catenoid','clifford'];
const LOCALES = { en, fr, es, de, pt, ru, zh } as Record<string, Record<string, unknown>>;

/** Resolves a dotted key the way the app does, returning '' when it is missing. */
function lookup(locale: Record<string, unknown>, key: string): string {
  let node: unknown = locale;
  for (const part of key.split('.')) {
    node = node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
  }
  return typeof node === 'string' ? node : '';
}

describe('getTopologyInsight', () => {
  // The English fallbacks were removed: a key missing from a locale would now
  // render as an empty title, so every topology must resolve in all 7.
  for (const [name, locale] of Object.entries(LOCALES)) {
    it(`resolves a title and description for every topology in ${name}`, () => {
      for (const topology of TOPOLOGIES) {
        const insight = getTopologyInsight(topology, (key) => lookup(locale, key));
        expect(insight.title, `${name}/${topology} title`).not.toBe('');
        expect(insight.desc, `${name}/${topology} desc`).not.toBe('');
        expect(insight.formula, `${name}/${topology} formula`).not.toBe('');
      }
    });
  }
});
