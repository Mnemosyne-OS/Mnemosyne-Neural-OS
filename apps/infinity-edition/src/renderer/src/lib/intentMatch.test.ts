// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  foldTerm,
  tokenizeIntent,
  buildEntry,
  matchIntent,
  DEFAULT_LIMIT,
  type IntentEntry,
} from './intentMatch';

/** A tiny, hand-made shelf — the real one is exercised by intentMatch.bench.test.ts. */
function shelf(): IntentEntry[] {
  return [
    buildEntry({ id: 'notes', label: 'Notes', icon: '✎', kind: 'builtin', vocabulary: 'write markdown text draft' }),
    buildEntry({ id: 'vault', label: 'Vault', icon: '⬡', kind: 'builtin', vocabulary: 'document documents pdf folder import' }),
    buildEntry({ id: 'chat', label: 'Chat', icon: '◎', kind: 'builtin', vocabulary: 'question report summary ask' }),
  ];
}

describe('foldTerm', () => {
  it('lowercases and strips accents', () => {
    expect(foldTerm('Mémoire')).toBe('memoire');
    expect(foldTerm('RÉSUMÉ')).toBe('resume');
  });

  it('strips a plural s only where it is safe', () => {
    // Collected then asserted once: an expect inside the loop would let the
    // first wrong row hide every row after it.
    const rows: Array<[string, string]> = [
      ['notes', 'note'],   // ordinary plural
      ['pdfs', 'pdf'],     // acronym plural
      ['images', 'image'],
      ['dos', 'dos'],      // too short to be a plural we trust
      ['gps', 'gps'],
      ['process', 'process'], // "ss" is never a plural
      ['progress', 'progress'],
    ];
    expect(rows.map(([input]) => foldTerm(input))).toEqual(rows.map(([, want]) => want));
  });

  it('collapses a French word whose final s is not a plural — the reason the vocabulary avoids them', () => {
    // "mois" (month) becomes "moi" (me). Declaring "mois" on the agenda made
    // "raconte-moi une blague" propose the calendar. Pinned so the constraint on
    // intentVocabulary has a visible cause.
    expect(foldTerm('mois')).toBe('moi');
    expect(foldTerm('temps')).toBe('temp');
    expect(foldTerm('cours')).toBe('cour');
  });
});

describe('tokenizeIntent', () => {
  it('splits on punctuation and keeps the human spelling beside the folded term', () => {
    expect(tokenizeIntent('mes PDFs, traités !')).toEqual([
      { raw: 'mes', term: 'mes' },      // 3 letters: too short to risk a plural strip
      { raw: 'PDFs', term: 'pdf' },
      { raw: 'traités', term: 'traite' },
    ]);
  });

  it('drops single letters and collapses duplicates', () => {
    expect(tokenizeIntent('a note note NOTES').map(t => t.term)).toEqual(['note']);
  });

  it('survives an empty or absent query', () => {
    expect(tokenizeIntent('')).toEqual([]);
    expect(tokenizeIntent(undefined as unknown as string)).toEqual([]);
  });
});

describe('matchIntent — the three outputs', () => {
  it('is idle when nothing was typed', () => {
    expect(matchIntent('', shelf()).state).toBe('idle');
    expect(matchIntent('   ', shelf()).state).toBe('idle');
  });

  it('searched-and-empty is a SEARCH, not idle, when the query is only punctuation', () => {
    const out = matchIntent('?!...', shelf());
    expect(out.state).toBe('searched');
    if (out.state !== 'searched') throw new Error('unreachable');
    expect(out.matches).toEqual([]);
  });

  it('searched-and-empty on a sentence that names nothing we have', () => {
    const out = matchIntent('je voudrais faire ma declaration fiscale', shelf());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches).toEqual([]);
  });

  it('carries the catalogue built from the entries it was GIVEN, not a hand-written list', () => {
    const out = matchIntent('xyzzy', shelf());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.catalogue).toEqual(['Notes', 'Vault', 'Chat']);

    // Add a widget: the refusal grows with it, by construction.
    const bigger = [...shelf(), buildEntry({ id: 'agenda', label: 'Agenda', icon: '📅', kind: 'builtin' })];
    const out2 = matchIntent('xyzzy', bigger);
    if (out2.state !== 'searched') throw new Error('expected searched');
    expect(out2.catalogue).toContain('Agenda');
  });
});

describe('matchIntent — ranking', () => {
  it('proposes the window whose keyword was named', () => {
    const out = matchIntent('je veux ranger mes pdf', shelf());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches[0]?.entry.id).toBe('vault');
  });

  it('the label outranks a keyword', () => {
    // "notes" is the LABEL of notes; "document" is a keyword of vault. Both are
    // named, so both are proposed, but the named window comes first.
    const out = matchIntent('mes notes et mes documents', shelf());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches.map(m => m.entry.id)).toEqual(['notes', 'vault']);
    const [first, second] = out.matches;
    expect(first?.score ?? 0).toBeGreaterThan(second?.score ?? 0);
  });

  it('says WHY, in the human spelling and not the folded one', () => {
    const out = matchIntent('mes PDFs', shelf());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches[0]?.because).toEqual(['PDFs']);
  });

  it('counts a word once even when it is both label and keyword', () => {
    const both = [buildEntry({ id: 'x', label: 'Notes', icon: '✎', kind: 'builtin', vocabulary: 'notes note' })];
    const out = matchIntent('notes', both);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches[0]?.score).toBe(6);       // label weight, once (keyword alone would add 2)
    expect(out.matches[0]?.because).toEqual(['notes']);
  });

  it('keeps catalogue order between equal scores', () => {
    const tied = [
      buildEntry({ id: 'first', label: 'First', icon: 'a', kind: 'builtin', vocabulary: 'shared' }),
      buildEntry({ id: 'second', label: 'Second', icon: 'b', kind: 'builtin', vocabulary: 'shared' }),
    ];
    const out = matchIntent('shared', tied);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches.map(m => m.entry.id)).toEqual(['first', 'second']);
  });

  it('a scene stays a proposal: the list is capped', () => {
    // Matched on the LABEL, not a keyword: a keyword shared by nine entries is
    // noise and gets dropped (see the noise rule below), which would make this
    // test measure the wrong thing.
    const many = Array.from({ length: 9 }, (_, i) => buildEntry({
      id: `w${i}`, label: `Common W${i}`, icon: 'x', kind: 'builtin',
    }));
    const out = matchIntent('common', many);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches).toHaveLength(DEFAULT_LIMIT);

    const narrowed = matchIntent('common', many, { limit: 2 });
    if (narrowed.state !== 'searched') throw new Error('expected searched');
    expect(narrowed.matches).toHaveLength(2);
  });
});

describe('matchIntent — a word that reaches everything reaches nothing', () => {
  /**
   * The exact shape seen on screen (2026-09-09): typing "vault" returned the
   * Vault window and three cartridges, each because its own description says
   * "vault". Every cartridge that reads memory says "vault".
   */
  function shelfWithCartridges(): IntentEntry[] {
    return [
      buildEntry({ id: 'vault', label: 'Vault', icon: '⬡', kind: 'builtin', vocabulary: 'document pdf folder' }),
      ...['ariadne', 'melete', 'explorer', 'oikos'].map(name => buildEntry({
        id: `cartridge:@p/${name}`, label: `@mnemosyne-plugins/${name}`, icon: '🧩',
        kind: 'installed', appId: `@p/${name}`, vocabulary: 'reads your vault memory',
      })),
    ];
  }

  it('drops a keyword that too many entries declare', () => {
    const out = matchIntent('vault', shelfWithCartridges());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches.map(m => m.entry.id)).toEqual(['vault']);
  });

  it('but a LABEL match always survives, however common the word', () => {
    // Someone who types the name of a window means that window. Here "memory"
    // is on four descriptions AND is the label of one entry.
    const shelf = [
      buildEntry({ id: 'memory', label: 'Memory', icon: 'm', kind: 'builtin' }),
      ...[1, 2, 3, 4].map(n => buildEntry({
        id: `c${n}`, label: `C${n}`, icon: 'c', kind: 'installed', appId: `c${n}`, vocabulary: 'memory',
      })),
    ];
    const out = matchIntent('memory', shelf);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches.map(m => m.entry.id)).toEqual(['memory']);
  });

  it('a keyword shared by a few entries still counts — this is a noise rule, not a ban', () => {
    const shelf = [
      buildEntry({ id: 'a', label: 'A', icon: 'a', kind: 'builtin', vocabulary: 'shared' }),
      buildEntry({ id: 'b', label: 'B', icon: 'b', kind: 'builtin', vocabulary: 'shared' }),
      buildEntry({ id: 'c', label: 'C', icon: 'c', kind: 'builtin', vocabulary: 'shared' }),
    ];
    const out = matchIntent('shared', shelf);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches.map(m => m.entry.id)).toEqual(['a', 'b', 'c']);
  });

  it('the window that OWNS the word as its name does not count towards it being common', () => {
    /*
     * The reach count measures how many entries merely BRUSH a word. An entry
     * whose name IS the word is not brushing it, so it does not push the word
     * over the line and silence everyone else. Here "notes" brushes exactly
     * three entries; counting the Notes window as a fourth would tip it into
     * noise and leave only Notes standing.
     */
    const shelf = [
      buildEntry({ id: 'notes', label: 'Notes', icon: '✎', kind: 'builtin', vocabulary: 'notes writing' }),
      ...[1, 2, 3].map(n => buildEntry({
        id: `c${n}`, label: `C${n}`, icon: 'c', kind: 'installed', appId: `c${n}`, vocabulary: 'notes',
      })),
    ];
    const out = matchIntent('notes', shelf);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches.map(m => m.entry.id)).toEqual(['notes', 'c1', 'c2', 'c3']);
  });

  it('the noisy word is dropped from the REASON too, never shown as why', () => {
    // "vault" is on all four cartridges (noise); "pdf" is on one (a real word).
    const shelf = [
      buildEntry({ id: 'vault', label: 'Vault', icon: '⬡', kind: 'builtin', vocabulary: 'document' }),
      buildEntry({ id: 'c1', label: 'C1', icon: 'c', kind: 'installed', appId: 'c1', vocabulary: 'vault pdf' }),
      ...[2, 3, 4].map(n => buildEntry({
        id: `c${n}`, label: `C${n}`, icon: 'c', kind: 'installed', appId: `c${n}`, vocabulary: 'vault',
      })),
    ];
    const out = matchIntent('vault pdf', shelf);
    if (out.state !== 'searched') throw new Error('expected searched');
    const cartridge = out.matches.find(m => m.entry.id === 'c1');
    // It is still proposed — "pdf" is a real, discriminating word for it — but
    // never under a reason the human would read as wrong.
    expect(cartridge?.because).toEqual(['pdf']);
  });
});

describe('matchIntent — a cartridge cannot silence the reviewed vocabulary', () => {
  /**
   * 🚨 Found by the verifier (2026-09-25): "import" is declared on two built-ins,
   * and two cartridges declaring it too made the reach four — so the noise rule
   * dropped it for EVERYONE, and typing "import" returned nothing.
   */
  it('two cartridges sharing a built-in keyword do not make it noise for the built-ins', () => {
    const shelf = [
      buildEntry({ id: 'vault', label: 'Vault', icon: '⬡', kind: 'builtin', vocabulary: 'import' }),
      buildEntry({ id: 'chat-import', label: 'Conversations', icon: '💬', kind: 'builtin', vocabulary: 'import' }),
      ...[1, 2].map(n => buildEntry({
        id: `c${n}`, label: `C${n}`, icon: 'c', kind: 'installed', appId: `c${n}`, vocabulary: 'import',
      })),
    ];
    const out = matchIntent('import', shelf);
    if (out.state !== 'searched') throw new Error('expected searched');
    // The built-ins keep the word they declare and come first. Since 2026-10-08
    // built-ins no longer count toward a cartridge keyword's reach (doc 113
    // §15.2: Conversations declaring « history » silenced the three cartridges
    // that declare it), so two cartridges sharing the word stay under the line.
    expect(out.matches.map(m => m.entry.id)).toEqual(['vault', 'chat-import', 'c1', 'c2']);
  });

  it('four cartridges declaring the same word lose it, the built-ins keep it', () => {
    const shelf = [
      buildEntry({ id: 'vault', label: 'Vault', icon: '⬡', kind: 'builtin', vocabulary: 'import' }),
      ...[1, 2, 3, 4].map(n => buildEntry({
        id: `c${n}`, label: `C${n}`, icon: 'c', kind: 'installed', appId: `c${n}`, vocabulary: 'import',
      })),
    ];
    const out = matchIntent('import', shelf);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches.map(m => m.entry.id)).toEqual(['vault']);
  });
});

describe('matchIntent — the half-read shelf', () => {
  it('carries the doubt when the cartridge list could not be read', () => {
    const out = matchIntent('xyzzy', shelf(), { cartridgesUnread: true });
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches).toEqual([]);
    expect(out.cartridgesUnread).toBe(true);
  });

  it('a readable shelf says so, and does not default to doubt', () => {
    const out = matchIntent('xyzzy', shelf());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.cartridgesUnread).toBe(false);
  });
});

describe('matchIntent — scripts without spaces', () => {
  it('matches a Chinese keyword by containment', () => {
    const zh = [buildEntry({ id: 'gallery', label: 'Gallery', icon: '▣', kind: 'builtin', vocabulary: '照片 相册' })];
    const out = matchIntent('我想看我的照片', zh);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches[0]?.entry.id).toBe('gallery');
  });

  it('a Latin keyword is never matched as a SUBSTRING of a longer word', () => {
    // "text" is inside "textile". The containment pass exists only for scripts
    // without spaces, and it reads a precomputed subset that holds no Latin
    // term — widening it would make every short keyword match half the
    // dictionary, silently, and only on the branch where nothing else matched.
    const shelf = [buildEntry({ id: 'notes', label: 'Notes', icon: '✎', kind: 'builtin', vocabulary: 'text draft' })];
    const out = matchIntent('textile', shelf);
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches).toEqual([]);
  });

  it('containment never loosens a Latin locale', () => {
    // "not" is inside "notes", but word equality is what governs here: a
    // substring rule for Latin terms would make every short word match.
    const out = matchIntent('not', shelf());
    if (out.state !== 'searched') throw new Error('expected searched');
    expect(out.matches).toEqual([]);
  });
});
