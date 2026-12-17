// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * gluedSuffixes.test.ts — no English suffix glued onto a translated word.
 *
 * Found 2026-09-27 under a « ✓ Téléchargé » badge: 26 strings in four locales
 * had been produced by gluing « -ed », « -ing » or « -d » onto a translated
 * stem — « Скачатьed », « 下载ing », « Herunterladened », « ✓ 保存d » — plus a
 * Portuguese locale carrying Spanish (« Descargado »). The parity test only
 * checks that a key EXISTS in every locale, so all of them passed it.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function flatten(o: unknown, prefix = '', out: Array<[string, string]> = []): Array<[string, string]> {
  if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (typeof o === 'string') out.push([prefix, o]);
  return out;
}

const read = (l: string) =>
  JSON.parse(readFileSync(resolve(__dirname, 'locales', `${l}.json`), 'utf8').replace(/^\uFEFF/, ''));

describe('no glued English suffix', () => {
  // A Cyrillic or CJK character directly followed by an English suffix is
  // never a word in Russian or Chinese.
  for (const l of ['ru', 'zh']) {
    it(`${l}: no « -ed / -ing / -d » stuck to a translated stem`, () => {
      const bad = flatten(read(l)).filter(([, v]) => /[\u0400-\u04FF\u4E00-\u9FFF](ed|ing|d)\b/.test(v));
      expect(bad).toEqual([]);
    });
  }

  it('de: no « -ening / -ened » on a German stem', () => {
    const bad = flatten(read('de')).filter(([, v]) => /\b\w*(lad|such)(ening|ened)\b/i.test(v));
    expect(bad).toEqual([]);
  });

  it('pt: the download labels are Portuguese, not Spanish', () => {
    const bad = flatten(read('pt')).filter(([, v]) => /\b(Descargado|Descargando|Descargar)\b/.test(v));
    expect(bad).toEqual([]);
  });
});
