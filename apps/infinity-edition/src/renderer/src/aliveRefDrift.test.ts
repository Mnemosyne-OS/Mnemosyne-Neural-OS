// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * aliveRefDrift.test.ts — an "am I still here?" ref must be RE-ARMED, not just
 * initialised once.
 *
 * 🚨 THE BUG THIS EXISTS FOR. The idiom is everywhere in the shell: a ref that
 * starts `true`, is set `false` by an effect cleanup, and gates every state
 * write that comes back from an async call, so a result never lands on a
 * component that has gone away. Written as
 *
 *     useEffect(() => () => { aliveRef.current = false; }, []);
 *
 * it is wrong, and wrong in a way nothing complains about. A cleanup does NOT
 * only run when the component is destroyed: React tears an effect down and
 * builds it back when it hides and reveals a subtree, and it double-invokes
 * effects on purpose under StrictMode. After any of those, the ref is `false`
 * for a component that is very much on screen — and from then on EVERY async
 * result is discarded without a word. What the human sees is a spinner that
 * never clears and a control that never answers again (field 2026-09-15: the
 * shortcut's icon field, « tjs blocage »).
 *
 * Three of the nine alive-refs in the renderer were written this way, including
 * two added the same day, which is what a convention held only by memory looks
 * like. The correct shape sets the ref back to `true` at the TOP of the effect.
 *
 * 🎭 This guard reads TEXT, and says so. It cannot prove the assignment is in
 * the right effect — only that a file which declares the idiom also contains the
 * re-arm. That is the whole of what a cheap mechanical check can promise here,
 * and it is exactly the half that rotted.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname);

/** Every source file under the renderer, tests excluded. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'assets') continue;
      sources(full, out);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.test\.tsx?$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
}

/** `const <name> = useRef(true)` — the declaration that opens the idiom. */
const DECLARES = /const\s+(\w*(?:[aA]live|[mM]ounted)\w*)\s*=\s*useRef\(true\)/g;

describe('an alive-ref is re-armed, never only initialised', () => {
  it('🚨 every file that declares one also sets it back to true', () => {
    const offenders: string[] = [];
    let seen = 0;

    for (const file of sources(ROOT)) {
      const src = fs.readFileSync(file, 'utf-8');
      for (const m of src.matchAll(DECLARES)) {
        const name = m[1];
        // The cleanup exists (that is the point of the ref); what must also
        // exist is the assignment that puts it back.
        if (!src.includes(`${name}.current = false`)) continue;
        seen += 1;
        if (src.includes(`${name}.current = true`)) continue;
        offenders.push(`${path.relative(ROOT, file)} — ${name} is never set back to true`);
      }
    }

    expect(offenders).toEqual([]);
    // 🎭 A guard that scanned nothing is green for the wrong reason. The idiom
    // is in nine files today; a floor well under that still catches a walk that
    // stopped walking.
    expect(seen).toBeGreaterThan(5);
  });

  it('🎭 the guard can actually fail — a file shaped the old way is caught', () => {
    // A green guard proves nothing until it has been shown to go red. This is
    // the exact text of the three that were wrong.
    const bad = [
      'const aliveRef = useRef(true);',
      'useEffect(() => () => { aliveRef.current = false; }, []);',
    ].join('\n');
    const good = [
      'const aliveRef = useRef(true);',
      'useEffect(() => {',
      '  aliveRef.current = true;',
      '  return () => { aliveRef.current = false; };',
      '}, []);',
    ].join('\n');

    const caught = (src: string): boolean => {
      for (const m of src.matchAll(DECLARES)) {
        const name = m[1];
        if (!src.includes(`${name}.current = false`)) continue;
        if (src.includes(`${name}.current = true`)) continue;
        return true;
      }
      return false;
    };

    expect(caught(bad)).toBe(true);
    expect(caught(good)).toBe(false);
  });
});
