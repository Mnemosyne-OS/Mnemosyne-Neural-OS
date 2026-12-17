// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * promptComposer — Mnemosyne writes the image prompt, out of the human's own memory.
 *
 * Between "post instagram qui annonce la v2" and what a drawing model is
 * actually sent, there is everything the person already wrote down: their
 * colours, their typeface, the tone they use, what they refuse to say. That
 * lives in a vault. This step reads it and writes the prompt.
 *
 * Three rules hold it honest, and all three are the same rule.
 *
 * 🚨 THE COMPOSED PROMPT IS SHOWN BEFORE IT IS SENT. An image costs money and
 * is built from this text; a person who did not read it cannot be said to have
 * asked for what came back.
 *
 * 🚨 A FAILED COMPOSITION IS NOT A RAW SEND. Falling back to the typed words
 * would produce a perfectly good image built from none of the charter, under a
 * feature that promised the charter. It stops, says so, and sending raw is then
 * a separate gesture the human makes.
 *
 * 🚨 HOW MANY MEMORIES FED IT IS REPORTED. Zero excerpts and five excerpts
 * produce the same confident paragraph, and only one of them is grounded.
 *
 * ⛔ Nothing here reaches a model directly: `infer` is injected, so the caller
 * owns the IPC and this is testable without one.
 *
 * @module studio/promptComposer
 */

/**
 * What Mnemosyne is told before it writes.
 *
 * Editable by the human (doc 92 §11.6): it is the lever for playing with what
 * memory does to a prompt, and a lever nobody can see or move is a black box
 * that "invents" details with no way to find out why.
 */
export const DEFAULT_COMPOSER_SYSTEM_PROMPT = `You turn a short request into one precise image prompt.

You are given excerpts from the person's own memory: their brand charter, their notes, their past decisions. Use ONLY what is in those excerpts and in the request. Never invent a colour, a typeface, a slogan, a product name or a fact that is not there. If the excerpts say nothing about something, leave it out rather than filling it in.

Write ONE paragraph, in the same language as the request, describing the image to draw: subject, composition, style, colours, typography, mood. Any text that must appear in the image is written verbatim, in quotes.

No preamble, no explanation, no lists, no headings. Output the prompt and nothing else.`;

/** What a composition failed on, in terms the studio turns into a sentence. */
export class ComposeError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'ComposeError';
  }
}

export interface ComposeResult {
  /** The prompt that would be sent. Never sent by this module. */
  text: string;
  /**
   * How many memory excerpts actually reached the model.
   *
   * 0 is a real answer and is shown as one: the paragraph is then written from
   * the request alone, which is a different thing from a grounded one.
   */
  sourceCount: number;
}

/** The reply shape of `model:infer`, narrowed to what this step reads. */
interface InferReply {
  success?: boolean;
  error?: string;
  text?: string;
  ragSources?: unknown[];
}

/** How long a composed prompt may be before it stops being a prompt. */
const MAX_COMPOSED_CHARS = 2_000;

export async function composeImagePrompt(input: {
  /** What the human typed. */
  words: string;
  /** The system prompt in force — the human's, or the default above. */
  systemPrompt: string;
  /** The vault to read. Declared on the kit, never guessed. */
  vaultId: string;
  infer: (req: unknown) => Promise<unknown>;
}): Promise<ComposeResult> {
  const words = input.words.trim();
  if (!words) throw new ComposeError('EMPTY_PROMPT');
  if (!input.vaultId) throw new ComposeError('NO_CHARTER_VAULT');

  let reply: InferReply;
  try {
    reply = await input.infer({
      prompt: words,
      systemPrompt: input.systemPrompt || DEFAULT_COMPOSER_SYSTEM_PROMPT,
      // The scope is the kit's declared vault and nothing else. A composer that
      // read every active vault would pull one brand's charter into another's
      // picture, and the result would look deliberate.
      vaultIds: [input.vaultId],
      stream: false,
      // ⛔ The image channel has nothing to give a text step: it would return
      // thumbnails nobody displays, on a turn that is already the slow part.
      disableImageRecall: true,
      maxTokens: 700,
      temperature: 0.4,
    }) as InferReply;
  } catch (err) {
    throw new ComposeError(err instanceof Error ? err.message : 'COMPOSE_FAILED');
  }

  if (!reply?.success) throw new ComposeError(reply?.error || 'COMPOSE_FAILED');
  const text = typeof reply.text === 'string' ? reply.text.trim() : '';
  // A model that answered with nothing has not written a prompt. Sending the
  // typed words instead would be the silent fallback this module refuses.
  if (!text) throw new ComposeError('COMPOSE_EMPTY');

  return {
    text: text.slice(0, MAX_COMPOSED_CHARS),
    sourceCount: Array.isArray(reply.ragSources) ? reply.ragSources.length : 0,
  };
}

/**
 * What the model is told when there is NO charter to read (doc 92 §24): make
 * the request drawable, add only what a picture needs (framing, light,
 * materials, style), and never a fact. A slogan, a brand name, a colour code
 * or a price the person did not write is exactly what would come back looking
 * deliberate.
 */
export const IMPROVE_SYSTEM_PROMPT = `You turn a short request into one precise, drawable image prompt.

Keep every element the request names, exactly. You may add only visual craft: framing and composition, lighting, materials, lens or medium, mood, level of detail. Never add text, a slogan, a brand or product name, a colour code, a price or any fact that is not in the request. Any text that must appear in the image is copied verbatim from the request, in quotes.

Write ONE paragraph, in the same language as the request. No preamble, no explanation, no lists. Output the prompt and nothing else.`;

/**
 * Improves a request WITHOUT reading any memory (doc 92 §24): the « Improve
 * the prompt » button when no kit names a charter vault. Memory is switched off
 * for the call (`disableRAG`), so the draft says it was written from the words
 * alone — and it is still shown before anything is drawn.
 */
export async function improveImagePrompt(input: {
  words: string;
  /** The drawing model the prompt is for, named, so the wording can suit it. */
  modelLabel?: string;
  infer: (req: unknown) => Promise<unknown>;
}): Promise<ComposeResult> {
  const words = input.words.trim();
  if (!words) throw new ComposeError('EMPTY_PROMPT');
  let reply: InferReply;
  try {
    reply = await input.infer({
      prompt: input.modelLabel ? `${words}\n\n(The image model is ${input.modelLabel}.)` : words,
      systemPrompt: IMPROVE_SYSTEM_PROMPT,
      disableRAG: true,
      disableImageRecall: true,
      stream: false,
      maxTokens: 500,
      temperature: 0.5,
    }) as InferReply;
  } catch (err) {
    throw new ComposeError(err instanceof Error ? err.message : 'COMPOSE_FAILED');
  }
  if (!reply?.success) throw new ComposeError(reply?.error || 'COMPOSE_FAILED');
  const text = typeof reply.text === 'string' ? reply.text.trim() : '';
  if (!text) throw new ComposeError('COMPOSE_EMPTY');
  // No vault was read: zero sources, whatever the reply claims to carry.
  return { text: text.slice(0, MAX_COMPOSED_CHARS), sourceCount: 0 };
}
