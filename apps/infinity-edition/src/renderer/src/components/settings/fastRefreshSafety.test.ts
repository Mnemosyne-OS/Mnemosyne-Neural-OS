// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * fastRefreshSafety.test.ts — a Settings component file exports components, and
 * no values beside them.
 *
 * Same guard as widgets/studio/fastRefreshSafety.test.ts, for the same reason:
 * a `.tsx` that exports a component AND a constant (or a plain function) is a
 * module React Fast Refresh cannot reload, so every save above it reloads the
 * whole Settings tree — and, on a bad day, the importer is told the constant
 * "is not provided" by a file that compiled. `eslint-plugin-react-refresh` is
 * not wired into this project, so the folder holds itself to the rule.
 *
 * Three files carried the fault here (sweep G16): voiceShared.tsx
 * (`sectionLabel`, `voiceTestText`), SearxngPanel.tsx (`SEARXNG_CMD`) and
 * WebProSection.tsx (`RECOMMENDED`, `isOffRecommended`). Their values live in
 * sibling `.ts` modules now; this keeps the next one from slipping back in.
 *
 * What counts as a component export: a PascalCase name (`WebProSection`,
 * `Toggle`). A SCREAMING_CASE or camelCase name is a value or a function,
 * whatever it returns. TYPES are fine: `export type` / `export interface`
 * are erased before the browser sees the module.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const HERE = __dirname;

/** Recursively lists every non-test .tsx under settings/ (pages, api, the rest). */
function componentFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...componentFiles(full));
    else if (name.endsWith('.tsx') && !name.endsWith('.test.tsx')) out.push(full);
  }
  return out;
}

/** `export const foo`, `export function foo`, `export let/var foo`, `export {`. */
const VALUE_EXPORT = /^export\s+(?:async\s+)?(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)|^export\s+\{/;
const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;

describe('every component module under settings/', () => {
  const files = componentFiles(HERE);

  it('has some files to check, or the guard is measuring nothing', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  for (const file of files) {
    const label = relative(HERE, file).replace(/\\/g, '/');
    it(`${label} exports components and no values beside them`, () => {
      const offenders = readFileSync(file, 'utf8')
        .split('\n')
        .map((line, i) => ({ line: line.trimEnd(), n: i + 1 }))
        .filter(({ line }) => {
          const m = VALUE_EXPORT.exec(line);
          if (!m) return false;
          const name = m[1];
          return name === undefined || !PASCAL_CASE.test(name);
        });
      expect(
        offenders.map(o => `${label}:${o.n} ${o.line}`),
        'move it to a sibling .ts module — Fast Refresh cannot reload a component file that also exports values',
      ).toEqual([]);
    });
  }
});
