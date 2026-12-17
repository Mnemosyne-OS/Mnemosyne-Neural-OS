// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeText — a plane whose content is words.
 *
 * A text plane stays EDITABLE for as long as it exists. It is not baked into a
 * picture when you look away, it carries its own words and its own type, and an
 * export draws it at whatever size the export happens to be. That is what makes
 * it worth having over drawing the words into an image once: a title you cannot
 * fix is a title you redo from scratch.
 *
 * ⛔ It has no file. Everything in the studio that needs BYTES (a matte, a zone,
 * saving into a vault, an adjustment baked onto a picture) must refuse it by
 * name rather than act on a plane with nothing to read.
 *
 * @module studio/planeText
 */

/** What a text plane says, and how it looks saying it. */
export interface PlaneText {
  value: string;
  /** In board points, at zoom 1. Scales with the plane like everything else. */
  size: number;
  color: string;
  weight: 400 | 700;
  /** Slanted (doc 92 §22). Absent on a text stored before it existed = upright. */
  italic?: boolean;
  underline?: boolean;
  /** Struck through. */
  strike?: boolean;
  align: 'left' | 'center' | 'right';
  /** A stack, not a single family: the first name is the wish and the rest is
   *  what the machine actually has. One of TEXT_FONTS, or a system family
   *  wrapped by `systemFontStack`. */
  font: string;
}

export const TEXT_FONTS = [
  { id: 'sans', stack: 'Inter, "Segoe UI", system-ui, sans-serif' },
  { id: 'serif', stack: 'Georgia, "Times New Roman", serif' },
  { id: 'mono', stack: '"JetBrains Mono", Consolas, monospace' },
] as const;

/**
 * A font family of THIS machine as a stack: the family, then the generic
 * fallback, so a board opened on a machine without it still reads.
 */
export function systemFontStack(family: string): string {
  return `"${family}", sans-serif`;
}

/** The family a system stack names, or null for anything else (a built-in stack included). */
export function systemFamilyOf(stack: string): string | null {
  const m = /^"([^"\\;{}<>]{1,120})", sans-serif$/.exec(stack);
  return m?.[1] ?? null;
}

export const TEXT_MIN_SIZE = 8;
export const TEXT_MAX_SIZE = 400;

/** A new text plane's words, before anyone types. Empty on purpose: a
 *  placeholder someone forgets to replace ships as the placeholder. */
export function makeText(): PlaneText {
  return {
    value: '',
    size: 48,
    color: '#ffffff',
    weight: 700,
    align: 'left',
    font: TEXT_FONTS[0].stack,
  };
}

/** Reads a stored text back, keeping only what is shaped like one. */
export function cleanText(raw: unknown): PlaneText | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Partial<PlaneText>;
  if (typeof t.value !== 'string') return undefined;
  const base = makeText();
  return {
    // Capped: this is user data that survived app versions, and it lands in a
    // canvas measurement.
    value: t.value.slice(0, 2000),
    size: Number.isFinite(t.size)
      ? Math.min(TEXT_MAX_SIZE, Math.max(TEXT_MIN_SIZE, Math.round(Number(t.size))))
      : base.size,
    color: typeof t.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : base.color,
    weight: t.weight === 400 ? 400 : 700,
    // Only a real `true` turns them on: a stored "yes" is not a style.
    ...(t.italic === true ? { italic: true } : {}),
    ...(t.underline === true ? { underline: true } : {}),
    ...(t.strike === true ? { strike: true } : {}),
    align: t.align === 'center' || t.align === 'right' ? t.align : 'left',
    // 🚨 A stored font lands in CSS and in the exported HTML: only a built-in
    // stack or a clean system stack passes, anything else is the default.
    font: typeof t.font === 'string' && (TEXT_FONTS.some(f => f.stack === t.font) || systemFamilyOf(t.font))
      ? t.font : base.font,
  };
}

/** The CSS `text-decoration` line value, or '' for none. */
export function textDecorationCss(text: PlaneText): string {
  return [text.underline ? 'underline' : '', text.strike ? 'line-through' : ''].filter(Boolean).join(' ');
}

/** The CSS font shorthand, so the board and the export describe one type. */
export function fontCss(text: PlaneText, scale = 1): string {
  return `${text.italic ? 'italic ' : ''}${text.weight} ${Math.max(1, text.size * scale)}px ${text.font}`;
}

/**
 * The words as lines, honouring what the person typed AND the plane's width.
 *
 * Their own line breaks are kept: someone who pressed Enter meant it. Long
 * lines are then wrapped to the plane, so a title does not run off the page it
 * was written for.
 *
 * @param measure - How wide a string is, in the same units as `width`.
 *                  Injected so this is testable without a canvas.
 */
export function layoutLines(
  text: PlaneText,
  width: number,
  measure: (s: string) => number,
): string[] {
  const out: string[] = [];
  for (const paragraph of text.value.split('\n')) {
    if (paragraph === '') { out.push(''); continue; }
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > width) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
}

/** Line height as a share of the size. Tight enough for a title, loose enough
 *  for two lines of it to read as two lines. */
export const TEXT_LINE_HEIGHT = 1.2;

/** How tall a text plane is, given its lines. The board needs a height and a
 *  text plane has no picture to take one from. */
export function textHeight(text: PlaneText, lines: number): number {
  return Math.max(1, Math.round(text.size * TEXT_LINE_HEIGHT * Math.max(1, lines)));
}
