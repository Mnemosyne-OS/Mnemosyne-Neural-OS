// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * cssTokenDrift.test.ts — every `var(--token)` the Governance surfaces name has to
 * exist in `globals.css`.
 *
 * 🚨 THE BUG THIS EXISTS FOR. `HealthSection` painted its most important line — the
 * one saying "N vaults could not be opened, so the numbers below are a MINIMUM" —
 * with `var(--accent-warn-text, #fbbf24)`. That token is defined nowhere: the real
 * name is `--accent-warning-text`. So the line always fell through to the literal,
 * in BOTH themes, and on the light paper theme a pale yellow on near-white is the
 * caveat nobody reads. One letter off a token name is invisible in review, invisible
 * in jsdom (it does not resolve custom properties, so the mutation that puts the
 * wrong name back survives every rendering test), and invisible in the dark theme
 * where the fallback happens to look plausible.
 *
 * 🎭 This reads TEXT, and says so. It proves a name is declared somewhere in the
 * stylesheet — not that its value is right, not that the contrast works, and not
 * that the element is visible. That is the whole of what a cheap mechanical check
 * can promise, and it is exactly the half that rotted.
 *
 * ⚖️ Scoped to the Governance surfaces on purpose. A repo-wide sweep belongs to
 * whoever owns the repo-wide drift guards; this one covers the files it was written
 * next to, and a floor keeps it from passing because it scanned nothing.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const HERE = __dirname;
const RENDERER = join(HERE, '..', '..');
const CSS = join(RENDERER, 'styles', 'globals.css');

/** The Governance surfaces: this folder, plus the window that holds them. */
function sources(): string[] {
  const here = readdirSync(HERE)
    .filter(n => /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n))
    .map(n => join(HERE, n));
  return [...here, join(RENDERER, 'components', 'widgets', 'GovernanceWidget.tsx')];
}

/** `var(--name` — the reference, whether or not it carries a fallback. */
const USED = /var\(\s*(--[A-Za-z0-9-]+)/g;
/** `--name:` at the start of a declaration — the definition. */
const DEFINED = /(?:^|[{;\s])(--[A-Za-z0-9-]+)\s*:/g;

describe('Governance — every CSS variable it names is declared', () => {
  it('finds the stylesheet it checks against (a moved file must fail loudly)', () => {
    // Without this, a rename turns the guard below into a test that reads an empty
    // set of definitions and then agrees that nothing is defined — or, worse, throws
    // in a way someone silences.
    expect(existsSync(CSS), `globals.css not at ${CSS}`).toBe(true);
  });

  it('🚨 names no token that globals.css does not define', () => {
    const css = readFileSync(CSS, 'utf-8');
    const defined = new Set([...css.matchAll(DEFINED)].map(m => m[1]!));
    // 🎭 A parse that found nothing would call every reference undefined, which reads
    // as a catastrophe and gets the test deleted rather than the code fixed.
    expect(defined.size, 'parsed no custom properties out of globals.css').toBeGreaterThan(50);

    const files = sources();
    expect(files.length, 'walked no Governance sources').toBeGreaterThan(2);

    const missing: string[] = [];
    let referenced = 0;
    for (const file of files) {
      for (const m of readFileSync(file, 'utf-8').matchAll(USED)) {
        referenced += 1;
        if (!defined.has(m[1]!)) missing.push(`${file.split(/[\\/]/).pop()} → ${m[1]}`);
      }
    }

    // Collected, then asserted once: an expect inside the loop stops at the first
    // offender and hides the rest.
    expect(missing).toEqual([]);
    expect(referenced, 'read no var() references at all').toBeGreaterThan(10);
  });
});
