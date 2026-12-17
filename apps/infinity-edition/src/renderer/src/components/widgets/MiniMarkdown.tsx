// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MiniMarkdown — Lightweight inline markdown renderer for chat bubbles.
 *
 * Supports: **bold**, *italic*, `code`, ```code blocks```,
 * numbered lists, bullet lists, ### headers, --- hr, pipe tables, and TeX
 * formulas ($…$, \(…\), $$…$$, \[…\]).
 * No static dependency: KaTeX is pulled with `import()` by `MathSpan`, only
 * once a formula is on screen (see `markdownMath.ts` for why).
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { INLINE_MATH_SOURCE, MAX_TEX_CHARS, mathFromGroups, readDisplayBlock, splitInlineMath } from './markdownMath';
import { readTable } from './markdownTable';

// ── Link targets ───────────────────────────────────────────────────────────────

/**
 * The schemes a click can actually open, and therefore the only ones that get
 * an `href`.
 *
 * 🚨 The href comes from CONTENT — a model's reply, a captured web page, a
 * note someone else wrote — and every one of them was put in the DOM as a live
 * anchor. `javascript:` and `data:` have no business there even behind a
 * handler that never fires (the rule `components/canvas/CapturedMarkdown`
 * already states for the same payloads). The list mirrors main's
 * `isAllowedExternalUrl`, which is what decides whether a click opens anything
 * at all: an anchor carrying a scheme main refuses is a control that looks
 * alive and is not.
 */
const OPENABLE_SCHEME = /^(?:https?|mailto):/i;

/**
 * The local document a `.md` link names, or null when it names something else.
 *
 * 🚨 The old test was `href.startsWith('file://') || href.endsWith('.md')`, and
 * `.md` is a string a URL can end with. `https://host/x.md` and
 * `\\host\share\x.md` both passed it and were handed to the app's note opener
 * as if they were paths on this disk: the first can only fail, the second makes
 * Windows authenticate against a host the CONTENT chose. Neither was ever a
 * feature — both are ordinary links now, and reach the browser instead.
 *
 * A `file:` URL keeps its old reach (any extension): that is a path on this
 * machine, which is the one thing a note link is allowed to be.
 */
function noteTarget(href: string): string | null {
  const raw = href.trim();
  if (!raw) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw)?.[1]?.toLowerCase();
  if (scheme && scheme !== 'file') return null;
  const path = raw.replace(/^file:\/\/\/?/i, '');
  // `//host/share/x.md` and `\\host\share\x.md` are a remote host, not a path.
  if (/^[\\/]{2}/.test(path)) return null;
  if (!path) return null;
  if (!scheme && !path.endsWith('.md')) return null;
  return path;
}

// ── Formulas ───────────────────────────────────────────────────────────────────

type RenderTex = (tex: string, display: boolean) => string;

/** Set once the KaTeX chunk has loaded; every later formula renders on its first paint. */
let loadedRender: RenderTex | null = null;
let loadingRender: Promise<RenderTex> | null = null;

function loadRender(): Promise<RenderTex> {
  if (!loadingRender) {
    loadingRender = import('./katexRender').then((m) => { loadedRender = m.renderTex; return m.renderTex; });
    // A failed load is not kept as the answer: the next formula asks again.
    loadingRender.catch(() => { loadingRender = null; });
  }
  return loadingRender;
}

/**
 * Rendered HTML by formula. The chat's typewriter re-renders a reply on every
 * frame while it streams, and KaTeX on every frame for every formula already
 * shown is the cost this cache removes. Bounded: cleared whole past 500 entries.
 */
const renderCache = new Map<string, string | null>();

/** The HTML for a formula, or null when KaTeX threw or the formula is too long (the source is shown instead). */
function renderCached(render: RenderTex, tex: string, display: boolean): string | null {
  if (tex.length > MAX_TEX_CHARS) return null;
  const key = (display ? 'D' : 'I') + tex;
  const hit = renderCache.get(key);
  if (hit !== undefined) return hit;
  let html: string | null;
  try {
    html = render(tex, display);
  } catch (err) {
    // `throwOnError: false` covers parse errors only; anything else lands here.
    console.warn('[MiniMarkdown] KaTeX could not render a formula, showing its source', err);
    html = null;
  }
  if (renderCache.size > 500) renderCache.clear();
  renderCache.set(key, html);
  return html;
}

/**
 * One formula. Until KaTeX is loaded (or if it cannot be) the formula is shown
 * as the source the model wrote, never as a blank: an empty gap in a sentence
 * reads as a word the answer lost.
 */
function MathSpan({ tex, display, raw }: { tex: string; display: boolean; raw: string }) {
  const [, setLoaded] = useState(loadedRender !== null);

  useEffect(() => {
    if (loadedRender) return;
    let alive = true;
    loadRender().then(
      () => { if (alive) setLoaded(true); },
      (err: unknown) => { console.warn('[MiniMarkdown] KaTeX failed to load, formulas stay as source', err); },
    );
    return () => { alive = false; };
  }, []);

  const html = loadedRender ? renderCached(loadedRender, tex, display) : null;
  if (html === null) {
    // A displayed block keeps its line breaks while it waits: collapsed into
    // one line, it jumped when KaTeX arrived a frame later.
    return display
      ? <div data-math-source="" style={{ whiteSpace: 'pre-wrap' }}>{raw}</div>
      : <span data-math-source="">{raw}</span>;
  }
  if (display) {
    return <div data-math="display" style={{ overflowX: 'auto', overflowY: 'hidden', margin: '6px 0' }}
      dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <span data-math="inline" dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * A link's text, with its formulas drawn and nothing else: a link inside a
 * link is not markup anyone means, but `[voir $x^2$](…)` is.
 */
function linkLabel(text: string): (string | JSX.Element)[] {
  return splitInlineMath(text).map((seg, i) => (seg.kind === 'math'
    ? <MathSpan key={i} tex={seg.tex} display={seg.display} raw={seg.raw} />
    : seg.text));
}

// ── Inline formatting ──────────────────────────────────────────────────────────

function renderInline(text: string, onNoteLink?: (path: string) => void): (string | JSX.Element)[] {
  const parts: (string | JSX.Element)[] = [];
  // Pattern: **bold**, *italic*, `code`, [link](href), then a formula (groups
  // 10 to 13). The leftmost match wins, so a backtick that opens first keeps its
  // code span and a `$` that opens first keeps `a*b` out of italics.
  const re = new RegExp(
    String.raw`(\*\*(.+?)\*\*)|(\*(.+?)\*)|(\`([^\`]+)\`)|(\[(.+?)\]\((.+?)\))|` + INLINE_MATH_SOURCE,
    'g',
  );
  let last = 0;
  let key = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));

    const math = mathFromGroups(match, 10);
    if (math) {
      // An empty pair (`$$ $$`, `\( \)`) is not a formula, and it is not
      // nothing either: it stays as the text it is. Advancing past it without
      // pushing it made the delimiters vanish from the sentence.
      parts.push(math.tex
        ? <MathSpan key={key++} tex={math.tex} display={math.display} raw={match[0]} />
        : match[0]);
    } else if (match[1]) {
      // **bold** — its content is read again: models put the conclusion, and
      // its formula, in bold, and the bold won the leftmost match.
      parts.push(<strong key={key++} style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{renderInline(match[2] ?? '', onNoteLink)}</strong>);
    } else if (match[3]) {
      // *italic*
      parts.push(<em key={key++} style={{ fontStyle: 'italic' }}>{renderInline(match[4] ?? '', onNoteLink)}</em>);
    } else if (match[5]) {
      // `code`
      parts.push(
        <code key={key++} style={{
          background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)',
          padding: '1px 5px', borderRadius: '4px',
          fontSize: '0.9em', fontFamily: 'monospace',
        }}>{match[6]}</code>
      );
    } else if (match[7]) {
      // [text](href)
      const linkText = match[8] ?? '';
      const href = match[9] ?? '';

      const cleanPath = noteTarget(href);
      if (cleanPath !== null) {
        parts.push(
          <a
            key={key++}
            href="#"
            onClick={(e) => {
              e.preventDefault();
              // Stash the path so a Notes app that is opened *by* this event (it was
              // closed) can recover it on mount — the live listener fires before
              // NotesAppContent mounts, otherwise losing the target note.
              // A caller that knows better decides what a note link does. Only
              // the Notes app itself wants the whole workspace; a chat reply or
              // a captured page wants the note, read-only, and nothing else.
              if (onNoteLink) { onNoteLink(cleanPath); return; }
              try { sessionStorage.setItem('mnemo:pending-open-note', cleanPath); } catch { /* sessionStorage unavailable */ }
              window.dispatchEvent(new CustomEvent('mnemo:open-note', { detail: { path: cleanPath } }));
            }}
            style={{
              color: 'var(--accent)',
              textDecoration: 'underline',
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            {linkLabel(linkText)}
          </a>
        );
      } else {
        // An href ONLY for a scheme a click can open. Anything else keeps its
        // text and its tooltip — so the reader can still see where it pointed —
        // and is inert, rather than an anchor that looks alive and is not.
        const openable = OPENABLE_SCHEME.test(href);
        parts.push(
          <a
            key={key++}
            href={openable ? href : undefined}
            title={href}
            target={openable ? '_blank' : undefined}
            rel={openable ? 'noopener noreferrer' : undefined}
            style={{
              color: 'var(--accent)',
              textDecoration: 'underline',
            }}
          >
            {linkLabel(linkText)}
          </a>
        );
      }
    }
    last = match.index + match[0].length;
  }

  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

// ── Block-level parsing ────────────────────────────────────────────────────────

interface MiniMarkdownProps {
  text: string;
  style?: CSSProperties;
  /**
   * What a `.md` link does. Omitted, it opens the Notes application, which is
   * the right answer only inside Notes itself — see the call site in the link
   * handler below.
   */
  onNoteLink?: (path: string) => void;
}

export default function MiniMarkdown({ text, style, onNoteLink }: MiniMarkdownProps) {
  if (!text) return null;

  const lines = text.split('\n');
  const blocks: JSX.Element[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    // ── Code block ───────────────────────────────────────────────────────
    if (line.trimStart().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i++;
      }
      i++; // skip closing ```
      blocks.push(
        <pre key={blocks.length} style={{
          background: 'color-mix(in srgb, var(--text-primary) 6%, transparent)',
          padding: '8px 10px', borderRadius: '6px',
          fontSize: '0.85em', fontFamily: 'monospace',
          overflowX: 'auto', margin: '4px 0',
          border: '1px solid var(--border-subtle)',
          whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        }}>
          {codeLines.join('\n')}
        </pre>
      );
      continue;
    }

    // ── Displayed formula over several lines ($$ … $$, \[ … \]) ────────────
    // An unclosed one (the reply is still streaming) is left to the lines below.
    const displayBlock = readDisplayBlock(lines, i);
    if (displayBlock) {
      blocks.push(
        <MathSpan key={blocks.length} tex={displayBlock.tex} display
          raw={lines.slice(i, displayBlock.next).join('\n')} />
      );
      if (displayBlock.after.trim()) {
        blocks.push(
          <div key={blocks.length} style={{ margin: '2px 0', lineHeight: 1.6 }}>
            {renderInline(displayBlock.after.trim(), onNoteLink)}
          </div>
        );
      }
      i = displayBlock.next;
      continue;
    }

    // ── Table (header + separator, see markdownTable.readTable) ──────────
    const table = readTable(lines, i);
    if (table) {
      const cell: CSSProperties = { border: '1px solid var(--border-subtle)', padding: '4px 8px', textAlign: 'left', verticalAlign: 'top' };
      blocks.push(
        <div key={blocks.length} style={{ overflowX: 'auto', margin: '6px 0' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.92em', lineHeight: 1.5 }}>
            <thead>
              <tr>{table.header.map((c, j) => (
                <th key={j} style={{ ...cell, fontWeight: 600, color: 'var(--text-primary)', background: 'color-mix(in srgb, var(--text-primary) 5%, transparent)' }}>
                  {renderInline(c, onNoteLink)}
                </th>
              ))}</tr>
            </thead>
            <tbody>{table.rows.map((r, ri) => (
              <tr key={ri}>{r.map((c, ci) => <td key={ci} style={cell}>{renderInline(c, onNoteLink)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      );
      i = table.next;
      continue;
    }

    // ── Horizontal rule ──────────────────────────────────────────────────
    if (/^---+$/.test(line.trim())) {
      blocks.push(
        <hr key={blocks.length} style={{
          border: 'none', borderTop: '1px solid var(--border-subtle)',
          margin: '8px 0',
        }} />
      );
      i++;
      continue;
    }

    // ── Headers ──────────────────────────────────────────────────────────
    const hMatch = line.match(/^(#{1,3})\s+(.+)/);
    if (hMatch) {
      const level = (hMatch[1] ?? '#').length;
      const sizes = ['1em', '0.95em', '0.9em'];
      blocks.push(
        <div key={blocks.length} style={{
          fontWeight: 700, fontSize: sizes[level - 1],
          color: 'var(--text-primary)',
          margin: '8px 0 4px',
          letterSpacing: '-0.01em',
        }}>
          {renderInline(hMatch[2] ?? '', onNoteLink)}
        </div>
      );
      i++;
      continue;
    }

    // ── Numbered list ────────────────────────────────────────────────────
    const numMatch = line.match(/^(\d+)\.\s+(.+)/);
    if (numMatch) {
      const items: { num: string; text: string }[] = [{ num: numMatch[1] ?? '', text: numMatch[2] ?? '' }];
      i++;
      while (i < lines.length) {
        const nextMatch = (lines[i] ?? '').match(/^(\d+)\.\s+(.+)/);
        if (!nextMatch) break;
        items.push({ num: nextMatch[1] ?? '', text: nextMatch[2] ?? '' });
        i++;
      }
      blocks.push(
        <ol key={blocks.length} style={{
          margin: '4px 0', paddingLeft: '20px',
          listStyleType: 'decimal',
        }}>
          {items.map((item, j) => (
            <li key={j} style={{ margin: '3px 0', lineHeight: 1.6 }}>
              {renderInline(item.text, onNoteLink)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // ── Bullet list ──────────────────────────────────────────────────────
    if (line.match(/^[-•*]\s+/)) {
      const items: string[] = [line.replace(/^[-•*]\s+/, '')];
      i++;
      while (i < lines.length && (lines[i] ?? '').match(/^[-•*]\s+/)) {
        items.push((lines[i] ?? '').replace(/^[-•*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={blocks.length} style={{
          margin: '4px 0', paddingLeft: '18px',
          listStyleType: 'disc',
        }}>
          {items.map((item, j) => (
            <li key={j} style={{ margin: '3px 0', lineHeight: 1.6 }}>
              {renderInline(item, onNoteLink)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // ── Empty line → spacing ─────────────────────────────────────────────
    if (line.trim() === '') {
      blocks.push(<div key={blocks.length} style={{ height: '6px' }} />);
      i++;
      continue;
    }

    // ── Default paragraph ────────────────────────────────────────────────
    blocks.push(
      <div key={blocks.length} style={{ margin: '2px 0', lineHeight: 1.6 }}>
        {renderInline(line, onNoteLink)}
      </div>
    );
    i++;
  }

  return <div style={style}>{blocks}</div>;
}
