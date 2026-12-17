// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * accentColorGuardrail.test.ts — the accent is ONE variable, never a literal.
 *
 * Settings → Appearance lets the user replace the app accent by overriding
 * `--accent-violet` inline on <html> (useWidgetStyle). That contract only holds
 * if no component hardcodes the violet beside the variable: a raw
 * `rgba(124,77,255,…)` wash or the old `hsla(262,…)` text tint stays violet
 * whatever the user picked — 59 of those were swept in the accent-system pass,
 * and this scan keeps the count at zero.
 *
 * Palette DATA (spine colors, conversation/folder palettes, store banner
 * accents) legitimately contains the violet HEX `#7c4dff` as one entry among
 * many, and `var(--accent-violet, #7c4dff)` fallbacks are harmless — so only
 * the wash/tint patterns are banned: they are how the accent gets hardcoded as
 * chrome. Fix a hit by writing
 * `color-mix(in srgb, var(--accent-violet, #7c4dff) N%, transparent)`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC_ROOT = join(__dirname, '..');

const BANNED: Array<[string, RegExp]> = [
  ['hardcoded accent wash rgba(124,77,255,…)', /rgba\(\s*124\s*,\s*77\s*,\s*255\b/],
  ['hardcoded accent tint hsla(262,…)', /hsla\(\s*262\s*,/],
  // The second family: ~30 call sites grew around the phantom --accent/--accent-soft,
  // each fallback shipping this lilac. The variables are real now (globals.css
  // aliases them to --accent-violet) — the literals must never come back.
  ['hardcoded lilac wash rgba(124,108,255,…)', /rgba\(\s*124\s*,\s*108\s*,\s*255\b/],
  ['hardcoded lilac hex #7c6cff', /#7c6cff/i],
];

/** Every .ts/.tsx/.css under the renderer src, tests excluded. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) {
      out.push(...sourceFiles(abs));
    } else if (/\.(ts|tsx|css)$/.test(name) && !/\.test\./.test(name)) {
      out.push(abs);
    }
  }
  return out;
}

describe('accent color guardrail — no hardcoded violet chrome', () => {
  const files = sourceFiles(SRC_ROOT);

  it('scans a plausible tree (the walk itself must not silently miss everything)', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  for (const [label, pattern] of BANNED) {
    it(`bans ${label}`, () => {
      const hits: string[] = [];
      for (const abs of files) {
        const lines = readFileSync(abs, 'utf8').split('\n');
        lines.forEach((line, i) => {
          if (pattern.test(line)) hits.push(`${abs.slice(SRC_ROOT.length + 1)}:${i + 1}`);
        });
      }
      expect(hits, `use color-mix over var(--accent-violet) instead:\n  ${hits.join('\n  ')}`)
        .toEqual([]);
    });
  }
});
