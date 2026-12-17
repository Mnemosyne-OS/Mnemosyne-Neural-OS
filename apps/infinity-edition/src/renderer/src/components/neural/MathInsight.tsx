// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MathInsight — a KaTeX renderer for the Neural Graph's hero overlay.
 *
 * The per-topology title/formula/description table lives in its own
 * `neuralTopologyInsight.ts`: this file exports a React component, and a
 * `.tsx` exporting a component AND a plain function is the Fast-Refresh trap
 * this codebase has hit and fixed before.
 */
import katex from 'katex';

/** Renders a TeX string via KaTeX, falling back to the raw source on error. */
export function MathFormula({ tex, displayMode = false }: { tex: string; displayMode?: boolean }) {
  try {
    const html = katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
    });
    return <span dangerouslySetInnerHTML={{ __html: html }} />;
  } catch (err) {
    // `throwOnError: false` turns parse errors into red source; only an
    // internal KaTeX failure lands here. Shown as the raw source, and said.
    console.warn('[MathInsight] KaTeX could not render a formula, showing its source', err);
    return <span style={{ color: 'var(--danger)', fontFamily: 'monospace' }}>{tex}</span>;
  }
}
