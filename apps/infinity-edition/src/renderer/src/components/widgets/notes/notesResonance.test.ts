// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * notesResonance.test — the neighbours a note actually has.
 *
 * The panel was empty for every note and had been from the start: the topology
 * was fetched with `vaultIds: ['notes']`, a filter that matches a vault's
 * lowercased absolute PATH, so it matched nothing and every call came back with
 * zero nodes. The rule below was unreachable, and "no resonance" was indistinguish-
 * able from "no map".
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resonanceFor, RESONANCE_LIMIT, type ResonanceTopology } from './notesResonance';

const NOTE = 'C:/ws/notes/a.md';

/** Nodes 1..n, each on its own file unless said otherwise. */
const topology = (
  nodes: Array<{ id: number; filePath?: string; label?: string }>,
  links: Array<[number, number, number]>,
): ResonanceTopology => ({
  nodes,
  links: links.map(([source, target, weight]) => ({ source, target, weight })),
});

describe('resonanceFor', () => {
  it('finds the note at the other end of a link', () => {
    const topo = topology(
      [{ id: 1, filePath: NOTE }, { id: 2, filePath: 'C:/ws/notes/b.md', label: 'B' }],
      [[1, 2, 0.82]],
    );
    expect(resonanceFor(topo, NOTE)).toEqual([
      { path: 'C:/ws/notes/b.md', title: 'B', score: 82 },
    ]);
  });

  it('works whichever end of the link the note is on', () => {
    const topo = topology(
      [{ id: 1, filePath: 'C:/ws/notes/b.md' }, { id: 2, filePath: NOTE }],
      [[1, 2, 0.7]],
    );
    expect(resonanceFor(topo, NOTE).map(m => m.path)).toEqual(['C:/ws/notes/b.md']);
  });

  it('compares Windows and POSIX spellings of the same path', () => {
    const topo = topology(
      [{ id: 1, filePath: 'C:\\ws\\notes\\a.md' }, { id: 2, filePath: 'C:/ws/notes/b.md' }],
      [[1, 2, 0.9]],
    );
    expect(resonanceFor(topo, NOTE)).toHaveLength(1);
  });

  it('never lists the note as its own neighbour', () => {
    // Two chronicles of the SAME file are linked to each other constantly.
    const topo = topology(
      [{ id: 1, filePath: NOTE }, { id: 2, filePath: NOTE }],
      [[1, 2, 0.99]],
    );
    expect(resonanceFor(topo, NOTE)).toEqual([]);
  });

  it('keeps the strongest link between two files, not the first one met', () => {
    const topo = topology(
      [{ id: 1, filePath: NOTE }, { id: 2, filePath: 'C:/ws/notes/b.md', label: 'B' }, { id: 3, filePath: NOTE }],
      [[1, 2, 0.61], [3, 2, 0.88]],
    );
    expect(resonanceFor(topo, NOTE)).toEqual([{ path: 'C:/ws/notes/b.md', title: 'B', score: 88 }]);
  });

  it('sorts by score and shows only the closest few', () => {
    const nodes = [{ id: 0, filePath: NOTE }];
    const links: Array<[number, number, number]> = [];
    for (let i = 1; i <= RESONANCE_LIMIT + 3; i++) {
      nodes.push({ id: i, filePath: `C:/ws/notes/n${i}.md` });
      links.push([0, i, i / 100]);
    }
    const found = resonanceFor(topology(nodes, links), NOTE);
    expect(found).toHaveLength(RESONANCE_LIMIT);
    expect(found[0]?.score).toBeGreaterThan(found[found.length - 1]?.score ?? 0);
  });

  it('falls back to the file name when a chronicle has no label', () => {
    const topo = topology(
      [{ id: 1, filePath: NOTE }, { id: 2, filePath: 'C:/ws/notes/deep/some-note.md' }],
      [[1, 2, 0.75]],
    );
    expect(resonanceFor(topo, NOTE)[0]?.title).toBe('some-note');
  });

  it('ignores nodes with no file behind them', () => {
    // A chronicle written by the chat has no source file: it is not a note.
    const topo = topology([{ id: 1, filePath: NOTE }, { id: 2 }], [[1, 2, 0.95]]);
    expect(resonanceFor(topo, NOTE)).toEqual([]);
  });

  it('a git commit is not a neighbour — its pseudo-path opens nothing', () => {
    const topo = topology(
      [{ id: 1, filePath: NOTE }, { id: 2, filePath: 'git:8f2a1c9d' }],
      [[1, 2, 0.95]],
    );
    expect(resonanceFor(topo, NOTE)).toEqual([]);
  });

  it('says nothing rather than guessing when there is no map', () => {
    expect(resonanceFor({ nodes: [], links: [] }, NOTE)).toEqual([]);
  });
});

describe('the query behind it', () => {
  const src = readFileSync(resolve(__dirname, 'useNotesGraphData.ts'), 'utf8');

  it('the scope is declared by PATH, never a guessed or invented vault id', () => {
    // Two dead ends preceded this. vaultIds: ['notes'] was a literal matching
    // no workspace id — every query returned zero nodes. Then the vault ids
    // were sniffed out of an unscoped sample — and when the sample held none
    // of the notes, the scope never engaged. pathRoots asks the question the
    // surface actually means: everything under the notes folder.
    expect(src).not.toContain("vaultIds: ['notes']");
    expect(src).not.toContain('vaultIds: ["notes"]');
    expect(src).toContain('pathRoots');
  });

  it('asks for the map, retries while vaults mount, and says so meanwhile', () => {
    expect(src).toContain('getTopologyMap({');
    expect(src).toContain('MAX_TOPOLOGY_RETRIES');
    expect(src).toContain('console.warn');
  });
});

describe('the panel', () => {
  const src = readFileSync(resolve(__dirname, 'NoteResonanceTab.tsx'), 'utf8');

  it('distinguishes "no neighbour" from "no map at all"', () => {
    // Same appearance, different causes — and only one of them is actionable.
    expect(src).toContain("semanticMapEmpty ? t('notes.noVectorIndex') : t('notes.noVectorConnections')");
  });
});
