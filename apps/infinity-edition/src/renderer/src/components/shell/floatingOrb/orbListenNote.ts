// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbListenNote — the pure half of the note a continuous listen writes (doc 31
 * §14): its name, its lines, its text.
 *
 * One note per listen, in the Notes app's folder, never mixed with another:
 * the file is new, named after the minute it started, and only this listen
 * writes it.
 *
 * Its front matter is the Notes app's own (`title`, `tags`) plus what the
 * listen knows (`source`, `source_icon`, doc 31 §14.7). ⚠️ The Notes editor
 * rewrites a front matter it saves with title, spine and tags only, so the
 * source also rides a tag and a line of text: the two places that survive an
 * edit there, and what a spine of sources could later read.
 *
 * @module shell/floatingOrb/orbListenNote
 */

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The longest one sentence may take, from the listen's start to its text: up
 * to 7 s of waiting, 60 s of speech (the listen's own cap), and its final
 * transcription, slow on a CPU. Past it the listen is lost (taken over by
 * another start of the sidecar's one stream, which says nothing to the one it
 * replaced), and saying so beats a light that stays on over nothing.
 */
export const LISTEN_SENTENCE_CEILING_MS = 150_000;

/** The minute a listen started, in a form every file system takes: « 2026-10-15 23h41 ». */
export function listenNoteStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}h${pad(d.getMinutes())}`;
}

/** One sentence, with the local time it was transcribed at. */
export function listenNoteLine(d: Date, text: string): string {
  return `**${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}** ${text.replace(/\s+/g, ' ').trim()}`;
}

/** What heads the note: its title, and what is listened to. */
export interface ListenNoteHead {
  title: string;
  source: { name: string; icon: string } | null;
  /** The line under the title naming the source, in the person's language. */
  sourceLine?: string;
}

/**
 * A source name as a tag the Notes app keeps: lower case, no space, no comma,
 * and no quote or apostrophe (its parser drops them, so the tag written must
 * be the tag read back).
 */
export function sourceTag(name: string): string {
  return name.toLowerCase().replace(/['"’]/g, '').replace(/[\s,[\]]+/g, '-').replace(/^-+|-+$/g, '');
}

/** The note's whole text: front matter, title, the source line, then one paragraph per sentence. */
export function listenNoteBody(head: ListenNoteHead, lines: readonly string[]): string {
  const { title, source } = head;
  const tag = source ? sourceTag(source.name) : '';
  const front = [
    '---',
    `title: ${title}`,
    // Quoted: a name the person typed may carry a colon.
    ...(source ? [`source: ${JSON.stringify(source.name)}`, `source_icon: ${source.icon}`] : []),
    `tags: [${tag}]`,
    '---',
  ].join('\n');
  const sourceLine = source && head.sourceLine ? `${head.sourceLine}\n\n` : '';
  return `${front}\n# ${title}\n\n${sourceLine}${lines.map(l => `${l}\n\n`).join('')}`;
}

// ── A proposed title (doc 31 §14.8) ──────────────────────────────────────────

/** Words of transcript before a title is worth proposing (one long sentence, or a few short ones). */
export const TITLE_MIN_WORDS = 12;

/** The text a title is asked for: the first sentences, without their times. */
export function titleSourceText(lines: readonly string[]): string {
  return lines.map(l => l.replace(/^\*\*\d\d:\d\d:\d\d\*\*\s*/, '')).join(' ').trim();
}

/** Enough words to ask for a title? */
export function readyForTitle(lines: readonly string[]): boolean {
  return (titleSourceText(lines).match(/[\p{L}\p{N}]+/gu) ?? []).length >= TITLE_MIN_WORDS;
}

/**
 * What a model is asked: the local one, or the cloud once the person said yes
 * (doc 31 §14.13). No memory, no image: the first paragraph alone, and this is
 * exactly what the offer shows will leave.
 */
export function listenTitlePrompt(text: string): { systemPrompt: string; prompt: string } {
  return {
    systemPrompt: 'You title transcripts of recordings. Answer with the title alone: 3 to 8 words, '
      + 'in the language of the transcript, no quotes, no punctuation at the end, nothing else.',
    prompt: `Transcript:\n${text.slice(0, 1500)}\n\nTitle:`,
  };
}


/** The cloud providers by the name a person knows them under. */
const PROVIDER_NAMES: Record<string, string> = {
  gemini: 'Google Gemini', vertex: 'Google Vertex AI', openai: 'OpenAI', xai: 'xAI',
  minimax: 'MiniMax', qwen: 'Qwen', openrouter: 'OpenRouter',
};

/**
 * Where a title asked of the cloud would go, said to the person before anything
 * leaves (doc 31 §14.13): the configured cloud provider by its name, the host of
 * a self-hosted server, or null when no cloud is set up (then only the manual
 * title is offered). 🎭 An unreadable config is null too: never a provider guessed.
 */
export async function cloudProviderLabel(t: (key: string, params?: Record<string, string>) => string): Promise<string | null> {
  type CloudConfig = { cloud?: { provider?: string; baseUrl?: string } } | null;
  let cfg: CloudConfig;
  try {
    cfg = await window.mnemo.model.getConfig() as CloudConfig;
  } catch (err) {
    console.warn('[orb-listen] model config unreadable, no cloud is offered for the title:', err instanceof Error ? err.message : err);
    return null;
  }
  const provider = cfg?.cloud?.provider?.trim();
  if (!provider) return null;
  if (provider === 'mnemo') return t('voice.listenNote.providerMnemo');
  if (provider === 'selfhosted') {
    // The host the person typed in Settings, or the plain words when there is none to read.
    const host = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(cfg?.cloud?.baseUrl ?? '')?.[1];
    return host || t('voice.listenNote.providerSelfHosted');
  }
  return PROVIDER_NAMES[provider] ?? provider;
}

/**
 * The file name to write, free in this folder: the stamp is to the minute, so a
 * second listen in the same minute gets « … 2 », never the first one's file.
 *
 * @param base - The note's name, already cleaned for a file system (noteFileName)
 * @param taken - Whether a path is already a file
 */
export async function freeListenNotePath(root: string, base: string, taken: (path: string) => Promise<boolean>): Promise<string> {
  for (let n = 1; n <= 50; n++) {
    const path = `${root}/${n === 1 ? base : `${base} ${n}`}.md`;
    if (!(await taken(path))) return path;
  }
  throw new Error(`no free name for "${base}" after 50 tries`);
}
