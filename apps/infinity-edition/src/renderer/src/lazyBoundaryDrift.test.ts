// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * lazyBoundaryDrift.test.ts — a chunk that does not arrive may not take down
 * more than itself.
 *
 * The bug this exists for, 2026-09-12: opening Notes in dev threw "Failed to
 * fetch dynamically imported module" and the WHOLE canvas was replaced by one
 * crash screen. `CanvasWidgets` mounted twenty-two lazy widgets with a
 * `<Suspense>` each and no boundary at all, so the rejection travelled up to
 * App's. The audit that followed found the same shape in four more places, and
 * something worse: `main.tsx` rendered `<App />` bare, so a throw in the title
 * bar, the bug-report provider or the card stack found NO boundary anywhere
 * and React unmounted the root. Not a crash screen. A blank window.
 *
 * Nothing caught any of it, and the reason is worth writing down: the boundary
 * had tests, the fallback had tests, the lazy wrapper had tests. Each piece was
 * right. What nobody tested was whether they were connected, and a suite of
 * green pieces says nothing about that (doc 96 §11).
 *
 * ⚠️ What this guard is, exactly: a file-level rule, not a proof. It refuses a
 * file that mounts lazy chunks and mentions no boundary at all, and it refuses
 * a root that renders the app bare. It CANNOT see whether the boundary wraps
 * the right subtree: a component can be assigned to a variable far from the
 * tag that contains it, which is the very shape CanvasWidgets uses. The proof
 * that the containment works is runtime and lives in
 * components/canvas/CanvasWidgets.crash.test.tsx.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';

const ROOT = __dirname;
const MAIN = join(dirname(ROOT), 'main.tsx');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'out']);

/**
 * Only the real thing counts.
 *
 * 🪤 This list first read `['ErrorBoundary', 'CanvasLayer']`, trusting the
 * canvas wrapper by NAME, and a mutation caught it: gut `CanvasLayer` so it
 * renders its children bare, and the guard still passed, because the file
 * still said "CanvasLayer" in fifteen places. A helper qualifies through what
 * it CONTAINS, which for SpatialCanvas is an ErrorBoundary in the helper's own
 * body. That the helper keeps containing one is pinned separately, in
 * components/canvas/canvasLayerBoundaryDrift.test.ts.
 */
const BOUNDARY_TOKENS = ['ErrorBoundary'];

/**
 * Whole word, never a substring.
 *
 * 🪤 The second thing the mutation found: `TodoCanvasLayer.tsx` passed the
 * first version of this guard and had no boundary at all. Its own component
 * name simply CONTAINS the token that was being searched for. A file cannot
 * vouch for itself by being called something.
 */
function hasBoundary(src: string): boolean {
  return BOUNDARY_TOKENS.some(t => new RegExp(`(^|[^A-Za-z0-9_])${t}\\b`).test(src));
}

/**
 * Files that mount lazy chunks and name no boundary themselves, because one
 * sits directly above them. Each entry says WHICH, so the claim can be checked
 * rather than believed, and so an entry cannot quietly become false.
 */
const COVERED_ELSEWHERE: Record<string, string> = {
  'components/canvas/BackgroundLayer.tsx':
    'SpatialCanvas mounts it inside <CanvasLayer name="background">',
  'components/canvas/CanvasCapture.tsx':
    'SpatialCanvas mounts it inside <CanvasLayer name="capture-doors">',
  'components/settings/pages/AboutPage.tsx':
    'SettingsContent wraps the page slot; its What is new modal is opened by a '
    + 'gesture, so it SHOULD reach a visible card rather than vanish',
};

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) acc.push(full);
  }
  return acc;
}

/** Comments name the trap on purpose; only code is judged. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

const files = walk(ROOT)
  .map(f => ({ rel: relative(ROOT, f).replace(/\\/g, '/'), src: stripComments(readFileSync(f, 'utf8')) }))
  .filter(f => f.rel !== 'lib/lazyWithRetry.ts');

const mounters = files.filter(f => /lazyWithRetry\s*\(/.test(f.src));

describe('lazy chunks and their boundaries', () => {
  it('finds the files it is meant to judge', () => {
    // A walk that matched nothing would pass forever.
    expect(mounters.length).toBeGreaterThanOrEqual(10);
  });

  it('🚨 no file mounts lazy chunks with no boundary anywhere near them', () => {
    const offenders = mounters
      .filter(f => !hasBoundary(f.src))
      .map(f => f.rel)
      .filter(rel => !(rel in COVERED_ELSEWHERE));
    expect(offenders).toEqual([]);
  });

  it('🚨 the root does not render the app bare', () => {
    // Without this, a throw outside App's three inner boundaries unmounts the
    // root: no message, no reload, nothing to describe afterwards.
    const src = stripComments(readFileSync(MAIN, 'utf8'));
    const boundary = src.indexOf('<ErrorBoundary');
    const app = src.indexOf('<App');
    expect(boundary).toBeGreaterThanOrEqual(0);
    expect(app).toBeGreaterThan(boundary);
    expect(src.indexOf('</ErrorBoundary>')).toBeGreaterThan(app);
  });

  it('the exemption list cannot rot', () => {
    // An entry that no longer mounts a lazy chunk, or that has since grown its
    // own boundary, is an excuse nobody checked.
    const stale: string[] = [];
    for (const rel of Object.keys(COVERED_ELSEWHERE)) {
      const f = mounters.find(m => m.rel === rel);
      if (!f) { stale.push(`${rel}: no longer mounts a lazy chunk`); continue; }
      if (hasBoundary(f.src)) {
        stale.push(`${rel}: has its own boundary now, drop the exemption`);
      }
    }
    expect(stale).toEqual([]);
  });

  it('every exemption says which boundary covers it', () => {
    // The count first: a loop over an empty map asserts nothing, and this list
    // being empty is a different failure (caught by the test above, which then
    // reports the four files as offenders).
    const entries = Object.entries(COVERED_ELSEWHERE);
    expect(entries.length).toBeGreaterThan(0);
    for (const [rel, why] of entries) {
      // A reason has to NAME the thing that covers it, not merely be long.
      expect(why, rel).toMatch(/CanvasLayer|boundary|wraps|slot/);
      expect(why.length, rel).toBeGreaterThan(20);
    }
  });
});
