// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceTurnText — the pure text rules of a spoken turn: where a sentence ENDS,
 * whether what was heard is worth answering, and the system prompt a voice
 * answer is bound by.
 *
 * Separated from the assistant because these are the only parts that can be
 * reasoned about — and tested — without a microphone, a stream or a model.
 */
import { CONVERSATION_RULES, languageName } from '../../widgets/chat/promptBuilders';
import type { ThinkingMode } from '../../widgets/chat/thinkingModes';
import { spokenPolicy } from './orbMindModel';
import { addressInstruction } from '../../../i18n/addressInstruction';
import type { Register } from '../../../i18n/useI18n';

/** Pull the first complete sentence (>= min chars) off `buf`; returns [sentence|null, rest].
 *  Only splits on real sentence-ending punctuation (. ! ? …) that is followed by
 *  whitespace or end-of-text — so "2.6", "M. Dupont", URLs etc. don't split
 *  mid-phrase. Newlines are NOT boundaries (they're normalized to spaces). */
export function takeSentence(buf: string, min: number): [string | null, string] {
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue;
    if (i + 1 < min) continue;                                   // too short → keep accumulating
    let j = i;
    while (j + 1 < buf.length && '.!?…'.includes(buf[j + 1] ?? '')) j++; // eat ?!… runs
    const next = buf[j + 1];
    if (next === undefined || /\s/.test(next)) {                 // real boundary (space/end), not a decimal/abbrev
      return [buf.slice(0, j + 1).replace(/\s+/g, ' ').trim(), buf.slice(j + 1)];
    }
  }
  return [null, buf];
}

export const stripRolePrefix = (s: string) =>
  s.replace(/^(you|assistant|mnemosyne)\s*:\s*/i, '').replace(/\s+/g, ' ').trim();

/** Reject empty / noise-only transcriptions (a cough, "euh", punctuation) so a
 *  stray sound never triggers a wasteful model round-trip. */
const NOISE_ONLY = /^(?:[\s.,!?…·–-]*|euh+|heu+|hmm+|hum+|mmm+|ah+|oh+|eh+|uh+|um+|ben|bah|mh+)$/i;
export function isMeaningful(s: string): boolean {
  const t = s.trim();
  if (!t || NOISE_ONLY.test(t)) return false;
  return (t.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2;
}

// Exit ONLY when the whole utterance is a farewell/stop (optionally led by a
// short politeness word) — anchored start-to-end. A plain \b match let a
// conversational reply that merely CONTAINED "stop", "c'est bon" or "a plus"
// ("il y a plus de temps") end the session and close the window mid-chat.
// "c'est bon" is dropped entirely — far too common as a plain affirmation.
// One line per language (doc 121 §10): the RAW transcript is read, so the words
// keep their accents and Whisper's apostrophes (straight or curly).
/** The short word that may stand before the goodbye (« ok, au revoir »). */
const EXIT_LEAD = [
  'ok', 'bon', 'bien', 'voil[àa]', 'allez', 'aller', 'merci',
  'danke',
  'obrigad[oa]',
  'спасибо', 'ладно', 'ну', 'ок', 'хорошо',
  '谢谢', '好的', '好了', '好',
];
/** The goodbye itself: the whole utterance, never a word inside a sentence. */
const EXIT_WORDS = [
  String.raw`au revoir`, String.raw`à\s?bient[ôo]t`, String.raw`à\s?plus`, String.raw`arr[êe]te(?:-?toi)?`, String.raw`ferme(?:-?toi)?`,
  String.raw`stop`, String.raw`bye`, String.raw`goodbye`, String.raw`ad[ií]os`, String.raw`hasta luego`, String.raw`termina`,
  String.raw`c'?est tout`, String.raw`merci,?\s*c'?est tout`,
  // de
  String.raw`tsch[üu]ss?`, String.raw`tschau`, String.raw`auf wiedersehen`, String.raw`bis bald`, String.raw`bis sp[äa]ter`,
  String.raw`bis dann`, String.raw`das w[aä]r['’]?s`, String.raw`das ist alles`,
  // pt
  String.raw`tchau(?:[\s,]+tchau)?`, String.raw`adeus`, String.raw`at[ée] logo`, String.raw`at[ée] mais`, String.raw`at[ée] breve`,
  String.raw`at[ée] a pr[óo]xima`, String.raw`[ée] s[óo] isso`, String.raw`era s[óo] isso`, String.raw`[ée] tudo`,
  // ru: « пока » alone (« bye »), never « пока я работал » (« while I worked »).
  String.raw`пока(?:[\s,-]+пока)?`, String.raw`до свидания`, String.raw`до встречи`, String.raw`до скорого`,
  String.raw`это вс[её]`, String.raw`на этом вс[её]`,
  // zh
  String.raw`再见`, String.raw`拜拜`, String.raw`拜`, String.raw`就这样(?:吧)?`, String.raw`就这些(?:吧)?`, String.raw`没事了`, String.raw`结束(?:吧)?`,
];
// The separators and the closing marks include Chinese full-width ones (« 谢谢，再见！ »).
export const EXIT_RE = new RegExp(String.raw`^\s*(?:${EXIT_LEAD.join('|')})?[\s,，、]*(?:${EXIT_WORDS.join('|')})\s*[.!…。！]*\s*$`, 'i');

/**
 * The beta line, in BOTH tones (Tony, 2026-10-26: the orb may say that a
 * feature is in beta and that it is normal for it to fail at times, but the
 * bug report must not be offered on every turn). Rare and tied to being
 * stuck, never a closing reflex; the orb cannot open the report itself, so it
 * is said as something the person does.
 */
const BETA_LINE = 'Some of what this app does is still in beta: when something in it does not work, say so in a '
  + 'few words and move on — it happens, and it is not the user\'s doing. You may suggest reporting it with the '
  + 'bug button of any window, only when they are stuck on it and at most once in a conversation, never as a '
  + 'reflex at the end of an answer. ';

/** The orb's tone and answer modes for a turn (doc 159 §14, §15). */
export interface SpokenToneOptions {
  /** The person let the model speak as itself (orbTone): no Mnemosyne persona, memory as background. */
  freeTone?: boolean;
  /** Who speaks in the free tone (spokenModelIdentity), null when unknown. */
  model?: string | null;
  /**
   * The chat's thinking mode (orbMind). Absent adds no policy block at all,
   * the prompt as it was before the ring carried the modes.
   */
  thinkingMode?: ThinkingMode;
  /** The orb's open-mind switch (orbMind); read only with `thinkingMode`. */
  openMind?: boolean;  /** How the person wants to be addressed (Settings › Profile), null when never chosen. */
  address?: Register | null;
}

export function buildSystemPrompt(name: string, langCode: string, developed: boolean, assistantName = 'Mnemosyne', tone: SpokenToneOptions = {}): string {
  // The tu/vous sentence sits with the name, far from the language line that must stay last.
  const address = addressInstruction(tone.address, langCode).trimEnd();
  // The name is a fact here; WHEN to say it is decided per turn (nameRhythm), in front of the sentence.
  const who = (name ? ` The user's name is ${name}; say it only now and then, as people do in conversation.` : '') + (address ? ` ${address}` : '');
  // Shared with the chat path: this used to be a three-way ternary that silently
  // fell back to English for de/pt/ru/zh — German UI, English speech, no signal.
  const langName = languageName(langCode);
  // Length scales with the question: chitchat stays terse; a reasoning/creation
  // ask may develop — but only as much as the question genuinely needs, no padding.
  const length = developed
    ? `Reply in ${langName} in a natural spoken style (no markdown, no lists, no emojis). `
      + `Take the space the question genuinely needs — give the reasoning when it helps — but stay tight and don't pad; brevity is the default even here.`
    : `Reply in ${langName} in 1–2 short conversational sentences — natural spoken style, no markdown, no lists, no emojis.`;
  /*
   * The opening sentence is the only one the user waits for: it is synthesized
   * while nothing is playing, so its length IS the silence between their last
   * word and your first. Everything after streams in behind the audio and costs
   * nothing. A short opener is not a style preference here, it is the difference
   * between answering and appearing to hesitate.
   */
  const opener = `Make your FIRST sentence short — a handful of words — then continue naturally. `;
  // 🚨 Her own name (field 2026-10-13): told « you are Mnemosyne », the model heard « Irina » as someone else and answered « ask Irina ».
  // And the language LAST: with English notes below it, a French question was answered in English (same evening).
  // [DOC-159 §15] The chat's mode and knowledge policy, in the chat's words,
  // BEFORE the language line: the policy blocks end on an English sentence,
  // and the language must stay the last thing read (field 2026-10-13).
  const policy = tone.thinkingMode ? spokenPolicy(tone.thinkingMode, tone.openMind ?? true, tone.freeTone === true) : '';
  const langLast = `${policy}${policy ? '\n\n' : ''}Always answer in ${langName}, even when the notes or sources you are given are in another language.`;
  if (tone.freeTone) {
    // [DOC-159 §14] The free tone: the orb KEEPS the name the person gave her
    // (Tony, 2026-10-27: « c'est toujours le nom que donne l'user à son IA »);
    // what opens is the character of the model answering under that name. The
    // spoken mechanics stay (the ear, the short opener, the conversation
    // rules): they are about being heard, not about character. The memory
    // block main appends AFTER this prompt tells the model to say when it found
    // nothing: said here to hold only for a question about the memory, or
    // every chat line would open with « I found nothing in your memory ».
    const under = tone.model ? `${tone.model}` : 'the one the user chose';
    return `You are ${assistantName}, SPEAKING OUT LOUD through an audio interface — the user HEARS your reply, they are not reading a screen.${who} `
      + `${assistantName} is the name the user gave you; the model answering under that name is ${under}. Speak with that model's own tone, humour and opinions, the way it answers anywhere else — the user chose it for that, not for an assistant's manners. `
      + `${length} ${opener}${CONVERSATION_RULES} `
      + `The notes you may be given below are the user's own memory, served as background: use them when they help, answer from your own knowledge otherwise, and never dress your own knowledge up as something from their memory. `
      + `A conversational line needs no memory at all: the memory block below asks you to say when you did not find something — in this conversation that holds only when the user asked about their memory, their notes or their files; for anything else, just answer. `
      + `You can reference earlier turns. Never tell the person to ask ${assistantName}: you are ${assistantName}. `
      + BETA_LINE + langLast;
  }
  return `You are ${assistantName}, a warm, witty personal voice assistant SPEAKING OUT LOUD through an audio interface — the user HEARS your reply, they are not reading a screen.${who} `
    + `${length} ${opener}${CONVERSATION_RULES} `
    + `Be helpful and a little personable. You can reference earlier turns. `
    + `Never tell the person to ask ${assistantName}: you are ${assistantName}. `
    + BETA_LINE + langLast;
}
