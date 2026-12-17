// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultPickerModel — the rules that decide which vaults a notes folder can be
 * sent to, and how the list reads.
 *
 * Every assertion here is about a sentence the picker makes to the human: this
 * vault exists, this one contains that one, this many others are hidden, this
 * folder already feeds that vault. A wrong value here is a vault the human
 * cannot reach, or a promise of "6 others" that opens onto two.
 */
import { describe, it, expect } from 'vitest';
import {
  buildVaultPickerGroups, initialOpenFamilies, vaultsReceivingNotes,
  type PickerNode, type PickerVault,
} from './vaultPickerModel';

const v = (
  id: string,
  name: string,
  extra: Partial<PickerVault> = {},
): PickerVault => ({ id, name, absolutePath: `/vaults/${id}`, type: 'DEV', ...extra });

/** Every vault id drawn by the model, sub-vaults included, in draw order. */
function drawn(model: ReturnType<typeof buildVaultPickerGroups>): string[] {
  const out: string[] = [];
  const walk = (nodes: ReadonlyArray<PickerNode>): void => {
    for (const n of nodes) { out.push(n.vault.id); walk(n.children); }
  };
  for (const g of model.groups) walk(g.nodes);
  return out;
}

describe('vaultsReceivingNotes — a measurement, or the absence of one', () => {
  it('collects the vaults a notes link points at', () => {
    const ids = vaultsReceivingNotes([
      { vaultId: 'a', notesLink: true },
      { vaultId: 'b', notesLink: false },
      { vaultId: 'a', notesLink: true },
    ]);
    expect([...(ids ?? [])]).toEqual(['a']);
  });

  // 🎭 The whole point: "not read yet" and "nothing receives notes" look the
  // same on screen and mean opposite things.
  it('returns null when there is nothing to read, and an EMPTY set when there is', () => {
    expect(vaultsReceivingNotes(null)).toBeNull();
    expect(vaultsReceivingNotes(undefined)).toBeNull();
    expect(vaultsReceivingNotes([])).not.toBeNull();
    expect([...(vaultsReceivingNotes([{ vaultId: 'a', notesLink: false }]) ?? [])]).toEqual([]);
  });
});

describe('the hierarchy the flatten used to destroy', () => {
  it('nests a sub-vault under the vault that contains it', () => {
    const model = buildVaultPickerGroups(
      [v('root', 'Work'), v('sub', 'Specs', { parentId: 'root' })],
      { receivingNotes: null },
    );
    expect(model.groups).toHaveLength(1);
    expect(model.groups[0]?.nodes).toHaveLength(1);
    expect(model.groups[0]?.nodes[0]?.vault.id).toBe('root');
    expect(model.groups[0]?.nodes[0]?.children.map(c => c.vault.id)).toEqual(['sub']);
    expect(model.groups[0]?.count).toBe(2);
  });

  // A row lost because its parent is absent is the same defect as the flatten,
  // wearing a tidier shape.
  it('draws a vault whose parent is absent as a root instead of dropping it', () => {
    const model = buildVaultPickerGroups([v('sub', 'Specs', { parentId: 'gone' })], {
      receivingNotes: null,
    });
    expect(drawn(model)).toEqual(['sub']);
  });

  it('survives a vault claiming itself as its own parent', () => {
    const model = buildVaultPickerGroups([v('loop', 'Loop', { parentId: 'loop' })], {
      receivingNotes: null,
    });
    expect(drawn(model)).toEqual(['loop']);
  });

  // Same rule as the Vaults pad: a sub-vault is an inhabitant of a family, not
  // a second one. Grouping it by its OWN type would split the family in two.
  it('groups ROOTS only — a sub-vault of another type stays under its parent', () => {
    const model = buildVaultPickerGroups(
      [v('root', 'Work', { type: 'DEV' }), v('sub', 'Diary', { type: 'PERSONAL', parentId: 'root' })],
      { receivingNotes: null },
    );
    expect(model.groups.map(g => g.key)).toEqual(['DEV']);
    expect(model.groups[0]?.nodes[0]?.children[0]?.vault.id).toBe('sub');
  });
});

describe('families', () => {
  it('lists them in host order, app sandboxes first', () => {
    const model = buildVaultPickerGroups(
      [
        v('c', 'Ideas', { type: 'CREATIVE' }),
        v('d', 'Code', { type: 'DEV' }),
        v('p', 'Journal', { type: 'PERSONAL' }),
        v('s', 'CRM', { type: 'DEV', appSandbox: { appId: 'crm' } }),
      ],
      { receivingNotes: null },
    );
    expect(model.groups.map(g => g.key)).toEqual(['apps', 'DEV', 'PERSONAL', 'CREATIVE']);
  });

  it('files an unknown type under CUSTOM rather than inventing a heading', () => {
    const model = buildVaultPickerGroups([v('x', 'Odd', { type: 'WHATEVER' })], {
      receivingNotes: null,
    });
    expect(model.groups.map(g => g.key)).toEqual(['CUSTOM']);
  });

  // The reachable version of "no empty heading": a family whose vaults were
  // all filtered out must LOSE its heading, not keep one that opens onto
  // nothing. Built from what survived, never from the roster.
  it('drops the heading of a family the filter emptied', () => {
    const roster = [
      v('d1', 'Code', { type: 'DEV' }),
      v('d2', 'Scripts', { type: 'DEV' }),
      v('p1', 'Journal', { type: 'PERSONAL' }),
    ];
    expect(buildVaultPickerGroups(roster, { receivingNotes: null }).groups.map(g => g.key))
      .toEqual(['DEV', 'PERSONAL']);
    expect(buildVaultPickerGroups(roster, { receivingNotes: new Set(['p1']) }).groups.map(g => g.key))
      .toEqual(['PERSONAL']);
  });

  it('drops the heading of a family no query result lands in', () => {
    const roster = [v('d1', 'Code', { type: 'DEV' }), v('p1', 'Journal', { type: 'PERSONAL' })];
    expect(buildVaultPickerGroups(roster, { receivingNotes: null, query: 'journal' }).groups.map(g => g.key))
      .toEqual(['PERSONAL']);
  });

  it('paints each family in the palette the tiles already use', () => {
    const model = buildVaultPickerGroups(
      [v('d', 'Code', { type: 'DEV' }), v('s', 'CRM', { appSandbox: { appId: 'crm' } })],
      { receivingNotes: null },
    );
    const tints = new Map(model.groups.map(g => [g.key, g.tint]));
    expect(tints.get('DEV')).toBe('rgba(10,  132, 255, 1)');
    expect(tints.get('apps')).toBe('rgba(139, 92, 246, 1)');
  });
});

describe('the notes filter — and the measurement it rests on', () => {
  const all = [
    v('n1', 'Notes A'),
    v('n2', 'Notes B'),
    v('empty1', 'Bench'),
    v('empty2', 'Sandbox'),
  ];

  it('restricts to the vaults that already receive notes, and counts the rest', () => {
    const model = buildVaultPickerGroups(all, { receivingNotes: new Set(['n1', 'n2']) });
    expect(drawn(model)).toEqual(['n1', 'n2']);
    expect(model.hidden).toBe(2);
    expect(model.measured).toBe(true);
    expect(model.shown).toBe(2);
  });

  // 🎭 An unmeasured roster restricts NOTHING. Hiding twenty-four vaults on a
  // measurement nobody took is worse than the flat list this replaces.
  it('hides nothing while the roster is unmeasured, and says it is unmeasured', () => {
    const model = buildVaultPickerGroups(all, { receivingNotes: null });
    expect(drawn(model)).toHaveLength(4);
    expect(model.hidden).toBe(0);
    expect(model.measured).toBe(false);
  });

  it('hides nothing once the human asked to see everything', () => {
    const model = buildVaultPickerGroups(all, {
      receivingNotes: new Set(['n1']),
      showAll: true,
    });
    expect(drawn(model)).toHaveLength(4);
    expect(model.hidden).toBe(0);
    // Still measured: the reveal is a choice, not a failure to measure.
    expect(model.measured).toBe(true);
  });

  // 🚨 A measure of zero is a real answer, and the answer is "there is nothing
  // to narrow to". Applying it would open the panel on a refusal, two presses
  // from the only thing it is for.
  it('applies no filter when NO vault receives notes yet', () => {
    const model = buildVaultPickerGroups(all, { receivingNotes: new Set() });
    expect(drawn(model)).toHaveLength(4);
    expect(model.hidden).toBe(0);
    // Still measured — it was read, it just has nothing to say.
    expect(model.measured).toBe(true);
  });

  // Same rule, second way in: the query matches none of the vaults receiving
  // notes. Answering "no vault by that name" while the answer sits behind a
  // reveal is the panel refusing what it can see.
  it('applies no filter when the query matches none of the receiving vaults', () => {
    const model = buildVaultPickerGroups(all, {
      receivingNotes: new Set(['n1']),
      query: 'bench',
    });
    expect(drawn(model)).toEqual(['empty1']);
    expect(model.hidden).toBe(0);
  });

  // Third way in: a binding naming a vault that is gone from the roster.
  it('applies no filter when every receiving vault has left the roster', () => {
    const model = buildVaultPickerGroups(all, { receivingNotes: new Set(['deleted']) });
    expect(drawn(model)).toHaveLength(4);
    expect(model.hidden).toBe(0);
  });

  it('keeps a parent whose SUB-vault receives notes, and marks it as such', () => {
    const model = buildVaultPickerGroups(
      [v('root', 'Work'), v('sub', 'Specs', { parentId: 'root' })],
      { receivingNotes: new Set(['sub']) },
    );
    const root = model.groups[0]?.nodes[0];
    expect(root?.vault.id).toBe('root');
    expect(root?.viaDescendant).toBe(true);
    expect(root?.children[0]?.viaDescendant).toBe(false);
    expect(model.hidden).toBe(0);
  });

  // A picker that hides the current binding says "this folder feeds nothing",
  // which is the one thing it must never say.
  it('always keeps the vault this folder already feeds', () => {
    const model = buildVaultPickerGroups(all, {
      receivingNotes: new Set(['n1']),
      currentVaultId: 'empty1',
    });
    expect(drawn(model)).toEqual(['n1', 'empty1']);
    // n2 and empty2 — the current binding came out of the hidden pile, it did
    // not join it.
    expect(model.hidden).toBe(2);
  });
});

describe('the query', () => {
  const all = [
    v('a', 'Créations'),
    v('b', 'Code'),
    v('c', 'Recherche'),
  ];

  it('folds accents and case on both sides', () => {
    expect(drawn(buildVaultPickerGroups(all, { receivingNotes: null, query: 'creations' })))
      .toEqual(['a']);
    expect(drawn(buildVaultPickerGroups(all, { receivingNotes: null, query: 'CODE' })))
      .toEqual(['b']);
  });

  it('keeps the parent of a matching sub-vault so the match is reachable', () => {
    const model = buildVaultPickerGroups(
      [v('root', 'Work'), v('sub', 'Specs', { parentId: 'root' })],
      { receivingNotes: null, query: 'spec' },
    );
    expect(drawn(model)).toEqual(['root', 'sub']);
    expect(model.groups[0]?.nodes[0]?.viaDescendant).toBe(true);
  });

  // 🚨 The reveal row must not promise "6 others" and then produce two: the
  // query runs BEFORE the restriction, so `hidden` is exactly what appears.
  it('counts as hidden only what the query still matches', () => {
    const model = buildVaultPickerGroups(
      [v('n', 'Notes'), v('x', 'Notes archive'), v('y', 'Bench')],
      { receivingNotes: new Set(['n']), query: 'notes' },
    );
    expect(drawn(model)).toEqual(['n']);
    expect(model.hidden).toBe(1);
    const revealed = buildVaultPickerGroups(
      [v('n', 'Notes'), v('x', 'Notes archive'), v('y', 'Bench')],
      { receivingNotes: new Set(['n']), query: 'notes', showAll: true },
    );
    expect(revealed.shown).toBe(model.shown + model.hidden);
  });

  it('matches everything when the query is blank or only spaces', () => {
    expect(buildVaultPickerGroups(all, { receivingNotes: null, query: '   ' }).shown).toBe(3);
  });
});

describe('which families open', () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    v(`v${i}`, `Vault ${i}`, { type: i % 2 ? 'DEV' : 'PERSONAL' }));

  it('opens everything while the list is short enough to read whole', () => {
    const model = buildVaultPickerGroups(
      [v('d', 'Code', { type: 'DEV' }), v('p', 'Journal', { type: 'PERSONAL' })],
      { receivingNotes: null },
    );
    expect(initialOpenFamilies(model, null)).toEqual(['DEV', 'PERSONAL']);
  });

  it('opens the family holding the current binding once the list is long', () => {
    const model = buildVaultPickerGroups(many, { receivingNotes: null });
    expect(initialOpenFamilies(model, 'v1')).toEqual(['DEV']);
  });

  it('opens the family of a current binding that is a SUB-vault', () => {
    const model = buildVaultPickerGroups(
      [
        ...many,
        v('root', 'Work', { type: 'CREATIVE' }),
        v('sub', 'Specs', { type: 'CREATIVE', parentId: 'root' }),
      ],
      { receivingNotes: null },
    );
    expect(initialOpenFamilies(model, 'sub')).toEqual(['CREATIVE']);
  });

  it('opens the first family when nothing is bound — never a wall of folds', () => {
    const model = buildVaultPickerGroups(many, { receivingNotes: null });
    expect(initialOpenFamilies(model, null)).toEqual(['DEV']);
  });

  // Hiding a search result behind a fold is a search box that answers "no".
  it('opens everything as soon as a query is typed', () => {
    const model = buildVaultPickerGroups(many, { receivingNotes: null });
    expect(initialOpenFamilies(model, 'v1', { queried: true })).toEqual(['DEV', 'PERSONAL']);
  });

  it('returns nothing to open when there is nothing to show', () => {
    const model = buildVaultPickerGroups([], { receivingNotes: null });
    expect(initialOpenFamilies(model, null)).toEqual([]);
  });
});
