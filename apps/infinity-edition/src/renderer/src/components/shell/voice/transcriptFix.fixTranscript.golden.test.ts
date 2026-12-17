// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * fixTranscript, pinned before it is split (CONVENTIONS §4.3).
 *
 * Whisper's sentences as the journal holds them (French, English, Spanish),
 * against small vocabularies built with `vocabularyOf`. Sentences where two
 * rules compete: a name already spelled right inside a wider span, a pause
 * inside a span, a span ending on a grammar word, a word that adds no sound,
 * two names at the same distance (a tie), a wide span and a narrow one both
 * close, the strict tolerance, a vocabulary keyed in two languages.
 * Recorded: the corrected text and its fixes.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { fixTranscript, vocabularyOf, PRODUCT_NAMES, type Entry } from './transcriptFix';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const FR = vocabularyOf(['Atlas', 'Neural Map', 'Agenda', 'SplitShift', 'système sanguin', 'Irina', 'Vitrine Studio', ...PRODUCT_NAMES], 'fr');
const EN = vocabularyOf(['Atlas', 'Neural Map', 'Calendar', 'Claude Code', 'player'], 'en');
const ES = vocabularyOf(['Atlas', 'Calendario', 'Mnemosyne'], 'es');
const TIE = vocabularyOf(['Atlas', 'Atlass', 'Atlace'], 'fr');
const MIXED: Entry[] = [...vocabularyOf(['Neural Map'], 'en'), ...vocabularyOf(['Atlas', 'système digestif'], 'fr')];
const APP = vocabularyOf(['veines', 'squelette', 'estomac', 'cœur', 'système digestif', 'vue éclatée'], 'fr');

interface Scenario { name: string; vocab: readonly Entry[]; sentences: string[]; strict?: boolean }

const SCENARIOS: Scenario[] = [
  { name: 'empty vocabulary', vocab: [], sentences: ['Ouvre à classe', ''] },
  {
    name: 'french: the journal garbles',
    vocab: FR,
    sentences: [
      'Ouvre à classe', 'ouvre atlas', 'Ouvre Atlas', 'Nemozyme OS', 'mnémosyne-os', 'Mnemosyne OS',
      'CloudCode', 'Claude Code', 'ouvre le Noralmap', 'montre les comits', 'split chef', 'split shift', 'SplitShift',
      'Système Sanga en bas', 'système sanguin en', 'il a classé les dossiers', 'gagner beaucoup d\'argent',
      'Je dirais, tiens, à classe', 'ouvre l\'agenda et Atlas', 'Irina ouvre à classe', 'iris', 'Vitrine Studios',
      'player et Atlas', 'ouvre à classe, puis Nemozyme',
    ],
  },
  {
    name: 'english',
    vocab: EN,
    sentences: ['open at less', 'show the nural map', 'open neural map', 'open the calender', 'cloud code please', 'player et', 'the player', 'and atlas and'],
  },
  { name: 'spanish', vocab: ES, sentences: ['abre el atlass', 'abre el calendaryo', 'nemosine', 'abre a classe'] },
  { name: 'a tie between two names', vocab: TIE, sentences: ['ouvre atlase', 'ouvre Atlas', 'ouvre atlasse'] },
  { name: 'a vocabulary keyed in two languages', vocab: MIXED, sentences: ['ouvre le nural map', 'à classe', 'système digestive', 'montre le systeme digestif'] },
  {
    name: 'an app\'s words, strict',
    vocab: APP, strict: true,
    sentences: ['montre les veine', 'est caché', 'verrais', 'cléeur', 'le squelete', 'système digestive', 'vue éclaté', 'vue eclatee'],
  },
  {
    name: 'an app\'s words, ordinary tolerance',
    vocab: APP,
    sentences: ['est caché', 'verrais', 'le squelete'],
  },
];

function play(s: Scenario): unknown {
  return s.sentences.map((t) => fixTranscript(t, s.vocab, s.strict ? { strict: true } : {}));
}

const GOLDEN = join(__dirname, 'transcriptFix.fixTranscript.golden.json');

describe('fixTranscript, pinned (golden)', () => {
  it('every scripted sentence is corrected exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
