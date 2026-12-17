// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * canvasLayerBoundaryDrift.test.ts — no lazy layer of the canvas may be
 * mounted without a boundary of its own.
 *
 * Field 2026-09-12: a widget chunk that failed to fetch replaced the WHOLE
 * canvas with one crash screen, because the nearest error boundary above it
 * was App's. SpatialCanvas mounted five more lazy layers the same way — a bare
 * `<Suspense fallback={null}>` — so each was another door to the same black
 * desktop. They now go through `CanvasLayer`, which is Suspense plus a
 * boundary that keeps the failure inside itself.
 *
 * Text-level and instant, like lazyImportDrift: the shape of the mount is the
 * whole signal, and the alternative is mounting a two-thousand-line component
 * to learn the same thing. It does NOT check that the boundary works — that is
 * proven where it can be: CanvasWidgets.crash.test.tsx.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(__dirname, 'SpatialCanvas.tsx');

/** Comments name the trap on purpose; only code is judged. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

const source = stripComments(readFileSync(FILE, 'utf8'));

/** `const CockpitHudLayer = lazyWithRetry(...)` → CockpitHudLayer */
function lazyNames(src: string): string[] {
  const names: string[] = [];
  for (const m of src.matchAll(/const\s+(\w+)\s*=\s*lazyWithRetry\s*\(/g)) {
    if (m[1]) names.push(m[1]);
  }
  return names;
}

describe('the canvas lazy layers', () => {
  it('finds the layers it is meant to guard', () => {
    // A guard that matched nothing would pass forever.
    const names = lazyNames(source);
    expect(names.length).toBeGreaterThanOrEqual(5);
  });

  it('🚨 each one is mounted inside CanvasLayer, never a bare Suspense', () => {
    // 🪤 This loop used to `continue` on a layer it could not find a mount for,
    // with a comment calling that "another test's business". It was nobody's
    // business: a vacuity probe renamed all five mount sites and the test
    // stayed green. Not-mounted-here is now an offence, so a layer that moves
    // has to be re-judged rather than quietly stop being checked.
    const offenders: string[] = [];
    let checked = 0;
    for (const name of lazyNames(source)) {
      // The USE site, past the declaration that named it.
      const declEnd = source.indexOf('lazyWithRetry', source.indexOf(`const ${name}`));
      const use = source.indexOf(`<${name}`, declEnd);
      if (use < 0) { offenders.push(`${name}: declared here and mounted nowhere in this file`); continue; }
      checked++;
      const before = source.slice(0, use);
      const opener = before.lastIndexOf('<CanvasLayer');
      const closer = before.lastIndexOf('</CanvasLayer>');
      if (opener < 0 || closer > opener) offenders.push(name);
    }
    expect(offenders).toEqual([]);
    // The count is the guard on the guard: an assertion over nothing passes.
    expect(checked).toBeGreaterThanOrEqual(5);
  });

  it('🚨 the eager siblings that own lazy chunks are contained too', () => {
    // These are imported statically, so they never suspend, but each owns lazy
    // chunks or heavy work of its own and a throw in any of them reached App's
    // boundary and took the board. Named rather than derived: the list IS the
    // decision, and a new sibling should have to join it on purpose.
    const SIBLINGS = [
      'BackgroundLayer', 'CanvasOrnaments', 'TodoCanvasLayer',
      'AgendaCanvasBridge', 'CanvasCapture', 'PlacementOverlay',
    ];
    const offenders: string[] = [];
    for (const name of SIBLINGS) {
      const use = source.indexOf(`<${name}`);
      if (use < 0) { offenders.push(`${name}: not mounted here any more`); continue; }
      const before = source.slice(0, use);
      const opener = before.lastIndexOf('<CanvasLayer');
      const closer = before.lastIndexOf('</CanvasLayer>');
      if (opener < 0 || closer > opener) offenders.push(name);
    }
    expect(offenders).toEqual([]);
  });

  it('🚨 keeps exactly one bare Suspense: the one inside CanvasLayer', () => {
    // The count is the guard against a sixth layer arriving with its own bare
    // Suspense and its own path to a black desktop.
    const bare = [...source.matchAll(/<Suspense\b/g)].length;
    expect(bare).toBe(1);
    const helper = source.indexOf('function CanvasLayer');
    const suspense = source.indexOf('<Suspense');
    expect(suspense).toBeGreaterThan(helper);
    // The boundary is inside that Suspense, and it draws nothing on failure:
    // a HUD that cannot arrive must not become a card lying on the plane.
    expect(source.slice(helper, helper + 600)).toContain('ErrorBoundary');
    expect(source.slice(helper, helper + 600)).toContain('wrapFallback={() => null}');
  });
});
