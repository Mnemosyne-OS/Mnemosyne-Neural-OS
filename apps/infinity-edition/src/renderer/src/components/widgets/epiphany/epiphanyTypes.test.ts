// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * epiphanyTypes.test.ts — the extraction that unwraps a chronicle payload down
 * to readable text, however deeply it is nested or double-encoded.
 *
 * `recursiveExtract`/`getExcerpt` are the only real logic here (`vaultPill`/
 * `tileLabel` are style objects). The recursive JSON-in-a-string unwrap is the
 * part worth pinning: chronicle content sometimes arrives as a plain string,
 * sometimes as `{ raw: "..." }`, and sometimes as a JSON string that itself
 * decodes to one of those — and a parse failure must fall back to the original
 * text rather than throwing or losing content.
 */
import { describe, it, expect } from 'vitest';
import { recursiveExtract, getExcerpt, vaultPill, tileLabel } from './epiphanyTypes';

describe('recursiveExtract', () => {
  it('returns a plain string unchanged', () => {
    expect(recursiveExtract('hello world')).toBe('hello world');
  });

  it('returns empty string for falsy input', () => {
    expect(recursiveExtract(undefined)).toBe('');
    expect(recursiveExtract(null)).toBe('');
    expect(recursiveExtract('')).toBe('');
  });

  it('unwraps an object with a "raw" field', () => {
    expect(recursiveExtract({ raw: 'the actual text' })).toBe('the actual text');
  });

  it('falls back through content/text/message/rawText in that priority order', () => {
    expect(recursiveExtract({ content: 'c' })).toBe('c');
    expect(recursiveExtract({ text: 't' })).toBe('t');
    expect(recursiveExtract({ message: 'm' })).toBe('m');
    expect(recursiveExtract({ rawText: 'rt' })).toBe('rt');
    // raw wins over content when both are present
    expect(recursiveExtract({ raw: 'r', content: 'c' })).toBe('r');
  });

  it('unwraps a JSON-encoded string that itself contains a raw field', () => {
    const encoded = JSON.stringify({ raw: 'nested text' });
    expect(recursiveExtract(encoded)).toBe('nested text');
  });

  it('recurses through multiple layers of JSON-in-a-string', () => {
    const inner = JSON.stringify({ raw: 'deepest text' });
    const outer = JSON.stringify({ content: inner });
    expect(recursiveExtract(outer)).toBe('deepest text');
  });

  it('falls back to the original string when it looks like JSON but is not parseable', () => {
    const malformed = '{ raw: not valid json }';
    expect(recursiveExtract(malformed)).toBe(malformed);
  });

  it('stringifies a plain object with none of the known fields', () => {
    expect(recursiveExtract({ foo: 'bar' })).toBe(JSON.stringify({ foo: 'bar' }));
  });

  it('coerces a number to a string', () => {
    expect(recursiveExtract(42)).toBe('42');
  });
});

describe('getExcerpt', () => {
  it('trims whitespace and normalizes CRLF to LF', () => {
    expect(getExcerpt('  line one\r\nline two  ')).toBe('line one\nline two');
  });

  it('strips a leading /** and trailing */ comment fence', () => {
    expect(getExcerpt('/** a doc comment */')).toBe('a doc comment');
  });

  it('unwraps a JSON payload before stripping comment fences', () => {
    const encoded = JSON.stringify({ raw: '/** wrapped comment */' });
    expect(getExcerpt(encoded)).toBe('wrapped comment');
  });

  it('never throws on malformed input, returning the original text instead', () => {
    const weird = '{"raw": }';
    expect(() => getExcerpt(weird)).not.toThrow();
    expect(getExcerpt(weird)).toBe(weird);
  });

  it('returns an empty string for empty input', () => {
    expect(getExcerpt('')).toBe('');
  });
});

describe('vaultPill', () => {
  it('bakes the given color into border and text color', () => {
    const style = vaultPill('#ff00ff');
    expect(style.color).toBe('#ff00ff');
    expect(style.border).toBe('1px solid #ff00ff');
  });
});

describe('tileLabel', () => {
  it('is a stable style object using the theme text token', () => {
    expect(tileLabel.color).toBe('var(--text-primary)');
  });
});
