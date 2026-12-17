// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dismissEventDrift.test.ts — nothing may listen for `mousedown` on the document.
 *
 * 🪤 **The canvas plane emits no `mousedown` at all.** The pan handler calls
 * `preventDefault()` on its `pointerdown`, and that suppresses the compatibility
 * mouse events for the whole gesture. So a click on the plane, which is *the*
 * place a person clicks to dismiss something, reached no `mousedown` listener
 * and the menu stayed open (field 2026-08-29).
 *
 * Four menus were fixed then, and eleven more were still on the old event a
 * month later, because the defect is invisible everywhere except on the plane
 * and every new menu is copied from an existing one. A guard is the only thing
 * that stops the next copy.
 *
 * The fix is `useDismissOnOutside`, which owns the rule. A component that
 * genuinely needs its own listener (a different inside-test, a blur arm) may
 * keep one, as long as it listens for `pointerdown`.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..');

/**
 * Named exceptions: document-level `mousedown` listeners that are allowed.
 *
 * `NeuralGraph` was the one, until 2026-09-02: it does not dismiss anything,
 * it tracks whether the graph HAS focus. A session branch of 29 August moved
 * it to `pointerdown` in capture for the same reason as the menus (a press on
 * the plane never blurred the graph, which kept painting at full rate for a
 * window nobody was looking at), and that branch is merged, so the set is
 * empty. Adding a name here is the deliberate act the third case exists for.
 */
const ALLOWED = new Set<string>([]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(name) && !name.includes('.test.')) out.push(full);
  }
  return out;
}

describe('outside-dismiss listens for pointerdown', () => {
  const files = walk(ROOT);

  it('finds the renderer sources at all', () => {
    // A guard that scans an empty list is a guard that passes forever.
    expect(files.length).toBeGreaterThan(200);
  });

  it('has no document-level mousedown listener outside the named exception', () => {
    const offenders = files
      .filter((f) => /document\.addEventListener\(\s*'mousedown'/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f).replace(/\\/g, '/'))
      .filter((rel) => !ALLOWED.has(rel));

    expect(offenders).toEqual([]);
    // Its own budget: reading ~1 900 sources takes 0.2 s in plain node but
    // 14-45 s inside the runner on a loaded machine, over the 15 s default.
    // The loop is synchronous and cannot hang, so a longer wait hides nothing.
  }, 120_000);

  it('still names the exception, so removing it is a deliberate act', () => {
    for (const rel of ALLOWED) {
      const source = readFileSync(join(ROOT, rel), 'utf8');
      expect(source, `${rel} no longer needs its exception`).toContain("addEventListener('mousedown'");
    }
  });
});
