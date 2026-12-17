// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * i18n-completeness.test.ts — Cross-locale key parity tests
 *
 * Ensures that every key defined in any locale is present in all others.
 * Prevents regression when adding new translations.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import en from './locales/en.json';
import fr from './locales/fr.json';
import es from './locales/es.json';
import de from './locales/de.json';
import pt from './locales/pt.json';
import ru from './locales/ru.json';
import zh from './locales/zh.json';

/** Recursively collect all leaf keys as dot-separated paths */
function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      keys.push(...collectKeys(value as Record<string, unknown>, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys;
}

/** Resolve a dot-path key against a nested object */
function resolveKey(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

describe('i18n — Cross-locale parity', () => {
  const enKeys = collectKeys(en);
  const frKeys = collectKeys(fr);
  const esKeys = collectKeys(es);

  describe('EN → FR completeness', () => {
    const missingInFr = enKeys.filter(k => resolveKey(fr, k) === undefined);

    it('all EN keys exist in FR', () => {
      if (missingInFr.length > 0) {
        console.warn('Missing in FR:', missingInFr);
      }
      expect(missingInFr).toEqual([]);
    });
  });

  describe('EN → ES completeness', () => {
    const missingInEs = enKeys.filter(k => resolveKey(es, k) === undefined);

    it('all EN keys exist in ES', () => {
      if (missingInEs.length > 0) {
        console.warn('Missing in ES:', missingInEs);
      }
      expect(missingInEs).toEqual([]);
    });
  });

  // The beta languages (2026-08 expansion) hold the same contract as FR/ES:
  // every EN key exists, no extras — the parity the language selector relies on.
  for (const [name, bundle] of [['DE', de], ['PT', pt], ['RU', ru], ['ZH', zh]] as const) {
    describe(`EN → ${name} completeness`, () => {
      it(`all EN keys exist in ${name}, and ${name} adds none`, () => {
        const missing = enKeys.filter(k => resolveKey(bundle, k) === undefined);
        const extra = collectKeys(bundle).filter(k => resolveKey(en, k) === undefined);
        if (missing.length > 0) console.warn(`Missing in ${name}:`, missing.slice(0, 20));
        if (extra.length > 0) console.warn(`Extra in ${name}:`, extra.slice(0, 20));
        expect(missing).toEqual([]);
        expect(extra).toEqual([]);
      });
    });
  }

  describe('FR → EN completeness', () => {
    const missingInEn = frKeys.filter(k => resolveKey(en, k) === undefined);

    it('all FR keys exist in EN (or are intentional extras)', () => {
      if (missingInEn.length > 0) {
        console.info('Extra FR keys (not in EN):', missingInEn);
      }
      expect(missingInEn.length).toBeLessThan(20);
    });
  });

  describe('Key counts', () => {
    it('EN has at least 250 translation keys', () => {
      expect(enKeys.length).toBeGreaterThanOrEqual(250);
    });

    it('FR has at least 250 translation keys', () => {
      expect(frKeys.length).toBeGreaterThanOrEqual(250);
    });

    it('ES has at least 250 translation keys', () => {
      expect(esKeys.length).toBeGreaterThanOrEqual(250);
    });
  });

  describe('Critical keys presence', () => {
    const criticalPaths = [
      'titlebar.appName',
      'titlebar.close',
      'titlebar.minimize',
      'titlebar.maximize',
      'titlebar.p1.title',
      'titlebar.p1.cancel',
      'settings.nav.setup',
      'settings.title',
      'onboarding.embedding.title',
      'onboarding.stepLabels.embedding',
    ];

    for (const keyPath of criticalPaths) {
      it(`critical key "${keyPath}" exists in EN`, () => {
        expect(resolveKey(en, keyPath)).toBeDefined();
      });

      it(`critical key "${keyPath}" exists in FR`, () => {
        expect(resolveKey(fr, keyPath)).toBeDefined();
      });

      it(`critical key "${keyPath}" exists in ES`, () => {
        expect(resolveKey(es, keyPath)).toBeDefined();
      });
    }
  });
});

/**
 * Duplicate keys are LEGAL JSON and the last one silently wins, so every check
 * above — which works on the parsed object — is blind to them. Adding a
 * `"disk": { … }` block to a namespace that already had `"disk": "Disk"` lower
 * down therefore produced a section that rendered raw key names, with the whole
 * suite green (caught by review, 2026-08-01).
 *
 * Scans the raw text instead: these files are pretty-printed one key per line,
 * so a key repeated at the same depth inside the same block is a duplicate.
 */
describe('i18n — no duplicate keys', () => {
  const RAW: Array<[string, string]> = [
    ['en', readFileSync(join(__dirname, 'locales', 'en.json'), 'utf-8')],
    ['fr', readFileSync(join(__dirname, 'locales', 'fr.json'), 'utf-8')],
    ['es', readFileSync(join(__dirname, 'locales', 'es.json'), 'utf-8')],
    ['de', readFileSync(join(__dirname, 'locales', 'de.json'), 'utf-8')],
    ['pt', readFileSync(join(__dirname, 'locales', 'pt.json'), 'utf-8')],
    ['ru', readFileSync(join(__dirname, 'locales', 'ru.json'), 'utf-8')],
    ['zh', readFileSync(join(__dirname, 'locales', 'zh.json'), 'utf-8')],
  ];

  /** Duplicate key paths, as `parent.key` with the offending line numbers. */
  function findDuplicates(source: string): string[] {
    const seen = new Map<string, number[]>();   // "depth|path" → lines
    const stack: string[] = [];                  // enclosing key per depth
    const dupes: string[] = [];

    source.split('\n').forEach((line, i) => {
      const m = /^(\s*)"([^"]+)"\s*:/.exec(line);
      const closes = (line.match(/[}\]]/g) || []).length - (line.match(/[{[]/g) || []).length;
      if (m) {
        const [, indent = '', name = ''] = m;
        const depth = Math.floor(indent.length / 2);
        stack.length = Math.max(0, depth);
        const key = `${depth}|${[...stack, name].join('.')}`;
        const at = seen.get(key);
        if (at) { at.push(i + 1); if (at.length === 2) dupes.push(key); }
        else seen.set(key, [i + 1]);
        if (/[{[]\s*$/.test(line)) stack[depth] = name;
      } else if (closes > 0) {
        stack.length = Math.max(0, stack.length - closes);
      }
    });

    return dupes.map(k => `${k.split('|')[1]} (lines ${(seen.get(k) ?? []).join(', ')})`);
  }

  for (const [name, source] of RAW) {
    it(`${name}.json defines every key once`, () => {
      const dupes = findDuplicates(source);
      expect(dupes, `duplicate keys silently override each other:\n  ${dupes.join('\n  ')}`)
        .toEqual([]);
    });
  }
});

/**
 * Parity above only compares the locale files to EACH OTHER: a key the UI asks
 * for but NO locale defines is invisible to it — every bundle agrees it is
 * absent, and `t()` renders the raw key path on screen. That is how the whole
 * `vaultManager.docwatchModal.*` namespace shipped as literal
 * "vaultManager.docwatchModal.title" text in the DocWatch modal (2026-08-18).
 *
 * Scans the renderer for `t('some.key')` literals and asserts EN defines each.
 * Keys assembled at runtime (`t('ocr.stage.' + s)`) end with a dot and are
 * skipped — a concatenated suffix cannot be resolved statically.
 */
describe('i18n — every key used in the UI exists', () => {
  const RENDERER = join(__dirname, '..');
  const LITERAL = /\bt\(\s*'([A-Za-z0-9_.]+)'/g;

  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'locales' ? [] : walk(full);
      if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
      return [full];
    });
  }

  // Reads ~1 850 renderer sources. One after the other they took 72 s on a
  // loaded machine (each cold read waits on the antivirus), so they are read
  // in parallel batches: the waits overlap instead of adding up.
  const READ_BATCH = 64;
  async function readAll(files: string[]): Promise<Array<[string, string]>> {
    const out: Array<[string, string]> = [];
    for (let i = 0; i < files.length; i += READ_BATCH) {
      const batch = files.slice(i, i + READ_BATCH);
      const texts = await Promise.all(batch.map(f => readFile(f, 'utf-8')));
      batch.forEach((f, j) => out.push([f, texts[j]!]));
    }
    return out;
  }

  it('EN defines every t() key the renderer asks for', async () => {
    const missing: string[] = [];
    for (const [file, source] of await readAll(walk(RENDERER))) {
      for (const [, key] of source.matchAll(LITERAL)) {
        if (!key || !key.includes('.') || key.endsWith('.')) continue;
        if (resolveKey(en, key) === undefined) {
          missing.push(`${key} — ${file.slice(RENDERER.length + 1)}`);
        }
      }
    }
    expect([...new Set(missing)], `keys rendered as raw text in the UI:\n  ${missing.join('\n  ')}`)
      .toEqual([]);
  }, 60_000);
});
