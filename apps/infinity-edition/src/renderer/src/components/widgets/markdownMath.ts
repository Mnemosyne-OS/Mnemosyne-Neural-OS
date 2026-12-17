// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * markdownMath — where the TeX is in a line of markdown, and nothing else.
 *
 * Pure and import-free on purpose: `MiniMarkdown` is reached from the boot
 * graph, and KaTeX is one of the packages that graph refuses. Deciding WHAT is
 * math costs a regex; drawing it costs KaTeX, which `MathSpan` loads with
 * `import()` only once a formula is actually on screen.
 *
 * The four spellings models actually send are accepted: `$…$` and `\(…\)`
 * inline, `$$…$$` and `\[…\]` displayed. GPT and Gemini lean on the backslash
 * forms, local models on the dollars, and a renderer that knows only one of
 * them shows the other raw.
 *
 * 🚨 A dollar is also money. "it costs $5 and $10" must stay text, so the
 * single-dollar form follows Pandoc's rule: the opening `$` is not followed by
 * a space, the closing one is not preceded by one, and it is not followed by a
 * digit ("$5-$10" is a range, not a formula). An escaped `\$` never opens.
 */

/**
 * Past this many characters a formula is shown as its source. KaTeX runs on the
 * UI thread: measured on katex 0.16.47, 20 000 characters took 0.3 s in Node and
 * 2.4 s under jsdom, 50 000 took 1.5 s and left 7.5 MB of HTML in the cache. The
 * reader of notes draws a whole `.md`, where such a block can be pasted. A real
 * formula, even a long derivation, is a few hundred characters.
 */
export const MAX_TEX_CHARS = 4_000;

/** One piece of a line: plain markdown, or a formula with its display mode. */
export type MathSegment =
  | { kind: 'text'; text: string }
  | { kind: 'math'; tex: string; display: boolean; raw: string };

/**
 * The inline pattern, alternatives in priority order at the same position.
 * `$$` is tried before `$` so a displayed formula is never read as two empty
 * inline ones.
 */
const INLINE_MATH = new RegExp(
  [
    String.raw`(?<!\\)\$\$([^$]+?)\$\$`,                 // 1: $$…$$ on one line
    String.raw`\\\[(.+?)\\\]`,                           // 2: \[…\] on one line
    String.raw`\\\((.+?)\\\)`,                           // 3: \(…\)
    // 4: $…$, Pandoc rule. The body takes an escaped character whole, so `\$`
    // inside a formula never closes it, and it never ENDS on a `$`: "max $$$"
    // is text, not a formula made of one dollar.
    String.raw`(?<![\\$])\$(?=\S)((?:[^$\n\\]|\\[^\n])*?(?:[^\s$\\]|\\[^\n]))\$(?![\d$])`,
  ].join('|'),
  'g',
);

/**
 * The regex source for a formula, so `MiniMarkdown` can place it in its own
 * inline alternation and let the leftmost match win: a backtick that opens
 * BEFORE a dollar keeps its code span, a dollar that opens before an asterisk
 * keeps `a*b` out of italics.
 */
export const INLINE_MATH_SOURCE = INLINE_MATH.source;

/**
 * Reads the capture groups of one {@link INLINE_MATH_SOURCE} match, starting at
 * `offset` (the index of its first group inside a larger alternation).
 * Returns null when none of the four groups took part.
 */
export function mathFromGroups(
  groups: ReadonlyArray<string | undefined>,
  offset: number,
): { tex: string; display: boolean } | null {
  const [dd, br, pa, d] = [groups[offset], groups[offset + 1], groups[offset + 2], groups[offset + 3]];
  if (dd !== undefined) return { tex: dd.trim(), display: true };
  if (br !== undefined) return { tex: br.trim(), display: true };
  if (pa !== undefined) return { tex: pa.trim(), display: false };
  if (d !== undefined) return { tex: d, display: false };
  return null;
}

/** Splits one line into text and formulas. A line with no formula is one text segment. */
export function splitInlineMath(line: string): MathSegment[] {
  const out: MathSegment[] = [];
  const re = new RegExp(INLINE_MATH.source, 'g');
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    const math = mathFromGroups(m, 1);
    if (!math || !math.tex) continue;
    if (m.index > last) out.push({ kind: 'text', text: line.slice(last, m.index) });
    out.push({ kind: 'math', ...math, raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < line.length || out.length === 0) out.push({ kind: 'text', text: line.slice(last) });
  return out;
}

/**
 * A displayed formula that spans lines: `$$` or `\[` alone at the start of
 * `lines[start]`, closed by `$$` or `\]` on a later line (or at the end of the
 * same one). `after` is the text that follows the closing delimiter on its
 * line, for the caller to render after the formula.
 *
 * 🎭 No closing delimiter yet returns null, never a formula: while a reply is
 * still streaming the closing `$$` has simply not arrived, and the lines stay
 * raw text until it does. Rendering the half would draw KaTeX's error box on
 * every frame of a perfectly good answer.
 */
export function readDisplayBlock(
  lines: ReadonlyArray<string>,
  start: number,
): { tex: string; next: number; after: string } | null {
  const first = (lines[start] ?? '').trim();
  const open = first.startsWith('$$') ? '$$' : first.startsWith('\\[') ? '\\[' : null;
  if (!open) return null;
  const close = open === '$$' ? '$$' : '\\]';
  const rest = first.slice(open.length);
  // Opened and closed on the same line: that is the inline pattern's job.
  if (rest.includes(close)) return null;

  const body: string[] = rest.trim() ? [rest] : [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const at = line.indexOf(close);
    if (at === -1) { body.push(line); continue; }
    const before = line.slice(0, at);
    if (before.trim()) body.push(before);
    const tex = body.join('\n').trim();
    // What follows the closing delimiter on its line ("$$ où x est la
    // largeur") is returned, never dropped: it was visible in the source
    // while KaTeX loaded, and vanished once the formula was drawn.
    return tex ? { tex, next: i + 1, after: line.slice(at + close.length) } : null;
  }
  return null;
}
