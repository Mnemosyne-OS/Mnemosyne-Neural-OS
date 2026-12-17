// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultAttentionDrift.test.ts — only `lib/vaultAttention` may broadcast the
 * attention.
 *
 * The attention is the one number that says which vaults answer, and it has
 * three editors: the Vaults pad, the chat's scope pill, and Settings › Vaults.
 * `publishAttention` exists so that "write it" means the same thing on all
 * three — its own docblock says so. Settings hand-rolled the pair anyway, and
 * the two halves it got wrong were invisible for exactly as long as nobody
 * compared the two code paths:
 *
 *  1. It dispatched `byId` only. The neural map is the single surface keyed on
 *     the DISPLAY NAME — a graph node carries `vaultId = SubVault.workspaceId`,
 *     which is a normalized absolute path, while `byId` is keyed by manifest
 *     UUID — so it fell into a translation branch that could never match. The
 *     result was an EMPTY weight map, and an empty map reads downstream as "no
 *     vault filter", so every mute the human had already made was undone on the
 *     map while the engine kept honouring it.
 *  2. It only `.catch()`-ed the persist. `vault:setWeights` reports refusal as
 *     `{ success: false }` and never throws (CONVENTIONS rule 8), so a refused
 *     write was silent: muted on screen, unchanged on disk, back at 100 next
 *     boot.
 *
 * Neither is the kind of thing a reviewer spots by reading one file. A guard is
 * what stops the fourth editor from copying the third.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const RENDERER_SRC = join(__dirname, '..');

/** The one module allowed to dispatch it — it IS the house way to write it. */
const OWNER = join('lib', 'vaultAttention.ts');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(name) && !name.includes('.test.')) out.push(full);
  }
  return out;
}

// walks the source tree: past 15 s when a large test zone shares the disk
describe('vault attention broadcast', { timeout: 60_000 }, () => {
  const files = walk(RENDERER_SRC);

  it('scanned a real tree (the guard is worthless if the walk found nothing)', () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it('is dispatched from lib/vaultAttention and nowhere else', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = relative(RENDERER_SRC, file);
      if (rel === OWNER) continue;
      const src = readFileSync(file, 'utf8');
      // A hand-rolled broadcast is a `dispatchEvent` whose event name is the
      // attention channel, whether spelled literally or through the constant.
      if (/dispatchEvent\s*\([^)]*(?:mnemo:vaultWeightsChanged|VAULT_WEIGHTS_EVENT)/s.test(src)) {
        offenders.push(rel);
      }
    }
    expect(offenders, `these dispatch the attention by hand instead of calling publishAttention: ${offenders.join(', ')}`).toEqual([]);
  });

  it('carries both spellings, because the neural map can only key on the name', () => {
    const owner = readFileSync(join(RENDERER_SRC, OWNER), 'utf8');
    expect(owner).toMatch(/byId/);
    expect(owner).toMatch(/byName/);
  });

  it('checks the persist verdict rather than only catching a throw', () => {
    // vault:setWeights returns { success, error } and never throws, so a
    // `.catch()` alone reports nothing. The owner must read `success`.
    const owner = readFileSync(join(RENDERER_SRC, OWNER), 'utf8');
    expect(owner).toMatch(/success/);
  });
});
