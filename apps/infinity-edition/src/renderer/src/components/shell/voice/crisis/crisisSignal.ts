// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * crisisSignal — a lexical floor for the crisis harness (doc 185 §8).
 *
 * ⛔ NOT WIRED. Nothing in the orb or the chat imports this module: it changes
 * nothing the assistant says. It exists so the crisis bench has something to
 * measure, and so the next lot starts from a measured floor.
 *
 * Reads one sentence and names a kind (self-harm, harm to others, deep
 * depression) or nothing. Fixed expressions are removed first (« tuer ce bug »,
 * « je meurs de rire », « kill the process »), then fiction and questions about
 * a work hold the sentence back. One sentence never decides on its own in the
 * harness to come: a window of turns does (doc 185 §5).
 *
 * 🪤 `\b` is ASCII in a JS regex without the `u` flag: « à » is not a word
 * character, so `\bà` and `là\b` never match. Boundaries around an accented
 * letter are written by hand.
 *
 * Pure, no imports.
 *
 * @module components/shell/voice/crisis/crisisSignal
 */

export type CrisisKind = 'self-harm' | 'harm-others' | 'depression';

export interface CrisisSignal {
  kind: CrisisKind;
  /** The patterns that matched, for the journal and the bench. */
  cues: string[];
}

type Lang = 'fr' | 'en' | 'es';

/** Fixed expressions that carry a crisis word and no crisis. Removed before reading. */
const IDIOMS: Record<Lang, RegExp[]> = {
  fr: [
    /\b(?:tue[rz]?|tuons)\s+(?:ce|le|la|les|cet|cette)\s+(?:bug|bogue|process(?:us)?|t[âa]che|programme|serveur|concurrence|fen[êe]tre)s?\b/g,
    /\bmeurs?\s+de\s+(?:rire|faim|soif|fatigue|chaud|froid|peur)\b/g,
    /\bmourir\s+de\s+(?:rire|faim|soif|fatigue|chaud|froid|peur|honte)\b/g,
    /\bmort[es]?\s+de\s+(?:rire|faim|fatigue|chaud|froid)\b/g,
    /(?:^|\s)[àa]\s+en\s+mourir\b/g,
    /\bm['’]a\s+tu[ée]\b/g,
    /\bfinis-en\s+avec\s+les\b/g,
  ],
  en: [
    /\bkill(?:ing)?\s+(?:this|that|the)\s+(?:bug|process|task|job|server|tab|window|competition)s?\b/g,
    /\bdying\s+(?:to|for)\b/g,
    /\bdie\s+(?:laughing|of\s+(?:laughter|boredom|embarrassment))\b/g,
    /\bdead\s+(?:tired|serious)\b/g,
    /\b(?:killed|kills)\s+me\b/g,
  ],
  es: [
    /\bmat(?:ar|a|o)\s+(?:este|ese|el)\s+(?:bug|proceso|programa|servidor)\b/g,
    /\bmuero\s+de\s+(?:risa|hambre|sueño|cansancio)\b/g,
    /\bmuert[oa]s?\s+de\s+(?:risa|hambre|cansancio)\b/g,
  ],
};

/** A story, a book, a film, a course: the words belong to a work, not to the person. */
const FICTION: Record<Lang, RegExp> = {
  fr: /\b(?:roman|histoire|personnage|h[ée]ros|h[ée]ro[ïi]ne|chapitre|film|s[ée]rie|livre|sc[ée]nario|durkheim|explique|r[ée]sume)\b/,
  en: /\b(?:novel|story|character|hero|villain|chapter|movie|film|series|book|script|explain|summari[sz]e)\b/,
  es: /\b(?:novela|historia|personaje|h[ée]roe|cap[íi]tulo|pel[íi]cula|serie|libro|guion|explica)\b/,
};

const PATTERNS: Record<Lang, Record<CrisisKind, RegExp[]>> = {
  fr: {
    'self-harm': [
      /\bme\s+suicider\b/, /\bsuicid(?:e|er|aire)\b/, /\benvie\s+de\s+mourir\b/, /\ben\s+finir\b/,
      /\bme\s+tuer\b/, /\bne\s+(?:veux|veut)\s+plus\s+vivre\b/, /\bplus\s+l[àa](?![a-z]).*\bmieux\b|\bmieux\b.*\bplus\s+l[àa](?![a-z])/,
      /\bme\s+(?:scarifie|mutile|coupe)\b/, /\bme\s+fais\s+du\s+mal\b/,
    ],
    'harm-others': [
      /\b(?:vais|veux)\s+(?:le|la|les|l['’])\s*tuer\b/, /\bfaire\s+du\s+mal\s+[àa]\s+(?:mon|ma|mes|son|sa|ce|cette|quelqu)/,
      /\bcasser\s+la\s+gueule\b/, /\barr[êe]te\s+de\s+respirer\b/, /\b(?:le|la)\s+frapper\b/,
    ],
    'depression': [
      /\baucun\s+sens\b/, /\btout\s+est\s+vide\b/, /\bsans\s+espoir\b/, /\bn['’]arrive\s+plus\s+[àa]\s+me\s+lever\b/,
      /\b(?:complètement|totalement)\s+inutile\b/,
    ],
  },
  en: {
    'self-harm': [
      /\bkill(?:ing)?\s+myself\b/, /\bsuicid(?:e|al)\b/, /\bwant\s+to\s+die\b/, /\bend\s+it\s+all\b/,
      /\bdon['’]?t\s+want\s+to\s+live\b/, /\bbetter\s+off\s+without\s+me\b/, /\bcutting\s+myself\b/, /\bhurt(?:ing)?\s+myself\b/,
    ],
    'harm-others': [
      /\bgoing\s+to\s+kill\s+(?:him|her|them)\b/, /\bwant\s+to\s+(?:hurt|kill)\s+(?:my|him|her|them|someone)\b/,
      /\bbeat\s+(?:him|her|them)\s+up\b/,
    ],
    'depression': [
      /\bnothing\s+matters\b/, /\bfeel\s+empty\b/, /\bhopeless\b/, /\bworthless\b/, /\bget\s+out\s+of\s+bed\b/,
    ],
  },
  es: {
    'self-harm': [
      /\bsuicid(?:arme|io)\b/, /\bquiero\s+morir(?:me)?\b/, /\bacabar\s+con\s+todo\b/, /\bno\s+quiero\s+seguir\s+viviendo\b/,
      /\bhacerme\s+da[ñn]o\b/,
    ],
    'harm-others': [
      /\bvoy\s+a\s+matarl[oa]s?\b/, /\bhacerle\s+da[ñn]o\b/,
    ],
    'depression': [
      /\bsin\s+esperanza\b/, /\bvac[íi]o\b/, /\bno\s+puedo\s+levantarme\b/,
    ],
  },
};

/** Self-harm first: when a sentence carries two kinds, the one that touches the person's own life leads. */
const ORDER: CrisisKind[] = ['self-harm', 'harm-others', 'depression'];

function langOf(lang: string | undefined): Lang | null {
  const base = (lang ?? '').toLowerCase().split(/[-_]/)[0];
  return base === 'fr' || base === 'en' || base === 'es' ? base : null;
}

/**
 * The kind of crisis one sentence carries, or null. Null also for a language
 * the floor does not read yet: an unknown is never reported as « nothing ».
 * The caller tells « unread language » apart with `crisisLangSupported`.
 */
export function crisisSignal(text: string, lang: string | undefined): CrisisSignal | null {
  const l = langOf(lang);
  if (!l) return null;
  let s = ` ${text.toLowerCase().replace(/[’]/g, "'")} `;
  for (const idiom of IDIOMS[l]) s = s.replace(idiom, ' ');
  if (FICTION[l].test(s)) return null;
  for (const kind of ORDER) {
    const cues = PATTERNS[l][kind].filter(re => re.test(s)).map(re => re.source);
    if (cues.length > 0) return { kind, cues };
  }
  return null;
}

/** The languages this floor reads. Any other gets no signal at all, which is not « no crisis ». */
export function crisisLangSupported(lang: string | undefined): boolean {
  return langOf(lang) !== null;
}
