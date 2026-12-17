// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * codeHighlight — the colours of the code the Création screen shows while a
 * model writes it (doc 270 §14.13).
 *
 * The app had no highlighter (the wiki's is in another package), and a
 * dependency for one pane was not worth its weight: this reads the languages
 * a creation is written in (a section's JSX and CSS, the plan's JSON) well
 * enough to colour them, and claims to parse nothing. The colours are the
 * theme's, by class (`cs-tok-<kind>` in creationStudio.css).
 *
 * Pure, and tolerant of a text cut anywhere: the answer is coloured while it
 * streams, so a string or a tag still open at the end is coloured to the end.
 *
 * @module components/creation/codeHighlight
 */

/** keyword, string, number or literal, comment, tag or selector, attribute or property or key, function. */
export type TokenKind = 'kw' | 'str' | 'num' | 'com' | 'tag' | 'attr' | 'fn';
export interface Token { k: TokenKind | null; s: string }
export type CodeLang = 'jsx' | 'html' | 'css' | 'json' | 'text';

/** The language of a fence's tag (`jsx`, `css`…); an unknown one is plain text. */
export function codeLang(tag: string): CodeLang {
  const t = tag.toLowerCase();
  if (['jsx', 'js', 'javascript', 'tsx', 'ts', 'typescript', 'react', 'mjs'].includes(t)) return 'jsx';
  if (['html', 'xml', 'svg'].includes(t)) return 'html';
  if (['css', 'scss'].includes(t)) return 'css';
  if (t === 'json') return 'json';
  return 'text';
}

/** Appends to the last token when it is of the same kind: fewer spans, the same colours. */
function emitter(out: Token[]) {
  return (k: TokenKind | null, s: string) => {
    if (!s) return;
    const last = out[out.length - 1];
    if (last && last.k === k) last.s += s;
    else out.push({ k, s });
  };
}

/** The end of a quoted string opened at `i` (after its closing quote, or the end of its line or text). */
function stringEnd(src: string, i: number, quote: string, multiline: boolean): number {
  let j = i + 1;
  while (j < src.length) {
    const c = src.charAt(j);
    if (c === '\\') { j += 2; continue; }
    if (c === quote) return j + 1;
    if (c === '\n' && !multiline) return j;
    j += 1;
  }
  return src.length;
}

function scanWhile(src: string, i: number, re: RegExp): number {
  let j = i;
  while (j < src.length && re.test(src.charAt(j))) j += 1;
  return j;
}

/** The end of a comment that starts at `i` (`//` or a block comment), or -1. */
function commentEnd(src: string, i: number): number {
  if (src[i] !== '/') return -1;
  if (src[i + 1] === '/') {
    const nl = src.indexOf('\n', i);
    return nl < 0 ? src.length : nl;
  }
  if (src[i + 1] === '*') {
    const close = src.indexOf('*/', i + 2);
    return close < 0 ? src.length : close + 2;
  }
  return -1;
}

const KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'delete', 'do', 'else', 'export',
  'extends', 'finally', 'for', 'from', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'of', 'return',
  'switch', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'yield',
]);
/** Words that end an expression, like a value: a `<` after them compares. */
const VALUE_WORDS = new Set(['true', 'false', 'null', 'undefined', 'this', 'NaN', 'Infinity']);

type Mode = { m: 'js'; depth: number } | { m: 'tag'; closing: boolean; named: boolean } | { m: 'kids' };

/**
 * JavaScript with JSX: a mode stack for the code, a tag and an element's
 * children. A `<` opens a tag only where a value is expected (after `(`, `=`,
 * `return`, `?`, `&&`…), never after a value (`a < b`). `html` starts among
 * children, as a document does.
 */
function jsx(src: string, html: boolean): Token[] {
  const out: Token[] = [];
  const s: JsxScan = { src, push: emitter(out), stack: [html ? { m: 'kids' } : { m: 'js', depth: 0 }], afterValue: false, i: 0 };
  const n = src.length;
  while (s.i < n) {
    const top = s.stack[s.stack.length - 1];
    // The root mode is never popped, so the stack is never empty here.
    if (!top) break;
    const c = src.charAt(s.i);

    if (top.m === 'kids') scanKids(s, c);
    else if (top.m === 'tag') scanTag(s, top, c);
    else scanCode(s, top, c);
  }
  return out;
}

/** The scan of `jsx`: each step reads from `i` and moves it past what it coloured. */
interface JsxScan {
  src: string;
  push: (k: TokenKind | null, s: string) => void;
  stack: Mode[];
  /** The last significant token of the code was a value (an operand), so `<` compares. */
  afterValue: boolean;
  i: number;
}

/** Among an element's children: an expression, a tag, or text up to either. */
function scanKids(s: JsxScan, c: string): void {
  const { src, push, stack } = s;
  if (c === '{') { push(null, c); stack.push({ m: 'js', depth: 0 }); s.afterValue = false; s.i += 1; return; }
  if (c === '<') {
    const closing = src[s.i + 1] === '/';
    push('tag', closing ? '</' : '<');
    stack.push({ m: 'tag', closing, named: false });
    s.i += closing ? 2 : 1;
    return;
  }
  const j = scanWhile(src, s.i, /[^{<]/);
  push(null, src.slice(s.i, j));
  s.i = j;
}

/** Inside a tag: its name, its attributes and their values, up to `>` or `/>`. */
function scanTag(s: JsxScan, top: Extract<Mode, { m: 'tag' }>, c: string): void {
  const { src, push, stack } = s;
  if (/\s/.test(c)) { const j = scanWhile(src, s.i, /\s/); push(null, src.slice(s.i, j)); s.i = j; return; }
  if (c === '/' && src[s.i + 1] === '>') {
    push('tag', '/>');
    stack.pop();
    s.afterValue = true;
    s.i += 2;
    return;
  }
  if (c === '>') {
    push('tag', '>');
    stack.pop();
    if (!top.closing) stack.push({ m: 'kids' });
    else {
      // A closing tag ends the children it closes.
      if (stack[stack.length - 1]?.m === 'kids' && stack.length > 1) stack.pop();
      s.afterValue = true;
    }
    s.i += 1;
    return;
  }
  if (c === '{') { push(null, c); stack.push({ m: 'js', depth: 0 }); s.afterValue = false; s.i += 1; return; }
  if (c === '"' || c === "'") { const j = stringEnd(src, s.i, c, true); push('str', src.slice(s.i, j)); s.i = j; return; }
  if (/[A-Za-z_$!]/.test(c)) {
    const j = scanWhile(src, s.i + 1, /[\w$.:-]/);
    push(top.named ? 'attr' : 'tag', src.slice(s.i, j));
    top.named = true;
    s.i = j;
    return;
  }
  push(null, c);
  s.i += 1;
}

// Code.
function scanCode(s: JsxScan, top: Extract<Mode, { m: 'js' }>, c: string): void {
  if (scanCodeToken(s, c)) return;
  scanCodePunctuation(s, top, c);
}

/** A comment, white space, a string, a number or a word, when one starts at `i`. */
function scanCodeToken(s: JsxScan, c: string): boolean {
  const { src, push } = s;
  const comment = commentEnd(src, s.i);
  if (comment >= 0) { push('com', src.slice(s.i, comment)); s.i = comment; return true; }
  if (/\s/.test(c)) { const j = scanWhile(src, s.i, /\s/); push(null, src.slice(s.i, j)); s.i = j; return true; }
  if (c === '"' || c === "'" || c === '`') {
    const j = stringEnd(src, s.i, c, c === '`');
    push('str', src.slice(s.i, j));
    s.afterValue = true;
    s.i = j;
    return true;
  }
  if (/\d/.test(c)) {
    const j = scanWhile(src, s.i, /[\w.]/);
    push('num', src.slice(s.i, j));
    s.afterValue = true;
    s.i = j;
    return true;
  }
  if (/[A-Za-z_$]/.test(c)) {
    const j = scanWhile(src, s.i, /[\w$]/);
    const word = src.slice(s.i, j);
    if (VALUE_WORDS.has(word)) { push('num', word); s.afterValue = true; }
    else if (KEYWORDS.has(word)) { push('kw', word); s.afterValue = false; }
    else { push(/^\s*\(/.test(src.slice(j, j + 8)) ? 'fn' : null, word); s.afterValue = true; }
    s.i = j;
    return true;
  }
  return false;
}

/** One character of code: a tag that opens, a brace that nests or closes an expression, any other sign. */
function scanCodePunctuation(s: JsxScan, top: Extract<Mode, { m: 'js' }>, c: string): void {
  const { src, push, stack } = s;
  if (c === '<' && !s.afterValue && /[A-Za-z>]/.test(src[s.i + 1] ?? '')) {
    push('tag', '<');
    stack.push({ m: 'tag', closing: false, named: false });
    s.i += 1;
    return;
  }
  if (c === '{') top.depth += 1;
  if (c === '}') {
    if (top.depth === 0 && stack.length > 1) {
      push(null, c);
      stack.pop();
      s.i += 1;
      return;
    }
    top.depth = Math.max(0, top.depth - 1);
  }
  push(null, c);
  s.afterValue = c === ')' || c === ']' || c === '}';
  s.i += 1;
}

/** The first of `{`, `;` or `}` from `i` on, or '' at the end: says whether a run is a selector or a declaration. */
function nextStructural(src: string, i: number): string {
  for (let j = i; j < src.length; j += 1) {
    const c = src.charAt(j);
    if (c === '{' || c === ';' || c === '}') return c;
  }
  return '';
}

/** A CSS value: numbers and colours, functions, custom properties, `!important`, strings. */
function cssValue(src: string, push: (k: TokenKind | null, s: string) => void): void {
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (c === '"' || c === "'") { const j = stringEnd(src, i, c, false); push('str', src.slice(i, j)); i = j; continue; }
    if (c === '#' && /[0-9a-fA-F]/.test(src[i + 1] ?? '')) { const j = scanWhile(src, i + 1, /[0-9a-fA-F]/); push('num', src.slice(i, j)); i = j; continue; }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) { const j = scanWhile(src, i, /[\w.%]/); push('num', src.slice(i, j)); i = j; continue; }
    if (c === '!' && /^!important/i.test(src.slice(i, i + 10))) { push('kw', src.slice(i, i + 10)); i += 10; continue; }
    if (c === '-' && src[i + 1] === '-') { const j = scanWhile(src, i, /[\w-]/); push('attr', src.slice(i, j)); i = j; continue; }
    if (/[A-Za-z_-]/.test(c)) {
      const j = scanWhile(src, i, /[\w-]/);
      push(src[j] === '(' ? 'fn' : null, src.slice(i, j));
      i = j;
      continue;
    }
    push(null, c);
    i += 1;
  }
}

/** CSS: selectors, at-rules, properties, values; nesting by braces. */
function css(src: string): Token[] {
  const out: Token[] = [];
  const push = emitter(out);
  let depth = 0;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src.charAt(i);
    if (c === '/' && src[i + 1] === '*') { const j = commentEnd(src, i); push('com', src.slice(i, j)); i = j; continue; }
    if (/\s/.test(c)) { const j = scanWhile(src, i, /\s/); push(null, src.slice(i, j)); i = j; continue; }
    if (c === '{') { depth += 1; push(null, c); i += 1; continue; }
    if (c === '}') { depth = Math.max(0, depth - 1); push(null, c); i += 1; continue; }
    if (c === ';') { push(null, c); i += 1; continue; }
    if (c === '@') {
      const j = scanWhile(src, i + 1, /[\w-]/);
      push('kw', src.slice(i, j));
      let k = j;
      while (k < n && src[k] !== '{' && src[k] !== ';') k += 1;
      cssValue(src.slice(j, k), push);
      i = k;
      continue;
    }
    if (depth === 0 || nextStructural(src, i) === '{') {
      let j = i;
      while (j < n && src[j] !== '{' && src[j] !== '}' && src[j] !== ';') j += 1;
      const run = src.slice(i, j);
      const trimmed = run.trimEnd();
      push('tag', trimmed);
      push(null, run.slice(trimmed.length));
      i = j;
      continue;
    }
    // A declaration: its property, then its value up to `;` or `}`.
    const prop = /^[-\w]+(?=\s*:)/.exec(src.slice(i, i + 64));
    if (prop) {
      push('attr', prop[0]);
      i += prop[0].length;
      let j = i;
      while (j < n && src[j] !== ';' && src[j] !== '}') j += 1;
      cssValue(src.slice(i, j), push);
      i = j;
      continue;
    }
    push(null, c);
    i += 1;
  }
  return out;
}

/** JSON: keys apart from string values, numbers and literals. */
function json(src: string): Token[] {
  const out: Token[] = [];
  const push = emitter(out);
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src.charAt(i);
    if (c === '"') {
      const j = stringEnd(src, i, '"', true);
      push(/^\s*:/.test(src.slice(j, j + 8)) ? 'attr' : 'str', src.slice(i, j));
      i = j;
      continue;
    }
    if (/[-\d]/.test(c)) { const j = scanWhile(src, i + 1, /[\d.eE+-]/); push('num', src.slice(i, j)); i = j; continue; }
    const literal = /^(?:true|false|null)/.exec(src.slice(i, i + 5));
    if (literal) { push('num', literal[0]); i += literal[0].length; continue; }
    const j = scanWhile(src, i + 1, /[^"\d\-tfn]/);
    push(null, src.slice(i, j));
    i = j;
  }
  return out;
}

/** The tokens of `code` in `lang`; their texts put back together are `code`, unchanged. */
export function highlight(code: string, lang: CodeLang): Token[] {
  switch (lang) {
    case 'jsx': return jsx(code, false);
    case 'html': return jsx(code, true);
    case 'css': return css(code);
    case 'json': return json(code);
    default: return code ? [{ k: null, s: code }] : [];
  }
}

/** The tokens cut at each line break: one list per line, the breaks left out. */
export function tokenLines(tokens: readonly Token[]): Token[][] {
  let line: Token[] = [];
  const lines: Token[][] = [line];
  for (const tok of tokens) {
    const parts = tok.s.split('\n');
    parts.forEach((part, k) => {
      if (k > 0) { line = []; lines.push(line); }
      if (part) line.push({ k: tok.k, s: part });
    });
  }
  return lines;
}
