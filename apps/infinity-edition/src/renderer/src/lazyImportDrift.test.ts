// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * lazyImportDrift.test.ts — every code-split boundary in the renderer can be
 * asked for again.
 *
 * `React.lazy` caches a rejected chunk in the lazy object, so a fetch that
 * failed once fails on every Retry until the window reloads (measured
 * 2026-09-02: seven presses, seven identical errors). `lib/lazyWithRetry` is
 * the house answer. This guard refuses a bare `lazy(` from React in renderer
 * sources so the next split does not quietly bring the dead button back.
 *
 * Text-level on purpose: an import of `lazy` from 'react' is the whole signal,
 * and it costs milliseconds.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = __dirname;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'out']);

/** The one module allowed to reach for React's own primitive (it does not). */
const ALLOWED = new Set<string>(['lib/lazyWithRetry.ts']);

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) acc.push(full);
  }
  return acc;
}

/** `import { a, lazy, b } from 'react'` — the named import, whatever its neighbours. */
const REACT_LAZY_IMPORT = /import\s*\{[^}]*\blazy\b[^}]*\}\s*from\s*['"]react['"]/;
const REACT_LAZY_MEMBER = /\bReact\.lazy\s*\(/;

/** Comments explain the trap by name; only code is judged. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('code-split boundaries', () => {
  it('use lazyWithRetry, never a bare React.lazy', () => {
    const offenders: string[] = [];
    for (const file of walk(ROOT)) {
      const rel = relative(ROOT, file).replace(/\\/g, '/');
      if (ALLOWED.has(rel)) continue;
      const src = stripComments(readFileSync(file, 'utf8'));
      if (REACT_LAZY_IMPORT.test(src) || REACT_LAZY_MEMBER.test(src)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
