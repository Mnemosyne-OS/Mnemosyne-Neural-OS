// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// Archify (2026-12-10) found five arcade files and the notes tree importing
// each other at module scope. They now meet through arcadeCombatCore, the
// BossKit's `spawn`, and a folder row that dispatches its own children.
const read = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8');
/** Runtime imports only: `import type` is erased and cannot cycle at load. */
const valueImportsOf = (src: string) =>
  [...src.matchAll(/^(?:import(?!\s+type\b)|export)[^;]*?from\s+'([^']+)'/gms)].map((m) => m[1] ?? '');

describe('arcade, notes-tree and routine-dialog modules import no cycle', () => {
  it('arcadeCombatCore imports nothing; bosses, spines and enemy kinds never import arcadeCombat', () => {
    expect(valueImportsOf(read('arcadeCombatCore.ts'))).toEqual([]);
    for (const f of ['arcadeBosses.ts', 'arcadeSpines.ts', 'arcadeEnemyKinds.ts', 'arcadeCombatDraw.ts']) {
      expect(valueImportsOf(read(f)), f).not.toContain('./arcadeCombat');
    }
    expect(valueImportsOf(read('arcadeEnemyKinds.ts'))).not.toContain('./arcadeBosses');
  });

  it('a folder row does not import the row dispatcher that imports it', () => {
    expect(valueImportsOf(read('../widgets/notes/TreeItemFolderRow.tsx'))).not.toContain('./TreeItemRow');
  });

  it('the routine confirmation dialog does not import routineRun, which loads it', () => {
    const dialog = valueImportsOf(read('../settings/pages/commands/RoutineConfirmDialog.tsx'));
    expect(dialog.some((p) => p.endsWith('/lib/routineRun'))).toBe(false);
    expect(valueImportsOf(read('../../lib/routineWords.ts'))).toEqual([]);
  });
});
