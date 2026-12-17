// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * readerSpeech — how one unit of a cartridge's text becomes one piece of audio.
 *
 * The boundary this draws: **the cartridge chooses the words, the host chooses
 * the delivery.** A cartridge hands over a unit of text and gets back audio; how
 * that unit is cut, pronounced, animated and spaced is the host's business, and
 * it is the SAME brain the chat reads with (ttsChunking + ttsAudio).
 *
 * 🚨 Before this existed, MnemoReader had none of it. It sent one raw unit per
 * request and played the engine's output as-is, which cost it, silently:
 *   • the CLAUSE-safe cut — its own splitter fell back to word cuts, and a
 *     fragment with no grammatical end makes an autoregressive engine ramble
 *     (84 characters measured 34 s of audio);
 *   • `…` — XTTS pronounces it "points de suspension" out loud;
 *   • the pronunciation lexicon, which is documented as applying to every engine
 *     and was reaching one surface only;
 *   • the breath between sentences — book text was queued back-to-back with no
 *     pause at all, on top of whatever untrimmed padding the engine left;
 *   • the edge trim + fade, so every seam could click.
 *
 * Everything here is the chat's, called in the chat's order. Nothing is a second
 * implementation — that is the whole point of the file.
 */
import { applyLexicon, readBreathMs } from '../../components/widgets/chat/ttsPreferences';
import { localChunkChars, readLocalExaggeration } from '../../components/widgets/chat/localTtsEngines';
import {
  sentenceUnits, splitAtClauses, splitForTts,
  speakableChunk, expressivityForChunk, gapMsForChunk, withSentenceGap,
} from '../../components/widgets/chat/ttsChunking';
import { decodePcm, trimSilence, fadeEdges } from '../../components/widgets/chat/ttsAudio';
import { bytesToBase64 } from '../../lib/utf8Base64';

export interface UnitSpeechRequest {
  engine: string;
  /** The unit as the cartridge wrote it (a sentence, or a few merged ones). */
  text: string;
  /** What will be spoken NEXT, when the cartridge knows it — it tells a real
   *  sentence end from a seam the budget cut, for both the pause and the delivery. */
  next?: string;
  voice: string;
  speed: number;
  /** Optional named clone id from voiceLibrary (`speakers/<name>.wav`, qwen3 only). */
  clone?: string;
}

export type UnitSpeechResult =
  | { success: true; pcmBase64: string; sampleRate: number; pieces: number }
  | { success: false; error: string };

/** Float32 samples → base64 s16le, the format every cartridge already decodes. */
function encodePcm(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(i * 2, s < 0 ? s * 32768 : s * 32767, true);
  }
  // A minute of audio is ~2.6 MB of bytes here: the shared encoder builds it in blocks.
  return bytesToBase64(bytes);
}

/**
 * How far over the engine's budget one clause may go rather than be cut inside.
 *
 * 🚨 Both directions fail, so this is where the two are weighed. Over budget, an
 * autoregressive engine drifts toward its token ceiling (Chatterbox: 25 tokens
 * per second of audio, hard-stopped at 1000 — 40 s; 500 characters measured
 * 26 s). Cut mid-clause, it RAMBLES: 84 characters of fragment produced 34 s of
 * audio, and from outside that is indistinguishable from a hang. 1.5× of a
 * 280-char budget is ~420 characters ≈ 22 s — still comfortably under the
 * ceiling, and it buys never handing the model a phrase with no end.
 */
const CLAUSE_OVERSHOOT = 1.5;

/**
 * Cut one unit into pieces the engine can hold, at SENTENCE boundaries first and
 * clause boundaries second — never between two words while there is any other
 * option.
 *
 * 🚨 This is not `splitForTts`, and the difference is the whole bug. That one is
 * the chat's, and it guarantees "≤ maxLen" by falling through to WORD cuts — a
 * pinned, deliberate behaviour there, where replies are short and rarely reach
 * it. Book prose reaches it constantly: a single French sentence of 300+
 * characters with no comma in it is ordinary, and on a 280-char budget every one
 * of them was being handed to the engine in fragments. The listener's words were
 * "ça veut rien dire, du charabia à un moment".
 */
export function cutUnit(text: string, budget: number): string[] {
  const out: string[] = [];
  let cur = '';
  const flush = () => { const t = cur.trim(); if (t) out.push(t); cur = ''; };

  for (const unit of sentenceUnits(text)) {
    const sentence = unit.trim();
    if (!sentence) continue;
    if (sentence.length <= budget) {
      // Pack whole sentences together while they fit: an engine that carries
      // prosody across a paragraph should be given the transitions, and our own
      // fixed pause then falls at real sentence ends instead of every seam.
      if (cur && cur.length + 1 + sentence.length > budget) flush();
      cur = cur ? `${cur} ${sentence}` : sentence;
      continue;
    }
    flush();
    for (const clause of splitAtClauses(sentence, budget)) {
      if (clause.length <= budget * CLAUSE_OVERSHOOT) { out.push(clause); continue; }
      // One clause longer than the overshoot allows: now the ceiling is the
      // bigger risk, so this is the only place a word cut is the lesser evil —
      // and it says so rather than happening quietly.
      console.warn(`[readerSpeech] one clause of ${clause.length} chars exceeds ${Math.round(budget * CLAUSE_OVERSHOOT)}`
        + ' — cutting it between words, which an autoregressive engine may read as a phrase with no end');
      out.push(...splitForTts(clause, budget));
    }
  }
  flush();
  return out;
}

/**
 * Quote GLYPHS — never the apostrophe, which is a letter in French (`j'aurais`).
 * Straight, French, German, Japanese: a book uses whichever its typesetter did.
 */
const QUOTE_GLYPHS = /["«»„“”‹›「」『』]/g;

/**
 * Take the quotation marks out of what the ENGINE is given.
 *
 * 🚨 Not taste — the engines' own convention, read in their code (2026-08-21,
 * after a reading went wrong on `? » «`):
 *   • XTTS's `multilingual_cleaners` opens with `text.replace('"', "")`. It
 *     DELETES the straight quote on purpose, so its training text had none —
 *     but the cleaner is English-first, so `«` and `»` slip through and reach
 *     the model as two isolated glyph tokens mid-sentence.
 *   • Chatterbox's `punc_norm` normalises the curly quotes to straight ones and
 *     keeps them; both guillemets ARE in its vocabulary (ids 340 and 356), so
 *     dropping them costs it a token it can do without.
 * Neither engine needs them, and no listener hears them: a human reader speaks
 * a quotation with intonation, never with a sound for the mark itself.
 *
 * ⚠️ What this does NOT claim: that the guillemets are what made the noise. They
 * are in both vocabularies, so they are not unknown symbols — only rare ones, in
 * a place a cleaner would have removed had it been written for French. That is a
 * grounded hypothesis, and the ear is what settles it.
 */
export function stripQuoteGlyphs(text: string): string {
  // The mark leaves a hole between two spaces — close it, or the engine is
  // handed a gap where a word used to be.
  return text.replace(QUOTE_GLYPHS, '').replace(/[ 	]{2,}/g, ' ').trim();
}

/** Join the pieces of one unit end to end. */
function concat(parts: Float32Array[]): Float32Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/**
 * Synthesize one unit: cut it to the engine's budget at sentence (then clause)
 * boundaries, speak each piece with the delivery its seam asks for, and stitch
 * the pieces back into ONE buffer, so the caller still schedules exactly one
 * chunk per unit.
 *
 * 🪤 The budget is the ENGINE's, from the registry — not a constant. Handed more
 * than it holds, an autoregressive model loses alignment and growls (Chatterbox
 * generates 25 speech tokens per second of audio against a hard 1000-token
 * ceiling: 40 s, and 500 characters already measured 26 s).
 */
export async function synthesizeUnit(req: UnitSpeechRequest): Promise<UnitSpeechResult> {
  const clean = applyLexicon(req.text).trim();
  if (!clean) return { success: false, error: 'EMPTY_TEXT' };

  const pieces = cutUnit(clean, localChunkChars(req.engine));
  if (!pieces.length) return { success: false, error: 'EMPTY_TEXT' };

  // Snapshotted once for the whole unit, exactly as the chat does per turn: the
  // clone's conditioning is keyed on this value, so a slider moved mid-unit would
  // re-prepare the voice between two clauses of the same sentence.
  const exaggeration = readLocalExaggeration();
  const breathMs = readBreathMs();

  const parts: Float32Array[] = [];
  let sampleRate = 0;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i] ?? '';
    if (!piece) continue;
    // 🪤 A piece with no letter in it — a rule of asterisks, a lone dash between
    // two lines of dialogue — has nothing to say. Sent anyway it costs a full
    // synthesis and comes back as silence at best; at worst an autoregressive
    // engine invents something to fill it. It gets its breath and no request.
    if (!/[\p{L}\p{N}]/u.test(piece)) {
      const rate = sampleRate || 24000;
      parts.push(new Float32Array(Math.round(rate * gapMsForChunk(piece, pieces[i + 1] ?? req.next, breathMs) / 1000)));
      continue;
    }
    // The last piece's neighbour is the caller's next unit; the others' is the
    // piece after them. Same reading either way — is this an end, or a seam?
    const next = pieces[i + 1] ?? req.next;
    const spoken = stripQuoteGlyphs(speakableChunk(piece, next));
    const cloneFlow = req.engine === 'qwen3' && typeof req.clone === 'string' && req.clone.trim()
      ? { clone: req.clone.trim() }
      : undefined;
    const res = cloneFlow
      ? await window.mnemo.tts.localSpeak(
          req.engine,
          spoken,
          req.voice,
          req.speed,
          expressivityForChunk(piece, next),
          exaggeration,
          cloneFlow,
        )
      : await window.mnemo.tts.localSpeak(
          req.engine,
          spoken,
          req.voice,
          req.speed,
          expressivityForChunk(piece, next),
          exaggeration,
        );
    if (!res?.success || !res.pcmBase64) {
      return { success: false, error: res?.error || 'TTS_FAILED' };
    }
    const rate = res.sampleRate ?? 24000;
    sampleRate = sampleRate || rate;
    const trimmed = trimSilence(decodePcm(res.pcmBase64), rate);
    const withGap = withSentenceGap(trimmed, rate, gapMsForChunk(piece, next, breathMs));
    fadeEdges(withGap, rate, trimmed.length); // fade the speech, never the pad
    parts.push(withGap);
  }

  // A unit made only of wordless pieces never touched the engine, so it has no
  // rate of its own — it is pure breath, and the default is the right one.
  return { success: true, pcmBase64: encodePcm(concat(parts)), sampleRate: sampleRate || 24000, pieces: pieces.length };
}
