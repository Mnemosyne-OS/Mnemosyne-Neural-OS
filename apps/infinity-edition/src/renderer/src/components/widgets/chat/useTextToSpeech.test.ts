// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTextToSpeech.test.ts — long-text chunking for read-aloud.
 * splitForTts feeds every TTS engine: chunks must stay under the per-engine
 * caps in main (which hard-slice), break at sentence boundaries, and never
 * lose a single word — the original bug was long messages cut mid-read.
 */
import { describe, it, expect, vi } from 'vitest';
import { splitAtClauses } from './ttsChunking';
import { splitForTts, splitSentencesForTts, trimSilence, withSentenceGap, fadeEdges, gapMsForChunk, expressivityForChunk, speakableChunk, stripMarkdown, decodePcm, onceFallbackNotifier, TTS_FALLBACK_EVENT, FIRST_CHUNK, leadSecondsFor, engineNeedsLead } from './useTextToSpeech';

/** Whitespace-normalized text, to compare content regardless of chunking. */
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('splitForTts', () => {
  it('returns [] for empty or whitespace-only text', () => {
    expect(splitForTts('', 100)).toEqual([]);
    expect(splitForTts('   \n  ', 100)).toEqual([]);
  });

  it('keeps a short text as a single trimmed chunk', () => {
    expect(splitForTts('  Bonjour tout le monde.  ', 100)).toEqual(['Bonjour tout le monde.']);
  });

  it('splits at sentence boundaries and respects the cap', () => {
    const text = 'Première phrase. Deuxième phrase ! Troisième phrase ? Quatrième phrase.';
    const chunks = splitForTts(text, 40);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(40);
    // Each chunk ends on a sentence terminator (no mid-sentence cut).
    for (const c of chunks) expect(c).toMatch(/[.!?]$/);
    expect(norm(chunks.join(' '))).toBe(norm(text));
  });

  it('never loses content on long multi-sentence text', () => {
    const sentence = 'Ceci est une phrase de longueur raisonnable pour le test. ';
    const text = sentence.repeat(60); // ~3400 chars — over every engine cap
    const chunks = splitForTts(text, 600);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(600);
    expect(norm(chunks.join(' '))).toBe(norm(text));
  });

  it('holds firstMaxLen for two chunks then ramps ×1.5 up to maxLen', () => {
    const sentence = 'Une phrase qui fait à peu près quatre-vingts caractères pour tester le début. ';
    const text = sentence.repeat(20);
    const chunks = splitForTts(text, 600, 100);
    expect((chunks[0] ?? '').length).toBeLessThanOrEqual(100);            // fast opener
    expect((chunks[1] ?? '').length).toBeLessThanOrEqual(100);            // ready before the opener ends
    expect(Math.max(...chunks.map(c => c.length))).toBeGreaterThan(300);  // grows toward the full budget
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(600);
    expect(norm(chunks.join(' '))).toBe(norm(text));
  });

  it('isolates a short greeting as the opener chunk (fast first voice)', () => {
    const text = 'Bonjour ! Voici une explication assez détaillée pour la suite du message. Encore une phrase de contenu pour finir.';
    const chunks = splitForTts(text, 500, 60);
    expect(chunks[0]).toBe('Bonjour !');
    expect(norm(chunks.join(' '))).toBe(norm(text));
  });

  it('word-splits a single sentence longer than the whole budget', () => {
    const text = 'mot '.repeat(300).trim() + '.'; // one 1200-char "sentence"
    const chunks = splitForTts(text, 200);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(200);
    expect(norm(chunks.join(' '))).toBe(norm(text));
  });

  it('treats newlines as boundaries', () => {
    const text = 'Ligne un sans ponctuation\nLigne deux sans ponctuation\nLigne trois';
    const chunks = splitForTts(text, 30);
    expect(chunks).toEqual(['Ligne un sans ponctuation', 'Ligne deux sans ponctuation', 'Ligne trois']);
  });

  it('never splits decimals, versions, or filenames (dot not followed by space)', () => {
    const text = 'La version 1.0.2 du fichier useTextToSpeech.ts est sortie hier soir. Elle corrige le bug 42.';
    const chunks = splitForTts(text, 80);
    expect(chunks).toEqual([
      'La version 1.0.2 du fichier useTextToSpeech.ts est sortie hier soir.',
      'Elle corrige le bug 42.',
    ]);
  });

  it('cuts over-budget enumerations at clause boundaries (; : ,), not mid-word', () => {
    const text = 'Les moteurs disponibles sont : Piper, le moteur rapide et léger qui tourne sur le processeur ; XTTS, le moteur neural qui clone la voix sur la carte graphique ; ElevenLabs, le moteur cloud premium facturé au caractère ; et le système, la voix robotique de secours fournie par Windows.';
    const chunks = splitForTts(text, 100);
    expect(chunks.length).toBeGreaterThan(1);
    // Every seam lands on a clause boundary or the final period — a pause a
    // reader would make anyway, never a mid-phrase word cut.
    for (const c of chunks) expect(c).toMatch(/[;:,.]$/);
    expect(norm(chunks.join(' '))).toBe(norm(text));
  });
});

describe('splitSentencesForTts (one chunk per sentence for read-aloud)', () => {
  it('puts each sentence in its own chunk', () => {
    const chunks = splitSentencesForTts('Première phrase. Deuxième phrase ! Et une troisième ?', 500);
    expect(chunks).toEqual(['Première phrase.', 'Deuxième phrase !', 'Et une troisième ?']);
  });

  it('does not split decimals or file names across chunks', () => {
    const chunks = splitSentencesForTts('La version 1.0.2 sort demain. Le fichier plan.md est prêt.', 500);
    expect(chunks).toEqual(['La version 1.0.2 sort demain.', 'Le fichier plan.md est prêt.']);
  });

  it('merges a fragment forward so it is not spoken as its own breath group', () => {
    const chunks = splitSentencesForTts('Voici ce que je vois. Bien sûr. Le moteur tourne en local.', 500);
    expect(chunks).toEqual(['Voici ce que je vois.', 'Bien sûr. Le moteur tourne en local.']);
  });

  it('merges a trailing fragment backward', () => {
    const chunks = splitSentencesForTts('Première phrase entière. Deuxième phrase entière. Voilà.', 500);
    expect(chunks).toEqual(['Première phrase entière.', 'Deuxième phrase entière. Voilà.']);
  });

  it('never merges into the FIRST chunk — it ships alone for fast first audio', () => {
    const chunks = splitSentencesForTts('Bien sûr. Le moteur tourne en local.', 500);
    expect(chunks).toEqual(['Bien sûr.', 'Le moteur tourne en local.']);
  });

  it('never lets a merge exceed the engine budget', () => {
    // "Deuxième phrase entière ici." (28) + " Oui." would be 33 > 30, so the
    // fragment stays on its own rather than overflowing the engine cap.
    const chunks = splitSentencesForTts('Première phrase entière ici. Deuxième phrase entière ici. Oui.', 30);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(30);
    expect(chunks).toContain('Oui.');
  });

  it('falls back to clause cuts for a sentence longer than the cap', () => {
    const long = 'Il faut du pain, du lait, des œufs, du beurre, du sucre et de la farine pour la recette.';
    const chunks = splitSentencesForTts(long, 40);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(40);
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(long);
  });
});

describe('onceFallbackNotifier (neural TTS never fails silently)', () => {
  it('emits the fallback event ONCE even when the synth fails on every chunk', () => {
    const events: Array<{ engine?: string; reason?: string }> = [];
    const handler = (e: Event) => events.push((e as CustomEvent).detail);
    window.addEventListener(TTS_FALLBACK_EVENT, handler);
    try {
      const notify = onceFallbackNotifier();
      notify('piper', 'LICENSE_REQUIRED');   // chunk 1 fails
      notify('piper', 'LICENSE_REQUIRED');   // chunk 2 fails — must NOT re-toast
      notify('piper', 'some other error');
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual({ engine: 'piper', reason: 'LICENSE_REQUIRED' });
    } finally {
      window.removeEventListener(TTS_FALLBACK_EVENT, handler);
    }
  });

  it('a fresh notifier (next speak attempt) can emit again', () => {
    const handler = vi.fn();
    window.addEventListener(TTS_FALLBACK_EVENT, handler);
    try {
      onceFallbackNotifier()('xtts', 'RAM');
      onceFallbackNotifier()('xtts', 'RAM'); // new attempt → new notifier → new toast
      expect(handler).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener(TTS_FALLBACK_EVENT, handler);
    }
  });
});

describe('stripMarkdown (speakable retrieval citations)', () => {
  it('drops bare URLs (unreadable aloud)', () => {
    expect(stripMarkdown('Vois https://exemple.com/page?x=1 pour le détail.'))
      .toBe('Vois pour le détail.');
  });

  it('collapses file paths and speaks file names as words', () => {
    expect(stripMarkdown('Selon notes/projets/strategie-logistique.md, le plan tient.'))
      .toBe('Selon strategie logistique, le plan tient.');
    expect(stripMarkdown('Le fichier useTextToSpeech.ts contient le correctif.'))
      .toBe('Le fichier use Text To Speech contient le correctif.');
  });

  it('never touches plain-word alternatives like "et/ou"', () => {
    expect(stripMarkdown('On prend le train et/ou le bus.'))
      .toBe('On prend le train et/ou le bus.');
  });

  it('drops bracketed references — citations, dates, file names', () => {
    expect(stripMarkdown('Comme prévu [1], le plan tient.')).toBe('Comme prévu, le plan tient.');
    expect(stripMarkdown('Réunion du [2026-07-04] confirmée.')).toBe('Réunion du confirmée.');
    expect(stripMarkdown('Voir [notes/strategie.md] pour le détail.')).toBe('Voir pour le détail.');
  });

  it('strips the brackets around a prose word but keeps the word', () => {
    expect(stripMarkdown('Il [sic] a écrit ça.')).toBe('Il sic a écrit ça.');
  });

  it('removes paired delimiters engines read aloud (guillemets, quotes, parens)', () => {
    expect(stripMarkdown('Il a dit « bonjour » à tous.')).toBe('Il a dit bonjour à tous.');
    expect(stripMarkdown('Le plan (voir plus bas) tient.')).toBe('Le plan voir plus bas tient.');
    expect(stripMarkdown('Elle a répondu "oui".')).toBe('Elle a répondu oui.');
  });

  it('keeps French apostrophes so contractions survive', () => {
    expect(stripMarkdown("L'IA de l'utilisateur répond.")).toBe("L'IA de l'utilisateur répond.");
  });
});

describe('fadeEdges (no clicks, expressive tail decays into the pause)', () => {
  const sr = 24000;
  it('ramps the first and last samples, leaving the middle intact', () => {
    const s = new Float32Array(sr).fill(1); // 1 s of full-scale
    fadeEdges(s, sr);
    expect(s[0]).toBeLessThan(1);            // faded in
    expect(s[0]).toBeGreaterThan(0);
    expect(s[s.length - 1]).toBeLessThan(1); // faded out
    expect(s[sr >> 1]).toBe(1);              // middle untouched
  });

  it('fades only the audio portion, leaving an appended pad silent', () => {
    const audioLen = sr >> 1;                 // 0.5 s of audio, then silence
    const s = new Float32Array(sr);
    s.fill(1, 0, audioLen);
    fadeEdges(s, sr, audioLen);
    expect(s[audioLen - 1]).toBeLessThan(1);  // tail of the AUDIO faded
    expect(s[audioLen]).toBe(0);              // pad stays silent
  });
});

describe('gapMsForChunk (the breath is shaped by BOTH neighbours)', () => {
  const clause = gapMsForChunk('les moteurs disponibles sont,');
  const stop = gapMsForChunk('Voici la première phrase.');

  it('gives a full stop . ! more silence than a clause boundary', () => {
    expect(stop).toBeGreaterThan(clause);
    expect(stop / clause).toBeCloseTo(1.5, 1);
    expect(gapMsForChunk('Génial !')).toBe(stop);
  });

  it('lets a question hang longer than a statement, and an ellipsis longer still', () => {
    expect(gapMsForChunk('Vraiment ?')).toBeGreaterThan(stop);
    expect(gapMsForChunk('Enfin, si tout va bien…')).toBeGreaterThan(gapMsForChunk('Vraiment ?'));
  });

  it('sees through a trailing quote or bracket', () => {
    expect(gapMsForChunk('Il a dit « bonjour. »')).toBe(stop);
    expect(gapMsForChunk('(voir plus bas.)')).toBe(stop);
  });

  it('barely breathes when the seam is a budget cut inside a clause', () => {
    // No terminal punctuation + a lowercase continuation = the writer never
    // paused here; only the chunk budget did.
    const runOn = gapMsForChunk('Il faut du pain, du lait,', 'des œufs et du beurre.');
    expect(runOn).toBeLessThan(clause);
    expect(runOn / clause).toBeCloseTo(0.5, 1);
  });

  it('does NOT treat a digit or a capitalized continuation as a run-on', () => {
    expect(gapMsForChunk('la version est,', '3.2 depuis hier.')).toBe(clause);
    expect(gapMsForChunk('selon,', 'Marie et Paul.')).toBe(clause);
  });

  it('shortens the pause when the next sentence leans on this one', () => {
    const connected = gapMsForChunk('Le moteur est local.', 'Mais il faut un GPU.');
    expect(connected).toBeLessThan(stop);
    expect(gapMsForChunk('Le moteur est local.', 'Pero necesita una GPU.')).toBe(connected);
    expect(gapMsForChunk('Le moteur est local.', 'So you need a GPU.')).toBe(connected);
    // A new topic keeps the full breath.
    expect(gapMsForChunk('Le moteur est local.', 'Parlons du prix.')).toBe(stop);
  });

  it('never lets a connector cancel the hang of a question or an ellipsis', () => {
    expect(gapMsForChunk('Vraiment ?', 'Mais bon.')).toBe(gapMsForChunk('Vraiment ?'));
    expect(gapMsForChunk('Enfin…', 'Donc voilà.')).toBe(gapMsForChunk('Enfin…'));
  });

  it('falls back to punctuation alone when the next chunk is not known yet', () => {
    // The ∞ assistant synthesizes a sentence before the model has streamed the
    // next one — an unknown neighbour must never change the pause.
    expect(gapMsForChunk('Voici la première phrase.', undefined)).toBe(stop);
    expect(gapMsForChunk('les moteurs disponibles sont,', '')).toBe(clause);
  });
});

describe('expressivityForChunk (the SAME seam reading, on the delivery)', () => {
  const NEUTRAL = 1;

  it('leaves a plain statement at the engine’s own default', () => {
    expect(expressivityForChunk('Voici la première phrase.')).toBe(NEUTRAL);
    expect(expressivityForChunk('Voici la première phrase.', 'Parlons du prix.')).toBe(NEUTRAL);
  });

  it('animates a question, an exclamation and an ellipsis — nothing else', () => {
    expect(expressivityForChunk('Vraiment ?')).toBeGreaterThan(NEUTRAL);
    expect(expressivityForChunk('Génial !')).toBeGreaterThan(NEUTRAL);
    expect(expressivityForChunk('Enfin, si tout va bien…')).toBeGreaterThan(NEUTRAL);
    // ! is the mark that asks for the most energy; a period asks for none.
    expect(expressivityForChunk('Génial !')).toBeGreaterThan(expressivityForChunk('Vraiment ?'));
  });

  it('steadies a seam the chunk budget imposed, so it cannot land as an ending', () => {
    const runOn = expressivityForChunk('Il faut du pain, du lait,', 'des œufs et du beurre.');
    expect(runOn).toBeLessThan(NEUTRAL);
    // ...and a continued thought is steadied too, but less.
    const connected = expressivityForChunk('Le moteur est local.', 'Mais il faut un GPU.');
    expect(connected).toBeLessThan(NEUTRAL);
    expect(connected).toBeGreaterThan(runOn);
  });

  it('never lets a connector flatten a question or an ellipsis', () => {
    expect(expressivityForChunk('Vraiment ?', 'Mais bon.')).toBe(expressivityForChunk('Vraiment ?'));
    expect(expressivityForChunk('Enfin…', 'Donc voilà.')).toBe(expressivityForChunk('Enfin…'));
  });

  it('falls back to punctuation alone when the next chunk is not known yet', () => {
    // 🚨 The streaming path decides the delivery BEFORE synthesis, so the next
    // sentence is often still unwritten. An unknown neighbour must never make a
    // chunk MORE animated than punctuation alone justifies.
    expect(expressivityForChunk('Il faut du pain, du lait,', undefined)).toBe(NEUTRAL);
    expect(expressivityForChunk('Le moteur est local.', '')).toBe(NEUTRAL);
  });

  it('reads the same seam as the pause — a run-on both shortens the breath and steadies the delivery', () => {
    const text = 'Il faut du pain, du lait,';
    const next = 'des œufs et du beurre.';
    expect(gapMsForChunk(text, next)).toBeLessThan(gapMsForChunk(text));
    expect(expressivityForChunk(text, next)).toBeLessThan(expressivityForChunk(text));
  });

  it('stays inside the band the model card documents once mapped to cfg_weight', () => {
    // Main maps expressivity onto Chatterbox's cfg_weight as base / expressivity
    // (base 0.5 at the default speed). The whole range must stay in the
    // documented 0.3-0.7 window — outside it the model drifts or clips.
    for (const text of ['Vraiment ?', 'Génial !', 'Enfin…', 'Une phrase.', 'du lait,']) {
      const cfg = 0.5 / expressivityForChunk(text, 'des œufs.');
      expect(cfg).toBeGreaterThanOrEqual(0.3);
      expect(cfg).toBeLessThanOrEqual(0.7);
    }
  });
});

describe('the ellipsis survives the clean-up and dies at the engine', () => {
  it('keeps … through stripMarkdown instead of deleting it', () => {
    // 🚨 The regression this pins: "…" → space and "..." → "." both ran BEFORE
    // chunking, so no seam ever saw an ellipsis and the whole suspension branch
    // of the pause/expressivity tables was unreachable code.
    expect(stripMarkdown('Enfin, si tout va bien…')).toBe('Enfin, si tout va bien…');
    expect(stripMarkdown('Enfin, si tout va bien...')).toBe('Enfin, si tout va bien…');
    expect(stripMarkdown('Bon … voilà.')).toBe('Bon… voilà.');   // no space before it
  });

  it('makes a trailing … a real terminator before synthesis, never a spoken word', () => {
    // XTTS pronounces the character ("points de suspension"); Chatterbox
    // rewrites it to a comma and would leave the sentence without an ending.
    expect(speakableChunk('Enfin, si tout va bien…')).toBe('Enfin, si tout va bien.');
    expect(speakableChunk('Enfin… ')).toBe('Enfin.');
  });

  it('turns an internal … into the comma a reader hears', () => {
    expect(speakableChunk('Bon… voilà.')).toBe('Bon, voilà.');
    expect(speakableChunk('Bon…, voilà.')).toBe('Bon, voilà.');   // never doubles the comma
  });

  it('leaves a chunk with no ellipsis exactly as it was', () => {
    for (const text of ['Une phrase.', 'Vraiment ?', 'Génial !', 'du pain, du lait,']) {
      expect(speakableChunk(text)).toBe(text);
    }
  });

  it('gives a trailing ellipsis the suspension beat AND the loosened delivery', () => {
    const trailing = 'Enfin, si tout va bien…';
    expect(gapMsForChunk(trailing)).toBeGreaterThan(gapMsForChunk('Vraiment ?'));
    expect(expressivityForChunk(trailing)).toBeGreaterThan(1);
  });

  it('🪤 does NOT hang on an ENUMERATION ellipsis mid-sentence', () => {
    // "Piper, XTTS… sont tous locaux" is one sentence: the ellipsis stands for
    // "etc.", not for a trailing thought. Giving it the 360 ms beat and a
    // loosened delivery would open a hole in the middle of a clause — the exact
    // failure the run-on rule exists to prevent.
    const text = 'Les moteurs locaux, Piper, XTTS…';
    const enumeration = gapMsForChunk(text, 'sont tous hors ligne.');
    const trailing = gapMsForChunk(text);
    expect(enumeration).toBeLessThan(trailing);
    expect(enumeration).toBeLessThan(gapMsForChunk('les moteurs disponibles sont,'));
    expect(expressivityForChunk(text, 'sont tous hors ligne.')).toBeLessThan(1);
    // A capitalized continuation is a real new sentence: the hang stays.
    expect(gapMsForChunk(text, 'Piper est le plus rapide.')).toBe(trailing);
  });

  it('\U0001FAA4 never SPLITS on an enumeration ellipsis, and never ends that chunk on a full stop', () => {
    // The half-fix that would have looked right: demote the pause, but still cut
    // the sentence in two and hand the engine "…, Piper, XTTS." — a falling
    // contour and a capitalized restart in the middle of a clause. Worse than
    // the deletion this replaced.
    const text = 'Les moteurs locaux, Piper, XTTS\u2026 sont tous hors ligne.';
    expect(splitSentencesForTts(stripMarkdown(text), 500)).toHaveLength(1);
    // ...and if a budget cut ever does land on one, it speaks as the comma it is.
    expect(speakableChunk('Les moteurs, Piper, XTTS\u2026', 'sont tous hors ligne.'))
      .toBe('Les moteurs, Piper, XTTS,');
    expect(speakableChunk('Les moteurs, Piper, XTTS\u2026', 'Piper est le plus rapide.'))
      .toBe('Les moteurs, Piper, XTTS.');
  });

  it('splits a trailing ellipsis as its own sentence, which it never could before', () => {
    const chunks = splitSentencesForTts(stripMarkdown('Enfin, si tout va bien… On verra demain.'), 500);
    expect(chunks.length).toBe(2);
    expect(chunks[0]).toBe('Enfin, si tout va bien…');
  });
});

describe('the breath is one number the whole rhythm hangs off', () => {
  it('keeps the shipped value when no override is given', () => {
    expect(gapMsForChunk('Une phrase.')).toBe(gapMsForChunk('Une phrase.', undefined, 180));
  });

  it('scales the WHOLE rhythm, without changing its shape', () => {
    // What makes an ear session possible: one number to move, and the relative
    // weight of every mark preserved while it moves.
    const marks = ['du lait,', 'Une phrase.', 'Vraiment ?', 'Enfin\u2026'];
    const shipped = marks.map(m => gapMsForChunk(m));
    const halved = marks.map(m => gapMsForChunk(m, undefined, 90));
    for (let i = 0; i < marks.length; i++) {
      expect(halved[i], marks[i]).toBeCloseTo((shipped[i] as number) / 2, 0);
    }
  });

  it('\U0001F6A8 accepts 0 \u2014 the reading that isolates the engine\u2019s own tail', () => {
    // With our silence at zero, whatever is still heard between two sentences
    // belongs to the engine and survived trimSilence. That is the measurement
    // that says which number to fix; treating 0 as "unset" would remove it.
    for (const m of ['Une phrase.', 'Vraiment ?', 'Enfin\u2026', 'du lait,']) {
      expect(gapMsForChunk(m, undefined, 0), m).toBe(0);
    }
  });
});

describe('packed read-aloud gives the engine back its paragraph', () => {
  const OPENER = 'Bien sûr.';
  const BODY = [
    'Le moteur tourne en local, sur ta machine.',
    'Il clone ta voix à partir de l\u2019échantillon que tu as enregistré une fois.',
    'La synthèse est plus rapide que la lecture, donc le tampon grandit au fil du texte.',
    'Rien ne sort de la machine, et aucune clé n\u2019est nécessaire pour l\u2019utiliser.',
    'La première phrase est volontairement courte pour que la voix démarre vite.',
    'Ensuite les morceaux grandissent, jusqu\u2019au budget complet du moteur.',
    'C\u2019est ce qui rend l\u2019empaquetage compatible avec un démarrage rapide.',
    'Et c\u2019est aussi ce qui rend les transitions naturelles entre les phrases.',
  ];
  const REPLY = [OPENER, ...BODY].join(' ');

  it('hands the engine several sentences per synthesis, not one', () => {
    // 🚨 The regression this pins is perceptual, not functional: one sentence per
    // synthesis means one independent prosodic contour and one restart per
    // sentence, which is what "the sentences are read one by one" describes.
    // Packing is what read-aloud did until 2026-07-04.
    const packed = splitForTts(REPLY, 500, FIRST_CHUNK);
    const perSentence = splitSentencesForTts(REPLY, 500);
    expect(perSentence.length).toBe(9);                 // one per sentence, opener merged? no: 9
    expect(packed.length).toBeLessThan(perSentence.length);
    // ...and at least one chunk really carries more than one sentence.
    expect(Math.max(...packed.map(c => (c.match(/[.!?]/g) ?? []).length))).toBeGreaterThan(1);
  });

  it('still starts the audio on a short opener', () => {
    // Packing and "the voice starts in ~1-2 s" only coexist because of the
    // opener budget. Without it the first synthesis would be a whole paragraph.
    const packed = splitForTts(REPLY, 500, FIRST_CHUNK);
    expect(packed[0]?.length).toBeLessThanOrEqual(FIRST_CHUNK);
    expect(packed[0]?.startsWith(OPENER)).toBe(true);
  });

  it('⚠️ only smooths out AFTER the ramp — the opening still comes sentence by sentence', () => {
    // Honest limit, not a bug: the budget is 60 chars for two chunks then grows
    // ×1.5, so the first few chunks hold about one sentence each and the
    // paragraph feel arrives later in the reply. Whether the ramp should be
    // faster depends on the engine's measured realtime factor, which is exactly
    // what the synth trace now reports. Nothing here is tuned to a measurement
    // that has not been taken.
    const packed = splitForTts(REPLY, 500, FIRST_CHUNK);
    const sentencesIn = (c: string) => (c.match(/[.!?]/g) ?? []).length;
    expect(sentencesIn(packed[1] ?? '')).toBeLessThanOrEqual(2);        // still small
    expect(sentencesIn(packed[packed.length - 1] ?? '')).toBeGreaterThan(1); // grown
  });

  it('divides how often our fixed breath is paid', () => {
    // The same 270 ms after a full stop, simply paid at fewer seams — the other
    // half of why the per-sentence cut sounded gappy.
    const seams = (chunks: string[]) => chunks.length - 1;
    expect(seams(splitForTts(REPLY, 500, FIRST_CHUNK)))
      .toBeLessThan(seams(splitSentencesForTts(REPLY, 500)));
  });

  it('loses not one word either way', () => {
    const joined = (parts: string[]) => norm(parts.join(' '));
    expect(joined(splitForTts(REPLY, 500, FIRST_CHUNK))).toBe(norm(REPLY));
    expect(joined(splitSentencesForTts(REPLY, 500))).toBe(norm(REPLY));
  });
});

describe('splitAtClauses (a seam an engine can survive)', () => {
  const S = 'Alors, pour répondre à ta question sur le moteur audio, il faut savoir '
    + 'que la synthèse tourne entièrement en local, sur ta machine, sans aucune clé.';

  it('🚨 never ends a chunk anywhere the writer did not', () => {
    // The failure this replaces, measured 2026-08-20: a 40-character budget made
    // splitForTts fall through to WORD cuts, and one 84-character fragment made
    // the engine generate 34 SECONDS of audio - hundreds of speech tokens for a
    // phrase worth five. An autoregressive TTS handed a fragment with no
    // grammatical end does not fail, it rambles until its own analyser forces an
    // EOS, and a 50-second synthesis reads as the app being frozen.
    for (const part of splitAtClauses(S, 40)) {
      expect(/[,;:.!?…]$/.test(part), `ends mid-clause: "${part}"`).toBe(true);
    }
    // ...which the character budget could not promise:
    expect(splitForTts(S, 40).every(p => /[,;:.!?…]$/.test(p))).toBe(false);
  });

  it('🎭 stays UNDER the target instead of overshooting by a whole clause', () => {
    // The first version appended first and flushed once the total passed the
    // target, which overshoots: clauses of 60 and 90 came back as one chunk of
    // 150. Measured 2026-08-20 — chunks of 147-165 characters were 9-13 s of
    // audio each, and on an engine at ~1.3x realtime that is a 4-6 s wait behind
    // every one. A target that is routinely exceeded is not a target.
    const parts = splitAtClauses(S, 90);
    expect(parts.length).toBeGreaterThan(1);
    // 🪤 Not "every chunk <= 90": a trailing stub is deliberately merged into the
    // one before it, which can push that chunk slightly past the target. The
    // property that matters is that nothing overshoots by a WHOLE clause, which
    // is what the append-first version did.
    const longest = Math.max(...parts.map(p => p.length));
    expect(longest).toBeLessThan(S.length);
    expect(longest).toBeLessThanOrEqual(90 + 25);   // target + the stub allowance
  });

  it('treats the size as a target, never as a cap', () => {
    // Being over budget costs a slower chunk. Being mid-clause costs the engine
    // its grip on the text. Only one of those is recoverable.
    const long = 'Une proposition délibérément très longue et sans la moindre virgule pour la couper.';
    expect(splitAtClauses(long, 20)).toEqual([long]);
  });

  it('never leaves a stub alone', () => {
    // "et donc" spoken by itself is both a prosodic restart and a runaway risk.
    const parts = splitAtClauses('Le moteur tourne en local sur ta machine, et donc.', 40);
    for (const p of parts) expect(p.length).toBeGreaterThan(20);
  });

  it('loses nothing', () => {
    expect(norm(splitAtClauses(S, 40).join(' '))).toBe(norm(S));
    expect(norm(splitAtClauses(S, 200).join(' '))).toBe(norm(S));
  });
});

describe('the spoken opener is really cut, and splitForTts alone cannot do it', () => {
  const LONG = 'Alors, pour répondre à ta question sur le moteur audio, il faut savoir '
    + 'que la synthèse tourne entièrement en local sur ta machine.';

  it('🚨 firstMaxLen does NOT cut inside a sentence — the no-op that shipped once', () => {
    // The first attempt at a fast opener passed the small budget as splitForTts's
    // THIRD argument and changed nothing: that parameter only governs how many
    // sentences get packed together, and the inner cut happens only when a unit
    // exceeds maxLen. On the spoken path every push is already one sentence, so
    // nothing was ever cut. The code read as if it worked; only measuring said
    // otherwise. Pinned so the same shortcut cannot come back.
    expect(splitForTts(LONG, 500, 40)).toEqual([LONG]);
  });

  it('the ramp budget passed as maxLen cuts at a clause, and loses nothing', () => {
    // What the ∞ stream does now: the budget IS the maxLen, so an over-long
    // sentence is split at clause boundaries, then words — never mid-word.
    const parts = splitForTts(LONG, 40);
    expect(parts.length).toBeGreaterThan(1);
    expect(norm(parts.join(' '))).toBe(norm(LONG));
    for (const p of parts) expect(p.trim()).toBe(p);
  });
});

describe('leadSecondsFor (playing gaplessly on an engine slower than speech)', () => {
  it('🚨 asks for NOTHING from an engine that already outruns speech', () => {
    // Most engines do: Piper, XTTS and every cloud voice. Making them wait would
    // turn a fix for one engine into a regression for all the others, and the
    // read would gain a silence it never had.
    for (const f of [0.05, 0.4, 0.9, 1]) expect(leadSecondsFor(30, f), `${f}`).toBe(0);
  });

  it('covers the deficit exactly, so synthesis lands as playback ends', () => {
    // f·A must not exceed f·B + A. At the returned B the two are equal: any
    // less and a hole opens, any more is silence bought for nothing.
    for (const [A, f] of [[20, 1.24], [10, 1.65], [60, 1.1]] as Array<[number, number]>) {
      const B = leadSecondsFor(A, f);
      expect(f * A).toBeCloseTo(f * B + A, 6);
    }
  });

  it('matches the measured engine on the reply length it was sized for', () => {
    // Chatterbox measured 1.24× off the app on 2026-08-19: a 20 s reply needs
    // ~3.9 s of buffered audio, which costs ~4.8 s of wall clock. Those are the
    // numbers the constants were chosen against.
    const B = leadSecondsFor(20, 1.24);
    expect(B).toBeCloseTo(3.87, 1);
    expect(1.24 * B).toBeCloseTo(4.8, 1);   // the silence the user actually hears
  });

  it('never returns something unusable for a caller to wait on', () => {
    for (const [A, f] of [[0, 2], [-5, 2], [30, NaN], [NaN, 2]] as Array<[number, number]>) {
      expect(leadSecondsFor(A, f)).toBe(0);
    }
  });
});

describe('trimSilence', () => {
  const sr = 24000;
  const silence = (ms: number) => new Float32Array(Math.round(sr * ms / 1000));
  const tone = (ms: number) => new Float32Array(Math.round(sr * ms / 1000)).fill(0.3);
  const concat = (...parts: Float32Array[]) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };

  it('cuts long edge pads down to a small anti-clip margin (~15 ms each side)', () => {
    const out = trimSilence(concat(silence(500), tone(1000), silence(500)), sr);
    expect(out.length).toBe(Math.round(sr * (0.015 + 1 + 0.015)));
    // Speech starts right after the kept head margin.
    expect(Math.abs(out[Math.round(sr * 0.015)] ?? 0)).toBeGreaterThan(0.1);
  });

  it('keeps pads already shorter than the margins untouched', () => {
    const samples = concat(silence(10), tone(200), silence(10));
    expect(trimSilence(samples, sr).length).toBe(samples.length);
  });

  it('returns empty for all-silent audio', () => {
    expect(trimSilence(silence(300), sr).length).toBe(0);
  });
});

describe('decodePcm (s16le base64 → Float32, little-endian, sign-extended)', () => {
  // Encode signed 16-bit samples as little-endian s16le base64 — the exact wire
  // format the TTS main process emits. A regression in the decode math (endianness
  // or sign extension) turns speech into noise, so pin the byte-level contract.
  const pcmBase64 = (samples: number[]): string => {
    const buf = new ArrayBuffer(samples.length * 2);
    const dv = new DataView(buf);
    samples.forEach((s, i) => dv.setInt16(i * 2, s, true)); // true = little-endian
    return Buffer.from(new Uint8Array(buf)).toString('base64');
  };

  it('decodes the full range with correct sign and normalization', () => {
    const out = decodePcm(pcmBase64([0, 32767, -32768, -1, 16384]));
    expect(out.length).toBe(5);
    expect(out[0]).toBe(0);
    expect(out[1]).toBeCloseTo(32767 / 32768, 6); // max positive
    expect(out[2]).toBe(-1);                       // -32768/32768 = full-scale negative
    expect(out[3]).toBeCloseTo(-1 / 32768, 6);     // sign-extended, not 65535
    expect(out[4]).toBeCloseTo(0.5, 6);
  });

  it('reads bytes little-endian (low byte first)', () => {
    // 256 = 0x0100 → LE bytes [0x00, 0x01]; a big-endian misread would give 1.
    expect(decodePcm(pcmBase64([256]))[0]).toBeCloseTo(256 / 32768, 6);
  });

  it('returns an empty buffer for empty input', () => {
    expect(decodePcm('').length).toBe(0);
  });
});

describe('withSentenceGap (end-of-sentence breath)', () => {
  const sr = 24000;
  it('appends a silent tail without altering the audio', () => {
    const audio = new Float32Array(sr).fill(0.3); // 1 s tone
    const out = withSentenceGap(audio, sr);
    expect(out.length).toBeGreaterThan(audio.length);          // silence appended
    expect(out.subarray(0, audio.length)).toEqual(audio);      // original audio preserved
    expect(out[out.length - 1]).toBe(0);                       // tail is silence
    const gapMs = (out.length - audio.length) / sr * 1000;
    expect(gapMs).toBeGreaterThanOrEqual(80);                  // an audible, deliberate pause
  });
});

describe('engineNeedsLead (doc 40 §4bis: nothing waits under 1.05×)', () => {
  it('an engine at or under 1.05× realtime never builds a lead', () => {
    for (const f of [0.3, 0.63, 1, 1.02, 1.05]) expect(engineNeedsLead(f), `${f}`).toBe(false);
  });
  it('a slower engine does', () => {
    for (const f of [1.06, 1.65, 3]) expect(engineNeedsLead(f), `${f}`).toBe(true);
  });
  it('no measurement is not a deficit', () => {
    expect(engineNeedsLead(null)).toBe(false);
    expect(engineNeedsLead(undefined)).toBe(false);
  });
});
