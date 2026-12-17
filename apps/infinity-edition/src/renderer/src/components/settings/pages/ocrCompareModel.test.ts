// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The pure parts of the OCR compare card (doc 240): tables become grids
 * whatever the engine wrote, no HTML is ever passed through, the original page
 * is drawn by an engine that draws in main, and the typed page list is 1-based.
 */
import { describe, it, expect } from 'vitest';
import { splitOcrTables, previewEngine, parsePageList, OCR_BENCH_TAGS } from './ocrCompareModel';

describe('splitOcrTables', () => {
  it('turns an HTML table into rows, with the text around it kept', () => {
    const out = splitOcrTables('# Invoice\n<table><tr><th>Item</th><th>Price</th></tr><tr><td>Tea &amp; cake</td><td>4<br/>EUR</td></tr></table>\nThanks');
    expect(out).toEqual([
      { kind: 'text', text: '# Invoice' },
      { kind: 'table', rows: [['Item', 'Price'], ['Tea & cake', '4 EUR']] },
      { kind: 'text', text: 'Thanks' },
    ]);
  });

  it('turns Markdown pipe rows into a table, without the separator row', () => {
    const out = splitOcrTables('Before\n| a | b |\n|---|:--:|\n| 1 | 2 |\nAfter');
    expect(out).toEqual([
      { kind: 'text', text: 'Before' },
      { kind: 'table', rows: [['a', 'b'], ['1', '2']] },
      { kind: 'text', text: 'After' },
    ]);
  });

  it('drops any other HTML tag instead of rendering it', () => {
    const out = splitOcrTables('<div onclick="x()">Hello <img src=x onerror=alert(1)>world</div>');
    expect(out).toEqual([{ kind: 'text', text: 'Hello world' }]);
  });

  it('gives nothing for an empty output', () => {
    expect(splitOcrTables('  \n ')).toEqual([]);
  });
});

describe('previewEngine', () => {
  it('prefers an engine that draws the page in main', () => {
    expect(previewEngine(['rapidocr', 'mineru', 'glm-ocr'])).toBe('glm-ocr');
    expect(previewEngine(['glm-ocr', 'lighton-ocr'])).toBe('lighton-ocr');
  });
  it('falls back to the first installed engine, or to the active one', () => {
    expect(previewEngine(['mineru', 'rapidocr'])).toBe('mineru');
    expect(previewEngine([])).toBeUndefined();
  });
});

describe('parsePageList', () => {
  it('reads 1-based pages and always starts at the first page', () => {
    expect(parsePageList('4, 7 7;2')).toEqual([0, 1, 3, 6]);
    expect(parsePageList('')).toEqual([0]);
    expect(parsePageList('0, -2, x, 1.5')).toEqual([0]);
  });
});

describe('OCR_BENCH_TAGS', () => {
  it('names only engines the app ships', () => {
    expect(Object.keys(OCR_BENCH_TAGS).sort()).toEqual(['glm-ocr', 'lighton-ocr', 'mineru']);
  });
});
