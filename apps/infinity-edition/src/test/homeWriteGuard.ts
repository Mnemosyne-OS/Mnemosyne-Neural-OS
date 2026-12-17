// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * homeWriteGuard.ts — no test writes into the human's real `~/.mnemosyne`.
 *
 * Found 2026-09-30 (doc 110 §5): `imageDoors.test.ts` had written 987 fake image
 * generations into the real `~/.mnemosyne/call-log.json` of the machine running
 * the suite. The journal keeps 2 000 entries, so each fake one pushed a real
 * call out, and the fakes were then read as « these providers never report
 * usage ». Nothing failed: the journal's writer catches its own errors, which is
 * right in production and is exactly why a test could do this for weeks.
 *
 * So the guard does two things, and the second is the one that matters:
 *  1. every write, rename, copy or delete through `node:fs` whose target is
 *     inside the real `~/.mnemosyne` THROWS, so the file is never touched;
 *  2. the attempt is recorded, and the test FILE fails in `afterAll` (setup.ts)
 *     — because the code under test usually swallows the throw (`callLog`
 *     does), and a refusal nobody sees would only turn a write into a silent
 *     no-op.
 *
 * Creating a directory is not guarded: `mkdir` of an existing folder changes
 * nothing, and several modules make sure their folder exists at import.
 *
 * Fix for a red file: mock `../paths` (or the writer) so it points at a temp
 * directory, or replace the writer — `imageOpenRouter.test.ts` replaces
 * `recordCall`. Never widen this guard to let a test through.
 *
 * @module test/homeWriteGuard
 */
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { homedir } from 'node:os';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The real data root the app writes to (paths.ts `mnemoRoot`). */
export const REAL_DATA_ROOT = resolve(homedir(), '.mnemosyne');

const win = process.platform === 'win32';
const norm = (p: string): string => (win ? resolve(p).toLowerCase() : resolve(p));

/**
 * Whether `target` names something INSIDE `root` (the root itself is not).
 * A Buffer, a file descriptor or anything unreadable is not a path we can
 * judge, and is let through: the guard must never break a test on a guess.
 */
export function isInside(target: unknown, root: string = REAL_DATA_ROOT): boolean {
  let p: string | null = null;
  if (typeof target === 'string') p = target;
  else if (target instanceof URL && target.protocol === 'file:') p = fileURLToPath(target);
  if (!p) return false;
  return norm(p).startsWith(norm(root) + sep);
}

/**
 * The guard's state lives on `globalThis`, never in this module: `node:fs` is
 * ONE object per worker, while setup.ts (and so this module) is re-imported for
 * every test file. Module-level state would wrap fs again per file and record
 * each attempt into the array of a file that already finished.
 */
interface GuardState { installed: boolean; attempts: string[] }
const KEY = Symbol.for('mnemo.homeWriteGuard');
function state(): GuardState {
  const g = globalThis as unknown as Record<symbol, GuardState | undefined>;
  return (g[KEY] ??= { installed: false, attempts: [] });
}

/** Takes (and clears) the attempts made since the last call — setup.ts reads it in `afterAll`. */
export function takeHomeWriteAttempts(): string[] {
  return state().attempts.splice(0);
}

/** [function name, indexes of the path arguments it writes or deletes]. */
const SYNC: Array<[string, number[]]> = [
  ['writeFileSync', [0]], ['appendFileSync', [0]], ['renameSync', [0, 1]],
  ['copyFileSync', [1]], ['cpSync', [1]], ['unlinkSync', [0]], ['rmSync', [0]],
  ['rmdirSync', [0]], ['truncateSync', [0]], ['symlinkSync', [1]], ['linkSync', [1]],
];
const ASYNC: Array<[string, number[]]> = [
  ['writeFile', [0]], ['appendFile', [0]], ['rename', [0, 1]], ['copyFile', [1]],
  ['cp', [1]], ['unlink', [0]], ['rm', [0]], ['rmdir', [0]], ['truncate', [0]],
];

function refusal(name: string, target: string): Error {
  return new Error(`[homeWriteGuard] a test called fs.${name} on the REAL ${target} — mock the path or the writer (src/test/homeWriteGuard.ts)`);
}

function firstHit(args: unknown[], idx: number[]): string | null {
  for (const i of idx) if (isInside(args[i])) return String(args[i]);
  return null;
}

/** Wraps `node:fs` once per worker. Idempotent across test files. */
export function installHomeWriteGuard(): void {
  const st = state();
  if (st.installed) return;
  st.installed = true;
  const attempts = st.attempts;
  const anyFs = fs as unknown as Record<string, (...a: unknown[]) => unknown>;

  for (const [name, idx] of SYNC) {
    const orig = anyFs[name];
    if (typeof orig !== 'function') continue;
    anyFs[name] = function guarded(this: unknown, ...args: unknown[]) {
      const hit = firstHit(args, idx);
      if (hit) { attempts.push(`${name} ${hit}`); throw refusal(name, hit); }
      return orig.apply(this, args);
    };
  }
  for (const [name, idx] of ASYNC) {
    const orig = anyFs[name];
    if (typeof orig !== 'function') continue;
    anyFs[name] = function guarded(this: unknown, ...args: unknown[]) {
      const hit = firstHit(args, idx);
      if (hit) {
        attempts.push(`${name} ${hit}`);
        const err = refusal(name, hit);
        const cb = args[args.length - 1];
        if (typeof cb === 'function') { process.nextTick(() => (cb as (e: Error) => void)(err)); return undefined; }
        throw err;
      }
      return orig.apply(this, args);
    };
  }
  const prom = fs.promises as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  for (const [name, idx] of ASYNC) {
    const orig = prom[name];
    if (typeof orig !== 'function') continue;
    prom[name] = function guarded(this: unknown, ...args: unknown[]) {
      const hit = firstHit(args, idx);
      if (hit) { attempts.push(`promises.${name} ${hit}`); return Promise.reject(refusal(`promises.${name}`, hit)); }
      return orig.apply(this, args);
    };
  }
  const origStream = fs.createWriteStream;
  (fs as { createWriteStream: typeof fs.createWriteStream }).createWriteStream = function guarded(path, opts) {
    if (isInside(path)) { attempts.push(`createWriteStream ${String(path)}`); throw refusal('createWriteStream', String(path)); }
    return origStream.call(fs, path, opts as never);
  } as typeof fs.createWriteStream;

  // `import { writeFileSync } from 'node:fs'` reads the ESM named export, which
  // is a copy of the CJS object's property taken at load time: re-sync it.
  syncBuiltinESMExports();
}
