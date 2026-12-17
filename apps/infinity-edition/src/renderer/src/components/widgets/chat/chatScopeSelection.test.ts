// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * chatScopeSelection — the rules that decide WHAT the next answer reads.
 *
 * Every assertion here is about a sentence the chat makes to the user: which
 * vaults answer, which of them the badge names, and what a conversation reopens
 * on. A wrong value is not a cosmetic bug — it is an answer drawn from memory
 * the user did not put in scope, or missing memory they did.
 */
import { describe, it, expect } from 'vitest';
import {
  MAX_SCOPE_VAULTS, SCOPE_OFF, filterScopeVaults, groupScopeVaults, initialOpenGroups,
  legacyScopeValue, pruneScope, scopeFromStored, scopeModeOf, scopeSummary, toggleScopeVault,
  answeringVaultIds, attentionFromScope, attentionNotice, sameScope, scopeFromAttention,
  SCOPE_AUTO, needsListForm, turnScopeStamp, allScopeLabel, focusScopeLabel, childVaultIds, toggleScopeVaults,
} from './chatScopeSelection';
import type { ChatVaultEntry } from './chatTypes';

const v = (id: string, name: string, type = 'DEV', extra: Partial<ChatVaultEntry> = {}): ChatVaultEntry => ({
  id, name, type, state: 'ACTIVE', chronicleCount: 0, ...extra,
});

describe('scopeModeOf', () => {
  it('empty = federated, off wins over anything else, otherwise a subset', () => {
    expect(scopeModeOf([])).toBe('all');
    expect(scopeModeOf([SCOPE_OFF])).toBe('off');
    expect(scopeModeOf(['a'])).toBe('focus');
    expect(scopeModeOf(['a', 'b'])).toBe('focus');
    // Belt and braces: a list that somehow carries both must never be read as
    // "these vaults plus no memory" — memory OFF is the stronger claim.
    expect(scopeModeOf(['a', SCOPE_OFF])).toBe('off');
  });
});

describe('toggleScopeVault', () => {
  it('adds, removes, and keeps selection order', () => {
    expect(toggleScopeVault([], 'a')).toEqual(['a']);
    expect(toggleScopeVault(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleScopeVault(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('unticking the last vault falls back to federated, never to OFF', () => {
    // Emptying a list is not the gesture that switches memory off, and the OFF
    // segment is one click away. Landing on 'off' here would silently answer
    // the next question with no memory at all.
    expect(scopeModeOf(toggleScopeVault(['a'], 'a'))).toBe('all');
  });

  it('ticking a vault while memory is OFF turns memory back on with that vault', () => {
    expect(toggleScopeVault([SCOPE_OFF], 'a')).toEqual(['a']);
  });

  it('refuses the vault past the cap, by identity so the caller can tell', () => {
    const full = Array.from({ length: MAX_SCOPE_VAULTS }, (_, i) => `v${i}`);
    expect(toggleScopeVault(full, 'one-too-many')).toBe(full);
    // Removing still works at the cap — otherwise the picker would be stuck.
    expect(toggleScopeVault(full, 'v0')).toHaveLength(MAX_SCOPE_VAULTS - 1);
  });

  it('never takes the OFF sentinel as a vault', () => {
    expect(toggleScopeVault(['a'], SCOPE_OFF)).toEqual(['a']);
    expect(toggleScopeVault(['a'], '')).toEqual(['a']);
  });
});

describe('legacyScopeValue + scopeFromStored — a conversation must reopen no wider', () => {
  it('round-trips the three old shapes', () => {
    expect(legacyScopeValue([])).toBe('');
    expect(legacyScopeValue([SCOPE_OFF])).toBe(SCOPE_OFF);
    expect(legacyScopeValue(['a'])).toBe('a');
    expect(scopeFromStored(undefined, '')).toEqual([]);
    expect(scopeFromStored(undefined, SCOPE_OFF)).toEqual([SCOPE_OFF]);
    expect(scopeFromStored(undefined, 'a')).toEqual(['a']);
  });

  it('a subset degrades to its FIRST vault, not to the whole memory', () => {
    // The direction matters: reopening narrower than saved loses recall, which
    // is visible. Reopening WIDER quietly answers from vaults the user excluded.
    expect(legacyScopeValue(['a', 'b', 'c'])).toBe('a');
  });

  it('the stored list wins over the stored string, and is capped', () => {
    expect(scopeFromStored(['a', 'b'], 'a')).toEqual(['a', 'b']);
    expect(scopeFromStored(['a', 'a', 'b'], 'a')).toEqual(['a', 'b']);
    const many = Array.from({ length: MAX_SCOPE_VAULTS + 3 }, (_, i) => `v${i}`);
    expect(scopeFromStored(many, '')).toHaveLength(MAX_SCOPE_VAULTS);
    // A stored list that says "no memory" stays exactly that.
    expect(scopeFromStored([SCOPE_OFF, 'a'], '')).toEqual([SCOPE_OFF]);
  });
});

describe('pruneScope', () => {
  it('drops vaults that no longer exist', () => {
    expect(pruneScope(['a', 'ghost'], ['a', 'b'])).toEqual(['a']);
  });

  it('keeps the scope untouched while the vault list has not arrived', () => {
    // An empty list is "not loaded yet", never "you have no vaults" — pruning
    // against it would silently widen every conversation back to federated.
    const scope = ['a', 'b'];
    expect(pruneScope(scope, [])).toBe(scope);
  });

  it('never touches federated or off', () => {
    expect(pruneScope([], ['a'])).toEqual([]);
    expect(pruneScope([SCOPE_OFF], ['a'])).toEqual([SCOPE_OFF]);
  });

  it('returns the SAME array when nothing was dropped', () => {
    // Identity, not just equality: this runs on every vault-tree event, and a
    // fresh array each time would re-render the chat for no change.
    const scope = ['a'];
    expect(pruneScope(scope, ['a', 'b'])).toBe(scope);
  });
});

describe('scopeSummary — what the pill and the badge say', () => {
  const vaults = [v('a', 'Développement'), v('b', 'Créations')];

  it('federated and off name no vault', () => {
    expect(scopeSummary([], vaults)).toEqual({ mode: 'all', count: 0, names: [] });
    expect(scopeSummary([SCOPE_OFF], vaults)).toEqual({ mode: 'off', count: 0, names: [] });
  });

  it('resolves names in selection order', () => {
    expect(scopeSummary(['b', 'a'], vaults)).toEqual({
      mode: 'focus', count: 2, names: ['Créations', 'Développement'],
    });
  });

  it('an id the list does not know yet still counts, and stands for itself', () => {
    // The vault list arrives asynchronously. Dropping the unknown id would make
    // a two-vault scope render as one — understating what the answer reads.
    expect(scopeSummary(['a', 'ghost'], vaults)).toEqual({
      mode: 'focus', count: 2, names: ['Développement', 'ghost'],
    });
  });
});

describe('groupScopeVaults', () => {
  it('apps first, then the families in the pad order, empty ones omitted', () => {
    const list = [
      v('p', 'Journal', 'PERSONAL'),
      v('d', 'Code', 'DEV'),
      v('s', 'BMAD', 'DEV', { appSandbox: true }),
    ];
    expect(groupScopeVaults(list).map(g => g.key)).toEqual(['apps', 'DEV', 'PERSONAL']);
  });

  it('an app sandbox is filed under apps whatever its type says', () => {
    const groups = groupScopeVaults([v('s', 'BMAD', 'DEV', { appSandbox: true })]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.key).toBe('apps');
  });

  it('an unknown family lands in CUSTOM rather than vanishing', () => {
    const groups = groupScopeVaults([v('x', 'Odd', 'SOMETHING-ELSE')]);
    expect(groups.map(g => g.key)).toEqual(['CUSTOM']);
  });

  it('every vault comes out exactly once', () => {
    const list = [v('a', 'A', 'DEV'), v('b', 'B', 'PERSONAL'), v('c', 'C', 'ZZZ'), v('d', 'D', 'DEV', { appSandbox: true })];
    const out = groupScopeVaults(list).flatMap(g => g.vaults.map(x => x.id));
    expect(out.sort()).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('filterScopeVaults', () => {
  const list = [v('a', 'Créations'), v('b', 'Développement'), v('c', 'Notes')];

  it('ignores case and accents on both sides', () => {
    expect(filterScopeVaults(list, 'creat').map(x => x.id)).toEqual(['a']);
    expect(filterScopeVaults(list, 'DÉVE').map(x => x.id)).toEqual(['b']);
  });

  it('an empty or blank query filters nothing', () => {
    expect(filterScopeVaults(list, '')).toHaveLength(3);
    expect(filterScopeVaults(list, '   ')).toHaveLength(3);
  });

  it('no match is an empty list, not the whole list', () => {
    expect(filterScopeVaults(list, 'zzz')).toEqual([]);
  });
});

describe('initialOpenGroups', () => {
  const groups = groupScopeVaults([v('a', 'A', 'DEV'), v('p', 'P', 'PERSONAL')]);

  it('unfolds the families holding the current selection', () => {
    expect(initialOpenGroups(groups, ['p'])).toEqual(['PERSONAL']);
    expect(initialOpenGroups(groups, ['a', 'p']).sort()).toEqual(['DEV', 'PERSONAL']);
  });

  it('with nothing selected, opens the first family only', () => {
    expect(initialOpenGroups(groups, [])).toEqual(['DEV']);
  });

  it('an empty picker opens nothing instead of throwing', () => {
    expect(initialOpenGroups([], [])).toEqual([]);
  });
});

// ── The attention IS the scope ───────────────────────────────────────────────
// The pad and the pill are two editors of one number. These are the rules that
// keep them from ever disagreeing — and the ones that stop the projection from
// claiming a scope it cannot actually run.

const muted = (id: string, name: string) => v(id, name, 'DEV', { state: 'SUSPENDED' });

describe('answeringVaultIds', () => {
  it('keeps the vaults the attention lets answer, in list order', () => {
    expect(answeringVaultIds([v('a', 'A'), muted('b', 'B'), v('c', 'C')])).toEqual(['a', 'c']);
  });
});

describe('scopeFromAttention', () => {
  it('a solo in the pad becomes a focus on that vault', () => {
    expect(scopeFromAttention([v('a', 'A'), muted('b', 'B'), muted('c', 'C')])).toEqual(['a']);
  });

  it('several answering vaults become the multi-vault scope', () => {
    expect(scopeFromAttention([v('a', 'A'), v('b', 'B'), muted('c', 'C')])).toEqual(['a', 'b']);
  });

  it('everything answering is federated — the shorter way to say the same list', () => {
    expect(scopeFromAttention([v('a', 'A'), v('b', 'B')])).toEqual([]);
  });

  it('a vault list that has not arrived says nothing', () => {
    expect(scopeFromAttention([])).toEqual([]);
  });

  it('mute-all is federated, NOT a focus of zero vaults', () => {
    // main's federated path finds no answering vault and returns nothing, which
    // is the truth. A focus of [] would read as "all" to every caller.
    expect(scopeFromAttention([muted('a', 'A'), muted('b', 'B')])).toEqual([]);
  });

  it('more answering vaults than a focus can hold stays federated', () => {
    // A truncated focus would run 12 of the 13 the human left on; federated
    // already skips the muted one, so it runs exactly the right set.
    const list = Array.from({ length: MAX_SCOPE_VAULTS + 1 }, (_, i) => v(`a${i}`, `A${i}`));
    expect(scopeFromAttention([...list, muted('m', 'M')])).toEqual([]);
    // One fewer and it IS expressible — the boundary, not just the shape.
    expect(scopeFromAttention([...list.slice(0, MAX_SCOPE_VAULTS), muted('m', 'M')]))
      .toHaveLength(MAX_SCOPE_VAULTS);
  });
});

describe('attentionNotice', () => {
  it('counts, and says whether anything is being left out', () => {
    expect(attentionNotice([v('a', 'A'), muted('b', 'B'), muted('c', 'C')]))
      .toEqual({ total: 3, answering: 1, muted: 2, whole: false });
    expect(attentionNotice([v('a', 'A')])).toEqual({ total: 1, answering: 1, muted: 0, whole: true });
  });

  it('an empty list is whole — nothing has been measured to be missing', () => {
    expect(attentionNotice([])).toEqual({ total: 0, answering: 0, muted: 0, whole: true });
  });
});

describe('attentionFromScope', () => {
  const list = [v('a', 'A'), v('b', 'B'), v('c', 'C')];

  it('a focus mutes everything outside it and leaves the mix inside it alone', () => {
    const next = attentionFromScope(['a', 'b'], list, { a: 70, b: 30, c: 100 });
    expect(next).toEqual({ a: 70, b: 30, c: 0 });
  });

  it('ticking a muted vault brings it back at full attention', () => {
    expect(attentionFromScope(['c'], list, { a: 100, b: 100, c: 0 })).toEqual({ a: 0, b: 0, c: 100 });
  });

  it('"all" wakes every muted vault and still leaves a hand-tuned mix alone', () => {
    expect(attentionFromScope([], list, { a: 70, b: 0, c: 100 })).toEqual({ a: 70, b: 100, c: 100 });
  });

  it('OFF mutes nothing — it is a property of the conversation, not of the vaults', () => {
    expect(attentionFromScope([SCOPE_OFF], list, { a: 70, b: 0, c: 100 })).toEqual({ a: 70, b: 0, c: 100 });
  });

  it('returns the FULL map: vault:setWeights replaces the persisted file', () => {
    // A partial map would drop every vault it does not mention, and they would
    // come back at 100 on the next boot.
    const next = attentionFromScope(['a'], list, {});
    expect(Object.keys(next).sort()).toEqual(['a', 'b', 'c']);
    expect(next).toEqual({ a: 100, b: 0, c: 0 });
  });

  it('keeps a weight for a vault the list does not carry', () => {
    // Not scanned this session is not deleted — and the file is replaced.
    expect(attentionFromScope(['a'], list, { gone: 40 }).gone).toBe(40);
  });
});

describe('sameScope', () => {
  it('is about the SET, so a re-render with a reordered list is not a change', () => {
    expect(sameScope(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameScope(['a'], ['a', 'b'])).toBe(false);
    expect(sameScope([], [])).toBe(true);
  });
});

// ── AUTO — a MODE, like OFF ──────────────────────────────────────────────────
// The pill's fourth position: the human declared the model may pick the vaults
// itself. What it resolves to is decided per turn; the marker is what survives.

describe('scope AUTO', () => {
  it('is its own mode, and OFF still outranks it', () => {
    expect(scopeModeOf([SCOPE_AUTO])).toBe('auto');
    // No memory at all is the stronger claim, so it wins over "you choose".
    expect(scopeModeOf([SCOPE_AUTO, SCOPE_OFF])).toBe('off');
  });

  it('outranks a list riding along with it', () => {
    // Ids next to the marker are one turn's resolved pick, never a selection.
    expect(scopeModeOf([SCOPE_AUTO, 'a'])).toBe('auto');
  });

  it('naming a vault leaves it — choosing is the opposite of "you choose"', () => {
    expect(toggleScopeVault([SCOPE_AUTO], 'a')).toEqual(['a']);
    expect(toggleScopeVault([SCOPE_AUTO], SCOPE_AUTO)).toEqual([SCOPE_AUTO]);
  });

  it('degrades to FEDERATED for a build that cannot read it', () => {
    // Writing the word would make an older build focus a vault that does not
    // exist: empty retrieval, silently. Reading everything is AUTO's own
    // fallback, so it is the honest degradation.
    expect(legacyScopeValue([SCOPE_AUTO])).toBe('');
  });

  it('needs the LIST form to survive a reload, unlike a single vault', () => {
    expect(needsListForm([SCOPE_AUTO])).toBe(true);
    expect(needsListForm(['a'])).toBe(false);
    expect(needsListForm(['a', 'b'])).toBe(true);
    expect(needsListForm([])).toBe(false);
  });

  it('is read back from a stored conversation', () => {
    expect(scopeFromStored([SCOPE_AUTO], '')).toEqual([SCOPE_AUTO]);
    // …and OFF still wins if both somehow got written.
    expect(scopeFromStored([SCOPE_AUTO, SCOPE_OFF], '')).toEqual([SCOPE_OFF]);
  });

  it('silences no vault', () => {
    // Handing the choice to the model must not mute anything for the whole app.
    const weights = { a: 70, b: 0 };
    expect(attentionFromScope([SCOPE_AUTO], [v('a', 'A'), v('b', 'B')], weights)).toEqual(weights);
  });
});

describe('turnScopeStamp', () => {
  const base = { disableRAG: false, activeVaultIds: ['a', 'b'], auto: false };

  it('names one vault without a redundant list', () => {
    expect(turnScopeStamp(['a'], base)).toEqual({
      vaultId: 'a', vaultIds: undefined, activeVaultIds: ['a', 'b'], auto: undefined,
    });
  });

  it('carries the LIST as soon as one name would under-report', () => {
    // A badge naming the first of three would credit one vault for an answer
    // three of them fed.
    expect(turnScopeStamp(['a', 'b'], base).vaultIds).toEqual(['a', 'b']);
  });

  it('federated names no vault', () => {
    expect(turnScopeStamp([], base).vaultId).toBeUndefined();
  });

  it('memory off says so, whatever was selected', () => {
    expect(turnScopeStamp(['a'], { ...base, disableRAG: true }).vaultId).toBe(SCOPE_OFF);
  });

  it('marks a pick made by the model, and only then', () => {
    // An absent flag means a human chose — which is what every stamp written
    // before AUTO existed means.
    expect(turnScopeStamp(['a'], { ...base, auto: true }).auto).toBe(true);
    expect(turnScopeStamp(['a'], base).auto).toBeUndefined();
  });

  it('an AUTO turn that picked nothing is still marked auto', () => {
    // Otherwise the badge reads "Global" and credits a choice nobody made.
    const stamp = turnScopeStamp([], { ...base, auto: true });
    expect(stamp).toMatchObject({ auto: true, vaultId: undefined });
  });
});

// Doc 135 §6.4: a Memory Pack has its own family, never filed with the person's vaults.
describe('groupScopeVaults — Memory Packs', () => {
  it('files packs under « knowledge », first, and never under their type', () => {
    const list = [
      v('code', 'Code', 'DEV'),
      v('app', 'App', 'CUSTOM', { appSandbox: true }),
      v('law', 'MnemoLaw · CO', 'CUSTOM', { knowledgePack: true }),
    ];
    const groups = groupScopeVaults(list);
    // Knowledge first, above the apps (Tony, 06/10).
    expect(groups.map(g => g.key)).toEqual(['knowledge', 'apps', 'DEV']);
    expect(groups.find(g => g.key === 'knowledge')!.vaults.map(x => x.id)).toEqual(['law']);
    expect(groups.some(g => g.key === 'CUSTOM')).toBe(false);
  });
});

describe('allScopeLabel / focusScopeLabel — the scope pill and the far view name a scope the same way', () => {
  const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}:${JSON.stringify(p)}` : k);

  it('says « all » only while every vault answers', () => {
    expect(allScopeLabel('all', [v('a', 'A'), v('b', 'B')], t)).toBe('chat.scopeAll');
  });

  it('counts the muted vaults instead of claiming all of them', () => {
    const vaults = [v('a', 'A'), v('b', 'B', 'DEV', { state: 'SUSPENDED' })];
    expect(allScopeLabel('all', vaults, t)).toBe('chat.scopeAllBut:{"n":1}');
  });

  it('says that none answers when every vault is muted', () => {
    expect(allScopeLabel('all', [v('a', 'A', 'DEV', { state: 'SUSPENDED' })], t)).toBe('chat.scopeNoneAnswering');
  });

  it('keeps the plain word on a segment that is not the current scope', () => {
    expect(allScopeLabel('auto', [v('a', 'A', 'DEV', { state: 'SUSPENDED' })], t)).toBe('chat.scopeAll');
  });

  it('names one picked vault, counts several, and stays generic off a focus', () => {
    const vaults = [v('a', 'Alpha'), v('b', 'Beta')];
    expect(focusScopeLabel(scopeSummary(['a'], vaults), t)).toBe('Alpha');
    expect(focusScopeLabel(scopeSummary(['a', 'b'], vaults), t)).toBe('chat.scopeMulti:{"n":2}');
    expect(focusScopeLabel(scopeSummary([], vaults), t)).toBe('chat.scopeFocus');
  });
});

describe('the sub-vaults of a parent at once (« all COURS », doc 164 §5.0)', () => {
  const tree = [
    v('cours', 'COURS', 'RESEARCH', { parentId: null }),
    v('stats', 'Stats', 'RESEARCH', { parentId: 'cours' }),
    v('droit', 'Droit', 'RESEARCH', { parentId: 'cours' }),
    v('notes', 'Notes', 'DEV', { parentId: null }),
  ];

  it('the sub-vaults are read from the tree position', () => {
    expect(childVaultIds(tree, 'cours')).toEqual(['stats', 'droit']);
    expect(childVaultIds(tree, 'notes')).toEqual([]);
  });

  it('ticks every sub-vault, never the parent, and keeps what was already ticked', () => {
    expect(toggleScopeVaults(['notes'], ['stats', 'droit'])).toEqual(['notes', 'stats', 'droit']);
    expect(toggleScopeVaults(['stats'], ['stats', 'droit'])).toEqual(['stats', 'droit']);
  });

  it('unticks them when they are all ticked already', () => {
    expect(toggleScopeVaults(['notes', 'stats', 'droit'], ['stats', 'droit'])).toEqual(['notes']);
  });

  it('leaves OFF and AUTO, like a single tick', () => {
    expect(toggleScopeVaults([SCOPE_OFF], ['stats'])).toEqual(['stats']);
    expect(toggleScopeVaults([SCOPE_AUTO], ['stats'])).toEqual(['stats']);
  });

  it('🚨 refused WHOLE past the cap (identity), never a truncated « all »', () => {
    const many = Array.from({ length: MAX_SCOPE_VAULTS - 1 }, (_, i) => `v${i}`);
    const ids = ['x'];
    expect(toggleScopeVaults(ids, many)).toHaveLength(MAX_SCOPE_VAULTS);
    const tooMany = [...many, 'y'];
    expect(toggleScopeVaults(ids, tooMany)).toBe(ids);
  });
});

describe('[ORG-SERVER] pruneOrgSelection (cold review 2026-11-30)', () => {
  it('disconnected: empty; listed: only listed; connected with no list yet: kept', async () => {
    const { pruneOrgSelection } = await import('./chatScopeSelection');
    expect(pruneOrgSelection(['ORG:RH'], [], false)).toEqual([]);
    expect(pruneOrgSelection(['ORG:RH', 'ORG:X'], ['ORG:RH'], true)).toEqual(['ORG:RH']);
    expect(pruneOrgSelection(['ORG:RH'], [], true)).toEqual(['ORG:RH']);
  });
});
