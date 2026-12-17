// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * placeholderBraces.test.ts — a string that t() fills writes its placeholders as
 * `{{name}}`, the only form `interpolate` (useI18n.ts) replaces.
 *
 * 🚨 THE BUG THIS EXISTS FOR. The locales carry two placeholder dialects. About
 * 320 strings per locale write `{n}` and are filled BY HAND, `t(key).replace('{n}', …)`,
 * and that is correct. The defect is the MIX: a caller hands params to t(),
 * `t(key, { n })`, on a string that writes `{n}`. interpolate only looks for
 * `{{n}}`, so the screen reads « Desktop {n} ». Found on 2026-10-28 in the Avatar
 * Studio (doc 181 §11.6, four strings), then swept across the renderer here.
 *
 * 🎭 Why no component test could see it: the tests that render a component mock
 * t(), as the identity (`t: (k) => k`) or as an echo of its params
 * (`voice.learnedUsed:{"count":4}`). Either way the assertion compares the KEY,
 * never the locale string, so a placeholder t() cannot fill passes every one of
 * them. This guard reads the locale files and the call sites instead.
 *
 * What it reads, and what it cannot:
 * - a params call is `t(<key>, <anything>)` with t under any name the file gives
 *   it (`x.t(…)`, a rename `{ t: tt }`, a ref `useRef(t)` called as `ref.current(…)`),
 *   or a call to a wrapper DEFINED IN THE SAME FILE that forwards one of its
 *   parameters as the key of such a call (`tn(key, n)`, `tTask(key)`, `count(n, key)`);
 * - the key is resolved from string literals, templates (a template with a fixed
 *   head becomes a pattern over every key), `a ? b : c`, `a ?? b`, and `const X =
 *   'literal'` in the same file;
 * - a key that comes through data (a table, a prop, an import) is NOT resolved,
 *   and neither is a translator passed into a function under another parameter
 *   name. On 2026-10-28 that was 27 calls of 1019; each was checked by hand, and
 *   none could reach a single-brace string. A new one is not checked by anyone.
 *
 * The sweep that wrote this guard fixed five keys in the seven locales
 * (voice.learnedPending / learnedUsed / learnedHint, hermesFar.upFor,
 * imageStudio.keepFailed): each had one reader, and it passed params.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.join(__dirname, '..');
const LOCALES = path.join(__dirname, 'locales');
const LANGS = ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'] as const;

/** A `{word}` that is not part of a `{{word}}`. */
const SINGLE = /(^|[^{])\{(\w+)\}(?!\})/;

/** Every leaf string of a locale, by its dotted key (what getNestedValue resolves). */
function flatten(node: unknown, at = '', out = new Map<string, string>()): Map<string, string> {
  if (typeof node === 'string') { out.set(at, node); return out; }
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    for (const [k, v] of Object.entries(node)) flatten(v, at ? `${at}.${k}` : k, out);
  }
  return out;
}

function readBundle(lang: string): Map<string, string> {
  const raw = fs.readFileSync(path.join(LOCALES, `${lang}.json`), 'utf8').replace(/^\uFEFF/, '');
  return flatten(JSON.parse(raw));
}

/** Every source file under the renderer, tests excluded. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'assets' || entry.name === 'locales') continue;
      sources(full, out);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name) || /\.d\.ts$/.test(entry.name)) continue;
    if (/\.(test|spec)\.tsx?$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
}

/** What one key expression can be: exact keys, key patterns, or "comes through data". */
interface Resolved { keys: string[]; patterns: RegExp[]; unresolved: boolean }

/** One call that hands params to t(), with every key it may read. */
interface ParamsCall extends Resolved { file: string; line: number; text: string }

const NONE: Resolved = { keys: [], patterns: [], unresolved: false };

function merge(a: Resolved, b: Resolved): Resolved {
  return { keys: [...a.keys, ...b.keys], patterns: [...a.patterns, ...b.patterns], unresolved: a.unresolved || b.unresolved };
}

function unwrap(e: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)
    || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)
  ) e = e.expression;
  return e;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every key `expr` can evaluate to. `env` binds a wrapper's parameters to the
 * strings its caller passed; `consts` holds the file's `const X = 'literal'`.
 */
function resolveKey(expr: ts.Expression, env: Map<string, string>, consts: Map<string, string>): Resolved {
  const e = unwrap(expr);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { ...NONE, keys: [e.text] };
  if (ts.isConditionalExpression(e)) return merge(resolveKey(e.whenTrue, env, consts), resolveKey(e.whenFalse, env, consts));
  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind;
    if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) {
      return merge(resolveKey(e.left, env, consts), resolveKey(e.right, env, consts));
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return resolveKey(e.right, env, consts);
    return { ...NONE, unresolved: true };
  }
  if (ts.isIdentifier(e)) {
    const bound = env.get(e.text) ?? consts.get(e.text);
    return bound !== undefined ? { ...NONE, keys: [bound] } : { ...NONE, unresolved: true };
  }
  if (ts.isTemplateExpression(e)) {
    let exact = e.head.text;
    let pattern = escape(e.head.text);
    let wild = false;
    for (const span of e.templateSpans) {
      const inner = unwrap(span.expression);
      const bound = ts.isIdentifier(inner) ? (env.get(inner.text) ?? consts.get(inner.text)) : undefined;
      if (bound !== undefined) { exact += bound; pattern += escape(bound); } else { wild = true; pattern += '[\\w.-]+'; }
      exact += span.literal.text;
      pattern += escape(span.literal.text);
    }
    if (!wild) return { ...NONE, keys: [exact] };
    // A template with no fixed head (`${k}.title`) would match a slice of the
    // whole catalogue; it is reported as data instead of guessed at.
    return e.head.text ? { ...NONE, patterns: [new RegExp(`^${pattern}$`)] } : { ...NONE, unresolved: true };
  }
  return { ...NONE, unresolved: true };
}

/** The names a file reaches t() by: `t`, a rename (`{ t: tt }`), a ref (`useRef(t)` read as `ref.current(…)`). */
interface Translators { names: Set<string>; refs: Set<string> }

/** Is this call's callee t under one of the file's names, `something.t`, or a ref that holds t? */
function isTranslatorCall(call: ts.CallExpression, tr: Translators): boolean {
  const c = call.expression;
  if (ts.isIdentifier(c)) return tr.names.has(c.text);
  if (!ts.isPropertyAccessExpression(c)) return false;
  if (c.name.text === 't') return true;
  return c.name.text === 'current' && ts.isIdentifier(c.expression) && tr.refs.has(c.expression.text);
}

/** A function the file binds to a name: `const w = (…) => …`, `function w(…)`, `useCallback((…) => …)`. */
function boundFunction(init: ts.Expression | undefined): ts.SignatureDeclaration | undefined {
  if (!init) return undefined;
  const e = unwrap(init);
  if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return e;
  const [arg] = ts.isCallExpression(e) ? e.arguments : [];
  if (arg) {
    const first = unwrap(arg);
    if (ts.isArrowFunction(first) || ts.isFunctionExpression(first)) return first;
  }
  return undefined;
}

/** A wrapper: which of its parameters becomes the key, and the key expression built from it. */
interface Wrapper { param: string; index: number; keyExpr: ts.Expression }

/**
 * Every call in `text` that hands params to t(), directly or through a wrapper
 * declared in the same file.
 */
function paramsCalls(file: string, text: string): ParamsCall[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const consts = new Map<string, string>();
  const tr: Translators = { names: new Set(['t']), refs: new Set() };
  const wrappers = new Map<string, Wrapper>();
  /** The t() calls inside wrappers: their key is a parameter, judged at the wrapper's call sites. */
  const forwarded = new Set<ts.CallExpression>();

  // Pass 1: the file's string constants and the other names it calls t() by.
  const aliases = (node: ts.Node) => {
    if (ts.isBindingElement(node) && node.propertyName && ts.isIdentifier(node.propertyName)
      && node.propertyName.text === 't' && ts.isIdentifier(node.name)) tr.names.add(node.name.text);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = unwrap(node.initializer);
      if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) consts.set(node.name.text, init.text);
      if (ts.isIdentifier(init) && tr.names.has(init.text)) tr.names.add(node.name.text);
      const [refArg] = ts.isCallExpression(init) && ts.isIdentifier(init.expression)
        && init.expression.text === 'useRef' ? init.arguments : [];
      if (refArg) {
        const held = unwrap(refArg);
        const holdsT = (ts.isIdentifier(held) && tr.names.has(held.text))
          || (ts.isPropertyAccessExpression(held) && held.name.text === 't');
        if (holdsT) tr.refs.add(node.name.text);
      }
    }
    ts.forEachChild(node, aliases);
  };
  aliases(sf);

  // Pass 2: the wrappers, functions that forward one of their parameters as the key.
  const collect = (node: ts.Node) => {
    let name: string | undefined;
    let fn: ts.SignatureDeclaration | undefined;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) { name = node.name.text; fn = boundFunction(node.initializer); }
    if (ts.isFunctionDeclaration(node) && node.name) { name = node.name.text; fn = node; }
    const wrapperName = name;
    if (wrapperName && fn) {
      const params = fn.parameters.map(p => (ts.isIdentifier(p.name) ? p.name.text : ''));
      const visit = (n: ts.Node) => {
        const [keyArg] = ts.isCallExpression(n) && isTranslatorCall(n, tr) && n.arguments.length >= 2 ? n.arguments : [];
        if (keyArg && ts.isCallExpression(n)) {
          const ids = new Set<string>();
          const gather = (x: ts.Node) => { if (ts.isIdentifier(x)) ids.add(x.text); ts.forEachChild(x, gather); };
          gather(keyArg);
          const index = params.findIndex(p => p && ids.has(p));
          const param = params[index];
          if (index >= 0 && param) {
            wrappers.set(wrapperName, { param, index, keyExpr: keyArg });
            forwarded.add(n);
          }
        }
        ts.forEachChild(n, visit);
      };
      if ('body' in fn && fn.body) visit(fn.body);
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);

  // Pass 3: every params call, direct or through a wrapper.
  const out: ParamsCall[] = [];
  const at = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const walk = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const [keyArg] = node.arguments;
      if (keyArg && isTranslatorCall(node, tr) && node.arguments.length >= 2 && !forwarded.has(node)) {
        out.push({ file, line: at(node), text: keyArg.getText(sf), ...resolveKey(keyArg, new Map(), consts) });
      }
      const callee = node.expression;
      const w = ts.isIdentifier(callee) ? wrappers.get(callee.text) : undefined;
      const passed = w ? node.arguments[w.index] : undefined;
      if (w && passed && ts.isIdentifier(callee)) {
        const given = resolveKey(passed, new Map(), consts);
        let r: Resolved = { ...NONE, patterns: given.patterns, unresolved: given.unresolved };
        for (const value of given.keys) r = merge(r, resolveKey(w.keyExpr, new Map([[w.param, value]]), consts));
        out.push({ file, line: at(node), text: `${callee.text}(${passed.getText(sf)})`, ...r });
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return out;
}

/** The single-brace strings each params call may read, one line per key and locale. */
function mixes(calls: ParamsCall[], bundles: Record<string, Map<string, string>>): string[] {
  const out = new Set<string>();
  for (const call of calls) {
    for (const [lang, bundle] of Object.entries(bundles)) {
      const keys = new Set(call.keys);
      for (const re of call.patterns) for (const k of bundle.keys()) if (re.test(k)) keys.add(k);
      for (const key of keys) {
        const value = bundle.get(key);
        if (value !== undefined && SINGLE.test(value)) out.add(`${call.file}:${call.line} ${key} [${lang}] ${value}`);
      }
    }
  }
  return [...out];
}

describe('a string t() fills writes {{name}}', () => {
  it('🚨 no params call reads a single-brace string, in any locale', () => {
    const bundles = Object.fromEntries(LANGS.map(l => [l, readBundle(l)]));
    const calls = sources(ROOT).flatMap(file =>
      paramsCalls(path.relative(ROOT, file).replace(/\\/g, '/'), fs.readFileSync(file, 'utf8')));

    const found = mixes(calls, bundles);
    if (found.length) console.log(`single-brace strings read with params (${found.length}):\n${found.join('\n')}`);
    expect(found).toEqual([]);

    // 🎭 A guard that scanned nothing is green for the wrong reason. The renderer
    // made 989 params calls with a resolvable key on 2026-10-28.
    expect(calls.filter(c => c.keys.length > 0).length).toBeGreaterThan(800);
  }, 120_000);

  it('🎭 the guard can actually fail: the mix is caught, the hand-filled form is not', () => {
    const bundle = new Map([
      ['a.desktop', 'Desktop {n}'],
      ['a.fine', 'Desktop {{n}}'],
      ['a.byHand', 'Worn: {name}'],
      ['a.countOne', 'One {n}'],
      ['a.count', '{{n}} items'],
    ]);
    const src = [
      "const KEY = 'a.desktop';",
      "const tn = (key: string, n: number) => t(n === 1 ? `${key}One` : key, { n });",
      "t('a.desktop', { n: 2 });",
      "t('a.fine', { n: 2 });",
      "t('a.byHand').replace('{name}', who);",
      't(KEY, { n });',
      "tn('a.count', 1);",
      't(`a.${id}`, { n });',
      "t(on ? 'a.fine' : 'a.byHand', { name });",
    ].join('\n');
    const found = mixes(paramsCalls('x.ts', src), { en: bundle });
    expect(found).toEqual([
      'x.ts:3 a.desktop [en] Desktop {n}',
      'x.ts:6 a.desktop [en] Desktop {n}',
      'x.ts:7 a.countOne [en] One {n}',
      'x.ts:8 a.desktop [en] Desktop {n}',
      'x.ts:8 a.byHand [en] Worn: {name}',
      'x.ts:8 a.countOne [en] One {n}',
      'x.ts:9 a.byHand [en] Worn: {name}',
    ]);
  });

  it('🎭 t() reached under another name is still read', () => {
    const bundle = new Map([['a.desktop', 'Desktop {n}']]);
    const src = [
      'const { t: tt } = live.current;',
      "tt('a.desktop', { n });",
      'const tRef = useRef(t);',
      "tRef.current('a.desktop', { n });",
      'const optsRef = useRef(opts.t);',
      "optsRef.current('a.desktop', { n });",
      "props.t('a.desktop', { n });",
      'const count = (n: number, key: string) => t(key, { n });',
      "count(2, 'a.desktop');",
      // Not a translator: a ref holding something else, and a one-argument read.
      'const other = useRef(fetchIt);',
      "other.current('a.desktop', { n });",
      "tt('a.desktop');",
      // A wrapper's own t() call is judged at its call sites, even when a file
      // constant happens to share the parameter's name.
      "const key = 'a.desktop';",
      'const say = (key: string) => t(key, { n });',
    ].join('\n');
    const found = mixes(paramsCalls('x.ts', src), { en: bundle });
    expect(found.map(line => line.split(' ')[0])).toEqual(['x.ts:2', 'x.ts:4', 'x.ts:6', 'x.ts:7', 'x.ts:9']);
  });
});
