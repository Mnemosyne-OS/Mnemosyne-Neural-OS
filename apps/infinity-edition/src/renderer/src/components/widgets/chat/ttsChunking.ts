// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ttsChunking — the TEXT side of read-aloud: how a reply is cleaned, cut into
 * speakable pieces, and how much air follows each piece.
 *
 * Pure string/array work: no React, no AudioContext, no window.mnemo. Split out
 * of useTextToSpeech so the chunking rules (which carry most of the tuning and
 * all of the parsing edge cases) can be read and tested without the audio
 * plumbing around them. Every name here is re-exported by useTextToSpeech, so
 * existing importers are untouched.
 */
import type { OwnedFloats } from '../../../../../shared/lib/ownedBuffer';

/**
 * Deliberate breath appended after each synthesized chunk. Chunks break on
 * sentence/clause boundaries — and in the voice assistant each pushed sentence
 * is its own chunk — so this marks the end of every one with a CONSISTENT
 * pause. A full stop (. ! ? …) gets a longer breath than a clause boundary
 * (, ; :), the way a reader lingers more at the end of a sentence. The
 * sample-accurate scheduler starts the next chunk after this tail, so the gap
 * is honored exactly. Tunable by ear.
 */
const CLAUSE_GAP_MS = 180;        // , ; : or no terminal punctuation
const FULL_STOP_SCALE = 1.5;      // . ! → 50% more air after a full sentence
const QUESTION_SCALE = 1.8;       // ? hangs: a question is offered, then it waits
const SUSPENSION_SCALE = 2;       // … IS the pause — the ellipsis is the whole point

/**
 * ...and how the NEXT chunk bends that pause. Terminal punctuation alone cannot
 * tell a rhetorical break from a mechanical one: an over-long sentence cut at a
 * comma got the same 180 ms hole as a real clause boundary, mid-thought. These
 * two scales read one step ahead.
 */
const RUN_ON_SCALE = 0.5;         // budget cut inside a clause → barely a breath
const CONNECTIVE_SCALE = 0.75;    // next sentence continues the thought, not a new topic

/** Discourse connectors (FR/EN/ES) opening a sentence that leans on the previous
 *  one. A reader gives these less air than the start of a new idea. */
const CONNECTIVE_RE = /^(?:mais|donc|alors|or|puis|ensuite|et|car|pourtant|d'ailleurs|but|so|then|and|yet|because|however|besides|pero|entonces|luego|además|porque)\b/i;

/**
 * The ONE reading of a seam, shared by everything that shapes delivery: what
 * this chunk ends on, and what the next one opens with. Split out so the pause
 * (below) and the per-chunk expressivity (further below) can never drift into
 * two different opinions about the same boundary.
 *
 * `next` is optional: in the streaming (∞ assistant) path the following
 * sentence often does not exist yet at synthesis time, and an unknown neighbour
 * simply falls back to what the punctuation alone says.
 */
type SeamKind = 'suspension' | 'question' | 'exclamation' | 'period' | 'plain';

function readSeam(text: string, next?: string): {
  kind: SeamKind; scale: number; runOn: boolean; connective: boolean;
} {
  const last = text.replace(/["'”»)\]]+$/, '').trimEnd().slice(-1); // ignore trailing quotes/brackets
  const head = next?.trimStart() ?? '';
  // A lowercase LETTER opening the next chunk means the writer did not stop
  // here. Digits and symbols are excluded: they are "lowercase" to toLowerCase
  // but say nothing about the sentence flow.
  const lowerNext = /\p{Ll}/u.test(head.charAt(0));
  // 🪤 An ellipsis followed by a lowercase word is an ENUMERATION, not a trailing
  // hang: "Piper, XTTS… sont tous locaux" must not get the beat — and the loosened
  // delivery — that "Enfin, si tout va bien…" earns. Demoted to no punctuation at
  // all, which then reads as the mid-clause continuation it actually is.
  const kind: SeamKind = last === '…' ? (lowerNext ? 'plain' : 'suspension')
    : last === '?' ? 'question'
    : last === '!' ? 'exclamation'
    : last === '.' ? 'period'
    : 'plain';
  const scale = kind === 'suspension' ? SUSPENSION_SCALE
    : kind === 'question' ? QUESTION_SCALE
    : kind === 'exclamation' || kind === 'period' ? FULL_STOP_SCALE
    : 1;
  // No terminal punctuation + a lowercase continuation = the seam was imposed
  // by the chunk budget, not by the writer.
  const runOn = kind === 'plain' && lowerNext;
  // A connector never cancels a hang: ? and … exist to hold the listener, and
  // "Vraiment ? Mais..." must keep the beat the question opened.
  const hangs = kind === 'question' || kind === 'suspension';
  return { kind, scale, runOn, connective: !runOn && !hangs && CONNECTIVE_RE.test(head) };
}

/**
 * Pause (ms) that should follow a chunk, from its terminal punctuation and —
 * when known — from what the next chunk opens with.
 *
 * `baseMs` is CLAUSE_GAP_MS unless the caller overrides it: every scale below is
 * relative, so one number moves the whole rhythm without changing its shape.
 * That is what makes an ear session possible at all — the alternative is
 * rebuilding between takes.
 *
 * ⚠️ This is only OUR silence. What a listener hears between two sentences is
 * this pause PLUS whatever the engine's own trailing padding survived
 * trimSilence — and on an engine whose "silence" sits above that threshold,
 * nothing is cut and the two stack. The chunk trace in useTextToSpeech prints
 * both numbers side by side for that reason.
 *
 * Ear knobs, one line each: CLAUSE_GAP_MS, FULL_STOP_SCALE, QUESTION_SCALE,
 * SUSPENSION_SCALE, RUN_ON_SCALE, CONNECTIVE_SCALE.
 */
export function gapMsForChunk(text: string, next?: string, baseMs = CLAUSE_GAP_MS): number {
  const { scale, runOn, connective } = readSeam(text, next);
  const nextScale = runOn ? RUN_ON_SCALE : connective ? CONNECTIVE_SCALE : 1;
  return Math.round(baseMs * scale * nextScale);
}

/** The shipped breath, exported so a caller can offer it as the default. */
export const DEFAULT_BREATH_MS = CLAUSE_GAP_MS;

// Ear knobs for expressivityForChunk, one line each.
const QUESTION_ANIM = 1.2;      // a question is offered — it lifts and loosens
const EXCLAMATION_ANIM = 1.3;   // ! is the one mark that asks for more energy
const SUSPENSION_ANIM = 1.25;   // … trails off: slower, less clipped
const RUN_ON_ANIM = 0.85;       // seam cut by the budget mid-clause — no false ending
const CONNECTIVE_ANIM = 0.95;   // the thought continues: hold the final drop back

/**
 * ...and how ANIMATED that chunk should be delivered, on the same reading.
 * 1 = the engine's own default delivery; above 1 = looser and more expressive,
 * below 1 = steadier and more matter-of-fact. Engine-neutral on purpose: the
 * renderer says how the sentence should land, main maps it onto whatever knob
 * the selected engine exposes (Chatterbox: `cfg_weight`, which runs the other
 * way round). An engine with no such knob ignores it.
 *
 * 🚨 Why not `exaggeration`, the knob literally named for this: it is BAKED
 * INTO THE VOICE CONDITIONING (`prepare_conditionals(audio_prompt_path,
 * exaggeration=...)`), so moving it per sentence re-conditions the clone — tens
 * of seconds, on EVERY sentence. `cfg_weight` and `temperature` are pure
 * generation parameters and cost nothing to vary. Per-chunk modulation must
 * therefore ride cfg_weight; exaggeration stays fixed (doc 31 §4ter).
 *
 * Only the seam AFTER the chunk is read: what a chunk OPENS with would need a
 * `prev` argument the streaming path cannot always supply.
 *
 * Ear knobs, one line each, just above.
 */
export function expressivityForChunk(text: string, next?: string): number {
  const { kind, runOn, connective } = readSeam(text, next);
  if (kind === 'exclamation') return EXCLAMATION_ANIM;
  if (kind === 'suspension') return SUSPENSION_ANIM;
  if (kind === 'question') return QUESTION_ANIM;
  if (runOn) return RUN_ON_ANIM;
  if (connective) return CONNECTIVE_ANIM;
  return 1;
}

/**
 * The chunk as a SYNTHESIZER should receive it — the LAST thing done to the text,
 * after every seam has been read.
 *
 * 🚨 `…` now survives stripMarkdown, because a character that is deleted before
 * chunking can never be read by anything downstream: the suspension beat the
 * pause table promises was unreachable for exactly that reason. But no engine
 * may pronounce it — XTTS says "points de suspension" out loud, which is why it
 * was being deleted in the first place. So the character is SPENT on the
 * analysis and removed here:
 *   • a trailing one becomes a real terminator — an engine handed no final
 *     punctuation trails off mid-contour (Chatterbox appends a '.' itself);
 *   • an internal one becomes the comma a reader hears there — which is also
 *     exactly what Chatterbox's own `punc_norm` rewrites it to.
 *
 * \U0001FAA4 `next` is what tells those two apart at the END of a chunk. An enumeration
 * ellipsis ("Piper, XTTS… sont tous locaux") normally never reaches here as a
 * chunk end — sentenceUnits refuses to split on one — but a budget cut can still
 * land on it, and closing that chunk with a full stop would give the engine a
 * falling contour and a capital restart in the middle of a clause. It gets the
 * comma instead, on the same reading the pause and the delivery use.
 */
export function speakableChunk(text: string, next?: string): string {
  const trailing = readSeam(text, next).kind === 'suspension' ? '.' : ',';
  return text
    .replace(/…(\s*["'”»)\]]*)\s*$/u, `${trailing}$1`)  // trailing → what the seam says it is
    .replace(/…/g, ',')                       // internal → the comma it stands for
    .replace(/,\s*,/g, ',')                       // "bon…, alors" must not double up
    .replace(/\s+([.,])/g, '$1')
    .trim();
}

/** Append `gapMs` of trailing silence (end-of-sentence/clause pause). */
export function withSentenceGap(samples: OwnedFloats, sampleRate: number, gapMs = CLAUSE_GAP_MS): OwnedFloats {
  const pad = Math.round(sampleRate * gapMs / 1000);
  if (pad <= 0) return samples;
  const out = new Float32Array(samples.length + pad);
  out.set(samples, 0); // trailing zeros = silence
  return out;
}

// ── Long-text chunking ──────────────────────────────────────────────────────────
// Per-engine chunk budgets (chars). Long messages are synthesized in sentence-
// bounded chunks played back-to-back: each chunk stays below every main-process
// cap (Piper 2000 / XTTS 1000 / ElevenLabs 5000) so nothing is ever truncated,
// and the next chunk is prefetched while the current one plays (gapless).
export const SYSTEM_CHUNK = 400;  // Chromium silently cuts very long utterances
export const PIPER_CHUNK = 600;
export const XTTS_CHUNK = 500;
export const ELEVEN_CHUNK = 1500;

/**
 * Tiny opener: replies usually start with a short sentence ("Bonjour !", "Bien
 * sûr."), so the voice starts in ~1-2 s instead of after a whole paragraph's
 * synthesis. The budget is held for TWO chunks before ramping — the second
 * synthesis must finish within the first chunk's playback — then grows ×1.5 per
 * chunk toward the engine's full budget.
 *
 * 🚨 This is what makes packed chunking affordable. Without it, "several
 * sentences per synthesis" and "audio starts quickly" are in direct conflict,
 * and the July 2026 move to one-sentence chunks resolved that conflict the
 * expensive way — by throwing away the engine's own paragraph prosody.
 */
export const FIRST_CHUNK = 60;

/** Below this a chunk is a stub, not a phrase — and a stub is what an
 *  autoregressive engine loses its alignment on. */
const CLAUSE_MIN_CHARS = 25;

/**
 * Split at CLAUSE boundaries only, never inside one, aiming for `target` chars.
 *
 * 🚨 Why this exists instead of splitForTts with a small budget. Measured
 * 2026-08-20: a budget of 40 characters made splitForTts fall through to WORD
 * cuts, and one 84-character fragment then made Chatterbox generate **34 seconds
 * of audio** — 850-odd speech tokens for a phrase worth five. An autoregressive
 * TTS handed a fragment with no grammatical end does not fail, it RAMBLES until
 * its own analyser forces an EOS, and a 50-second synthesis for one fragment
 * reads as the app being frozen. The listener's word was "bloqué".
 *
 * So the budget is a TARGET, never a cap: clauses accumulate until it is reached
 * and the seam always lands on punctuation a writer put there. A clause longer
 * than the target goes whole — being over budget costs a slower chunk, being
 * mid-clause costs the engine's grip on the text.
 */
export function splitAtClauses(text: string, target: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const out: string[] = [];
  let cur = '';
  for (const clause of trimmed.split(/(?<=[;:,])\s+/)) {
    // 🎭 This used to append FIRST and flush once the total passed the target,
    // which overshoots by a whole clause: a target of 90 on clauses of 60 and 90
    // emitted one chunk of 150. Measured on 2026-08-20 — chunks of 147-165 chars
    // meant 9-13 s of audio each, and on an engine at ~1.3x that is a 4-6 s wait
    // behind every one of them. Flushing BEFORE the overflow keeps chunks under
    // the target, which is the whole point of having one.
    if (cur && cur.length + 1 + clause.length > target) { out.push(cur); cur = ''; }
    cur = cur ? `${cur} ${clause}` : clause;
  }
  if (cur) {
    // A trailing stub joins the previous chunk rather than being spoken alone:
    // "et donc" on its own is both a prosodic restart and a runaway risk.
    if (out.length && cur.length < CLAUSE_MIN_CHARS) out[out.length - 1] += ` ${cur}`;
    else out.push(cur);
  }
  return out;
}

/** How many chunks may be synthesized ahead of the playhead. The synthesis
 *  chain stays sequential (one request in flight — local engines process one
 *  at a time anyway) but never idles between chunks, so the audio buffer
 *  GROWS over a long read (synthesis is faster than speech). ElevenLabs is
 *  bounded tighter because it bills per character: stopping early must not
 *  waste much paid synthesis. Local engines only waste watts → deeper buffer
 *  to absorb GPU-contention spikes. */
export const ELEVEN_LOOKAHEAD = 2;
export const LOCAL_LOOKAHEAD = 4;

/** Split into sentence-ish units. A terminator run (. ! ? …) only ends a unit
 *  when followed by whitespace or end-of-text — same rule as the voice
 *  assistant's takeSentence — so decimals ("1.0.2"), filenames ("chat.ts") and
 *  abbreviations never split mid-phrase. Newlines are boundaries too (list
 *  items often carry no punctuation). */
/** Split into sentence units, keeping their trailing whitespace. Exported for
 *  readerSpeech, which packs the same units but may NEVER fall back to a word cut. */
export function sentenceUnits(text: string): string[] {
  const units: string[] = [];
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === '\n') {
      units.push(text.slice(start, i + 1));
      start = i + 1;
      i += 1;
      continue;
    }
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') { i += 1; continue; }
    let j = i;
    while (j + 1 < text.length && '.!?…'.includes(text.charAt(j + 1))) j += 1; // eat ?!… runs
    const next = j + 1 < text.length ? text.charAt(j + 1) : '';
    if (next === '' || /\s/.test(next)) {
      let k = j + 1;
      while (k < text.length && /\s/.test(text.charAt(k))) k += 1; // keep trailing whitespace
      // \U0001FAA4 An ellipsis followed by a lowercase word stands for "etc." inside a
      // sentence — "Piper, XTTS… sont tous locaux" — and splitting there would
      // cut a clause in half, then hand the first half to the engine with a
      // terminator it never had. Same demotion readSeam makes for the pause.
      if (text.charAt(j) === '…' && /\p{Ll}/u.test(text.charAt(k))) { i = k; continue; }
      units.push(text.slice(start, k));
      start = k;
      i = k;
    } else {
      i = j + 1; // decimal / filename / abbreviation — not a boundary
    }
  }
  if (start < text.length) units.push(text.slice(start));
  return units;
}

/**
 * How fast the chunk budget grows after the opener.
 *
 * It is a bet on the engine: each chunk's synthesis must finish inside the
 * PREVIOUS chunk's playback, so the safe ramp is bounded by how far below 1 the
 * engine's realtime factor sits. 1.5 was chosen for XTTS (~0.5x realtime) and
 * has never been revisited for a faster engine — a faster one could reach its
 * full budget in fewer chunks, which is the same thing as reaching the
 * paragraph feel sooner. The synth trace reports that factor; this constant is
 * where the answer goes. Not tuned to a measurement nobody has taken.
 */
const CHUNK_RAMP = 1.5;

/**
 * Split text into speakable chunks at sentence boundaries — clause boundaries
 * (; : ,) then word boundaries only as last resorts for over-budget sentences,
 * so a seam always lands where a reader would pause anyway. The budget holds
 * `firstMaxLen` for the first TWO chunks, then ramps ×1.5 up to `maxLen`: a
 * small opener starts the audio fast, an equally small second chunk is ready
 * before the opener finishes playing, and the gradual growth keeps every
 * later chunk's synthesis time under the previous chunk's playback time on
 * slow engines (XTTS ≈ 0.5× realtime), so seams stay gapless.
 */
export function splitForTts(text: string, maxLen: number, firstMaxLen = maxLen): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const chunks: string[] = [];
  let cur = '';
  const capFor = () => Math.min(maxLen, Math.round(firstMaxLen * Math.pow(CHUNK_RAMP, Math.max(0, chunks.length - 1))));
  const flush = () => { const t = cur.trim(); if (t) chunks.push(t); cur = ''; };
  for (const unit of sentenceUnits(trimmed)) {
    if (unit.length > maxLen) {
      // One "sentence" longer than the whole budget (typically a long colon or
      // comma enumeration): cut at clause boundaries first, words only if a
      // single clause still overflows.
      flush();
      for (const clause of unit.split(/(?<=[;:,])\s+/)) {
        if (clause.length > maxLen) {
          for (const word of clause.split(/\s+/)) {
            if (!word) continue;
            if (cur && (cur.length + 1 + word.length) > capFor()) flush();
            cur = cur ? `${cur} ${word}` : word;
          }
          continue;
        }
        if (cur && (cur.length + 1 + clause.length) > capFor()) flush();
        cur = cur ? `${cur} ${clause}` : clause;
      }
      flush();
      continue;
    }
    if (cur && (cur.length + unit.length) > capFor()) flush();
    cur += unit;
  }
  flush();
  return chunks;
}

/** A sentence shorter than this is a fragment, not a breath group. Same value —
 *  and same reason — as MIN_SENTENCE in VoiceAssistant: "don't flush tiny
 *  fragments to TTS (choppy)". Read-aloud had no equivalent until now. */
const MIN_SENTENCE_CHARS = 14;

/**
 * Split into ONE chunk per sentence (over-long sentences fall back to clause/
 * word cuts, via splitForTts), fragments merged with their neighbour. Used for
 * whole-message read-aloud so the end-of-sentence breath lands after every real
 * sentence — the same feel as the ∞ assistant, which speaks one sentence per
 * push and already merges fragments through takeSentence's `min`. (splitForTts
 * packs several sentences per chunk, which only breathes at chunk seams.)
 */
export function splitSentencesForTts(text: string, maxLen: number): string[] {
  const out: string[] = [];
  for (const unit of sentenceUnits(text.trim())) {
    const s = unit.trim();
    if (!s) continue;
    // Breath grouping: a fragment ("Bien sûr.", "Voilà.") synthesized alone is
    // its own prosodic restart AND earns its own full-stop breath — the
    // choppiness MIN_SENTENCE already avoids in the ∞ assistant. Glue it to its
    // neighbour so the engine speaks the pair as one contour (it still sees the
    // period, so the internal pause is the engine's own, more natural than our
    // fixed tail). NEVER into the first chunk: that one ships alone so audio
    // starts as early as possible.
    const prev = out.length > 1 ? out[out.length - 1] ?? '' : '';
    const fragment = prev.length < MIN_SENTENCE_CHARS || s.length < MIN_SENTENCE_CHARS;
    if (prev && fragment && prev.length + 1 + s.length <= maxLen) {
      out[out.length - 1] = `${prev} ${s}`;
      continue;
    }
    out.push(...splitForTts(s, maxLen)); // one sentence → 1 chunk (or clause/word cuts if huge)
  }
  return out;
}

/** Strip markdown so the synthesizer doesn't read "asterisk asterisk", URLs, etc.
 *  Also makes retrieval citations speakable: URLs are dropped (unreadable
 *  aloud), bracketed references ([1], [2026-07-04], [notes/plan.md]) are
 *  dropped, file paths collapse to their file name, and file names are spoken
 *  as words ("strategie-logistique.md" → "strategie logistique"). */
export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')           // code fences
    .replace(/`([^`]+)`/g, '$1')               // inline code
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')     // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')   // links → text
    .replace(/https?:\/\/\S+/g, ' ')           // bare URLs — unreadable aloud
    // Bracketed references — citation markers [1], dates [2026-07-04], file
    // names [notes/plan.md]: dropped whole (never read aloud). Requires a digit
    // or a .extension inside, so a bracketed prose word ([sic]) survives.
    .replace(/\[[^\]]*(?:\d|\.\w{1,6})[^\]]*\]/g, ' ')
    // Paths → file name. Segments cannot contain spaces (or the rule would
    // swallow the word before the path) and the last segment must carry an
    // extension, so plain alternatives like "et/ou" are never touched.
    .replace(/(?:[A-Za-z]:)?(?:[\w.()-]+[\\/])+([\w.()-]+\.\w{1,6})\b/g, '$1')
    // File names → spoken words: split separators and camelCase, drop the extension.
    .replace(/\b([\w-]{2,})\.(md|txt|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|toml|ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|html|css|png|jpe?g|gif|svg|webp|mp3|mp4|wav)\b/gi,
      (_m, name: string) => name.replace(/[-_.]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'))
    .replace(/^#{1,6}\s+/gm, '')               // headings
    // Paired delimiters — guillemets « », quotes " " “ ”, parens ( ), brackets,
    // braces: engines (XTTS) VOCALIZE these ("guillemet", once per side). Drop
    // the characters, keep the enclosed words. Apostrophes (' ’) are left alone
    // so French contractions ("l'IA") survive.
    .replace(/[«»"“”()[\]{}]/g, ' ')
    .replace(/[*_~>#•-]{1,}/g, ' ')            // emphasis / bullets / quotes
    .replace(/[—–]/g, ', ')                     // em/en dash → comma (not spoken as "tiret")
    // "..." → the single ellipsis character. 🚨 Both used to be DESTROYED here
    // ("…" → space, "..." → "."), which silently made the whole suspension branch
    // of gapMsForChunk/expressivityForChunk dead code — a documented beat that
    // could not fire. The character now survives the clean-up and is spent by
    // the seam reading; speakableChunk removes it just before synthesis, so no
    // engine ever pronounces it.
    .replace(/\.{2,}/g, '…')
    .replace(/\s+([.,!?;:…])/g, '$1')          // no space before punctuation
    .replace(/\s{2,}/g, ' ')
    .trim();
}
