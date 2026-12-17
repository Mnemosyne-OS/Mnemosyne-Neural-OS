// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteHighlights — coloured highlights, and the remarks attached to them.
 *
 * The editor had one highlight (`==text==`, yellow, hardcoded as an inline
 * style). Two things were missing from a notes app people actually read in:
 * colours that MEAN something (read / to check / disagree), and a way to say
 * WHY a passage is marked without editing the passage itself.
 *
 * Both live in the file, in a form that stays valid Markdown and degrades
 * honestly everywhere else:
 *
 *     ==plain==                                     → the yellow it always was
 *     <mark class="hl-green">text</mark>            → a colour
 *     <mark class="hl-green" data-remark="…">…</mark> → a colour + a remark
 *
 * Inline HTML is Markdown. Another editor shows the highlight (it just ignores
 * the class), and the remark travels with the file rather than in a sidecar
 * database that the next tool would drop on the floor — the same reason
 * everything else here is written into the note.
 *
 * @module components/widgets/notes/noteHighlights
 */

/** Highlight colours, in palette order. `yellow` is what `==text==` means. */
export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;

export type HighlightColor = typeof HIGHLIGHT_COLORS[number];

/** CSS class carrying a colour (defined once, in globals.css). */
export function highlightClass(color: HighlightColor): string {
  return `hl-${color}`;
}

/**
 * Swatch fills for the palette chips — the same values as the `mark.hl-*`
 * washes in globals.css. Held ONCE: four surfaces (the selection bubble, the
 * remark panel, the tree's colour filter, the annotations tab) each carried a
 * copy, and a copy is a drift waiting to happen.
 */
export const HIGHLIGHT_SWATCH: Record<HighlightColor, string> = {
  yellow: '#ffd54f',
  green:  '#66bb6a',
  blue:   '#42a5f5',
  pink:   '#ec407a',
  purple: '#ab47bc',
};

/** The colour a `<mark>` carries, or null when it is not one of ours. */
export function colorOfMark(el: { classList: DOMTokenList }): HighlightColor | null {
  for (const color of HIGHLIGHT_COLORS) {
    if (el.classList.contains(highlightClass(color))) return color;
  }
  return null;
}

/** Escapes text for a double-quoted HTML attribute written into a note. */
export function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Decodes the handful of entities a remark attribute can carry. */
export function decodeAttribute(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * The Markdown for a highlighted span.
 *
 * @param color - Palette colour
 * @param text - The highlighted text, already in Markdown
 * @param remark - Optional remark attached to it
 * @returns Markdown (inline HTML) for the note file
 */
export function highlightMarkdown(color: HighlightColor, text: string, remark?: string): string {
  // A plain yellow highlight keeps the short form: it is what every note in the
  // workspace already contains, and what other editors understand best.
  if (color === 'yellow' && !remark) return `==${text}==`;
  const attr = remark ? ` data-remark="${escapeAttribute(remark)}"` : '';
  return `<mark class="${highlightClass(color)}"${attr}>${text}</mark>`;
}

/**
 * Matches a highlight in text that has already had `& < >` escaped for HTML.
 *
 * Group 1: colour. Group 2: the raw `data-remark` attribute value (still
 * escaped). Group 3: the highlighted content.
 */
export const ESCAPED_MARK_RE =
  /&lt;mark class="hl-(yellow|green|blue|pink|purple)"(?: data-remark="([^"]*)")?&gt;([\s\S]*?)&lt;\/mark&gt;/g;

/** One highlight found in a note, in the order it appears. */
export interface NoteHighlight {
  color: HighlightColor;
  /** The highlighted passage, as written (Markdown, un-decoded). */
  text: string;
  /** The remark attached to it, decoded; empty when there is none. */
  remark: string;
  /** Character offset in the source, so two identical passages stay distinct. */
  offset: number;
  /** The exact source it was read from — what a markdown-level edit replaces. */
  raw: string;
}

/** Matches a highlight in RAW markdown (both spellings). */
const RAW_MARK_RE =
  /<mark class="hl-(yellow|green|blue|pink|purple)"(?: data-remark="([^"]*)")?>([\s\S]*?)<\/mark>|==([^=\n]+)==/g;

/**
 * The text with its highlight wrappers removed — `<mark …>x</mark>` and
 * `==x==` give back `x`. What a heading reads as when its text becomes an
 * outline label or a `data-heading` attribute: a raw `<mark>` tag there would
 * put quotes inside a quoted attribute and leak tag fragments into the title.
 */
export function stripHighlightSyntax(text: string): string {
  return text.replace(RAW_MARK_RE, (_m, _color, _remark, body, plain) => body ?? plain ?? '');
}

/**
 * Every highlight in a note, in reading order.
 *
 * Read from the Markdown rather than from the rendered DOM on purpose: the
 * annotations panel must list what the FILE holds, including for a note that is
 * open in another tab or not open at all.
 *
 * @param markdown - The note's source
 * @returns The highlights, in the order they appear
 */
export function extractHighlights(markdown: string): NoteHighlight[] {
  const out: NoteHighlight[] = [];
  RAW_MARK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = RAW_MARK_RE.exec(markdown)) !== null) {
    if (match[4] !== undefined) {
      out.push({ color: 'yellow', text: match[4], remark: '', offset: match.index, raw: match[0] });
      continue;
    }
    out.push({
      color: match[1] as HighlightColor,
      text: match[3] ?? '',
      remark: match[2] ? decodeAttribute(match[2]) : '',
      offset: match.index,
      raw: match[0],
    });
  }
  return out;
}

/**
 * Whether a note carries a highlight in any of the given colours.
 *
 * @param markdown - The note's source
 * @param colors - Colours to look for; an empty list means "no filter" (true)
 * @returns True when the note matches the filter
 */
export function hasHighlightColor(markdown: string, colors: HighlightColor[]): boolean {
  if (colors.length === 0) return true;
  // Cheap reject before the scan: most notes carry no highlight at all.
  if (!markdown.includes('==') && !markdown.includes('class="hl-')) return false;
  return extractHighlights(markdown).some(h => colors.includes(h.color));
}

/**
 * The DOM node of the n-th highlight of a note.
 *
 * Anchored on ORDER, not on text: the marks in the document and the highlights
 * read from the Markdown come from the same source in the same order, so the
 * n-th of one is the n-th of the other. Text is only the check — a highlight
 * spanning a paragraph break becomes two `<mark>` elements in the DOM, and then
 * the counts no longer line up and the text is what finds the right one.
 *
 * @param root - Element to search under (the editor pane)
 * @param index - Position of the highlight in `extractHighlights` order
 * @param text - Its text, emphasis stripped, for the fallback and the check
 * @returns The element to scroll to, or null when the note holds none
 */
export function findHighlightElement(root: ParentNode, index: number, text: string): HTMLElement | null {
  const marks = [...root.querySelectorAll<HTMLElement>('mark')];
  if (marks.length === 0) return null;

  const normalize = (v: string) => v.replace(/\s+/g, ' ').trim();
  const wanted = normalize(text);

  const byIndex = marks[index];
  if (byIndex && (!wanted || normalize(byIndex.textContent ?? '') === wanted)) return byIndex;

  // Counts drifted: fall back to the text, then to the closest thing to it.
  const exact = marks.filter(el => normalize(el.textContent ?? '') === wanted);
  if (exact.length > 0) return exact[Math.min(index, exact.length - 1)] ?? null;
  const partial = marks.find(el => wanted && normalize(el.textContent ?? '').includes(wanted));
  return partial ?? byIndex ?? null;
}

/**
 * The note without one of its highlights — the text stays, the mark goes.
 *
 * Used when the editor is not mounted (the note is being READ, not edited), so
 * there is no DOM to mutate; the exact source of the highlight is replaced
 * rather than a pattern re-matched, which is why every highlight carries `raw`.
 *
 * @param markdown - The note's source
 * @param highlight - The highlight to take off, as extractHighlights read it
 * @returns The source with that one highlight removed
 */
export function withoutHighlight(markdown: string, highlight: NoteHighlight): string {
  const { offset, raw, text } = highlight;
  // Offsets go stale the moment the note is edited elsewhere; check before
  // cutting, or a stale index silently mangles a different passage.
  if (markdown.slice(offset, offset + raw.length) !== raw) return markdown;
  return markdown.slice(0, offset) + text + markdown.slice(offset + raw.length);
}
