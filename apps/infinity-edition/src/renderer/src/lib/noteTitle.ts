// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteTitle — give a Markdown note another title, in the two places a note of
 * this app carries it: the front matter's `title:` line, and its first `# `
 * heading (doc 31 §14.8). The file name is not touched: renaming a file that a
 * window shows and a writer may be writing is another change.
 *
 * Pure. Lines without either place are left as they are.
 *
 * @module lib/noteTitle
 */

/** The longest title kept from a model. */
export const TITLE_MAX_CHARS = 80;
/** The most words a proposed title may hold: past it the model recited the text. */
export const TITLE_MAX_WORDS = 12;
/** A title asked of the cloud, once the person said yes, waits this long at most (doc 31 §14.13). */
export const TITLE_ASK_TIMEOUT_MS = 30_000;

/**
 * A model's answer as a title: one line, no markdown or quotes; '' when
 * nothing usable. 🎭 Too long is REFUSED, never cut: a small model that
 * recites the paragraph would otherwise propose its first 80 characters, cut
 * mid-word, as a title (doc 31 §14.12).
 */
export function cleanProposedTitle(raw: string): string {
  const first = raw.split(/\r?\n/).map(l => l.trim()).find(l => l.length > 0) ?? '';
  const title = first
    .replace(/^(title|titre)\s*:\s*/i, '')
    .replace(/^[#*\s"'«»“”]+|[*\s"'«»“”.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (title.length > TITLE_MAX_CHARS) return '';
  if ((title.match(/[\p{L}\p{N}]+/gu) ?? []).length > TITLE_MAX_WORDS) return '';
  return title;
}

/** The text with `title` in its front matter and its first heading. */
export function retitleMarkdown(text: string, title: string): string {
  const clean = title.replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return text;
  const lines = text.split('\n');
  let i = 0;
  // The front matter, when the text opens on one.
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, n) => n > 0 && l.trim() === '---');
    if (end > 0) {
      for (let n = 1; n < end; n++) {
        if (/^title:/.test(lines[n] ?? '')) lines[n] = `title: ${clean}`;
      }
      i = end + 1;
    }
  }
  for (let n = i; n < lines.length; n++) {
    if (/^#\s/.test(lines[n] ?? '')) { lines[n] = `# ${clean}`; break; }
  }
  return lines.join('\n');
}
