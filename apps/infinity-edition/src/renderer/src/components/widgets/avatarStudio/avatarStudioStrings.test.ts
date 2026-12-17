// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * avatarStudioStrings.test.ts — every placeholder in the Avatar Studio's strings
 * is one t() fills. Found on 2026-10-28 (doc 181 §11.6): `{n}`, `{name}`,
 * `{engine}` and `{s}` in all seven locales, while `interpolate` (useI18n) only
 * replaces `{{name}}`. The Desktops tab printed « Desktop {n} » and « Worn:
 * {name} » on screen; the studio's tests mock t() as the identity, so no test
 * could see it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const LOCALES = path.join(__dirname, '../../../i18n/locales');
const LANGS = ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'];
/** A `{word}` that is not part of a `{{word}}`. */
const SINGLE = /(^|[^{])\{(\w+)\}(?!\})/;

function singleBraces(node: unknown, at: string, out: string[]): string[] {
  if (typeof node === 'string') { if (SINGLE.test(node)) out.push(`${at} = ${node}`); return out; }
  if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) singleBraces(v, at ? `${at}.${k}` : k, out);
  return out;
}

describe('the Avatar Studio strings', () => {
  it.each(LANGS)('%s: every placeholder is {{name}}, the only form t() fills', lang => {
    const bundle = JSON.parse(fs.readFileSync(path.join(LOCALES, `${lang}.json`), 'utf8')) as Record<string, unknown>;
    expect(bundle.avatarStudio).toBeTruthy();
    expect(singleBraces(bundle.avatarStudio, 'avatarStudio', [])).toEqual([]);
  });

  it('the guard sees a single brace, and leaves a double one alone', () => {
    expect(singleBraces({ a: 'Desktop {n}' }, '', [])).toEqual(['a = Desktop {n}']);
    expect(singleBraces({ a: 'Desktop {{n}}', b: '{{s}} s' }, '', [])).toEqual([]);
  });
});
