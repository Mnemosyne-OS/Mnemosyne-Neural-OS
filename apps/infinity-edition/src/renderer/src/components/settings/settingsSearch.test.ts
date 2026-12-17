// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * settingsSearch.test.ts — the search of the Settings rail (2026-11-14, SH-01):
 * what it finds, and the index held to the code.
 *
 * The index is a hand-written list of pages, tabs and words. Its failure mode
 * is drift: a page added to the rail and never searchable, a tab renamed in its
 * page and still listed here, a keyword key missing in one locale. These tests
 * read the sources and the 7 locale files so that drift is a red test.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SEARCH_PAGES, SEARCH_TABS, SEARCH_KEYWORDS, searchSettings, normalizeSearch } from './settingsSearch';
import en from '../../i18n/locales/en.json';
import fr from '../../i18n/locales/fr.json';
import es from '../../i18n/locales/es.json';
import de from '../../i18n/locales/de.json';
import pt from '../../i18n/locales/pt.json';
import ru from '../../i18n/locales/ru.json';
import zh from '../../i18n/locales/zh.json';

const LOCALES: Record<string, unknown> = { en, fr, es, de, pt, ru, zh };
const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

/** A dotted key read from a locale object. */
function lookup(locale: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((o, part) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[part] : undefined), locale);
}
const tFor = (locale: unknown) => (key: string) => {
  const v = lookup(locale, key);
  return typeof v === 'string' ? v : key;
};

/** Where each page with tabs declares its list and remembers its tab. */
const TAB_SOURCES: Record<string, string> = {
  appearance: 'pages/AppearanceSettings.tsx',
  api: 'pages/ApiSettings.tsx',
  vaults: 'pages/VaultManager.tsx',
  theia: 'pages/images/imagesTabs.ts',
  video: 'pages/VideoSettings.tsx',
  voice: 'pages/voice/voiceSharedValues.ts',
  commands: 'pages/CommandsSettings.tsx',
  gestures: 'pages/GestureSettings.tsx',
  guard: 'pages/GuardSettings.tsx',
  retrieval: 'pages/RetrievalSettings.tsx',
  harness: 'pages/harness/harnessModel.ts',
  governance: 'pages/GovernanceSettings.tsx',
  agents: 'pages/AgentsSettings.tsx',
  backup: 'pages/BackupSettings.tsx',
};

describe('the index is held to the code', () => {
  const content = read('SettingsContent.tsx');
  /** The source from `start` to the `];` that closes its list (empty when `start` is gone). */
  const block = (start: string) => {
    const i = content.indexOf(start);
    return i < 0 ? '' : content.slice(i, content.indexOf('];', i));
  };
  const ids = (src: string) => [...src.matchAll(/\{ id: '(\w+)'/g)].map(m => m[1]!);
  const navIds = ids(block('const NAV_BASE'));
  // `setup` and `developer` are injected around NAV_BASE while the rail shows them:
  // reading NAV_BASE alone let both out of the index (verifier pass, 2026-11-14).
  const injectedIds = ids(block('function navOf('));
  /** Every page the container can draw. */
  // One row of PAGE_VIEWS per page (SettingsContent split under the complexity ratchet).
  const views = content.slice(content.indexOf('const PAGE_VIEWS'), content.indexOf('\n};', content.indexOf('const PAGE_VIEWS')));
  const shownPages = [...views.matchAll(/^ {2}(\w+): \(/gm)].map(m => m[1]!);

  it('every page the container shows can be found, the conditional ones included, and nothing else', () => {
    expect(navIds.length).toBeGreaterThan(20);
    expect(injectedIds.length).toBeGreaterThan(0);
    for (const id of [...navIds, ...injectedIds, 'reset']) expect(SEARCH_PAGES[id], id).toBeTruthy();
    expect(Object.keys(SEARCH_PAGES).sort()).toEqual([...shownPages].sort());
  });

  it('every page with tabs lists the tabs its page declares, and the key it remembers them under', () => {
    expect(Object.keys(SEARCH_TABS).sort()).toEqual(Object.keys(TAB_SOURCES).sort());
    for (const [page, file] of Object.entries(TAB_SOURCES)) {
      const src = read(file);
      const tabs = SEARCH_TABS[page]!;
      const list = `[${tabs.tabs.map(x => `'${x}'`).join(', ')}]`;
      expect(src, `${file} no longer declares ${list}`).toContain(list);
      expect(src, `${file} no longer remembers its tab under ${tabs.storageKey}`).toContain(`'${tabs.storageKey}'`);
    }
  });

  it('every label and keyword key exists, not empty, in the 7 locales', () => {
    const keys = [
      ...Object.values(SEARCH_PAGES),
      ...Object.values(SEARCH_TABS).flatMap(x => x.tabs.map(tab => `${x.prefix}.${tab}`)),
      ...SEARCH_KEYWORDS.map(k => k.key),
      'settingsSearch.placeholder', 'settingsSearch.clear', 'settingsSearch.noMatch', 'settingsSearch.results',
    ];
    for (const [lang, locale] of Object.entries(LOCALES)) {
      for (const key of keys) {
        const v = lookup(locale, key);
        expect(typeof v === 'string' && v.trim() !== '', `${lang}: ${key}`).toBe(true);
      }
    }
  });

  it('every keyword names a page, and a tab of that page when it names one', () => {
    for (const k of SEARCH_KEYWORDS) {
      expect(SEARCH_PAGES[k.page], k.key).toBeTruthy();
      if (k.tab) expect(SEARCH_TABS[k.page]?.tabs, k.key).toContain(k.tab);
    }
  });

  it('every label and every keyword finds its own line, in the 7 languages', () => {
    // The Spanish « IA » was a keyword of Intelligence › Model that sat inside
    // so many labels that its line fell past the twelve shown (verifier pass).
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const t = tFor(locale);
      for (const [page, key] of Object.entries(SEARCH_PAGES)) {
        expect(searchSettings(t(key), t).some(h => h.page === page), `${lang}: ${key}`).toBe(true);
      }
      for (const [page, tabs] of Object.entries(SEARCH_TABS)) {
        for (const tab of tabs.tabs) {
          const label = t(`${tabs.prefix}.${tab}`);
          expect(searchSettings(label, t).some(h => h.page === page && h.tab === tab), `${lang}: ${label}`).toBe(true);
        }
      }
      for (const k of SEARCH_KEYWORDS) {
        for (const word of t(k.key).split(/[,，、;；]/).map(s => s.trim()).filter(Boolean)) {
          expect(searchSettings(word, t).some(h => h.page === k.page && h.tab === k.tab), `${lang}: « ${word} » (${k.key})`).toBe(true);
        }
      }
    }
  });
});

describe('what the search finds', () => {
  const tEn = tFor(en);
  const tFr = tFor(fr);
  const first = (q: string, t = tEn) => searchSettings(q, t)[0];

  it('a word written for a tab leads to that tab, first', () => {
    expect(first('api key')).toMatchObject({ page: 'api', tab: 'keys' });
    expect(first('microphone')).toMatchObject({ page: 'voice', tab: 'listen' });
    expect(first('encryption')).toMatchObject({ page: 'backup', tab: 'security' });
  });

  it('ignores accents and case: « cle » finds « clé », « CHIFFREMENT » finds Security', () => {
    expect(first('cle', tFr)).toMatchObject({ page: 'api', tab: 'keys' });
    expect(first('CHIFFREMENT', tFr)).toMatchObject({ page: 'backup', tab: 'security' });
  });

  it('every word must be found: two words narrow, they do not widen', () => {
    const one = searchSettings('vault', tEn);
    const two = searchSettings('vault delete', tEn);
    expect(two.length).toBeGreaterThan(0);
    expect(two.length).toBeLessThanOrEqual(one.length);
    expect(two[0]).toMatchObject({ page: 'vaults', tab: 'vaults' });
  });

  it('a word no line holds empties the list, even next to one that many lines hold', () => {
    expect(searchSettings('vault', tEn).length).toBeGreaterThan(1);
    expect(searchSettings('vault zzqx', tEn)).toEqual([]);
    // Only the line holding both words, not every line holding one of them.
    expect(searchSettings('supprimer un coffre', tFr)).toEqual([expect.objectContaining({ page: 'vaults', tab: 'vaults' })]);
  });

  it('a label match ranks before a keyword match', () => {
    // « GPU » is the label of Video › GPU and only a keyword of Appearance › Performance.
    expect(first('gpu')).toMatchObject({ page: 'video', tab: 'nvidia' });
  });

  it('finds nothing for an empty query or a word no setting holds', () => {
    expect(searchSettings('  ', tEn)).toEqual([]);
    expect(searchSettings('zzqx', tEn)).toEqual([]);
  });

  it('leaves out a page the rail does not show', () => {
    const hits = searchSettings('mail', tEn, p => p !== 'mail');
    expect(hits.some(h => h.page === 'mail')).toBe(false);
  });

  it('finds the setup and Developer pages while the rail shows them, never otherwise', () => {
    expect(first('developer')).toMatchObject({ page: 'developer' });
    expect(first('développeur', tFr)).toMatchObject({ page: 'developer' });
    expect(first('initial setup')).toMatchObject({ page: 'setup' });
    expect(searchSettings('developer', tEn, p => p !== 'developer').some(h => h.page === 'developer')).toBe(false);
    expect(searchSettings('initial setup', tEn, p => p !== 'setup').some(h => h.page === 'setup')).toBe(false);
  });

  it('normalizes the way the matcher compares', () => {
    expect(normalizeSearch('  Clé  API ! ')).toBe('cle api');
    expect(normalizeSearch('Сохранение')).toBe('сохранение');
  });
});

describe('a natural phrase finds its setting (verifier pass, 2026-11-14)', () => {
  // « supprimer un coffre », the module's own example, found nothing: every
  // word had to sit somewhere, and « un » did only by chance.
  const cases: Array<[string, string, { page: string; tab?: string }]> = [
    ['fr', 'supprimer un coffre', { page: 'vaults', tab: 'vaults' }],
    ['fr', 'ajouter une clé', { page: 'api', tab: 'keys' }],
    ['fr', 'changer le thème', { page: 'appearance', tab: 'style' }],
    ['fr', 'tester le micro', { page: 'voice', tab: 'listen' }],
    ['fr', 'chiffrer les coffres', { page: 'backup', tab: 'security' }],
    ['fr', 'la carte graphique', { page: 'video', tab: 'nvidia' }],
    ['fr', 'les raccourcis', { page: 'shortcuts' }],
    ['fr', 'restaurer une sauvegarde', { page: 'backup', tab: 'backup' }],
    ['en', 'delete the vault', { page: 'vaults', tab: 'vaults' }],
    ['en', 'add a key', { page: 'api', tab: 'keys' }],
    ['en', 'encrypt the vaults', { page: 'backup', tab: 'security' }],
    ['es', 'eliminar una bóveda', { page: 'vaults', tab: 'vaults' }],
    ['es', 'cambiar el tema', { page: 'appearance', tab: 'style' }],
    ['de', 'einen Tresor löschen', { page: 'vaults', tab: 'vaults' }],
    ['de', 'das Design ändern', { page: 'appearance', tab: 'style' }],
    ['pt', 'cópia de segurança', { page: 'backup', tab: 'backup' }],
    ['ru', 'удалить хранилище', { page: 'vaults', tab: 'vaults' }],
    ['zh', '删除保险库', { page: 'vaults', tab: 'vaults' }],
  ];
  it.each(cases)('[%s] « %s »', (lang, query, target) => {
    const hit = searchSettings(query, tFor(LOCALES[lang]))[0];
    expect(hit).toMatchObject(target);
    if (!target.tab) expect(hit?.tab).toBeUndefined();
  });
});

describe('how a phrase is read', () => {
  const tEn = tFor(en);
  const tFr = tFor(fr);
  const first = (q: string, t = tEn) => searchSettings(q, t)[0];

  it('drops the function words of each language: an article neither helps nor hides a line', () => {
    expect(searchSettings('supprimer un coffre', tFr)).toEqual(searchSettings('supprimer coffre', tFr));
    expect(searchSettings('delete the vault', tEn)).toEqual(searchSettings('delete vault', tEn));
  });

  it('a query of function words only searches its last word (« son » is also the sound of Notifications)', () => {
    expect(first('le son', tFr)).toMatchObject({ page: 'notifications' });
    expect(searchSettings('la', tFr).some(h => h.page === 'appearance' && h.tab === 'style')).toBe(true);
  });

  it('compares a word by its stem: « sauvegarder » finds Backup, « encrypting » finds Security', () => {
    expect(first('sauvegarder', tFr)).toMatchObject({ page: 'backup' });
    expect(first('encrypting')).toMatchObject({ page: 'backup', tab: 'security' });
  });

  it('a word of two letters or fewer starts a word, never sits inside one (« IA » is not in « Memoria »)', () => {
    const hits = searchSettings('IA', tFor(es));
    expect(hits[0]).toMatchObject({ page: 'api', tab: 'model' });
    expect(hits.some(h => h.page === 'api' && h.tab === 'memory')).toBe(false);
  });

  it('a whole word ranks before the start of a longer one: « Über » gives About, not the Sentinel', () => {
    expect(first('Über', tFor(de))).toMatchObject({ page: 'about' });
  });

  it('a line holding the words in one phrase ranks before one holding them apart', () => {
    // Backup › Copia has the keyword « copia de seguridad »; Security holds
    // « Copia » in its page's label and « Seguridad » in its own.
    const hits = searchSettings('copia de seguridad', tFor(es));
    expect(hits[0]).toMatchObject({ page: 'backup', tab: 'backup' });
    expect(hits.some(h => h.page === 'backup' && h.tab === 'security')).toBe(true);
  });

  it('on a tie, the line whose list names the word earlier comes first: « carte graphique » is the GPU before Performance', () => {
    const hits = searchSettings('carte graphique', tFr);
    expect(hits.map(h => `${h.page}/${h.tab}`)).toEqual(['video/nvidia', 'appearance/performance']);
  });

  it('Chinese: a run stands apart from the letters around it, and a run found nowhere whole matches by its pairs', () => {
    const tZh = tFor(zh);
    expect(first('API密钥', tZh)).toMatchObject({ page: 'api', tab: 'keys' });
    // « 删除保险库 » is written nowhere: « 删除 » and « 保险 » are, on Vaults › Vaults only.
    expect(searchSettings('删除保险库', tZh)).toEqual([expect.objectContaining({ page: 'vaults', tab: 'vaults' })]);
    // An odd last character is not asked for: « 保险箱 » (a safe) is not « 保险库 », its pairs are.
    expect(searchSettings('删除保险箱', tZh)).toEqual([expect.objectContaining({ page: 'vaults', tab: 'vaults' })]);
  });

  describe('the order, on an index made for it', () => {
    // Every label and keyword is « zz » but the ones a test sets: the real
    // index rarely puts two kinds of match on one word side by side.
    const fake = (texts: Record<string, string>) => (key: string) => texts[key] ?? 'zz';
    const lines = (hits: ReturnType<typeof searchSettings>) => hits.map(h => (h.tab ? `${h.page}/${h.tab}` : h.page));

    it('a whole word, then a word that starts with it, then one that starts with its stem, then one that holds it', () => {
      // Given worst first in the rail's order: a tie would keep that order.
      const t = fake({ 'nav.profile': 'déchiffrer', 'nav.connectors': 'chiffon', 'nav.ocr': 'chiffres', 'nav.mail': 'chiffre' });
      expect(lines(searchSettings('chiffre', t))).toEqual(['mail', 'ocr', 'connectors', 'profile']);
    });

    it('on the same kind of match, the line\'s label, then its page\'s, then a keyword', () => {
      const t = fake({ 'settingsSearch.kwProfile': 'chiffre', 'nav.appearance': 'chiffre' });
      expect(lines(searchSettings('chiffre', t))).toEqual([
        'appearance', 'appearance/style', 'appearance/background', 'appearance/board', 'appearance/performance', 'profile',
      ]);
    });
  });
});
