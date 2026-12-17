// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CapturedMarkdown — a captured page, READ rather than parsed by eye
 * (doc 87 §7.9, field 2026-09-02: « faut interpréter propre »).
 *
 * The review's Markdown editor showed the source: `[![alt](img) text](url)`
 * on every line of a real page is a developer's view, not a reader's. This
 * renders what the capture extractor emits (headings 1-6, paragraphs, nested
 * lists, quotes, fenced code, tables, rules, links, images, front matter)
 * with no dependency — the chat's MiniMarkdown knows neither images nor
 * tables nor h4+, the notes renderer lives behind the boot's lazy fence.
 *
 * Two honesty rules:
 *  - an IMAGE is a chip with its alt text, never an <img>: the renderer's
 *    CSP allows no remote image, and a grid of broken pictures would read as
 *    « the capture lost the images » when the file keeps every URL;
 *  - a LINK opens in the system browser on click (http(s) only) and never
 *    navigates this page — a review is not a browser; the address stays in
 *    the tooltip.
 */
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { isTableSeparator, splitTableRow } from '../widgets/markdownTable';

const S = {
  root: { fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-primary)', wordBreak: 'break-word' as const },
  front: { fontSize: 10.5, color: 'var(--text-muted)', padding: '6px 10px', marginBottom: 12, borderRadius: 7, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexWrap: 'wrap' as const, gap: '4px 14px' },
  p: { margin: '0 0 10px' },
  quote: { margin: '0 0 10px', padding: '4px 12px', borderLeft: '3px solid var(--border-subtle)', color: 'var(--text-secondary)' },
  pre: { margin: '0 0 10px', padding: '8px 10px', borderRadius: 7, background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)', fontSize: 11.5, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', whiteSpace: 'pre-wrap' as const },
  code: { background: 'var(--bg-surface-hover, rgba(120,120,160,0.12))', padding: '1px 5px', borderRadius: 4, fontSize: '0.9em', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
  link: { color: 'var(--accent-violet, #7c4dff)', textDecoration: 'underline', textDecorationColor: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 50%, transparent)', cursor: 'pointer' },
  img: { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0 6px', borderRadius: 5, fontSize: '0.85em', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', verticalAlign: 'baseline' },
  hr: { border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '12px 0' },
  table: { borderCollapse: 'collapse' as const, margin: '0 0 12px', fontSize: 12 },
  cell: { border: '1px solid var(--border-subtle)', padding: '4px 8px', textAlign: 'left' as const, verticalAlign: 'top' },
  list: { margin: '0 0 10px', paddingLeft: 22 },
  li: { margin: '2px 0' },
};

const HEADING_SIZE: Record<number, number> = { 1: 18, 2: 16, 3: 14, 4: 13, 5: 12.5, 6: 12.5 };

/**
 * A link opens in the system browser (field 2026-09-02: « liens non
 * cliquables »). It never navigates the renderer itself — the review dialog
 * would be gone with the page under it — and only http(s) targets are handed
 * to the OS; anything else (mailto:, javascript:, relative) stays inert.
 */
const isExternalHttp = (url: string): boolean => /^https?:\/\//i.test(url);

function openLink(e: MouseEvent<HTMLAnchorElement>, url: string): void {
  e.preventDefault();
  if (!isExternalHttp(url)) return;
  window.mnemo.openExternal(url).catch((err: unknown) => console.warn('[CapturedMarkdown] openExternal failed:', err));
}

/** Inline: images (before links — an image may sit inside a link), links,
 *  bold, italic, code. Everything else is text. */
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  // A link's text may CONTAIN an image (`[![alt](img) text](url)` — the
  // extractor emits that for every linked picture), so the link alternative
  // accepts a nested image where a plain `[^\]]` would stop at its bracket.
  const re = /(!\[([^\]]*)\]\(([^)\s]+)\))|(\[((?:!\[[^\]]*\]\([^)\s]+\)|[^\]])+?)\]\(([^)\s]+)\))|(\*\*(.+?)\*\*)|(\*(.+?)\*)|(`([^`]+)`)/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyBase}-${k++}`;
    if (m[1]) {
      const alt = (m[2] ?? '').trim();
      out.push(<span key={key} style={S.img} title={m[3]} data-md="image">🖼 {alt || 'image'}</span>);
    } else if (m[4]) {
      // Captured NOW: `m` is the loop's variable and is null by the time anyone clicks.
      const url = m[6] ?? '';
      // The anchor carries an href only for what a click would open: a javascript:
      // or data: target has no business in the DOM, even behind an intercepted click.
      out.push(<a key={key} href={isExternalHttp(url) ? url : undefined} style={S.link} title={url} data-md="link" onClick={e => openLink(e, url)}>{inline(m[5] ?? '', key)}</a>);
    } else if (m[7]) {
      out.push(<strong key={key} style={{ fontWeight: 600 }}>{inline(m[8] ?? '', key)}</strong>);
    } else if (m[9]) {
      out.push(<em key={key}>{inline(m[10] ?? '', key)}</em>);
    } else if (m[11]) {
      out.push(<code key={key} style={S.code}>{m[12]}</code>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The leading `---` block, when present, as { fields, rest }. */
function splitFrontMatter(text: string): { fields: Array<[string, string]>; rest: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { fields: [], rest: text };
  const fields: Array<[string, string]> = [];
  for (const line of (m[1] ?? '').split('\n')) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (kv) fields.push([kv[1] ?? '', (kv[2] ?? '').replace(/^"(.*)"$/, '$1')]);
  }
  return { fields, rest: text.slice(m[0].length) };
}

const listItem = (line: string): { depth: number; ordered: boolean; text: string } | null => {
  const m = /^(\s*)(?:[-*•]|(\d+)\.)\s+(.*)$/.exec(line);
  if (!m) return null;
  return { depth: Math.floor((m[1] ?? '').length / 2), ordered: m[2] !== undefined, text: m[3] ?? '' };
};

/** A run of list lines → nested <ul>/<ol>, by indentation. */
function renderList(items: Array<{ depth: number; ordered: boolean; text: string }>, start: number, depth: number, keyBase: string): { node: ReactNode; next: number } {
  const ordered = items[start]?.ordered ?? false;
  const lis: ReactNode[] = [];
  let i = start;
  for (;;) {
    const it = items[i];
    if (!it || it.depth < depth) break;
    i++;
    // A deeper run right after this item is ITS sublist.
    let sub: ReactNode = null;
    const nextDepth = items[i]?.depth;
    if (nextDepth !== undefined && nextDepth > depth) {
      const r = renderList(items, i, nextDepth, `${keyBase}-${i}`);
      sub = r.node;
      i = r.next;
    }
    lis.push(<li key={`${keyBase}-${i}`} style={S.li}>{inline(it.text, `${keyBase}-${i}`)}{sub}</li>);
  }
  const node = ordered ? <ol key={keyBase} style={S.list}>{lis}</ol> : <ul key={keyBase} style={S.list}>{lis}</ul>;
  return { node, next: i };
}

function renderTable(rows: string[], keyBase: string): ReactNode {
  const cells = splitTableRow;
  const body = rows.filter(r => !isTableSeparator(r));
  if (body.length === 0) return null;
  const [head, ...rest] = body;
  if (head === undefined) return null;
  return (
    <div key={keyBase} style={{ overflowX: 'auto' }}>
      <table style={S.table}>
        <thead><tr>{cells(head).map((c, i) => <th key={i} style={{ ...S.cell, fontWeight: 600 }}>{inline(c, `${keyBase}-h${i}`)}</th>)}</tr></thead>
        <tbody>{rest.map((r, ri) => <tr key={ri}>{cells(r).map((c, ci) => <td key={ci} style={S.cell}>{inline(c, `${keyBase}-${ri}-${ci}`)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export default function CapturedMarkdown({ text, style }: { text: string; style?: CSSProperties }) {
  const { fields, rest } = splitFrontMatter(text);
  const lines = rest.split('\n');
  const at = (n: number): string => lines[n] ?? '';
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  const key = () => `b${k++}`;
  while (i < lines.length) {
    const line = at(i);
    if (!line.trim()) { i++; continue; }
    if (line.trimStart().startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !at(i).trimStart().startsWith('```')) code.push(at(i++));
      i++;
      blocks.push(<pre key={key()} style={S.pre}>{code.join('\n')}</pre>);
      continue;
    }
    const h = /^(#{1,6})\s+(.+)$/.exec(line);
    if (h) {
      const level = (h[1] ?? '').length;
      const Tag = `h${level}` as 'h1';
      blocks.push(<Tag key={key()} style={{ fontSize: HEADING_SIZE[level], fontWeight: 600, margin: level <= 2 ? '16px 0 8px' : '12px 0 6px', lineHeight: 1.3 }}>{inline(h[2] ?? '', `h${k}`)}</Tag>);
      i++;
      continue;
    }
    if (/^---+$/.test(line.trim())) { blocks.push(<hr key={key()} style={S.hr} />); i++; continue; }
    if (line.startsWith('> ')) {
      const q: string[] = [];
      while (i < lines.length && at(i).startsWith('> ')) q.push(at(i++).slice(2));
      blocks.push(<blockquote key={key()} style={S.quote}>{q.map((l, qi) => <div key={qi}>{inline(l, `q${k}-${qi}`)}</div>)}</blockquote>);
      continue;
    }
    if (line.startsWith('|')) {
      const rows: string[] = [];
      while (i < lines.length && at(i).startsWith('|')) rows.push(at(i++));
      blocks.push(renderTable(rows, key()));
      continue;
    }
    if (listItem(line)) {
      const items: Array<{ depth: number; ordered: boolean; text: string }> = [];
      for (;;) {
        const li = i < lines.length ? listItem(at(i)) : null;
        if (!li) break;
        items.push(li);
        i++;
      }
      blocks.push(renderList(items, 0, items[0]?.depth ?? 0, key()).node);
      continue;
    }
    // Paragraph: consecutive plain lines, soft-wrapped.
    const para: string[] = [];
    while (i < lines.length && at(i).trim() && !/^(#{1,6}\s|```|> |\||---+$)/.test(at(i)) && !listItem(at(i))) para.push(at(i++));
    /**
     * 🚨 The run above can consume NOTHING, and then `i` never moves and this
     * outer `while` spins forever while `blocks` grows without bound: the
     * window stops responding, and the preview tab is the DEFAULT one, so the
     * freeze lands before anyone can reach Cancel.
     *
     * It happens whenever a line is refused by every block branch AND matched
     * by the guard above. `"## "` does exactly that today — a heading marker
     * with whitespace and no title, which the heading branch declines because
     * it requires one, and which the guard's `#{1,6}\s` still matches.
     *
     * The floor, not the single case: this branch must always advance, so a
     * line nothing else claimed is shown as the text it is.
     */
    if (para.length === 0) para.push(at(i++));
    blocks.push(<p key={key()} style={S.p}>{para.map((l, pi) => <span key={pi}>{inline(l, `p${k}-${pi}`)}{pi < para.length - 1 ? <br /> : null}</span>)}</p>);
  }
  return (
    <div style={{ ...S.root, ...style }} data-testid="captured-markdown">
      {fields.length > 0 && (
        <div style={S.front} data-md="front-matter">
          {fields.map(([f, v]) => <span key={f}><span style={{ opacity: 0.7 }}>{f}:</span> {v}</span>)}
        </div>
      )}
      {blocks}
    </div>
  );
}
