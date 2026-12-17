// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * transcriptFix through the REAL router (doc 158 §23.3): the sound-alikes
 * Whisper wrote in the app journal (2026-10-12 → 16) are brought back to the
 * name only when that changes what the orb does, and the traps of the same
 * journal stay as written.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice } from './voiceCommands';
import { driveCandidate, noteOpenAppCommands, openAppVocabulary } from './orbDriveRoute';
import { APP_VOCABULARY_MAX, correctForApp, correctForRouting, fixTranscript, phoneticKey, PRODUCT_NAMES, vocabularyOf, voiceVocabularyFromManifest, voiceVocabularyOf } from './transcriptFix';
import { voiceCommandsFromManifest } from '../../../../../shared/plugins/cartridgeVoiceCommands';
import { correctTranscript, LEARN_AFTER } from './transcriptLearn';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';

const APPS_DIR = path.resolve(__dirname, '../../../../../../..');
const DOCK = ALL_BUILTIN_ITEMS.map(a => ({ id: a.id, label: a.label }));

function shelf(): IntentEntry[] {
  const out: IntentEntry[] = [];
  for (const dir of fs.readdirSync(APPS_DIR).sort()) {
    const file = path.join(APPS_DIR, dir, 'mnemo-plugin.json');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const appId = typeof manifest.name === 'string' ? manifest.name : dir;
    out.push(buildEntry({
      id: `cartridge:${appId}`, label: cartridgeLabel(manifest, appId), icon: '🧩', kind: 'installed', appId,
      vocabulary: keywordVocabulary(manifest), description: descriptionVocabulary(manifest, 'fr'),
    }));
  }
  return out;
}
const CAT = [...builtinEntries('fr'), ...shelf()];
const VOCAB = vocabularyOf([...DOCK.map(d => d.label), ...CAT.map(e => e.label), 'Irina', ...PRODUCT_NAMES]);
const routeOf = (s: string) => {
  const r = interpretVoice(s, DOCK, undefined, CAT, undefined, 'Irina');
  return { kind: r.kind, acts: driveCandidate(s, r, 'Irina') !== null };
};

describe('the journal\'s sound-alikes, through the real router', () => {
  it('« Ouvre à classe » becomes « Ouvre Atlas », because Atlas then opens', () => {
    expect(routeOf('Ouvre à classe.').kind).toBe('ask');
    const fixed = correctForRouting('Ouvre à classe.', VOCAB, routeOf);
    expect(fixed?.text).toBe('Ouvre Atlas.');
    expect(routeOf('Ouvre Atlas.').kind).toBe('action');
  });

  it.each([
    // Sounds like Atlas at the text level; « il Atlas les dossiers » acts on nothing either.
    'il a classé les dossiers',
    // One sound from « agents »: no short word is a target.
    'Trouve moi une solution pour gagner beaucoup d\'argent',
    // Corrected in the text, still a question: the person's words are kept.
    'Quelles sont les dernières modifications qu\'on a faites sur Nemozyme OS ?',
    'affiche le système sanguin dans la classe',
    'Est-ce que tu m\'entends ?',
  ])('🚨 « %s » stays as Whisper wrote it', (text) => {
    expect(correctForRouting(text, VOCAB, routeOf)).toBeNull();
  });
});

// The app's window is open and its card declares the sentence with the name as one word:
// the typed sentence reached the app, the spoken one went to the chat.
describe('a cartridge name Whisper splits in two, through the real router (field 2026-10-22)', () => {
  const appId = '@splitshift/app';
  const splitShift = buildEntry({ id: `cartridge:${appId}`, label: 'SplitShift', icon: '🧩', kind: 'installed', appId });
  const cat = [...builtinEntries('en'), splitShift];
  const vocab = vocabularyOf([...DOCK.map(d => d.label), ...cat.map(e => e.label), 'Irina', ...PRODUCT_NAMES], 'en');
  const drive = (s: string) => driveCandidate(s, interpretVoice(s, DOCK, undefined, cat, undefined, 'Irina'), 'Irina');
  const routeOfEn = (s: string) => ({ kind: interpretVoice(s, DOCK, undefined, cat, undefined, 'Irina').kind, acts: drive(s) !== null });
  const heard = 'Start a split shift timer for test client on test project.';
  const typed = 'Start a SplitShift timer for test client on test project.';
  afterEach(() => { noteOpenAppCommands([]); });

  it('« split shift » becomes « SplitShift », and the spoken sentence then goes to the app like the typed one', () => {
    noteOpenAppCommands([{ appId, sentences: ['start a SplitShift timer for test client on test project', 'stop the timer'] }]);
    expect(drive(typed)).toMatchObject({ appId });
    expect(routeOfEn(heard)).toEqual({ kind: 'ask', acts: false });
    const fixed = correctTranscript(heard, vocab, [], routeOfEn);
    expect(fixed).toEqual({ text: typed, fixes: [{ from: 'split shift', to: 'SplitShift' }], learned: [] });
    expect(drive(fixed?.text ?? '')).toMatchObject({ appId });
  });

  it('🚨 with no app to take it, the sentence stays as Whisper wrote it', () => {
    expect(correctTranscript(heard, vocab, [], routeOfEn)).toBeNull();
  });
});

describe('fixTranscript', () => {
  it('brings names back across one or two words, by sound', () => {
    expect(fixTranscript('sur Nemozyme OS ?', VOCAB).text).toBe('sur Mnemosyne OS ?');
    expect(fixTranscript('mes agents de CloudCode', VOCAB).text).toBe('mes agents de Claude Code');
    expect(fixTranscript('des derniers comits', VOCAB).text).toBe('des derniers commits');
  });

  it('never swallows a word that carries no sound, nor rewrites a name spelled right', () => {
    const v = vocabularyOf(['Player', 'Atlas']);
    expect(fixTranscript('ouvre le player et lance une musique', v).fixes).toEqual([]);
    expect(fixTranscript('ouvre Atlas et affiche le cœur', v).fixes).toEqual([]);
  });

  // Field 2026-10-22 (SplitShift, the first cartridge from outside): Whisper wrote the
  // name as two words and the corrector took them for the name already spelled right.
  it('brings back a name said with other word breaks: same letters, other words', () => {
    const v = vocabularyOf(['SplitShift'], 'en');
    expect(fixTranscript('Start a split shift timer for test client on test project.', v)).toEqual({
      text: 'Start a SplitShift timer for test client on test project.',
      fixes: [{ from: 'split shift', to: 'SplitShift' }],
    });
    expect(fixTranscript('mes agents de ClaudeCode', VOCAB).text).toBe('mes agents de Claude Code');
  });

  it('🚨 a name spelled with its own word breaks stays as said, case, accents and hyphen aside', () => {
    expect(fixTranscript('sur Mnemosyne OS ?', VOCAB).fixes).toEqual([]);
    expect(fixTranscript('sur mnémosyne-os ?', VOCAB).fixes).toEqual([]);
    expect(fixTranscript('ouvre IDE Timeline', VOCAB).fixes).toEqual([]);
    expect(fixTranscript('start a splitshift timer', vocabularyOf(['SplitShift'], 'en')).fixes).toEqual([]);
  });

  it('a tie between two names corrects nothing', () => {
    const v = vocabularyOf(['Atlas', 'Atlaz']);
    expect(fixTranscript('ouvre Atlass', v).fixes).toEqual([]);
  });

  it('the sound key: silent letters, doubled letters, « qu/c/k », the silent « mn »', () => {
    expect(phoneticKey('à classe')).toBe(phoneticKey('akla'));
    expect(phoneticKey('commits')).toBe(phoneticKey('comits'));
    expect(phoneticKey('Mnemosyne')).toBe(phoneticKey('Némosine'));
  });
});

describe('a learned pair through the real router (§23.4)', () => {
  const learned = [{ from: 'à classe', to: 'Atlas', seen: LEARN_AFTER, used: 0, lastAt: 1 }];

  it('applies where it makes the orb act, with no name in the vocabulary', () => {
    expect(correctTranscript('Ouvre à classe.', [], learned, routeOf)).toEqual({ text: 'Ouvre Atlas.', fixes: [], learned: [{ from: 'à classe', to: 'Atlas' }] });
  });

  it('🚨 leaves the sentences of the journal that stay questions as written', () => {
    expect(correctTranscript('il a classé les dossiers', [], learned, routeOf)).toBeNull();
    expect(correctTranscript('affiche le système sanguin dans la classe', [], learned, routeOf)).toBeNull();
  });
});

describe('the words of an app (§23.5)', () => {
  const atlas = JSON.parse(fs.readFileSync(path.join(APPS_DIR, 'mnemo-atlas', 'mnemo-plugin.json'), 'utf8')) as Record<string, unknown>;
  const atlasId = String(atlas.name);
  const drive = (s: string) => driveCandidate(s, interpretVoice(s, DOCK, undefined, CAT, undefined, 'Irina'), 'Irina');
  const openAtlas = () => noteOpenAppCommands([{
    appId: atlasId, sentences: voiceCommandsFromManifest(atlas, 'fr'), vocabulary: voiceVocabularyFromManifest(atlas, 'fr'),
  }]);
  afterEach(() => { noteOpenAppCommands([]); });

  it('Atlas declares its words in the three languages of the product', () => {
    for (const lang of ['fr', 'en', 'es']) expect(voiceVocabularyFromManifest(atlas, lang).length).toBeGreaterThan(20);
  });

  it('« montre le système Sangha », sent to Atlas, reaches it as « système sanguin »', () => {
    openAtlas();
    expect(drive('montre le système Sangha')).not.toBeNull();
    expect(correctForApp('montre le système Sangha', drive, openAppVocabulary)?.text).toBe('montre le système sanguin');
  });

  it('🚨 the sentences Atlas declares are never rewritten by its own words', () => {
    const vocab = vocabularyOf(voiceVocabularyFromManifest(atlas, 'fr'));
    for (const sentence of voiceCommandsFromManifest(atlas, 'fr')) expect(fixTranscript(sentence, vocab).fixes, sentence).toEqual([]);
  });

  // Measured on the 497 sentences of the journal (2026-10-11 → 16): 7 touched, all of them garbled Atlas commands.
  it.each([
    ['Affiche le système Sangha.', 'Affiche le système sanguin.'],
    ['Irina ouvre Atlas et affiche le cœur en vue églatée 15%.', 'Irina ouvre Atlas et affiche le cœur en vue éclatée 15%.'],
    ['Système Sanga en plein écran', 'système sanguin en plein écran'],
  ])('« %s » reaches Atlas as « %s »', (heard, meant) => {
    expect(fixTranscript(heard, vocabularyOf(voiceVocabularyFromManifest(atlas, 'fr')), { strict: true }).text).toBe(meant);
  });

  it.each([
    // The false hits of a looser tolerance, on the same journal.
    'Alors il faut que je recherche où est caché ce document',
    'explique pourquoi le ciel est bleu',
    'ce que les humains vont vouloir dans le futur',
    'Comment tu verrais l\'évolution pour les prochains mois',
    'je te dirais, tiens, j\'ai dépensé ça',
    // One sound off a five-sound word: a garble of something else (« player » ?), not the heart.
    'Ouvre le cléeur et mets de l\'électro-sweep',
    // A name spelled right never swallows the word after it.
    'ouvre Atlas et affiche le système sanguin en plein écran.',
    'le système sans guerre, s\'il te plaît.',
  ])('🚨 « %s » is left as it was said', (heard) => {
    expect(fixTranscript(heard, vocabularyOf(voiceVocabularyFromManifest(atlas, 'fr')), { strict: true }).fixes).toEqual([]);
  });

  it('🚨 no app open, no app words: the sentence stays as written', () => {
    expect(correctForApp('montre le système Sangha', drive, openAppVocabulary)).toBeNull();
  });

  it('🚨 a sentence that goes to no app is never touched, Atlas open or not', () => {
    openAtlas();
    expect(drive('Est-ce que tu connais le Sangha ?')).toBeNull();
    expect(correctForApp('Est-ce que tu connais le Sangha ?', drive, openAppVocabulary)).toBeNull();
  });
});

describe('voiceVocabularyFromManifest', () => {
  it('in the language, else English, else none; junk dropped, each word once, capped', () => {
    const m = { voiceVocabulary: { fr: ['  vue éclatée ', 'vue éclatée', '', 4, 'x'.repeat(41)], en: ['exploded view'] } };
    expect(voiceVocabularyFromManifest(m, 'fr-FR')).toEqual(['vue éclatée']);
    expect(voiceVocabularyFromManifest(m, 'de')).toEqual(['exploded view']);
    expect(voiceVocabularyFromManifest({}, 'fr')).toEqual([]);
    expect(voiceVocabularyFromManifest(null, 'fr')).toEqual([]);
    const many = { voiceVocabulary: { fr: Array.from({ length: APP_VOCABULARY_MAX + 5 }, (_, i) => `mot${i}`) } };
    expect(voiceVocabularyFromManifest(many, 'fr')).toHaveLength(APP_VOCABULARY_MAX);
  });
});

describe('English and Spanish sounds (§23.6)', () => {
  const atlas = JSON.parse(fs.readFileSync(path.join(APPS_DIR, 'mnemo-atlas', 'mnemo-plugin.json'), 'utf8')) as Record<string, unknown>;

  it.each([
    ['en', 'Neural Map', 'nural map'],
    ['en', 'Mnemosyne', 'Nemosyne'],
    ['en', 'skeleton', 'skelleton'],
    ['en', 'phone', 'fone'],
    ['es', 'sistema digestivo', 'sistema dijestibo'],
    ['es', 'corazón', 'corason'],
    ['es', 'vista', 'bista'],
    ['es', 'llave', 'yave'],
    ['es', 'hígado', 'igado'],
  ])('%s: « %s » and « %s » sound alike', (lang, a, b) => {
    expect(phoneticKey(a, lang)).toBe(phoneticKey(b, lang));
  });

  it('a language with no rules gets the plain key, a script with no Latin letters gets none', () => {
    expect(phoneticKey('Herz', 'de')).toBe('erz');
    expect(phoneticKey('心脏', 'zh')).toBe('');
    expect(vocabularyOf(['心脏', '大脑'], 'zh')).toEqual([]);
  });

  it.each(['en', 'es'])('🚨 %s: the sentences Atlas declares are never rewritten by its own words', (lang) => {
    const vocab = vocabularyOf(voiceVocabularyFromManifest(atlas, lang), lang);
    for (const sentence of voiceCommandsFromManifest(atlas, lang)) expect(fixTranscript(sentence, vocab, { strict: true }).fixes, sentence).toEqual([]);
  });

  it('the names of an app, brought back in its language', () => {
    const en = vocabularyOf(voiceVocabularyFromManifest(atlas, 'en'), 'en');
    expect(fixTranscript('show the nervus sistem', en, { strict: true }).text).toBe('show the nervous system');
    const es = vocabularyOf(voiceVocabularyFromManifest(atlas, 'es'), 'es');
    expect(fixTranscript('muestra el sistema dijestibo', es, { strict: true }).text).toBe('muestra el sistema digestivo');
  });

  it('an app with no words in the language falls back to English, and says so', () => {
    expect(voiceVocabularyOf({ voiceVocabulary: { en: ['skeleton'] } }, 'de')).toEqual({ lang: 'en', words: ['skeleton'] });
    expect(voiceVocabularyOf({ voiceVocabulary: { fr: ['squelette'] } }, 'fr-FR')).toEqual({ lang: 'fr', words: ['squelette'] });
  });
});
