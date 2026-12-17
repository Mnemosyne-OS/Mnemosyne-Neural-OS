// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * runtimeKindIcon.test.ts — every engine main can list has its glyph, its name
 * and its short code, in every language. A kind added to the registry without
 * them would be drawn under its raw id.
 */
import { describe, it, expect } from 'vitest';
import { Cpu } from 'lucide-react';
import { RUNTIME_KIND_ICON, isKnownRuntimeKind, runtimeFamilyIcon, runtimeKindIcon } from './runtimeKindIcon';
import { KIND_CLOUD, KIND_LAN } from '../../../lib/logTower/liveMap';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';

const LOCALES = { en, fr, es, de, pt, ru, zh } as const;
const KINDS = Object.keys(RUNTIME_KIND_ICON).sort();
const REMOTE = [KIND_CLOUD, KIND_LAN].sort();

describe('the engines a screen can draw', () => {
  it('names every kind, in full and by its code, in every language', () => {
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const names = locale.devDiagnostics.runtime.kind as Record<string, string>;
      const codes = locale.devLogs.model as Record<string, string>;
      expect(Object.keys(names).sort(), `${lang}: full names`).toEqual(KINDS);
      // The map's dock also draws the two remote kinds, which are no engine:
      // they have a code like the others, and their full name is the map's own.
      expect(Object.keys(codes).sort(), `${lang}: codes`).toEqual([...KINDS, ...REMOTE].sort());
      expect(Object.keys(locale.devLogs.map.remote).sort(), `${lang}: remote names`).toEqual(REMOTE);
    }
  });

  it('keeps every code within the four letters a chip has room for', () => {
    for (const [lang, locale] of Object.entries(LOCALES)) {
      for (const [kind, code] of Object.entries(locale.devLogs.model as Record<string, string>)) {
        expect(code.length, `${lang}: ${kind}`).toBeGreaterThan(0);
        expect(code.length, `${lang}: ${kind}`).toBeLessThanOrEqual(4);
      }
    }
  });

  it('writes the same codes in every language: they are codes, like « CPU »', () => {
    for (const [lang, locale] of Object.entries(LOCALES)) {
      expect(locale.devLogs.model, lang).toEqual(en.devLogs.model);
    }
  });

  it('writes a CPU with its unit in every language, never a bare percentage', () => {
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const around = locale.devLogs.proc.ofOneCore.replace('{{n}}', '').replace('%', '');
      // « of one core », in that language's own letters: the Diagnostics window
      // writes the same reading as a share of the whole machine.
      expect(/\p{L}{2,}/u.test(around), `${lang}: ${locale.devLogs.proc.ofOneCore}`).toBe(true);
      expect(locale.devLogs.proc.ofOneCore, lang).toContain('{{n}}');
    }
  });

  it('gives the graphics-card twin of an engine that engine’s glyph', () => {
    expect(runtimeFamilyIcon('embed-gpu')).toBe(RUNTIME_KIND_ICON.embed);
    // No engine called « stt »: the twin keeps its own glyph.
    expect(runtimeFamilyIcon('stt-gpu')).toBe(RUNTIME_KIND_ICON['stt-gpu']);
    expect(runtimeFamilyIcon('llm')).toBe(RUNTIME_KIND_ICON.llm);
    expect(runtimeFamilyIcon('future-gpu')).toBe(Cpu);
  });

  it('draws a kind it does not know with the generic glyph, and says it does not know it', () => {
    expect(isKnownRuntimeKind('llm')).toBe(true);
    expect(runtimeKindIcon('llm')).toBe(RUNTIME_KIND_ICON.llm);
    expect(isKnownRuntimeKind('future-engine')).toBe(false);
    expect(runtimeKindIcon('future-engine')).toBe(Cpu);
    // A name every object has is not an engine.
    expect(isKnownRuntimeKind('toString')).toBe(false);
    expect(runtimeKindIcon('constructor')).toBe(Cpu);
  });
});
