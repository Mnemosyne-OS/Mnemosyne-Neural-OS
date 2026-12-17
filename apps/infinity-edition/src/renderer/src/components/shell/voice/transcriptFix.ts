// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcriptFix — a sound-alike corrector between Whisper and the orb's router
 * (doc 158 §23.3). No model, no cost.
 *
 * Measured in the app journal, 2026-10-12 → 16: Whisper writes the NAMES the
 * orb routes on as other words that sound alike, often across two words:
 * « Ouvre à classe » for « Ouvre Atlas », « Nemozyme OS » for « Mnemosyne OS »,
 * « CloudCode » for « Claude Code », « Noralmap » for « Neural Map », « comits »
 * for « commits ». Whisper's hotwords bias the decoding towards the names
 * (assistantHotword), but every name added there is one more word it writes
 * over silence; this is the other half, after the words are written.
 *
 * How it compares: a simplified phonetic key in the orb's language (French,
 * English or Spanish; §23.6), over spans
 * of one to three words, against a short vocabulary: the names of the windows
 * and apps the orb knows, the assistant's name, and a few names of the
 * product. The closest name within an edit distance that grows with its length
 * wins, when it is the only one that close.
 *
 * 🚨 The guard that makes it safe: a correction is KEPT ONLY WHEN IT CHANGES
 * WHAT THE ORB DOES (`correctForRouting`): a sentence the router would answer
 * as a question becomes one it acts on. « il a classé les dossiers » also
 * sounds like « Atlas », and stays as written, because « il Atlas les dossiers »
 * acts on nothing either. Measured trap of the same journal: « gagner beaucoup
 * d'argent » is one sound away from « agents »; no short word is a target.
 *
 * Pure, no imports: the orb and its tests call it.
 *
 * @module components/shell/voice/transcriptFix
 */

export interface TranscriptFix {
  from: string;
  to: string;
}

/** Lower case, accents off, letters and digits only. « œ » and « æ » do not decompose: spelled out, or « cœur » loses a letter. */
export function fold(s: string): string {
  return s.toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
}

/**
 * Folded word by word, the word breaks kept: « mnémosyne-os » is « Mnemosyne
 * OS » spelled right, « split shift » is not « SplitShift ». `fold` alone
 * drops the spaces, so the corrector took Whisper's two words for the name
 * already written and left them (field 2026-10-22, the SplitShift cartridge:
 * « split chef » was brought back, « split shift » never was).
 */
function foldWords(s: string): string {
  return s.split(/[^\p{L}\p{M}\p{N}]+/u).map(fold).filter(Boolean).join(' ');
}

/** The languages with their own sound rules; any other gets the plain key (accents, silent h, doubles). */
export type SoundLang = 'fr' | 'en' | 'es' | 'other';

export function soundLang(lang: string | null | undefined): SoundLang {
  const code = (lang || 'fr').slice(0, 2).toLowerCase();
  return code === 'fr' || code === 'en' || code === 'es' ? code : 'other';
}

/**
 * A simplified sound key: what Whisper keeps when it writes a name it does not
 * know is how it sounds, not how it is spelled. French by default; English and
 * Spanish have their own rules (§23.6); a script with no Latin letters folds to
 * nothing, so the corrector does nothing there rather than something wrong.
 */
export function phoneticKey(s: string, lang = 'fr'): string {
  const x = fold(s);
  switch (soundLang(lang)) {
    case 'en': return englishKey(x);
    case 'es': return spanishKey(x);
    case 'other': return x.replace(/h/g, '').replace(/(.)\1+/g, '$1');
    default: return frenchKey(x);
  }
}

/**
 * English: silent first letters (« knee », « write », « Mnemosyne »), « ph/th/gh »,
 * « tion », the vowel pairs read as one sound (« neural » and « nural » meet),
 * the silent final « e ». No soft g: « get » and « gem » are spelled alike.
 */
function englishKey(x: string): string {
  return x.replace(/^(?:mn|kn|gn)/, 'n').replace(/^wr/, 'r')
    .replace(/ph/g, 'f').replace(/th/g, 't').replace(/gh/g, '').replace(/[st]ion/g, 'Sn').replace(/sh|ch/g, 'S')
    .replace(/qu/g, 'kw').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
    .replace(/ee|ea|ie|ei|ey/g, 'i').replace(/oo|ou|ue|ew|eu/g, 'u').replace(/ai|ay/g, 'e').replace(/oa|ow|au|aw/g, 'o')
    .replace(/y/g, 'i').replace(/w/g, 'v').replace(/h/g, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/([^aeiou])e$/, '$1');
}

/**
 * Spanish: « ch », « ll » read as « y », « qu », « gu » before e/i, the soft
 * c and g, « z » as « s », « v » as « b », the silent « h ». Spanish says its
 * final letters, so none is dropped.
 */
function spanishKey(x: string): string {
  return x.replace(/ch/g, 'C').replace(/ll/g, 'i').replace(/qu/g, 'k')
    .replace(/gu(?=[ei])/g, 'G').replace(/c(?=[ei])/g, 's').replace(/g(?=[ei])/g, 'j').replace(/G/g, 'g')
    .replace(/c/g, 'k').replace(/z/g, 's').replace(/x/g, 'ks').replace(/v/g, 'b').replace(/w/g, 'u').replace(/y/g, 'i').replace(/h/g, '')
    .replace(/(.)\1+/g, '$1');
}

/** French: the key the journal's sound-alikes were measured on (§23.3). */
function frenchKey(x: string): string {
  return x.replace(/^mn/, 'n') // « Mnémosyne » is said « némosine »
    .replace(/ph/g, 'f').replace(/th/g, 't').replace(/qu/g, 'k')
    // « gu » before e/i/y is a hard g (« sanguin »): held as « G » so the soft-g rule below leaves it.
    .replace(/gu(?=[eiy])/g, 'G')
    .replace(/c(?=[eiy])/g, 's').replace(/g(?=[eiy])/g, 'j').replace(/G/g, 'g').replace(/ck|cq|c|q/g, 'k')
    .replace(/x/g, 'ks').replace(/z/g, 's').replace(/y/g, 'i').replace(/w/g, 'v').replace(/h/g, '')
    .replace(/eau|au/g, 'o').replace(/ou/g, 'u').replace(/ai|ei/g, 'e')
    // Doubled letters first: « commits » and « comits » must meet before « om » is read as a nasal.
    .replace(/(.)\1+/g, '$1')
    .replace(/[ae][nm](?![aeiou])/g, 'A').replace(/o[nm](?![aeiou])/g, 'O').replace(/(?:i|u)[nm](?![aeiou])/g, 'I')
    // The silent final « e », then the silent final consonants (« classe » → « kla »).
    .replace(/e$/, '').replace(/[stdpx]+$/, '');
}

/** Levenshtein distance, stopped early past `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] ?? max + 1;
}

/** How far a span may sound from a name of this key length: nothing under 4, one under 6, two above (same first sound, see fixTranscript). */
export function allowed(len: number): number {
  return len < 4 ? -1 : len < 6 ? 1 : 2;
}

/**
 * The same, for an app's own words (§23.5), which have no route guard behind
 * them and are ordinary words (« veines », « squelette »): the exact sound
 * under 6, one under 8, two above. Measured on the 497 sentences of the
 * journal (2026-10-11 → 16): with `allowed`, « est caché » became « estomac »,
 * « verrais » « veines »; one off under 6, « cléeur » became « cœur ».
 */
export function allowedStrict(len: number): number {
  return len < 4 ? -1 : len < 6 ? 0 : len < 8 ? 1 : 2;
}

/**
 * Words that carry grammar, not a name: a span of several words that is only
 * these, or ends on one, is never a garble (« ce que les », « ciel est »,
 * « système sans »). A span may START on one: « à classe » is Atlas.
 */
const GRAMMAR = new Set([
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'de', 'du', 'd', 'au', 'aux', 'a', 'et', 'est', 'ou', 'que', 'qu', 'qui',
  'ce', 'ces', 'cet', 'cette', 'se', 'sa', 'son', 'ses', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'il', 'ils', 'elle',
  'elles', 'on', 'nous', 'vous', 'je', 'j', 'tu', 'me', 'te', 'lui', 'leur', 'y', 'en', 'ne', 'n', 'pas', 'sans', 'dans',
  'sur', 'sous', 'pour', 'par', 'avec', 'comme', 'mais', 'donc', 'car', 'si', 'tres',
  'the', 'an', 'of', 'to', 'in', 'at', 'for', 'and', 'or', 'is', 'are', 'be', 'it', 'its', 'this', 'that', 'with', 'as', 'by', 'from',
  'el', 'los', 'las', 'una', 'unos', 'unas', 'del', 'al', 'o', 'es', 'lo', 'por', 'para', 'con', 'su', 'sus', 'mi', 'mis',
]);

export interface Entry { name: string; folded: string; key: string; lang: string }

/** The vocabulary, keyed once in `lang`: names with a usable sound key, each once. */
export function vocabularyOf(names: readonly string[], lang = 'fr'): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const folded = fold(name);
    if (!name || seen.has(folded)) continue;
    seen.add(folded);
    const key = phoneticKey(name, lang);
    if (key.length >= 4) out.push({ name, folded, key, lang });
  }
  return out;
}

/** Names of the product the orb hears about even when no window carries them. */
export const PRODUCT_NAMES = ['Mnemosyne', 'Mnemosyne OS', 'Claude Code', 'IDE Timeline', 'commits'] as const;

/**
 * Every span of one to three words that sounds like a name of the vocabulary,
 * replaced by that name; at each place the closest span wins (the longest on
 * a tie). A name already spelled right is left alone, and so are the words
 * around it. The same letters with other word breaks (« split shift »,
 * « ClaudeCode ») are a garble at distance 0, brought back like any other.
 * A tie between two names corrects nothing.
 */
export function fixTranscript(text: string, vocab: readonly Entry[], opts: { strict?: boolean } = {}): { text: string; fixes: TranscriptFix[] } {
  const tolerance = opts.strict ? allowedStrict : allowed;
  // The span is keyed in each name's language (two open apps may declare different ones).
  const lang = vocab[0]?.lang ?? 'fr';
  const tokens = [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)].map(m => ({ word: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  // Spelled right = the same words, not only the same letters (see foldWords).
  const names = new Set(vocab.map(e => foldWords(e.name)));
  const fixes: TranscriptFix[] = [];
  const edits: Array<{ start: number; end: number; to: string }> = [];
  const run: FixRun = { text, vocab, tolerance, lang, tokens, names };
  let i = 0;
  while (i < tokens.length) {
    const pick = pickAt(run, i);
    // A name already spelled right: its words are passed, never corrected.
    if (typeof pick === 'number') { i += pick; continue; }
    if (pick) {
      edits.push({ start: pick.start, end: pick.end, to: pick.to });
      fixes.push({ from: pick.said, to: pick.to });
      i += pick.w;
      continue;
    }
    i++;
  }
  let out = text;
  for (const e of [...edits].reverse()) out = out.slice(0, e.start) + e.to + out.slice(e.end);
  return { text: out, fixes };
}

type Token = { word: string; start: number; end: number };

/** What one correction pass reads: the sentence, its words, the vocabulary and how far a name may sound. */
interface FixRun {
  text: string;
  vocab: readonly Entry[];
  tolerance: (len: number) => number;
  lang: string;
  tokens: Token[];
  names: Set<string>;
}

type SpanPick = { w: number; start: number; end: number; said: string; to: string; d: number };

/**
 * The correction at word `i`: the closest span of three, two or one words
 * that sounds like a name, or null. A number when a span IS a name spelled
 * right: that many words are passed untouched.
 */
function pickAt(run: FixRun, i: number): SpanPick | number | null {
  const { text, tokens, lang } = run;
  let pick: SpanPick | null = null;
  for (let w = Math.min(3, tokens.length - i); w >= 1; w--) {
    const span = tokens.slice(i, i + w);
    const first = span[0];
    const last = span[span.length - 1];
    if (!first || !last) continue;
    const said = text.slice(first.start, last.end);
    if (run.names.has(foldWords(said))) return w;
    if (w > 1 && spanIsNoGarble(run, span, last)) continue;
    const key = phoneticKey(said, lang);
    if (key.length < 4) continue;
    // Every word of a longer span must carry sound: « player et » sounds like « player »,
    // and swallowing the « et » would rewrite a sentence for nothing.
    if (w > 1 && span.some((_, k) => phoneticKey(span.filter((__, j) => j !== k).map(t => t.word).join(' '), lang) === key)) continue;
    const { best, bestD, tie } = closestName(run, said, key);
    // The closest span at this place: « Système Sanga » (one sound off) beats « Système Sanga en » (two).
    if (best && !tie && (!pick || bestD < pick.d)) pick = { w, start: first.start, end: last.end, said, to: best.name, d: bestD };
  }
  return pick;
}

/** A span of several words that cannot be a garbled name: it holds one spelled right, crosses a pause, or is grammar. */
function spanIsNoGarble(run: FixRun, span: Token[], last: Token): boolean {
  const { text, names } = run;
  const w = span.length;
  // A span holding a name already spelled right is that name plus a word, not a garble:
  // « système sanguin en » must not swallow its « en ».
  let holdsName = false;
  for (let a = 0; a < w && !holdsName; a++) {
    for (let b = a; b < w && !holdsName; b++) {
      const sa = span[a];
      const sb = span[b];
      if (sa && sb && (a > 0 || b < w - 1) && names.has(foldWords(text.slice(sa.start, sb.end)))) holdsName = true;
    }
  }
  if (holdsName) return true;
  // Never across a pause: « dirais, tiens » is two thoughts, not one name.
  if (span.some((t, k) => k > 0 && !/^\s+$/.test(text.slice((span[k - 1] ?? t).end, t.start)))) return true;
  if (GRAMMAR.has(fold(last.word)) || span.every(t => GRAMMAR.has(fold(t.word)))) return true;
  return false;
}

/** The name of the vocabulary closest in sound to the span, its distance, and whether another name ties with it. */
function closestName(run: FixRun, said: string, key: string): { best: Entry | null; bestD: number; tie: boolean } {
  const keys = new Map<string, string>([[run.lang, key]]);
  const keyIn = (l: string): string => {
    let k = keys.get(l);
    if (k === undefined) { k = phoneticKey(said, l); keys.set(l, k); }
    return k;
  };
  let best: Entry | null = null;
  let bestD = Infinity;
  let tie = false;
  for (const e of run.vocab) {
    const max = run.tolerance(e.key.length);
    // The first sound is the one Whisper keeps (« à classe »/Atlas, « Nemozyme »/Mnemosyne, « Sangha »/sanguin);
    // a different start is another word: « tourner » is not « urinaire ».
    const spanKey = keyIn(e.lang);
    if (max < 0 || e.key[0] !== spanKey[0]) continue;
    const d = distance(spanKey, e.key, max);
    if (d > max) continue;
    if (d < bestD) { best = e; bestD = d; tie = false; } else if (d === bestD && best?.folded !== e.folded) tie = true;
  }
  return { best, bestD, tie };
}

/** What the router would do with a sentence: answer it as a question, or act on it. */
export interface RouteOf { kind: string; acts: boolean }

/**
 * The corrected sentence when correcting it changes what the orb does, else
 * null (keep what Whisper wrote). « Changes what it does » = the sentence was
 * going to be answered as a question and, corrected, it opens, drives or asks
 * an app something.
 */
export function correctForRouting(
  text: string, vocab: readonly Entry[], routeOf: (s: string) => RouteOf,
): { text: string; fixes: TranscriptFix[] } | null {
  const fixed = fixTranscript(text, vocab);
  if (fixed.fixes.length === 0) return null;
  const before = routeOf(text);
  if (before.kind !== 'ask' || before.acts) return null;
  const after = routeOf(fixed.text);
  return after.kind !== 'ask' || after.acts ? fixed : null;
}

// ── An app's own words (§23.5) ───────────────────────────────────────────────

/** At most this many words an app declares; past it the corrector corrects at random. */
export const APP_VOCABULARY_MAX = 80;
const APP_WORD_MAX = 40;

/**
 * The words a cartridge declares for the corrector, in its manifest:
 *
 *   "voiceVocabulary": { "fr": ["système digestif", "vue éclatée", …], "en": [...], "es": [...] }
 *
 * In `lang`, else in English, else none. These are the names of what the app
 * shows (systems, organs, views), the words Whisper does not know and the app
 * needs said right. Never sent to Whisper as hotwords: every word there is one
 * it can write over silence.
 */
export function voiceVocabularyFromManifest(manifest: unknown, lang: string): string[] {
  return voiceVocabularyOf(manifest, lang).words;
}

/** The same, with the language the words are in (the app's, or English when it falls back): their sounds are keyed in it. */
export function voiceVocabularyOf(manifest: unknown, lang: string): { lang: string; words: string[] } {
  const own = lang.slice(0, 2).toLowerCase();
  const vv = manifest && typeof manifest === 'object' ? (manifest as { voiceVocabulary?: unknown }).voiceVocabulary : undefined;
  if (!vv || typeof vv !== 'object') return { lang: own, words: [] };
  const pick = (code: string): string[] => {
    const list = (vv as Record<string, unknown>)[code];
    if (!Array.isArray(list)) return [];
    const words = list
      .filter((w): w is string => typeof w === 'string' && w.trim().length > 0 && w.trim().length <= APP_WORD_MAX)
      .map((w) => w.trim());
    return [...new Set(words)].slice(0, APP_VOCABULARY_MAX);
  };
  const mine = pick(own);
  return mine.length ? { lang: own, words: mine } : { lang: 'en', words: pick('en') };
}

/**
 * The words of a sentence that goes to an app, brought back to that app's own
 * words. Used ONLY when the sentence already goes to an app (`route` gives a
 * drive), with the words of that app (or of the open apps when the drive names
 * none), and kept only when the corrected sentence still goes to the SAME app:
 * the correction cleans what the app receives, it never changes where it goes.
 */
export function correctForApp(
  text: string,
  route: (s: string) => { appId?: string } | null,
  vocabOf: (appId: string | undefined) => readonly Entry[],
): { text: string; fixes: TranscriptFix[]; appId?: string } | null {
  const before = route(text);
  if (!before) return null;
  const vocab = vocabOf(before.appId);
  if (!vocab.length) return null;
  const fixed = fixTranscript(text, vocab, { strict: true });
  if (!fixed.fixes.length) return null;
  const after = route(fixed.text);
  if (!after || after.appId !== before.appId) return null;
  return before.appId ? { ...fixed, appId: before.appId } : fixed;
}
