// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteText — what of a note the explorer's editor may touch (doc 174 §15).
 *
 * The YAML header (`---` … `---`) of a note written by Obsidian, AFFiNE or the
 * Notes app carries fields this editor knows nothing about (aliases, cssclass,
 * dates). The editor gets the BODY only; the header goes back to the disk
 * byte for byte. The Notes app rebuilds its own header (title, spine, tags):
 * using that here would erase another program's fields.
 *
 * The text is LF here: main strips CRLF on the way in and puts it back.
 *
 * @module components/widgets/explorer/noteText
 */

const HEADER = /^---\n[\s\S]*?\n---(?:\n|$)/;

export interface NoteParts {
  /** The header exactly as read, its closing line included; '' when there is none. */
  head: string;
  body: string;
}

export function splitNote(text: string): NoteParts {
  const m = HEADER.exec(text);
  return m ? { head: m[0], body: text.slice(m[0].length) } : { head: '', body: text };
}

export function joinNote(parts: NoteParts): string {
  return parts.head + parts.body;
}

/**
 * The header's fields as `[key, text]` rows to SHOW, in file order: `key:
 * value`, `key: [a, b]`, and `key:` followed by `- item` lines, each flattened
 * to one line. A note exported from Notion or Obsidian is often nothing but
 * these (rating, status, date finished); without them it opened as a blank page.
 *
 * Display only: the header itself is still written back byte for byte. The
 * same reading feeds memory in core-engine (`readFrontmatterParts`); the two
 * are kept alike by hand (the renderer cannot import the sealed core): an
 * inline list keeps a quoted comma inside its item in both.
 *
 * @param head - The header as `splitNote` returned it, fences included
 */
export function noteProperties(head: string): Array<[string, string]> {
  const inner = head.replace(/^---\r?\n/, '').replace(/\r?\n?---\s*$/, '');
  const rows: Array<[string, string]> = [];
  let current: { key: string; parts: string[] } | null = null;
  const flush = (): void => {
    if (!current) return;
    const text = current.parts
      .map(p => p.trim().replace(/^["']|["']$/g, '').trim())
      .filter(p => p && p !== 'null' && p !== '~')
      .join(', ');
    if (text) rows.push([current.key, text]);
    current = null;
  };
  for (const line of inner.split(/\r?\n/)) {
    // Any letter may open a key: a French Notion base writes `Évaluation:`.
    const top = line.match(/^([\p{L}\p{N}_][^:]*?):(?:\s+(.*))?$/u);
    if (top && top[1] !== undefined) {
      flush();
      current = { key: top[1].trim(), parts: [] };
      const inline = (top[2] ?? '').trim();
      if (inline.startsWith('[') && inline.endsWith(']')) current.parts.push(...splitInlineList(inline.slice(1, -1)));
      else if (inline && inline !== '|' && inline !== '>') current.parts.push(inline);
      continue;
    }
    if (current && line.trim()) current.parts.push(line.trim().replace(/^-\s*/, ''));
  }
  flush();
  return rows;
}

/** One `Key: value` line Notion writes under the title of an exported page. */
const NOTION_LINE = /^([\p{L}\p{N}][\p{L}\p{N} _'’-]{0,39}):\s+(\S.*)$/u;

/**
 * The properties of a page exported by Notion itself, as `[key, text]` rows to
 * SHOW. Notion's Markdown export has no YAML header: it writes `# Title`, a
 * blank line, then one `Key: value` line per property. Two or more such lines
 * in a row count; one alone is ordinary text ("Note: call back").
 *
 * Display only, and the lines stay in the body (they are text the person can
 * search and edit). The same reading feeds memory in core-engine
 * (`notionExportParts`); the two are kept alike by hand.
 *
 * @param body - The note's text when it has no YAML header
 */
export function notionExportProperties(body: string): Array<[string, string]> {
  const lines = body.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && !(lines[i] ?? '').trim()) i++;
  if (!/^#\s+\S/.test(lines[i] ?? '')) return [];
  i++;
  while (i < lines.length && !(lines[i] ?? '').trim()) i++;
  const rows: Array<[string, string]> = [];
  for (; i < lines.length; i++) {
    const m = NOTION_LINE.exec((lines[i] ?? '').trim());
    if (!m || m[1] === undefined || m[2] === undefined) break;
    rows.push([m[1].trim(), m[2].trim()]);
  }
  return rows.length >= 2 ? rows : [];
}

/** The items of an inline YAML list, commas inside quotes kept: `a, "b, c"` → [a, "b, c"]. */
function splitInlineList(inner: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (const ch of inner) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === ',') { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** Notes are Markdown files; the editor never opens anything else. */
export const isNote = (name: string): boolean => /\.(md|markdown)$/i.test(name);

/**
 * What the explorer's side panel does with a file (§15, §17): a Markdown note
 * in the Notes editor, plain text in a plain text area, a PDF drawn page by
 * page. `null`: the panel does not open it (the program of the OS does).
 * The text list is main's `TEXT_EDITABLE`: never code, never JSON.
 */
export type DocPanelKind = 'note' | 'text' | 'pdf';
export function docPanelKind(name: string): DocPanelKind | null {
  if (isNote(name)) return 'note';
  if (/\.(txt|csv|log)$/i.test(name)) return 'text';
  if (/\.pdf$/i.test(name)) return 'pdf';
  return null;
}

/** A wiki link `[[Name]]` from a note: the note of that name next to it. */
export function linkedNotePath(fromPath: string, name: string): string {
  const sep = fromPath.includes('\\') ? '\\' : '/';
  const dir = fromPath.slice(0, Math.max(fromPath.lastIndexOf('\\'), fromPath.lastIndexOf('/')));
  const target = (name.split('|')[0] ?? '').split('#')[0]?.trim() ?? '';
  return `${dir}${sep}${isNote(target) ? target : `${target}.md`}`;
}
