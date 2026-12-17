// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sttCorrections — post-processing for speech-to-text transcripts.
 *
 * Whisper (esp. smaller models) has three recurring failure modes this fixes:
 *   1. Hallucinated phantom phrases on silence/noise ("Sous-titres … Amara.org",
 *      "Thanks for watching") — dropped so a stray sound isn't a fake sentence.
 *   2. Repetition loops ("je je je je…") — collapsed; and a restart at the
 *      start of the sentence (« ouvre, ouvre Atlas ») — dropped, see dropRestart.
 *   3. Consistently mis-heard names/jargon — fixed by a user-editable
 *      "heard → correct" map (the input-side counterpart to the TTS
 *      pronunciation lexicon, which only shapes OUTPUT).
 *
 * Applied to every transcript (∞ assistant + chat dictation) in the renderer.
 */

/** Distinctive multi-word phrases Whisper invents on non-speech. Kept SPECIFIC
 *  (their exact phantom form, never a greedy tail or a single common word) so a
 *  real sentence that starts similarly ("merci d'avoir regardé, on se retrouve…")
 *  is never dropped. Matched case-insensitively; embedded matches are stripped. */
const HALLUCINATIONS: RegExp[] = [
  /sous-?titr(?:es|age)\s+réalisés?\s+par\s+la\s+communauté\s+d['’]amara\.org/gi,
  /sous-?titres?\s+par\s+amara\.org/gi,
  // « Sous-titrage ST' 501 » — a TV subtitle credit Whisper writes on silence
  // or room noise (heard twice by the orb on 2026-10-04, 22:59 and 23:43).
  /sous-?titrage\s+st['’]?\s*\d+/gi,
  // Canadian-French subtitle credit — Whisper's single most common FR
  // hallucination on silence/near-silence. Radio-Canada spelled with a hyphen
  // OR a space ([\s-]).
  /sous-?titr(?:age|es)\s*:?\s*(?:de\s+la\s+)?société\s+radio[\s-]?canada/gi,
  /sous-?titr(?:age|es)\s+(?:par\s+)?radio[\s-]?canada/gi,
  /merci\s+d['’]avoir\s+regardé\s+(?:cette|la|ma)\s+vidéo/gi,
  /n['’]oubliez\s+pas\s+de\s+vous\s+abonner/gi,
  /abonnez-vous\s+à\s+(?:la|ma|notre)\s+chaîne/gi,
  /subtitles?\s+by\s+the\s+amara\.org\s+community/gi,
  /thank(?:s| you)\s+for\s+watching(?:\s+(?:this|the|my)\s+video)?/gi,
  /(?:don['’]t\s+forget\s+to\s+|please\s+)subscribe/gi,
  /gracias\s+por\s+ver(?:\s+(?:el|este)\s+vídeo)?/gi,
  /subtítulos?\s+realizados?\s+por\s+la\s+comunidad\s+de\s+amara\.org/gi,
  /soustitreur\.com/gi,
];

/** Phantoms that are phantoms only as the WHOLE utterance: a word a real
 *  sentence uses (« le sous-titrage du film »), so it can't join HALLUCINATIONS,
 *  which strips embedded matches. « Sous-titrage » alone, once or repeated with
 *  nothing else, is Whisper on silence: 1 to 4 copies in the orb's turns of
 *  2026-10-14, each answered « souci de micro ? ». The repeat in the pattern
 *  also covers dropRestart, which folds « Sous-titrage Sous-titrage » to one. */
const WHOLE_UTTERANCE_PHANTOMS: RegExp[] = [
  /^[\s.…,;:!?]*(?:sous-?titrage[\s.…,;:!?]*)+$/i,
];

/** Letters/digits only — to tell "essentially empty" from real content. */
function alnum(s: string): string { return s.replace(/[^\p{L}\p{N}]/gu, ''); }

/** Escape a user string for use inside a RegExp. */
function escapeRe(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// ── User "heard → correct" map (persisted) ──────────────────────────────────────
export const STT_CORRECTIONS_KEY = 'mnemo:stt_corrections';

export function readSttCorrections(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(STT_CORRECTIONS_KEY) || '{}') as Record<string, string>; }
  catch { return {}; }
}
export function writeSttCorrections(map: Record<string, string>): void {
  try { localStorage.setItem(STT_CORRECTIONS_KEY, JSON.stringify(map)); } catch { /* ignore */ }
}

// ── User phantoms: phrases ignored when they are the WHOLE utterance (persisted) ─
export const STT_PHANTOMS_KEY = 'mnemo:stt_phantoms';

/** A phantom as entered, without its edge spaces and punctuation; '' when nothing is left. */
function phantomCore(s: string): string {
  return s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/** Keep only usable entries: a blank or punctuation-only one would make `^…$` catch empty or any text. */
function usablePhantoms(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.filter((p): p is string => typeof p === 'string' && alnum(p).length > 0);
}

export function readSttPhantoms(): string[] {
  try { return usablePhantoms(JSON.parse(localStorage.getItem(STT_PHANTOMS_KEY) || '[]')); }
  catch (e) { console.warn('[stt] phantoms unreadable, none applied:', e); return []; }
}
export function writeSttPhantoms(list: string[]): void {
  try { localStorage.setItem(STT_PHANTOMS_KEY, JSON.stringify(usablePhantoms(list.map((p) => p.trim())))); }
  catch (e) { console.warn('[stt] phantoms not saved:', e); }
}

/**
 * The user's phantom as a whole-utterance pattern: one copy or more, spaces and
 * punctuation around, case-insensitive. NEVER stripped from inside a sentence:
 * a person may declare an ordinary word, and every real sentence holding it
 * would vanish without a word.
 */
function userPhantomRe(phantom: string): RegExp {
  const core = phantomCore(phantom.trim());
  const body = escapeRe(core).replace(/\s+/g, '\\s+');
  return new RegExp(`^[\\s.…,;:!?]*(?:${body}[\\s.…,;:!?]*)+$`, 'iu');
}

/**
 * Clean a raw transcript: drop phantom hallucinations, collapse repetition,
 * apply the user's heard→correct map. Returns '' when the whole thing was a
 * hallucination (callers treat that like no-speech).
 */
export function cleanTranscript(
  text: string,
  corrections: Record<string, string> = readSttCorrections(),
  phantoms: string[] = readSttPhantoms(),
): string {
  let t = text.trim();
  if (!t) return '';

  // 1. Strip known phantom phrases. If nothing meaningful remains, it was noise.
  let stripped = t;
  for (const re of HALLUCINATIONS) stripped = stripped.replace(re, ' ');
  if (alnum(stripped).length < 2) return '';
  if (WHOLE_UTTERANCE_PHANTOMS.some((re) => re.test(stripped.trim()))) return '';
  for (const p of usablePhantoms(phantoms)) if (userPhantomRe(p).test(stripped.trim())) return '';
  t = stripped.replace(/\s+/g, ' ').trim();

  // 2. Collapse an immediately-repeated word (3+ times → once): "je je je" loops.
  t = t.replace(/\b(\p{L}+)(?:\s+\1\b){2,}/giu, '$1');

  // 2b. Collapse an immediately-repeated MULTI-word phrase ("pour publier pour
  //     publier" → "pour publier"). 2+ words only, so a legit single doubling
  //     ("très très bien") is untouched. A safety net for any residual streaming
  //     repetition (the sidecar's LocalAgreement already prevents most).
  t = t.replace(/\b(\p{L}+(?:\s+\p{L}+)+)\s+\1\b/giu, '$1');

  // 3. User corrections (heard phrase → correct), longest key first so a longer
  //    phrase wins over a substring of it.
  for (const [heard, correct] of Object.entries(corrections).sort((a, b) => b[0].length - a[0].length)) {
    if (!heard.trim() || !correct.trim()) continue;
    t = t.replace(new RegExp(`\\b${escapeRe(heard.trim())}\\b`, 'gi'), correct);
  }

  // 4. A restart at the start of the sentence (after the corrections, so a
  //    misheard name fixed by the map can match its other copy).
  t = dropRestart(t.replace(/\s+/g, ' ').trim());

  return t.replace(/\s+/g, ' ').trim();
}

// ── Restarts: « demande à Hermes de, demande à Hermes de faire X » ──────────────

/**
 * Words a person doubles ON PURPOSE (« très, très bien », « non, non »,
 * « encore plus, encore plus fort » — that last one is a real sentence of the
 * orb's journal, 2026-10-14). A repeated run made only of them is emphasis and
 * stays. Compared folded (lowercase, no accents).
 */
const EMPHASIS_WORDS = new Set([
  'tres', 'trop', 'vraiment', 'encore', 'plus', 'moins', 'bien', 'beaucoup', 'super', 'tellement', 'si',
  'oui', 'ouais', 'non', 'vite', 'tout', 'toujours', 'jamais', 'bon', 'allez', 'merci', 'bravo', 'chut', 'coucou',
  'ah', 'oh', 'eh', 'he', 'hein', 'bah', 'ben', 'hop', 'bye',
  'very', 'really', 'so', 'too', 'much', 'more', 'no', 'yes', 'yeah', 'yep', 'nope', 'ok', 'okay', 'please',
  'hey', 'wow', 'go', 'now', 'again', 'never', 'ever', 'well', 'thanks',
  'muy', 'mucho', 'mas', 'ya', 'vale', 'bueno', 'venga', 'gracias', 'nunca', 'siempre', 'claro', 'rapido',
]);

/** A token of a transcript: its folded form and where it sits in the text. */
interface Token { word: string; start: number; end: number }

const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** The word runs of a text. Apostrophes and hyphens separate (« crée-moi » is « crée » + « moi »). */
function tokensOf(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const start = m.index ?? 0;
    out.push({ word: fold(m[0]), start, end: start + m[0].length });
  }
  return out;
}

/** Longest run checked, in words: a restart is a few words, never a paragraph. */
const RESTART_MAX_WORDS = 8;

/**
 * Drop the restarted copies at token `s`: the run tokens[s..s+n) said again
 * right after itself, once or more. The LAST copy stays (it is the one the
 * rest of the sentence follows). Null when nothing at `s` is a restart.
 */
function restartAt(text: string, tokens: Token[], s: number): string | null {
  const head = tokens[s];
  if (!head) return null;
  for (let n = Math.min(RESTART_MAX_WORDS, Math.floor((tokens.length - s) / 2)); n >= 1; n--) {
    const run = tokens.slice(s, s + n).map((t) => t.word);
    // Emphasis said twice (« très, très », « encore plus, encore plus ») is meant.
    if (run.every((w) => EMPHASIS_WORDS.has(w))) continue;
    let copies = 1;
    while (s + n * (copies + 1) <= tokens.length
      && run.every((w, i) => tokens[s + n * copies + i]?.word === w)) copies++;
    if (copies < 2) continue;
    // One word said twice is a stutter only across a pause (« Crée, crée-moi »):
    // « nous nous sommes », « vous vous trompez » are French.
    if (n === 1 && !/[,.;:!?…]/.test(text.slice(head.end, tokens[s + 1]?.start ?? head.end))) continue;
    const kept = tokens[s + n * (copies - 1)];
    if (!kept) continue;
    return text.slice(0, head.start) + text.slice(kept.start);
  }
  return null;
}

/**
 * A sentence restarted at its START, the copy left in by a stutter or by the
 * engine: « demande à Hermes de, demande à Hermes de faire X », « ouvre, ouvre
 * Atlas et fais tourner le cœur », « Irina, fais, fais tourner le cœur ». The
 * doubled start broke the router, which reads the first words (doc 121): the
 * name was no longer first, the verb was no longer first, and the sentence
 * went to the chat as a question — whose model then asked to say it again.
 *
 * Only at the start (or right after one leading word and a comma, the name or
 * « Bon, »): the routing reads there, and a doubling in the middle of a
 * sentence is far more often meant (« encore plus, encore plus fort »). Never
 * a run of emphasis words, and one word only across a pause.
 */
export function dropRestart(text: string): string {
  let t = text;
  for (let pass = 0; pass < 4; pass++) {
    const tokens = tokensOf(t);
    const [first, second] = tokens;
    let next = restartAt(t, tokens, 0);
    if (next === null && first && second && /,/.test(t.slice(first.end, second.start))) next = restartAt(t, tokens, 1);
    if (next === null) break;
    t = next;
  }
  // « Crée, crée-moi » kept the second copy's lowercase: the sentence still starts with a capital.
  if (t !== text && /^\p{Lu}/u.test(text)) t = t.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  return t;
}

/**
 * The text of a transcription answer, or a THROW when the engine refused.
 *
 * A refusal must never read as silence: returning '' turned a crashed engine
 * (or a refused cloud key) into "no speech", and the orb went idle without a
 * word — the field report of 2026-09-30. An answer with `success` and no text
 * IS silence, and gives ''.
 */
export function transcriptOrThrow(r: { success?: boolean; text?: string; error?: string } | null | undefined): string {
  return transcriptPairOrThrow(r).text;
}

/** One transcript, both sides: the engine's own words, and what goes on to the router. */
export interface TranscriptPair { raw: string; text: string }

/** transcriptOrThrow, keeping the engine's words next to the cleaned ones (for the journal). */
export function transcriptPairOrThrow(r: { success?: boolean; text?: string; error?: string } | null | undefined): TranscriptPair {
  if (r && !r.success) throw new Error(r.error || 'transcription-failed');
  const raw = (r?.success && r.text) ? r.text : '';
  return { raw, text: raw ? cleanTranscript(raw) : '' };
}

/**
 * The journal line of one heard sentence. `heard=` is what goes on, as it
 * always was; when the cleaning changed it, the engine's own words follow as
 * `raw heard=`, so a removed restart can be checked against what was said.
 * Both sit inside `heard=«…»`, the form the bug report hides (errorSnapshot).
 */
export function heardLine(engine: string, model: string, pair: TranscriptPair): string {
  const raw = pair.raw.replace(/\s+/g, ' ').trim();
  const line = `[listen] engine=${engine} model=${model} heard=«${pair.text.slice(0, 300)}»`;
  return raw && raw !== pair.text ? `${line} raw heard=«${raw.slice(0, 300)}»` : line;
}
