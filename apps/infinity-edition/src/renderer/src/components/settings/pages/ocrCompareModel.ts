// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ocrCompareModel — the pure parts of the OCR compare card (doc 240): what our
 * bench says each engine is good at, which engine draws the original page, and
 * how an engine's output is cut into text and tables for display.
 */

/** A use an engine earned a badge for on the OCR bench v2 (research/ocr-hw/RAPPORT.md §9). */
export type OcrBenchTag = 'tech' | 'tables' | 'photos' | 'poor' | 'handwriting' | 'rebuild' | 'fast';

/**
 * Badges measured on OUR bench (112 images, CPU, 2026-11-14), by app engine id.
 * The card says where they come from: they are not a measure of the person's
 * document. An engine missing here earned none.
 */
export const OCR_BENCH_TAGS: Readonly<Record<string, readonly OcrBenchTag[]>> = {
  'lighton-ocr': ['tech', 'tables', 'photos', 'poor', 'handwriting', 'rebuild'],
  'glm-ocr': ['photos', 'poor', 'handwriting'],
  mineru: ['tech', 'fast'],
};

/** Engines that draw a PDF page in main (no Python to wake), best first. */
const DRAWS_IN_MAIN = ['lighton-ocr', 'glm-ocr'];

/**
 * The installed engine that draws the original page: one that draws in main
 * when there is one, so the preview never waits behind a sidecar that is busy
 * reading for the trial. `undefined` = let main use the active engine.
 */
export function previewEngine(installed: readonly string[]): string | undefined {
  return DRAWS_IN_MAIN.find((id) => installed.includes(id)) ?? installed[0];
}

/** One piece of an engine's output: running text (Markdown) or a table. */
export type OcrSegment = { kind: 'text'; text: string } | { kind: 'table'; rows: string[][] };

/** Strips tags and decodes the few entities OCR engines write. */
function cellText(html: string): string {
  return html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

/** The rows of an HTML `<table>`: `<tr>` by `<tr>`, `<td>`/`<th>` by cell. */
function htmlRows(table: string): string[][] {
  const rows: string[][] = [];
  for (const tr of table.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) ?? []).map(cellText);
    if (cells.length) rows.push(cells);
  }
  return rows;
}

/** A Markdown pipe row's cells; `null` for the `|---|---|` separator. */
function pipeRow(line: string): string[] | null {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = inner.split('|').map((c) => c.trim());
  if (cells.every((c) => /^:?-{2,}:?$/.test(c))) return null;
  return cells;
}

/**
 * Cuts an engine's output into text and tables, so a table shows as a grid in
 * every column whether the engine wrote it in HTML (LightOnOCR, MinerU) or as
 * Markdown pipes. Any other HTML tag in the text is dropped, never rendered.
 */
export function splitOcrTables(output: string): OcrSegment[] {
  const out: OcrSegment[] = [];
  let buf: string[] = [];
  const flush = (): void => {
    const text = buf.join('\n').replace(/<[^>]+>/g, '').trim();
    if (text) out.push({ kind: 'text', text });
    buf = [];
  };
  const parts = output.split(/(<table[\s\S]*?<\/table>)/i);
  for (const part of parts) {
    if (/^<table/i.test(part)) {
      flush();
      const rows = htmlRows(part);
      if (rows.length) out.push({ kind: 'table', rows });
      continue;
    }
    const lines = part.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      if (/^\s*\|.*\|\s*$/.test(line)) {
        flush();
        const rows: string[][] = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i] ?? '')) {
          const row = pipeRow(lines[i] ?? '');
          if (row) rows.push(row);
          i++;
        }
        i--;
        if (rows.length) out.push({ kind: 'table', rows });
        continue;
      }
      buf.push(line);
    }
  }
  flush();
  return out;
}

/** A trial id unique enough for one card on one machine. */
export function newTrialId(engine: string): string {
  return `${engine}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The page list the person typed (« 1, 4, 7 », 1-based) → 0-based indexes.
 * Page 1 is always read first: it is the page every column is compared on.
 */
export function parsePageList(typed: string): number[] {
  const nums = typed.split(/[\s,;]+/).map((s) => Number(s)).filter((n) => Number.isInteger(n) && n >= 1);
  return [...new Set([0, ...nums.map((n) => n - 1)])].sort((a, b) => a - b);
}
