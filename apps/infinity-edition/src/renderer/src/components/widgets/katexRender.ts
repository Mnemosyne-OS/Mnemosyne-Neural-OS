// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * katexRender — KaTeX for the text `MiniMarkdown` draws (chat, note reader,
 * agenda, Epiphany). The Notes editor and the neural map's title formula
 * (`neural/MathInsight`, app text only) have their own.
 *
 * ⛔ Never import this statically. `MiniMarkdown` is imported by every surface
 * that shows text (the chat, notes, agenda, Epiphany) and `bootImportsDrift`
 * refuses `katex` in the boot graph; `MathSpan` reaches this file with
 * `import()` the first time a formula is on screen, so a reply without math
 * never pays for it (`MiniMarkdown.math.test.tsx` refuses a static import).
 */
import katex from 'katex';
import 'katex/dist/katex.min.css';

/**
 * TeX to HTML. `throwOnError: false` draws a bad formula as red source instead
 * of throwing, and `trust` stays at its default (false), so `\href`,
 * `\includegraphics` and friends from a model's reply are refused: the TeX
 * comes from CONTENT, the same reason `MiniMarkdown` filters link schemes.
 * `maxSize` caps every user-set size (`\rule{500em}{500em}` was an 8 000 px
 * black block in a chat bubble, KaTeX's default being no cap).
 */
export function renderTex(tex: string, display: boolean): string {
  return katex.renderToString(tex, { displayMode: display, throwOnError: false, trust: false, maxSize: 20 });
}
