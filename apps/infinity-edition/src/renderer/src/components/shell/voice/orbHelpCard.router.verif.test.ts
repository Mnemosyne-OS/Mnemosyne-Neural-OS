// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Verification probe (doc 159 §8): every sentence the help
 * card quotes (fr.json, voice.help.*) through the REAL router, on the real
 * built-in catalogue and the 46 real manifests of the repository; then
 * « Ouvre <label> » for every label the card could name as the app example.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import fr from '../../../i18n/locales/fr.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';
import type { LangCode } from '../../../i18n/useI18n';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { interpretVoice, closingIntent } from './voiceCommands';
import { EXIT_RE } from './voiceTurnText';
import { exampleAppName } from '../floatingOrb/orbHelpStore';

const APPS_DIR = path.resolve(__dirname, '../../../../../../..');

function shelf(lang: LangCode = 'fr'): Array<{ id: string; label: string; entry: IntentEntry }> {
  const out: Array<{ id: string; label: string; entry: IntentEntry }> = [];
  for (const dir of fs.readdirSync(APPS_DIR).sort()) {
    for (const file of [path.join(APPS_DIR, dir, 'mnemo-plugin.json'), path.join(APPS_DIR, dir, 'public', 'app.manifest.json')]) {
      if (!fs.existsSync(file)) continue;
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
      const label = cartridgeLabel(manifest, dir);
      out.push({ id: dir, label, entry: buildEntry({
        id: dir, label, icon: '🧩', kind: 'installed', appId: dir,
        vocabulary: keywordVocabulary(manifest),
        description: descriptionVocabulary(manifest, lang),
      }) });
    }
  }
  return out;
}

const SHELF = shelf();
const CATALOGUE: IntentEntry[] = [...builtinEntries('fr'), ...SHELF.map(s => s.entry)];
const help = fr.voice.help;
const notesOpen = [{ id: 'notes', label: 'Notes' }];

describe('VERIF §8 — the card\'s fixed sentences through the real router', () => {
  it('« Ouvre mes notes » opens Notes', () => {
    const r = interpretVoice(help.openNotes, [], undefined, CATALOGUE);
    console.log('[verif §8] openNotes →', JSON.stringify(r));
    expect(r).toMatchObject({ kind: 'action', id: 'notes' });
  });
  it('« Ferme les notes » closes the Notes window when it is open, and what it does when it is not', () => {
    const open = interpretVoice(help.windowClose, notesOpen, undefined, CATALOGUE);
    const closed = interpretVoice(help.windowClose, [], undefined, CATALOGUE);
    console.log('[verif §8] windowClose (Notes open) →', JSON.stringify(open), '| (no window) →', JSON.stringify(closed));
    expect(open).toMatchObject({ kind: 'window', op: 'close' });
  });
  it('« Mets en plein écran » / « Taille normale » act on the front window', () => {
    const full = interpretVoice(help.windowFull, notesOpen, undefined, CATALOGUE);
    const normal = interpretVoice(help.windowNormal, notesOpen, undefined, CATALOGUE);
    console.log('[verif §8] windowFull →', JSON.stringify(full), '| windowNormal →', JSON.stringify(normal));
    expect(full).toMatchObject({ kind: 'window' });
    expect(normal).toMatchObject({ kind: 'window' });
  });
  it('« Au revoir » ends the conversation; « Ferme » alone too (the doc says so)', () => {
    expect(closingIntent(help.endExample, false, EXIT_RE)).toBe('close-orb');
    expect(closingIntent('Ferme', false, EXIT_RE)).toBe('close-orb');
    expect(closingIntent(help.windowClose, false, EXIT_RE)).toBeNull();
  });
  it('« Comment j\'ajoute un coffre ? » is a question, never a command', () => {
    const r = interpretVoice(help.askExample, notesOpen, undefined, CATALOGUE);
    console.log('[verif §8] askExample →', JSON.stringify(r));
    expect(r.kind).toBe('ask');
  });
});

describe('VERIF §8 — the one name that used to miss, on the real manifest', () => {
  it('« Ouvre Memory Explorer » opens Memory Explorer, and « ouvre ma mémoire » still opens the Neural Map', () => {
    const explorer = SHELF.find(s => s.label === 'Memory Explorer');
    expect(explorer, 'the real manifest of memory-explorer is on the shelf').toBeDefined();
    expect(interpretVoice(help.openApp.replace('{{name}}', 'Memory Explorer'), [], undefined, CATALOGUE))
      .toMatchObject({ kind: 'action', appId: explorer!.id });
    expect(interpretVoice('Ouvre ma mémoire', [], undefined, CATALOGUE)).toMatchObject({ kind: 'action', id: 'neural' });
  });
});

describe('VERIF §8 — « Ouvre <label> » for every label the card could name', () => {
  /*
   * The router used to miss ONE of the 46 real labels: « Ouvre Memory Explorer »
   * opened the Neural Map (the spoken alias « memory » was read before the
   * cartridges). Fixed 2026-10-15: a cartridge's whole multi-word name wins over
   * the one-word alias inside it, and the line below now reads « 46 open their
   * own app ». What the card promises is unchanged: it never QUOTES a sentence
   * that opens another window (exampleAppName asks the router first), and that
   * is held here, on the real manifests, for whichever label ever misses.
   */
  it('the card never cites a label whose sentence opens another window', async () => {
    const misses = SHELF.filter(({ id, label }) => {
      const r = interpretVoice(help.openApp.replace('{{name}}', label), [], undefined, CATALOGUE);
      return !(r.kind === 'action' && r.appId === id);
    });
    console.log(`[verif §8] ${SHELF.length} labels, ${SHELF.length - misses.length} open their own app; misses: ${misses.map(m => m.label).join(', ')}`);
    // Measured on 2026-10-15: 1 miss (Memory Explorer) before the router fix, 0
    // after. A label that misses again fills this list and the loop below holds it.
    const getInstalled = window.mnemo.plugins.getInstalled as unknown as ReturnType<typeof vi.fn>;
    for (const miss of misses) {
      // The missing label is the ONLY app, and the most launched: the card must still not cite it.
      getInstalled.mockResolvedValue({ success: true, plugins: [{ id: miss.id, manifest: { displayName: miss.label } }] });
      localStorage.setItem('mnemo:hub_launch_counts', JSON.stringify({ [miss.id]: { n: 9, at: 1 } }));
      expect(await exampleAppName('fr', name => help.openApp.replace('{{name}}', name))).toBeNull();
    }
    localStorage.removeItem('mnemo:hub_launch_counts');
    getInstalled.mockResolvedValue({ success: true, plugins: [] });
  });
});

describe('VERIF doc 121 §10 — the card\'s app sentence in the four languages the router learned', () => {
  /*
   * The card's app example (« Öffne <label> », « Abra <label> », « Открой
   * <label> », « 打开 <label> ») on the 46 real manifests, each with that
   * language's catalogue. A label that misses is never quoted (exampleAppName
   * asks the router, held above in French); this measures how many would.
   */
  it.each([['de', de], ['pt', pt], ['ru', ru], ['zh', zh]] as const)('%s: every real label opens its own app', (lang, locale) => {
    const langShelf = shelf(lang);
    const catalogue: IntentEntry[] = [...builtinEntries(lang), ...langShelf.map(s => s.entry)];
    const template = locale.voice.help.openApp;
    const misses = langShelf.filter(({ id, label }) => {
      const r = interpretVoice(template.replace('{{name}}', label), [], undefined, catalogue);
      return !(r.kind === 'action' && r.appId === id);
    });
    console.log(`[verif 121 §10] ${lang}: ${langShelf.length} labels, ${langShelf.length - misses.length} open their own app; misses: ${misses.map(m => m.label).join(', ')}`);
    expect(misses.map(m => m.label)).toEqual([]);
  });
});
