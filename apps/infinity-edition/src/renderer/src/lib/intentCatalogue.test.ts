// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The shelf, and the one hazard caching it introduces.
 *
 * `builtinEntries` memoizes its rows per language, because they are derived from
 * two static tables and the panel asks for them twice on every mount. That is
 * safe only while it hands back a COPY: `loadIntentCatalogue` appends the
 * installed cartridges to the array it is given, so a shared one would grow by a
 * whole shelf on every read — and nothing else in the suite would have noticed,
 * because every individual result would still look right the first time.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { builtinEntries, cartridgeLabel, loadIntentCatalogue } from './intentCatalogue';
import { ALL_BUILTIN_ITEMS } from './dockConfig';
import { matchIntent, type IntentEntry } from './intentMatch';

function installedAnswers(answer: unknown) {
  (window.mnemo.plugins.getInstalled as ReturnType<typeof vi.fn>).mockResolvedValue(answer);
}

describe('builtinEntries', () => {
  it('answers with every built-in widget', () => {
    expect(builtinEntries('fr').map(e => e.id)).toEqual(ALL_BUILTIN_ITEMS.map(i => i.id));
  });

  it('hands back a fresh array each time, so a caller may append to it', () => {
    const first = builtinEntries('fr');
    first.push(first[0]!);
    expect(builtinEntries('fr')).toHaveLength(ALL_BUILTIN_ITEMS.length);
  });

  it('speaks each language from its own vocabulary', () => {
    const fr = builtinEntries('fr').find(e => e.id === 'notes');
    const en = builtinEntries('en').find(e => e.id === 'notes');
    expect(fr?.keywordTerms.has('ecrire')).toBe(true);
    expect(en?.keywordTerms.has('ecrire')).toBe(false);
    expect(en?.keywordTerms.has('write')).toBe(true);
  });
});

describe('loadIntentCatalogue', () => {
  beforeEach(() => installedAnswers({ success: true, plugins: [] }));

  it('does not grow the shelf when it is read twice', async () => {
    installedAnswers({
      success: true,
      plugins: [{ id: '@acme/reader', manifest: { name: '@acme/reader', displayName: 'Reader', keywords: ['pdf'] } }],
    });
    const first = await loadIntentCatalogue('fr');
    const second = await loadIntentCatalogue('fr');
    expect(second.entries).toHaveLength(first.entries.length);
    expect(second.entries).toHaveLength(ALL_BUILTIN_ITEMS.length + 1);
  });

  it('🎭 a refused read is not an empty shelf', async () => {
    installedAnswers({ success: false, error: 'nope' });
    const res = await loadIntentCatalogue('fr');
    expect(res.cartridgesUnread).toBe(true);
    // The built-ins are still there: half a shelf is not no shelf.
    expect(res.entries).toHaveLength(ALL_BUILTIN_ITEMS.length);
  });

  it('a read that throws is the same unknown, never a crash', async () => {
    (window.mnemo.plugins.getInstalled as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
    const res = await loadIntentCatalogue('fr');
    expect(res.cartridgesUnread).toBe(true);
  });

  it('a cartridge answers to its own name and DECLARED keywords, never to an invented keyword', async () => {
    installedAnswers({
      success: true,
      plugins: [{
        id: '@acme/reader',
        // The real shape: `name` is the PACKAGE name, `displayName` is the one a
        // human wrote. The old fixture put a display name in `name`, which is
        // why reading `name` alone looked right here and printed npm ids on screen.
        manifest: { name: '@acme/reader', displayName: 'Reader', keywords: ['annotate', 'books', 7, null] },
      }],
    });
    const res = await loadIntentCatalogue('fr');
    const entry = res.entries.find(e => e.appId === '@acme/reader');
    expect(entry?.label).toBe('Reader');
    expect(entry?.keywordTerms.has('annotate')).toBe(true);
    expect(entry?.keywordTerms.has('book')).toBe(true);   // folded plural
    expect(entry?.keywordTerms.has('7')).toBe(false);     // not a string: not a word
    expect(entry?.kind).toBe('installed');
  });

  /**
   * 🚨 The closed vocabulary, with a shelf that is not empty. Prose read raw as
   * keywords declared every linking word, and with two cartridges three of the
   * eight silence sentences proposed a card (verifier pass, 2026-09-25). The
   * description is read again since 2026-10-08, filtered: its linking words
   * stay silent, its content words find the cartridge.
   */
  it('🚨 a description lends its content words, never its linking words', async () => {
    installedAnswers({
      success: true,
      plugins: [
        { id: '@acme/resto', manifest: {
          name: '@acme/resto', displayName: 'MnemoResto', keywords: ['restaurant', 'menu'],
          description: 'La caisse de votre restaurant : le menu, la salle et les pourboires de la journée.',
        } },
        { id: '@acme/ariadne', manifest: {
          name: '@acme/ariadne', displayName: 'Ariadne', keywords: ['agent', 'transcript'],
          description: 'Ce que votre agent a fait, un fichier après l autre, de la session entière.',
        } },
      ],
    });
    const res = await loadIntentCatalogue('fr');
    const installedLabels = (q: string): string[] => {
      const out = matchIntent(q, res.entries);
      if (out.state !== 'searched') throw new Error('expected searched');
      return out.matches.map(m => m.entry).filter((e: IntentEntry) => e.kind === 'installed').map(e => e.label);
    };
    for (const sentence of [
      'quelle est la recette de la tarte tatin',
      'il fait beau aujourd hui',
      'je voudrais réserver un billet de train',
    ]) {
      expect(installedLabels(sentence), sentence).toEqual([]);
    }
    // The declared words still find them.
    expect(installedLabels('restaurant')).toEqual(['MnemoResto']);
    // And a word only the description says.
    expect(installedLabels('les pourboires')).toEqual(['MnemoResto']);
  });

  it('a description is read in the reader’s language when the author wrote one', async () => {
    installedAnswers({
      success: true,
      plugins: [{ id: '@acme/clio', manifest: {
        name: '@acme/clio', displayName: 'Clio',
        description: 'The history of every country on one timeline.',
        descriptionI18n: { en: 'The history of every country on one timeline.', fr: 'L histoire de chaque pays sur une frise.' },
      } }],
    });
    const fr = await loadIntentCatalogue('fr');
    const de = await loadIntentCatalogue('de');
    const ids = (q: string, entries: IntentEntry[]): string[] => {
      const out = matchIntent(q, entries);
      if (out.state !== 'searched') throw new Error('expected searched');
      return out.matches.map(m => m.entry.label);
    };
    expect(ids('une frise', fr.entries)).toEqual(['Clio']);
    expect(ids('a timeline', fr.entries)).not.toContain('Clio');
    // No German description: the English one is read, filtered as English.
    expect(ids('country', de.entries)).toEqual(['Clio']);
    // ⚖️ « timeline » is the NAME of a built-in window since doc 158 §19, so it belongs to
    // that window and no cartridge's prose answers it any more. Tony's call, 2026-10-15.
    expect(ids('timeline', de.entries)).toEqual(['IDE Timeline']);
    expect(ids('the', de.entries)).toEqual([]);
  });

  /**
   * 🪤 The icon comes from the ROW, where main resolved it — the manifest holds
   * the path the author wrote, which the renderer cannot load. The line read the
   * manifest field and never drew it (verifier pass, 2026-09-25).
   */
  it('the icon is the one main resolved on the row, never the raw manifest path', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    installedAnswers({
      success: true,
      plugins: [
        { id: '@acme/a', iconUrl: png, manifest: { name: '@acme/a', displayName: 'A', icon: 'icon.png' } },
        { id: '@acme/b', manifest: { name: '@acme/b', displayName: 'B', icon: 'icon.png' } },
        { id: '@acme/c', iconUrl: 'data:text/html,<script>', manifest: { name: '@acme/c', displayName: 'C' } },
      ],
    });
    const res = await loadIntentCatalogue('fr');
    const icon = (id: string) => res.entries.find(e => e.appId === id)?.iconUrl;
    expect(icon('@acme/a')).toBe(png);
    expect(icon('@acme/b')).toBeUndefined();   // a path is not an icon
    expect(icon('@acme/c')).toBeUndefined();   // only an inline image passes
  });

  it('a row with no usable id is skipped rather than turned into a nameless entry', async () => {
    installedAnswers({ success: true, plugins: [{ manifest: { name: 'Ghost' } }, { id: 42 }] });
    const res = await loadIntentCatalogue('fr');
    expect(res.entries).toHaveLength(ALL_BUILTIN_ITEMS.length);
  });

  it('a cartridge with no keywords still answers to its name', async () => {
    installedAnswers({
      success: true,
      plugins: [{ id: '@acme/thing', manifest: { name: '@acme/thing', displayName: 'Thing' } }],
    });
    const res = await loadIntentCatalogue('fr');
    const entry = res.entries.find(e => e.appId === '@acme/thing');
    expect(entry?.labelTerms.has('thing')).toBe(true);
    expect(entry?.keywordTerms.size).toBe(0);
  });

  it('wears the name a human wrote, not the npm id', async () => {
    installedAnswers({
      success: true,
      plugins: [{ id: '@mnemosyne-plugins/mnemo-resto', manifest: {
        name: '@mnemosyne-plugins/mnemo-resto', displayName: 'MnemoResto',
      } }],
    });
    const res = await loadIntentCatalogue('fr');
    const entry = res.entries.find(e => e.appId === '@mnemosyne-plugins/mnemo-resto');
    expect(entry?.label).toBe('MnemoResto');
  });

  it('🚨 a publisher scope never becomes a label term, even with no display name', async () => {
    installedAnswers({
      success: true,
      plugins: [
        { id: '@mnemosyne-plugins/alpha', manifest: { name: '@mnemosyne-plugins/alpha' } },
        { id: '@mnemosyne-plugins/beta', manifest: { name: '@mnemosyne-plugins/beta' } },
      ],
    });
    const res = await loadIntentCatalogue('fr');
    const alpha = res.entries.find(e => e.appId === '@mnemosyne-plugins/alpha');
    // Label hits are exempt from the noise cap, so a scope kept here would make
    // "mnemosyne" a name-strength match on every cartridge of that publisher.
    expect(alpha?.label).toBe('alpha');
    expect(alpha?.labelTerms.has('mnemosyne')).toBe(false);
    expect(alpha?.labelTerms.has('plugin')).toBe(false);
    expect(alpha?.labelTerms.has('alpha')).toBe(true);
  });
});

describe('cartridgeLabel', () => {
  it('prefers the declared display name', () => {
    expect(cartridgeLabel({ name: '@acme/x', displayName: 'Ex' }, '@acme/x')).toBe('Ex');
  });

  it('a blank display name is not a name', () => {
    expect(cartridgeLabel({ name: '@acme/x', displayName: '   ' }, '@acme/x')).toBe('x');
  });

  it('falls back to the package tail, then to the id', () => {
    expect(cartridgeLabel({ name: 'plainname' }, '@acme/x')).toBe('plainname');
    expect(cartridgeLabel({}, '@acme/x')).toBe('x');
    expect(cartridgeLabel(undefined, 'bare-id')).toBe('bare-id');
  });

  it('🎭 a name that is only a scope keeps its own text rather than becoming empty', () => {
    expect(cartridgeLabel({ name: '@acme/' }, '@acme/thing')).toBe('@acme/');
  });
});
