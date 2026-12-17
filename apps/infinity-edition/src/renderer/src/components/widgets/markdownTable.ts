// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * markdownTable — the pipe tables a reply or a note writes, read as rows.
 *
 * The chat's MiniMarkdown had no table: a local model summarising a research
 * report copied its tables faithfully, and the bubble showed `| Corpus | n |`
 * and `|---|---|` as text. The cell split is the one `CapturedMarkdown` already
 * used, moved here so both renderers read a row the same way.
 */

/** A row's cells: outer pipes dropped, `\|` kept as a literal pipe, each trimmed. */
export function splitTableRow(row: string): string[] {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '')
    .split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

/** The `|---|:---:|` line under a header. */
export function isTableSeparator(row: string): boolean {
  return /^\|?\s*:?-{2,}/.test(row.trim());
}

const isTableLine = (line: string): boolean => line.trimStart().startsWith('|');

/**
 * The table that starts at `lines[start]`, or null.
 *
 * A table is a header line followed by its separator, as in GFM. A lone line
 * starting with `|` is a sentence, and a header whose separator has not
 * streamed in yet stays text for a frame rather than flashing as a one-row
 * table. Body rows run until the first line that does not start with a pipe.
 */
export function readTable(lines: readonly string[], start: number): { header: string[]; rows: string[][]; next: number } | null {
  const head = lines[start] ?? '';
  const sep = lines[start + 1] ?? '';
  if (!isTableLine(head) || !isTableLine(sep) || !isTableSeparator(sep)) return null;
  const rows: string[][] = [];
  let i = start + 2;
  while (i < lines.length && isTableLine(lines[i] ?? '')) rows.push(splitTableRow(lines[i++] ?? ''));
  return { header: splitTableRow(head), rows, next: i };
}
