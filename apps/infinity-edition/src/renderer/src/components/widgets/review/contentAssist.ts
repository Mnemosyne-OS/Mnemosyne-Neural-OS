// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * contentAssist.ts — the two model calls that propose a video's public text
 * and its thumbnail from what the video says (doc 244 §16.3, §18). Pure: the
 * prompts, the cut, the answers read back.
 *
 *  - The model writes in the VIDEO's language, never the app's.
 *  - First call, JSON back: 3 titles, 1 description.
 *  - Second call, the thumbnail alone (§18): it reads the transcript, the
 *    public title and the house rules of a thumbnail, and answers 3 ideas,
 *    each a picture, the words written on it, where they sit (a template) and
 *    an accent. The picture model writes the words itself (Tony, 2026-11-18:
 *    today's models do it well, and « no text » was what made thumbnails a
 *    struggle). One job per call: a small local model holds the shape, and an
 *    idea knows the title it stands beside.
 *  - A long transcript is cut, and the cut is said.
 *
 * @module widgets/review/contentAssist
 */
import { ACCENT_IDS, TEMPLATE_IDS, type AccentId, type TemplateId } from './thumbTemplates';

/** What the model reads at most: enough for a 30-minute talk, small enough for a local model. */
export const ASSIST_MAX_CHARS = 24_000;
/** The answer may take a while on a local model; past this the call is stopped. */
export const ASSIST_TIMEOUT_MS = 180_000;

/** How the model is chosen, as the Translator does it (doc 214): the chat's choice, this machine, or the cloud. */
export type AssistEngine = 'auto' | 'local' | 'cloud';
export const ASSIST_ENGINES: readonly AssistEngine[] = ['auto', 'local', 'cloud'];

export interface AssistProposals {
  titles: string[];
  description: string;
}

/** One thumbnail idea (main's KeptIdea): the picture, the words the picture model writes on it, where they sit and their accent. */
export interface ThumbIdea {
  picture: string;
  words: string;
  template: TemplateId;
  accent: AccentId;
}

export interface AssistInput {
  transcript: string;
  /** The video's language, a name the model reads ("French"), or null when unknown. */
  language: string | null;
  /** The review title the agent wrote: a hint of the subject, never a public title. */
  workingTitle: string;
  /** Platform names the video goes to (YouTube, TikTok…). */
  platforms: string[];
  /** The person's own writing rules (doc 244 §16.8): an imported skill, a style, a glossary. */
  rules?: string | null;
}

/** The transcript as sent, and whether it was cut. */
export function cutTranscript(text: string, max = ASSIST_MAX_CHARS): { text: string; cut: boolean } {
  const clean = text.trim();
  if (clean.length <= max) return { text: clean, cut: false };
  // Cut on a line, never in the middle of a word.
  const head = clean.slice(0, max);
  const at = head.lastIndexOf('\n');
  return { text: (at > max * 0.8 ? head.slice(0, at) : head).trim(), cut: true };
}

/** The system prompt and the prompt of the first call: the titles and the description. */
export function buildAssistPrompt(input: AssistInput): { systemPrompt: string; prompt: string; cut: boolean } {
  const { text, cut } = cutTranscript(input.transcript);
  const lang = input.language ? `Write everything in ${input.language}, the language of the video.` : 'Write everything in the language of the transcript.';
  const systemPrompt = [
    'You write the public text of a video from its transcript: what a viewer sees before pressing play.',
    lang,
    'Answer with ONE JSON object and nothing else, of this shape:',
    '{"titles": ["…", "…", "…"], "description": "…"}',
    '- titles: 3 different public titles, at most 70 characters each, faithful to what is said, no clickbait, no quotes around them.',
    '- description: the post text, 2 to 5 short paragraphs, at most 1500 characters, saying what the video shows; no hashtags unless the transcript uses them.',
    'Never invent a fact, a number or a name that is not in the transcript.',
    'Never use an em dash or an en dash: write a comma, a colon or a new sentence instead.',
    ...(input.rules && input.rules.trim() ? [
      '',
      'The person\'s own writing rules follow, between the markers. Follow them: they win over the guidance above (style, length, vocabulary, the spelling of names), never over the JSON shape. A transcript word they spell otherwise is a hearing mistake: write it their way.',
      '<<<RULES',
      input.rules.trim(),
      'RULES>>>',
    ] : []),
  ].join('\n');
  const prompt = [
    `Working title (from the author, not public): ${input.workingTitle}`,
    input.platforms.length ? `Platforms: ${input.platforms.join(', ')}` : '',
    cut ? 'The transcript below is the beginning of the video only.' : '',
    'Transcript:',
    '"""',
    text,
    '"""',
  ].filter(Boolean).join('\n');
  return { systemPrompt, prompt, cut };
}

/**
 * The house rule on dashes (doc 244 §16.8): no em or en dash in what goes
 * public. Models write them anyway, whatever the prompt says, so they are
 * taken out here: a dash between words becomes a comma, a dash that opens a
 * line is dropped. A hyphen inside a word is left alone.
 */
export function withoutDashes(text: string): string {
  return text
    .replace(/^[ \t]*[\u2014\u2013][ \t]*/gm, '')
    .replace(/[ \t]*[\u2014\u2013][ \t]*/g, ', ')
    .replace(/,\s*,/g, ',')
    .replace(/,\s*([.!?:;])/g, '$1');
}

function strings(v: unknown, n: number, max: number): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((s): s is string => typeof s === 'string')
    .map((s) => withoutDashes(s).replace(/\s+/g, ' ').replace(/^["«“]+|["»”]+$/g, '').trim())
    .filter((s) => s.length > 0 && s.length <= max)
    .slice(0, n);
}

/**
 * The proposals in a model's answer, or null when it holds none. A fenced
 * block or text around the object is tolerated; a title over 100 characters
 * or an idea over 2 000 is dropped, never cut into a half sentence.
 */
export function parseAssistAnswer(raw: string): AssistProposals | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw.slice(start, end + 1));
  } catch (err) {
    console.warn('[review] the proposals are not JSON:', err instanceof Error ? err.message : err);
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const titles = strings(r['titles'], 3, 100);
  const description = typeof r['description'] === 'string' ? withoutDashes(r['description']).trim().slice(0, 2_000) : '';
  if (!titles.length || !description) return null;
  return { titles, description };
}

// ── The thumbnail call (doc 244 §18) ──

/**
 * The house rules of a thumbnail, as the model reads them. They are what the
 * first proposals lacked: one line in a bundled call gave « a minimalist desk »
 * and « floating folders » for every video.
 */
export const THUMB_HOUSE_RULES: readonly string[] = [
  'A thumbnail is read in under a second, at the size of a stamp on a phone, beside the title.',
  'ONE subject, large, off centre. At most three things in the picture. No collage, no small detail, no crowd of objects.',
  'The subject is concrete and comes from THIS video: a thing, a place, a gesture or a situation the transcript names. Never a stock picture that fits any video: no generic desk, laptop, glowing brain, network of dots, floating folders or icons, robot, hologram, padlock or handshake.',
  'The picture shows the stake of the video: what the viewer gains, or the problem it solves. It does not illustrate the product name.',
  'Strong contrast between the subject and a calm, dark ground. One light, from one side.',
  'The picture model writes the words on the thumbnail itself. They are the ONLY text in the picture: no other letter, number, logo, screen content or interface.',
  'The picture leaves a calm zone for the words, beside the subject and never over it, and the description says where that zone is.',
  'The words: 2 to 5, in the language of the video. They do NOT repeat the title, they complete it: the title names the subject, the words say the stake. A concrete noun or a number beats an adjective. No punctuation at the end.',
  'Put the one part of the words that carries the stake between asterisks, like *this*: it takes the accent colour.',
  'The three ideas take three different angles: the result the viewer gets, the problem before it, and one object or image the transcript itself uses.',
  'Accent: "amber" for a promise or a warm subject, "teal" for a calm or technical one, "red" for a problem or a warning, "green" for a result or a success, "purple" for the unexpected.',
];

/**
 * The house rules as the file a person starts from (doc 244 §18.9): theirs to
 * rewrite, or their IDE's agent's. Nothing in it names a brand.
 */
export function houseThumbRulesFile(): string {
  return [
    '# Thumbnail rules',
    '',
    'These rules are read each time thumbnail ideas are proposed for a video. Rewrite them freely: your channel, your style, what you never want to see. Delete the file to go back to the house rules.',
    '',
    ...THUMB_HOUSE_RULES.map((r) => `- ${r}`),
  ].join('\n');
}

export interface ThumbIdeasInput {
  transcript: string;
  language: string | null;
  /** The title the thumbnail stands beside: the public title chosen, else the first one proposed. */
  title: string;
  /** The shape of the picture, as the video's. */
  shape: 'landscape' | 'portrait' | 'square' | null;
  /** The person's own rules (doc 244 §16.8): the spelling of names holds for the words too. */
  rules?: string | null;
  /** The person's own rules of a thumbnail (doc 244 §18.9): they stand in place of the house rules. */
  thumbRules?: string | null;
}

/** The system prompt and the prompt of the second call: the thumbnail ideas alone. */
export function buildThumbPrompt(input: ThumbIdeasInput): { systemPrompt: string; prompt: string; cut: boolean } {
  const { text, cut } = cutTranscript(input.transcript);
  const wordsLang = input.language ? `The "words" are in ${input.language}, the language of the video.` : 'The "words" are in the language of the transcript.';
  const systemPrompt = [
    'You design the thumbnail of a video from its transcript and its title. A picture model draws the whole thumbnail from your description and writes your words on it itself.',
    'Answer with ONE JSON object and nothing else, of this shape:',
    '{"ideas": [{"picture": "…", "words": "…", "template": "studio", "accent": "amber"}, {…}, {…}]}',
    '- picture: one or two sentences in English for the picture model: the subject, where it sits in the frame, the ground, the light, the style, and where the words sit. Do NOT quote the words in it: they are added to the sentence afterwards. At most 400 characters.',
    `- words: the words written on the thumbnail. ${wordsLang}`,
    `- template: where the words sit, one of ${TEMPLATE_IDS.map((x) => `"${x}"`).join(', ')}: "studio" on the left, "band" across the bottom, "center" in the middle.`,
    `- accent: the colour of the key word, one of ${ACCENT_IDS.map((x) => `"${x}"`).join(', ')}.`,
    'Exactly 3 ideas.',
    '',
    ...(input.thumbRules && input.thumbRules.trim() ? [
      'The rules of a thumbnail follow, between the markers. The person wrote them: follow them. They never change the JSON shape, nor the lists of templates and accents.',
      '<<<THUMBNAIL_RULES',
      input.thumbRules.trim(),
      'THUMBNAIL_RULES>>>',
    ] : [
      'The rules of a thumbnail:',
      ...THUMB_HOUSE_RULES.map((r) => `- ${r}`),
    ]),
    'Never invent a fact, a number or a name that is not in the transcript.',
    'Never use an em dash or an en dash.',
    ...(input.rules && input.rules.trim() ? [
      '',
      'The writing rules of the person follow, between the markers. They hold for the "words" (vocabulary, the spelling of names), never over the JSON shape. A transcript word they spell otherwise is a hearing mistake: write it their way.',
      '<<<RULES',
      input.rules.trim(),
      'RULES>>>',
    ] : []),
  ].join('\n');
  const prompt = [
    `Title of the video: ${input.title}`,
    input.shape ? `Shape of the thumbnail: ${input.shape}` : '',
    cut ? 'The transcript below is the beginning of the video only.' : '',
    'Transcript:',
    '"""',
    text,
    '"""',
  ].filter(Boolean).join('\n');
  return { systemPrompt, prompt, cut };
}

/** Limits of one idea, the same main checks (ASSIST_LIMITS). */
const PICTURE_MAX = 600;
const WORDS_MAX = 80;

/**
 * The ideas in the answer of the thumbnail call, or null when it holds none.
 * An idea with no picture or no words is dropped; a template or an accent the
 * house does not draw falls back to the first (studio, amber), since the
 * picture and the words are what was paid for.
 */
export function parseThumbAnswer(raw: string): ThumbIdea[] | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw.slice(start, end + 1));
  } catch (err) {
    console.warn('[review] the thumbnail ideas are not JSON:', err instanceof Error ? err.message : err);
    return null;
  }
  const list = o && typeof o === 'object' ? (o as Record<string, unknown>)['ideas'] : null;
  if (!Array.isArray(list)) return null;
  const out: ThumbIdea[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const i = item as Record<string, unknown>;
    const picture = typeof i['picture'] === 'string' ? withoutDashes(i['picture']).replace(/\s+/g, ' ').trim() : '';
    const words = typeof i['words'] === 'string'
      ? withoutDashes(i['words']).replace(/\s+/g, ' ').replace(/^[\s"«“]+|[\s"»”]+$/g, '').replace(/[.!?…]+$/, '').trim()
      : '';
    if (!picture || !words || picture.length > PICTURE_MAX || words.length > WORDS_MAX) continue;
    const template = TEMPLATE_IDS.find((x) => x === i['template']) ?? 'studio';
    const accent = ACCENT_IDS.find((x) => x === i['accent']) ?? 'amber';
    out.push({ picture, words, template, accent });
    if (out.length === 3) break;
  }
  return out.length ? out : null;
}

/** An idea kept before doc 244 §18 (one sentence, the words between quotes), as an idea of today. */
export function ideaOfSentence(sentence: string): ThumbIdea {
  const { picture, words } = splitIdea(sentence);
  return { picture, words, template: 'studio', accent: 'amber' };
}

/**
 * An idea kept as one sentence split in two (doc 244 §17): the picture to
 * draw, and the quoted words. Both go to the generator, whose model writes
 * the words on the picture (§18.7); the words also wait in the template.
 */
export function splitIdea(idea: string): { picture: string; words: string } {
  // The closing quote may be missing: the reading of the first proposals took
  // a quote off the end of each idea, so every sentence kept before \u00a718 ends
  // on its words with the quote left open. Those words went to the picture
  // model and never to the template (seen on Tony's videos, 2026-11-18).
  const quoted = /["\u201c\u00ab]\s*([^"\u201d\u00bb]+?)\s*(?:["\u201d\u00bb]|$)/.exec(idea);
  const words = quoted?.[1]?.replace(/[.\s]+$/, '').trim() ?? '';
  const picture = (quoted ? idea.replace(quoted[0], '') : idea).replace(/\s*[,;:]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
  return { picture, words };
}

/** The route fields `model.infer` takes for an engine choice; `auto` adds none (the chat's own). */
export function engineFields(engine: AssistEngine): { forceMode?: 'local' | 'cloud' } {
  return engine === 'auto' ? {} : { forceMode: engine };
}
