// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * intentDescription — the words a cartridge's DESCRIPTION may lend to the line.
 *
 * Why at all: 18 of the cartridges in this repository declare no `keywords`,
 * and those that do declare them in English only. A French person typing
 * « frise » or « lois » could not reach MnemoClio or MnemoLaw, although their
 * French description says exactly that. The description is the only vocabulary
 * a cartridge carries in the reader's language (`descriptionI18n`).
 *
 * 🚨 Why it was refused before (doc 113 §14, verifier pass 2026-09-25): the
 * line's vocabulary is CLOSED and has no stopword list, so a description read
 * as keywords declared « de », « la », « the », « your » for every cartridge,
 * and « quelle est la recette de la tarte tatin » proposed MnemoResto. The noise
 * cap of intentMatch only bites past three cartridges, so a shelf of one or two
 * had no protection at all. This module is that protection, and it is measured
 * by the bench against EVERY real manifest of the repository, one cartridge at
 * a time (intentMatch.cartridges.bench.test.ts) — the case the cap cannot see.
 *
 * Three filters, each for a reason the bench showed:
 *   1. function words of fr, en and es together (they carry no intent);
 *   2. short words (under MIN_LENGTH after folding: "web", "pdf" and "crm" are
 *      real, but they are declared as keywords where they matter, and from prose
 *      a three-letter word is far more often "les", "and", "une");
 *   3. FILLER — the words every description of this ecosystem uses to describe
 *      itself (memory, your, open, local, data…). They are content words in
 *      English, not function words, so no grammar list holds them.
 *
 * ⚠️ The lists are NOT translations of each other and not the manual's lists
 * (main/manual/manualRecall.ts): those were tuned for QUESTIONS against help
 * pages, these for DESCRIPTIONS against a request. Folded forms, because they
 * are compared after foldTerm.
 *
 * ⚠️ de/pt/ru/zh: the lists below cover fr, en and es only, so a reader in any
 * other language borrows words from the ENGLISH description. Loom writes a
 * German description, and read as vocabulary it lent « eine » and « wird »:
 * « ich habe eine Frage » proposed Loom (verifier pass, 2026-10-08). The card
 * still SHOWS the description in the reader's language (descriptionText).
 */
import { foldTerm, foldVocabulary } from './intentMatch';

/** Shortest folded word a description may lend. */
const MIN_LENGTH = 4;

function folded(words: string): ReadonlySet<string> {
  return new Set(words.split(/\s+/).filter(Boolean).map(foldTerm));
}

type DescLang = 'fr' | 'en' | 'es';

/** Function words, per language. They carry no intent in any position. */
const GRAMMAR: Record<DescLang, string> = {
  fr: 'le la les un une des du de au aux et ou ni mais donc car que qui quoi dont quand comme '
    + 'pas plus tres bien tout tous toute toutes meme aussi encore deja alors ainsi cela ceci ce cet '
    + 'cette ces son sa ses mon ma mes ton ta tes notre nos votre vos leur leurs je tu il elle on nous vous '
    + 'ils elles lui est sont etre ete fait faire font peut peux peuvent pour par sur sous dans avec sans '
    + 'vers chez entre apres avant depuis pendant contre chaque autre autres quel quelle quels quelles '
    + 'rien jamais toujours ici deux trois seule seul via selon fois comment pourquoi combien',
  en: 'a an the and or but if then than that this these those of in on at to for with from by as '
    + 'is are was were be been being do does did have has had i me my we our you your he she it '
    + 'they them his her its their what when where who whom which not no yes so can could would '
    + 'should will shall may might must about into over under again more most some such only own '
    + 'same too very just also there here how much many each every one two three without',
  es: 'a al ante bajo con contra de del desde durante en entre hacia hasta para por segun sin sobre '
    + 'tras el la los las un una unos unas lo y e o u ni pero sino que aunque es son era eran ser '
    + 'sido estar esta estan estaba estas estos esas esos este ese aquel aquella haber hay ha han '
    + 'tener tiene tienen hacer hace hacen puede pueden me te se nos le les mi tu su sus mis tus '
    + 'nuestro nuestra no si mas muy tambien ya solo mismo misma todo todos toda todas otro otra '
    + 'otros otras cada cual quien donde cuando algo dos tres',
};

/**
 * Content words that are filler HERE: what every description of this ecosystem
 * says about itself, then the everyday verbs and time words. A description is
 * written in imperatives ("cherche", "écris", "watch the world happen") and
 * those are words a person also says about everything else — each one below
 * was found proposing a cartridge for an unrelated sentence (bench, 2026-10-08).
 *
 * « coffee » / « café » (bench, 2026-10-15): MnemoClima's description names the
 * coffee regions, which is true and stays; but « combien coûte un café à Paris »
 * is not a request for a climate map. The word is everyday vocabulary, so it
 * belongs here and not in a cartridge's keywords.
 *
 * « proche » (bench, 2026-10-31): MnemoRoots' French description says « sa
 * famille proche »; « où est la pharmacie la plus proche » is no family tree.
 *
 * « weather » / « météo » (bench, 2026-11-17): Pixel FX lists weather among its
 * effects; « what will the weather be tomorrow » is no request for a sprite.
 * Same case as coffee. « clima » stays: it is the word that names MnemoClima.
 */
const FILLER: Record<DescLang, string> = {
  fr: 'memoire memoires coffre coffres mnemosyne application app cartouche donnee donnees fichier fichiers '
    + 'ouvre ouvrir lit lire lue lues garde garder reste ordinateur machine local locale hors ligne '
    + 'public publique publiques source sources propre propres jour aujourd hui niveau choisis choisir '
    + 'dossier dossiers ecran voir montre '
    + 'cherche chercher trouve trouver ecris ecrire ecrit dis dire dit prends prendre prend '
    + 'mets mettre met donne donner vas aller va viens venir vient sais savoir sait veux vouloir '
    + 'regarde regarder appuie appuyer clique cliquer tape taper commence commencer fini finir '
    + 'temps heure heures minute minutes seconde secondes matin soir semaine semaines annee annees '
    + 'match premier premiere dernier derniere nouveau nouvelle nouveaux grand grande petit petite '
    + 'cafe proche meteo',
  en: 'memory memories vault vaults mnemosyne app application cartridge data file files '
    + 'open opens read reads keep keeps stay stays computer machine local offline public source sources '
    + 'today level pick choose folder folders screen see show shows wired '
    + 'find finds search searches write writes say says take takes put puts give gives get gets '
    + 'go goes come comes know knows want wants look looks watch watches press click type '
    + 'start starts end ends land lands make makes run runs need needs '
    + 'time times hour hours minute minutes second seconds morning evening night week weeks month months year years '
    + 'match first last new big small great good '
    + 'coffee weather',
  es: 'memoria memorias boveda mnemosyne aplicacion cartucho dato datos archivo archivos abre abrir '
    + 'lee leer guarda guardar ordenador maquina local publico publica publicos fuente fuentes propio '
    + 'propia hoy nivel elige elegir carpeta carpetas pantalla ver muestra '
    + 'busca buscar encuentra encontrar escribe escribir dice decir toma tomar pon poner da dar '
    + 've ir viene venir sabe saber quiere querer mira mirar pulsa pulsar haz empieza empezar '
    + 'tiempo hora horas minuto minutos segundo segundos manana tarde noche semana semanas mes meses ano anos '
    + 'partido primero primera ultimo ultima nuevo nueva grande pequeno pequena '
    + 'cafe',
};

/**
 * Everything a description may not lend, in EVERY language at once.
 *
 * 🪤 Not per language: the plain `description` field has no language tag, and
 * it is not always English (MnemoResto's is French). Filtered as English, a
 * French description kept « fait » and « il fait beau aujourd'hui » proposed a
 * cartridge (test, 2026-10-08). The union costs a little recall on words that
 * are grammar in one language and content in another (« son »), never silence.
 */
const DESCRIPTION_DROP: ReadonlySet<string> = folded(
  (['fr', 'en', 'es'] as const).map(l => `${GRAMMAR[l]} ${FILLER[l]}`).join(' '),
);

/** The languages GRAMMAR and FILLER cover: the only ones a description lends words in. */
const FILTERED_LANGS: ReadonlySet<string> = new Set(['fr', 'en', 'es']);

/** Function words of every language a manifest is written in, folded. */
const ANY_GRAMMAR = folded(`${GRAMMAR.fr} ${GRAMMAR.en} ${GRAMMAR.es}`);

/**
 * A manifest's declared `keywords`, with the function words of multi-word
 * phrases taken out.
 *
 * A keyword is declared, so it is never filtered for being generic. But
 * "history of science" is one declared phrase and three words for the line,
 * and the middle one made « what is the capital of France » propose
 * MnemoScience "because you said « of »" (bench, 2026-10-08).
 */
export function keywordVocabulary(manifest: Record<string, unknown> | undefined): string {
  const value = manifest?.keywords;
  if (!Array.isArray(value)) return '';
  const declared = value.filter((k): k is string => typeof k === 'string').join(' ');
  return foldVocabulary(declared).filter(term => !ANY_GRAMMAR.has(term)).join(' ');
}

/** A manifest value read as a string, or '' — never `String(undefined)`. */
export function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * The description a reader of `lang` sees: `descriptionI18n[lang]` when the
 * author wrote one, then the English one, then the plain `description`.
 */
function pickDescription(manifest: Record<string, unknown> | undefined, lang: string): string {
  const i18n = manifest?.descriptionI18n;
  if (i18n && typeof i18n === 'object' && !Array.isArray(i18n)) {
    const table = i18n as Record<string, unknown>;
    const own = asText(table[lang]).trim() || asText(table.en).trim();
    if (own) return own;
  }
  return asText(manifest?.description);
}

/**
 * The description to SHOW on a card: the full text in the reader's language
 * (or its English fallback), trimmed. '' when the manifest has none.
 */
export function descriptionText(manifest: Record<string, unknown> | undefined, lang: string): string {
  return pickDescription(manifest, lang).trim();
}

/**
 * The words a cartridge's description lends, folded, deduplicated, filtered,
 * space-joined (the shape `buildEntry` takes as vocabulary).
 */
export function descriptionVocabulary(manifest: Record<string, unknown> | undefined, lang: string): string {
  // Only a language the filter knows lends words; the others read English.
  const body = pickDescription(manifest, FILTERED_LANGS.has(lang) ? lang : 'en');
  if (!body) return '';
  return lendableTerms(body).join(' ');
}

/**
 * Everyday words a several-word NAME may not match by (bench, 2026-11-19):
 * « trouve-moi un bon film à regarder » proposed Film Publish, and « publish »
 * is the word that names it. Kept out of FILLER on purpose: a description may
 * lend « film », and the orb finds MnemoCine in the Hub by it (« mets des
 * films », orbCapabilities). Folded, as foldVocabulary returns them.
 */
const LABEL_EVERYDAY: ReadonlySet<string> = new Set(['film']);

/**
 * The words a cartridge's NAME matches by.
 *
 * A one-word name keeps its word, whatever it is. A name of several words
 * drops the filler ones: « Lab Watch » answered « find me a good movie to
 * watch » (bench, 2026-10-31), and « lab » is the word that names it.
 *
 * It also drops the words of LABEL_EVERYDAY, which a NAME may not match by
 * though a description may still lend them.
 */
export function labelVocabulary(label: string): string {
  const terms = foldVocabulary(label);
  if (terms.length < 2) return terms.join(' ');
  const kept = terms.filter(term => !DESCRIPTION_DROP.has(term) && !LABEL_EVERYDAY.has(term));
  return (kept.length > 0 ? kept : terms).join(' ');
}

/**
 * The words any prose of a manifest may lend, folded and deduplicated: the
 * three filters above (grammar, short words, filler), digits out. The orb's
 * capability search (shared/orb/orbCapabilities) reads the voice sentences and
 * the action summaries through it, so both surfaces keep ONE filter.
 */
export function lendableTerms(text: string, minLength = MIN_LENGTH): string[] {
  return foldVocabulary(text)
    .filter(term => term.length >= minLength && !DESCRIPTION_DROP.has(term) && !/^\d+$/.test(term));
}
