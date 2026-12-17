// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import katex from 'katex';
import DOMPurify from 'dompurify';
import {
  ESCAPED_MARK_RE, colorOfMark, decodeAttribute, escapeAttribute, highlightClass,
  stripHighlightSyntax,
} from './noteHighlights';

/**
 * Conversions between Markdown and HTML for the visual notes editor.
 * Follows SWEEP protocol (strict function length < 80 lines).
 */

/**
 * Sanitizes editor HTML before it is written to a live `innerHTML` sink.
 *
 * The markdown→HTML pass escapes `< > &` but NOT quotes inside attribute
 * values, so note content like `[[a" onmouseover="alert(1)]]` (WikiLink
 * target), a heading, or a callout title could inject an event handler into a
 * `data-*` attribute and run when the note is rendered. DOMPurify parses and
 * re-serializes the markup, stripping every `on*` handler, `<script>`, and
 * `javascript:` URL.
 *
 * We keep DOMPurify's safe defaults — which already allow the HTML, MathML and
 * SVG that KaTeX emits — and only re-allow the editor's own attributes so
 * formatting and the markdown round-trip survive (data-* drive math blocks,
 * WikiLinks and callouts; contenteditable pins the math widgets).
 */
export function sanitizeEditorHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['input', 'textarea'],
    ADD_ATTR: [
      'contenteditable',
      'value',
      'data-math',
      'data-target',
      'data-heading',
      'data-callout-type',
      'data-callout-title',
      // A highlight's remark. Without it here DOMPurify drops the attribute and
      // the remark disappears on the next save — silently, since the highlight
      // itself survives.
      'data-remark',
    ],
  });
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderInlineMath(mathContent: string): string {
  const rawMath = mathContent
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  let renderedHtml = '';
  try {
    renderedHtml = katex.renderToString(rawMath, { displayMode: false, throwOnError: false });
  } catch {
    renderedHtml = `<span style="color: var(--accent-error, #f44336)">$${rawMath}$</span>`;
  }
  return `<span class="obsidian-math-inline" data-math="${escapeHtml(rawMath)}" contenteditable="false">` +
    `<span class="katex-rendered">${renderedHtml}</span>` +
    `<input class="katex-editor" value="${escapeHtml(rawMath)}" style="display: none;" />` +
    `</span>`;
}

/**
 * Converts inline markdown patterns (bold, italic, code, WikiLinks, underline) to HTML.
 */
export function parseInlineToHtml(text: string): string {
  let escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const mathPlaceholders: string[] = [];
  
  // Extract inline math $...$ and replace with placeholders
  escaped = escaped.replace(/\$(?!\s)([^$\n]+?)(?<!\s)\$/g, (_, mathContent) => {
    const html = renderInlineMath(mathContent);
    const placeholder = `__MATH_PLACEHOLDER_${mathPlaceholders.length}__`;
    mathPlaceholders.push(html);
    return placeholder;
  });

  // Bold **text**
  escaped = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  // Italic *text*
  escaped = escaped.replace(/\*(.*?)\*/g, '<em>$1</em>');
  // Highlight, coloured and possibly carrying a remark:
  // <mark class="hl-green" data-remark="…">text</mark>
  escaped = escaped.replace(ESCAPED_MARK_RE, (_m, color: string, remark: string | undefined, body: string) => {
    // The attribute arrives double-escaped (the pass above turned its `&` into
    // `&amp;`); one un-escape puts it back to the HTML the browser must see.
    const attr = remark === undefined ? '' : ` data-remark="${remark.replace(/&amp;/g, '&')}"`;
    return `<mark class="${highlightClass(color as Parameters<typeof highlightClass>[0])}"${attr}>${body}</mark>`;
  });
  // Highlight ==text== — the plain yellow one, unchanged.
  escaped = escaped.replace(/==([^=]+)==/g, `<mark class="${highlightClass('yellow')}">$1</mark>`);
  // Underline html format
  escaped = escaped.replace(/&lt;u&gt;(.*?)&lt;\/u&gt;/gi, '<u>$1</u>');
  // Monospace code `code`
  escaped = escaped.replace(/`([^`]+)`/g, '<code>$1</code>');
  // WikiLinks [[Link]]
  escaped = escaped.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
    const parts = link.split('|');
    const target = (parts[0] || '').trim();
    const label = (parts[1] || target).trim();
    return `<span class="wysiwyg-wikilink" data-target="${target}" style="color: var(--accent-info-text, #007a8c); cursor: pointer; text-decoration: underline; font-weight: 500;">[[${label}]]</span>`;
  });

  // Restore math placeholders
  mathPlaceholders.forEach((html, idx) => {
    escaped = escaped.replace(`__MATH_PLACEHOLDER_${idx}__`, html);
  });

  return escaped;
}

// Helper to close active list tags
function closeActiveList(inList: 'ul' | 'ol' | 'checklist' | 'none', htmlLines: string[]): 'none' {
  if (inList === 'ul') htmlLines.push('</ul>');
  else if (inList === 'ol') htmlLines.push('</ol>');
  else if (inList === 'checklist') htmlLines.push('</ul>');
  return 'none';
}

function parseCodeBlock(lines: string[], startIndex: number, htmlLines: string[]): number {
  const codeLines: string[] = [];
  let i = startIndex + 1;
  while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
    codeLines.push(lines[i] ?? '');
    i++;
  }
  const codeContent = codeLines.join('\n')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  htmlLines.push(`<pre style="background: rgba(0,0,0,0.18); padding: 10px; border-radius: 6px; font-family: monospace; overflow-x: auto; border: 1px solid var(--border-subtle);"><code>${codeContent}</code></pre>`);
  return i;
}

function parseListItem(
  line: string,
  inList: 'ul' | 'ol' | 'checklist' | 'none',
  htmlLines: string[]
): 'ul' | 'ol' | 'checklist' | 'none' {
  const checklistMatch = line.match(/^(\s*)[-•*]\s+\[([ xX])\]\s+(.*)$/);
  if (checklistMatch) {
    let listState = inList;
    if (listState !== 'checklist') {
      listState = closeActiveList(listState, htmlLines);
      htmlLines.push('<ul class="wysiwyg-checklist" style="list-style: none; padding-left: 12px;">');
    }
    const isChecked = (checklistMatch[2] ?? '').toLowerCase() === 'x';
    const content = parseInlineToHtml(checklistMatch[3] ?? '');
    htmlLines.push(
      `<li style="display: flex; align-items: center; gap: 8px; margin: 4px 0;">` +
      `<input type="checkbox"${isChecked ? ' checked' : ''} style="cursor: pointer; width: 14px; height: 14px; accent-color: var(--accent-info-text, #007a8c);"/>` +
      `<span style="text-decoration: ${isChecked ? 'line-through' : 'none'}; color: ${isChecked ? 'var(--text-muted)' : 'var(--text-primary)'};">${content}</span>` +
      `</li>`
    );
    return 'checklist';
  }

  const bulletMatch = line.match(/^(\s*)[-•*]\s+(.*)$/);
  if (bulletMatch) {
    let listState = inList;
    if (listState !== 'ul') {
      listState = closeActiveList(listState, htmlLines);
      htmlLines.push('<ul style="padding-left: 20px; list-style-type: disc;">');
    }
    htmlLines.push(`<li style="margin: 4px 0;">${parseInlineToHtml(bulletMatch[2] ?? '')}</li>`);
    return 'ul';
  }

  const orderedMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
  if (orderedMatch) {
    let listState = inList;
    if (listState !== 'ol') {
      listState = closeActiveList(listState, htmlLines);
      htmlLines.push('<ol style="padding-left: 20px;">');
    }
    htmlLines.push(`<li style="margin: 4px 0;">${parseInlineToHtml(orderedMatch[2] ?? '')}</li>`);
    return 'ol';
  }

  return 'none';
}

function parseMarkdownTableToHtml(tableLines: string[]): string {
  let html = '<table style="border-collapse: collapse; width: 100%; margin: 12px 0; border: 1px solid var(--border-subtle);"><tbody>';
  tableLines.forEach((line, idx) => {
    if (line.includes('---') && !line.match(/[a-zA-Z0-9]/)) {
      return;
    }
    const parts = line.split('|').map(s => s.trim()).filter((_, pIdx, arr) => pIdx > 0 && pIdx < arr.length - 1);
    html += '<tr style="border-bottom: 1px solid var(--border-subtle);">';
    parts.forEach(part => {
      const isHeader = idx === 0;
      const tag = isHeader ? 'th' : 'td';
      const style = isHeader 
        ? 'border: 1px solid var(--border-subtle); padding: 8px; background: rgba(255,255,255,0.03); text-align: left;' 
        : 'border: 1px solid var(--border-subtle); padding: 8px;';
      html += `<${tag} style="${style}">${parseInlineToHtml(part)}</${tag}>`;
    });
    html += '</tr>';
  });
  html += '</tbody></table>';
  return html;
}

function renderBlockMath(mathContent: string): string {
  let renderedHtml = '';
  try {
    renderedHtml = katex.renderToString(mathContent, { displayMode: true, throwOnError: false });
  } catch {
    renderedHtml = `<span style="color: var(--accent-error, #f44336)">$$ ${mathContent} $$</span>`;
  }
  return `<div class="obsidian-math" data-math="${escapeHtml(mathContent)}" contenteditable="false">` +
    `<div class="katex-rendered">${renderedHtml}</div>` +
    `<textarea class="katex-editor" style="display: none;">${escapeHtml(mathContent)}</textarea>` +
    `</div>`;
}

/**
 * Converts a raw Markdown string into editable HTML elements for the contentEditable editor.
 */
export function markdownToHtml(markdown: string): string {
  if (!markdown) return '<div><br></div>';
  const lines = markdown.split(/\r?\n/);
  const read: MarkdownRead = { lines, i: 0, htmlLines: [], inList: 'none' };

  for (; read.i < lines.length; read.i++) {
    readMarkdownLine(read, lines[read.i] ?? '');
  }

  closeActiveList(read.inList, read.htmlLines);
  return read.htmlLines.join('\n');
}

/** The note being read: its lines, the one being read (a block reader moves it to its last line), the HTML so far, the list open. */
interface MarkdownRead {
  lines: string[];
  i: number;
  htmlLines: string[];
  inList: 'ul' | 'ol' | 'checklist' | 'none';
}

/** One line, given to the first block reader that takes it; a plain line otherwise. */
function readMarkdownLine(read: MarkdownRead, line: string): void {
  if (readHeading(read, line)) return;
  if (readRule(read, line)) return;
  if (readMathBlock(read, line)) return;
  if (readQuote(read, line)) return;
  if (readTable(read, line)) return;
  if (readListLine(read, line)) return;
  if (readCodeFence(read, line)) return;
  readPlainLine(read, line);
}

function readHeading(read: MarkdownRead, line: string): boolean {
  const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
  if (!headingMatch) return false;
  read.inList = closeActiveList(read.inList, read.htmlLines);
  const level = (headingMatch[1] ?? '#').length;
  const headingText = headingMatch[2] ?? '';
  // data-heading is a quoted attribute: a heading holding a raw highlight
  // (`<mark … data-remark="…">`) carries quotes that would end the
  // attribute early and leak the tag's tail into the visible title.
  const cleanHeading = escapeHtml(stripHighlightSyntax(headingText).replace(/[\[\]]/g, '').trim());
  read.htmlLines.push(`<h${level} data-heading="${cleanHeading}">${parseInlineToHtml(headingText)}</h${level}>`);
  return true;
}

function readRule(read: MarkdownRead, line: string): boolean {
  if (!/^---+$/.test(line.trim())) return false;
  read.inList = closeActiveList(read.inList, read.htmlLines);
  read.htmlLines.push('<hr />');
  return true;
}

// Math block Match
function readMathBlock(read: MarkdownRead, line: string): boolean {
  if (line.trim() !== '$$') return false;
  const { lines } = read;
  read.inList = closeActiveList(read.inList, read.htmlLines);
  const mathLines: string[] = [];
  read.i++;
  while (read.i < lines.length && (lines[read.i] ?? '').trim() !== '$$') {
    mathLines.push(lines[read.i] ?? '');
    read.i++;
  }
  const mathContent = mathLines.join('\n');
  read.htmlLines.push(renderBlockMath(mathContent));
  return true;
}

// Blockquote / Callout Match
function readQuote(read: MarkdownRead, line: string): boolean {
  if (!line.trim().startsWith('>')) return false;
  const { lines } = read;
  read.inList = closeActiveList(read.inList, read.htmlLines);
  const quoteLines: string[] = [];
  while (read.i < lines.length && (lines[read.i] ?? '').trim().startsWith('>')) {
    quoteLines.push((lines[read.i] ?? '').trim().substring(1).trim());
    read.i++;
  }
  read.i--;

  const firstLine = quoteLines[0] || '';
  const calloutMatch = firstLine.match(/^\[!([a-zA-Z]+)\]\s*(.*)$/);
  if (calloutMatch) {
    read.htmlLines.push(calloutHtml(calloutMatch, quoteLines));
  } else {
    read.htmlLines.push(
      `<blockquote style="border-left: 4px solid var(--border-focus); padding: 10px 16px; margin: 16px 0; color: var(--text-secondary); background: var(--bg-surface); border-radius: 4px;">` +
      `${quoteLines.map(l => parseInlineToHtml(l)).join('<br/>')}` +
      `</blockquote>`
    );
  }
  return true;
}

/** A callout: its type's colours, its title, its body lines. */
function calloutHtml(calloutMatch: RegExpMatchArray, quoteLines: string[]): string {
  const type = (calloutMatch[1] ?? '').toUpperCase();
  const title = calloutMatch[2] || type;
  const bodyLines = quoteLines.slice(1);

  let color = 'var(--accent-info, #007a8c)';
  let bg = 'rgba(0, 122, 140, 0.05)';
  if (type === 'WARNING' || type === 'CAUTION') {
    color = 'var(--accent-warning, #ff9800)';
    bg = 'rgba(255, 152, 0, 0.05)';
  } else if (type === 'ERROR' || type === 'DANGER') {
    color = 'var(--accent-error, #f44336)';
    bg = 'rgba(244, 67, 54, 0.05)';
  }

  return `<blockquote class="obsidian-callout" data-callout-type="${type}" data-callout-title="${title}" style="border-left: 4px solid ${color}; background: ${bg}; padding: 12px 16px; margin: 16px 0; border-radius: 4px;">` +
    `<strong style="color: ${color}; display: block; margin-bottom: 4px;">💡 ${title}</strong>` +
    `<div>${bodyLines.map(l => parseInlineToHtml(l)).join('<br/>')}</div>` +
    `</blockquote>`;
}

// Table Match
function readTable(read: MarkdownRead, line: string): boolean {
  if (!line.trim().startsWith('|')) return false;
  const { lines } = read;
  read.inList = closeActiveList(read.inList, read.htmlLines);
  const tableLines: string[] = [];
  while (read.i < lines.length && (lines[read.i] ?? '').trim().startsWith('|')) {
    tableLines.push(lines[read.i] ?? '');
    read.i++;
  }
  read.i--;
  read.htmlLines.push(parseMarkdownTableToHtml(tableLines));
  return true;
}

function readListLine(read: MarkdownRead, line: string): boolean {
  const listState = parseListItem(line, read.inList, read.htmlLines);
  if (listState === 'none') return false;
  read.inList = listState;
  return true;
}

function readCodeFence(read: MarkdownRead, line: string): boolean {
  if (!line.trim().startsWith('```')) return false;
  read.inList = closeActiveList(read.inList, read.htmlLines);
  read.i = parseCodeBlock(read.lines, read.i, read.htmlLines);
  return true;
}

function readPlainLine(read: MarkdownRead, line: string): void {
  read.inList = closeActiveList(read.inList, read.htmlLines);
  if (line.trim() === '') {
    read.htmlLines.push('<div><br></div>');
  } else {
    read.htmlLines.push(`<div>${parseInlineToHtml(line)}</div>`);
  }
}

function handleHtmlText(node: Node): string {
  return node.nodeValue || '';
}

function handleHtmlHeading(level: number, childrenText: string): string {
  return `\n\n${'#'.repeat(level)} ${childrenText}\n\n`;
}

function handleHtmlParagraph(el: HTMLElement, childrenText: string): string {
  if (el.innerHTML === '<br>' || el.innerHTML === '<br/>') return '\n';
  return `\n${childrenText}\n`;
}

function handleHtmlListItem(el: HTMLElement, childrenText: string): string {
  const checkbox = el.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
  if (checkbox) {
    // The PROPERTY, never the markup: a click toggles `checked` on the element
    // but leaves the `checked` content attribute (and so innerHTML) untouched.
    // Reading the attribute back made an uncheck re-serialise as `[x]`.
    const isChecked = checkbox.checked;
    let text = '';
    el.childNodes.forEach(child => {
      if (child.nodeName !== 'INPUT') {
        text += parseHtmlNode(child);
      }
    });
    return `- [${isChecked ? 'x' : ' '}] ${text.trim()}\n`;
  }
  
  const parentTag = el.parentElement?.tagName.toUpperCase();
  if (parentTag === 'OL') {
    return `1. ${childrenText.trim()}\n`;
  }
  return `- ${childrenText.trim()}\n`;
}

function handleHtmlTable(el: HTMLElement): string {
  const rows = el.querySelectorAll('tr');
  if (rows.length === 0) return '';
  let mdTable = '\n\n';
  
  rows.forEach((row, rowIdx) => {
    let rowMd = '|';
    const cells = row.querySelectorAll('th, td');
    cells.forEach(cell => {
      rowMd += ` ${(cell as HTMLElement).innerText.trim().replace(/\|/g, '\\|')} |`;
    });
    mdTable += rowMd + '\n';
    
    if (rowIdx === 0) {
      let divider = '|';
      cells.forEach(() => {
        divider += '---|';
      });
      mdTable += divider + '\n';
    }
  });
  
  return mdTable + '\n';
}

function handleHtmlSpan(el: HTMLElement, childrenText: string): string {
  if (el.classList.contains('obsidian-math-inline')) {
    const math = el.getAttribute('data-math') || '';
    return `$${math}$`;
  }
  const isWikiLink = el.classList.contains('wysiwyg-wikilink') || 
                     el.getAttribute('data-target') !== null ||
                     (el.style.color && el.style.color.includes('var(--accent-info-text)'));
  if (isWikiLink) {
    const target = el.getAttribute('data-target') || el.innerText.replace(/[\[\]]/g, '').trim();
    return `[[${target}]]`;
  }
  return childrenText;
}

export function parseHtmlNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return handleHtmlText(node);
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as HTMLElement;
  const tagName = el.tagName.toUpperCase();
  
  let childrenText = '';
  el.childNodes.forEach(child => {
    childrenText += parseHtmlNode(child);
  });

  // An unknown tag gives its children's text. `''` is a real answer of a reader, only null passes on.
  return inlineTagMarkdown(el, tagName, childrenText) ?? blockTagMarkdown(el, tagName, childrenText) ?? childrenText;
}

/** The Markdown of an inline tag (marks, code, span, break), or null for any other tag. */
function inlineTagMarkdown(el: HTMLElement, tagName: string, childrenText: string): string | null {
  switch (tagName) {
    case 'STRONG':
    case 'B':
      return childrenText ? `**${childrenText}**` : '';
    case 'EM':
    case 'I':
      return childrenText ? `*${childrenText}*` : '';
    case 'U':
      return childrenText ? `<u>${childrenText}</u>` : '';
    case 'MARK':
      return handleHtmlMark(el, childrenText);
    case 'CODE':
      return childrenText ? `\`${childrenText}\`` : '';
    case 'BR': return '\n';
    case 'SPAN':
      return handleHtmlSpan(el, childrenText);
    default:
      return null;
  }
}

/** The Markdown of a block tag (headings, paragraphs, quotes, lists, rules, code, tables), or null for any other tag. */
function blockTagMarkdown(el: HTMLElement, tagName: string, childrenText: string): string | null {
  switch (tagName) {
    case 'H1': return handleHtmlHeading(1, childrenText);
    case 'H2': return handleHtmlHeading(2, childrenText);
    case 'H3': return handleHtmlHeading(3, childrenText);
    case 'H4': return handleHtmlHeading(4, childrenText);
    case 'H5': return handleHtmlHeading(5, childrenText);
    case 'H6': return handleHtmlHeading(6, childrenText);
    case 'P':
      return handleHtmlParagraph(el, childrenText);
    case 'DIV':
      return handleHtmlDiv(el, childrenText);
    case 'BLOCKQUOTE':
      return handleHtmlBlockquote(el, childrenText);
    case 'HR': return '\n\n---\n\n';
    case 'LI': return handleHtmlListItem(el, childrenText);
    case 'UL':
    case 'OL':
      return handleHtmlList(el);
    case 'PRE':
      return `\n\n\`\`\`\n${el.innerText || childrenText}\n\`\`\`\n\n`;
    case 'TABLE':
      return handleHtmlTable(el);
    default:
      return null;
  }
}

function handleHtmlMark(el: HTMLElement, childrenText: string): string {
  if (!childrenText) return '';
  const color = colorOfMark(el) ?? 'yellow';
  const raw = el.getAttribute('data-remark');
  const remark = raw ? decodeAttribute(raw).trim() : '';
  // Same rule as highlightMarkdown, applied to a live element: plain yellow
  // keeps the `==…==` form every existing note is written in.
  if (color === 'yellow' && !remark) return `==${childrenText}==`;
  const attr = remark ? ` data-remark="${escapeAttribute(remark)}"` : '';
  return `<mark class="hl-${color}"${attr}>${childrenText}</mark>`;
}

function handleHtmlDiv(el: HTMLElement, childrenText: string): string {
  if (el.classList.contains('obsidian-math')) {
    const math = el.getAttribute('data-math') || '';
    return `\n\n$$\n${math.trim()}\n$$\n\n`;
  }
  if (el.innerHTML.startsWith('$$')) {
    return `\n\n$$\n${el.innerText.replace(/\$\$/g, '').trim()}\n$$\n\n`;
  }
  return handleHtmlParagraph(el, childrenText);
}

function handleHtmlBlockquote(el: HTMLElement, childrenText: string): string {
  const isCallout = el.classList.contains('obsidian-callout') || el.getAttribute('data-callout-type') !== null;
  if (isCallout) {
    const type = el.getAttribute('data-callout-type') || 'NOTE';
    const title = el.getAttribute('data-callout-title') || type;
    const bodyDiv = el.querySelector('div');
    const bodyText = bodyDiv ? parseHtmlNode(bodyDiv) : '';
    const bodyLines = bodyText.trim().split('\n');
    let md = `\n\n> [!${type}] ${title}\n`;
    bodyLines.forEach(l => {
      md += `> ${l}\n`;
    });
    return md + '\n';
  }
  const lines = childrenText.trim().split('\n');
  return `\n\n${lines.map(l => `> ${l}`).join('\n')}\n\n`;
}

function handleHtmlList(el: HTMLElement): string {
  // Items only. markdownToHtml joins its lines with '\n', so a reopened
  // list holds a whitespace text node between every <li>; read as text,
  // each one added a blank line and a tight list came back double-spaced.
  let items = '';
  el.childNodes.forEach(child => {
    if (child.nodeType === Node.TEXT_NODE && !(child.nodeValue ?? '').trim()) return;
    items += parseHtmlNode(child);
  });
  return `\n${items}\n`;
}

/**
 * Serializes a live DOM element directly back into clean Markdown, preserving checked states.
 */
export function domToMarkdown(element: HTMLElement): string {
  let md = '';
  element.childNodes.forEach(child => {
    md += parseHtmlNode(child);
  });
  return md.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Converts browser-generated HTML back into clean Markdown.
 */
export function htmlToMarkdown(html: string): string {
  const temp = document.createElement('div');
  temp.innerHTML = sanitizeEditorHtml(html);
  return domToMarkdown(temp);
}
