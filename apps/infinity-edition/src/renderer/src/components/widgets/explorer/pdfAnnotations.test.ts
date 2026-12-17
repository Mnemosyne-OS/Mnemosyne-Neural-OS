// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * pdfAnnotations (doc 248): fractions of the page, the eraser's reach, a note that is empty is dropped.
 */
import { describe, it, expect } from 'vitest';
import { addPoint, eraseAt, inkPath, noteBox, touches, withNoteText, type PdfInk, type PdfNote } from './pdfAnnotations';

const ink = (points: number[], page = 1, width = 0.0035): PdfInk => ({ id: 'i', kind: 'ink', page, color: 'red', highlight: false, width, points });
const note = (text: string, x = 0.5, y = 0.5): PdfNote => ({ id: 'n', kind: 'text', page: 1, color: 'blue', x, y, size: 0.022, text });

describe('addPoint', () => {
  it('a point too close to the last adds nothing (same array); a far one is added, clamped to the page', () => {
    const p = [0.1, 0.1];
    expect(addPoint(p, 0.1005, 0.1, 1.414)).toBe(p);
    expect(addPoint(p, 1.4, -0.2, 1.414)).toEqual([0.1, 0.1, 1, 0]);
  });

  it('the height counts by the page shape: a small step down a tall page is a real step', () => {
    // 0.0015 of the height on an A4 is 0.0021 of the width: over the 0.002 step.
    expect(addPoint([0.5, 0.5], 0.5, 0.5015, 1.414)).toHaveLength(4);
    expect(addPoint([0.5, 0.5], 0.5, 0.5015, 1)).toHaveLength(2);
  });
});

describe('the eraser', () => {
  it('touches a stroke near any of its segments, not one far from it, never on another page', () => {
    const s = ink([0.1, 0.1, 0.5, 0.1, 0.5, 0.5]);
    expect(touches(s, 1, 0.3, 0.105, 1)).toBe(true);
    expect(touches(s, 1, 0.505, 0.3, 1)).toBe(true);
    expect(touches(s, 1, 0.3, 0.3, 1)).toBe(false);
    expect(touches(s, 2, 0.3, 0.1, 1)).toBe(false);
  });

  it('a wide highlighter is reached from further than a pen', () => {
    expect(touches(ink([0.1, 0.5, 0.9, 0.5]), 1, 0.5, 0.52, 1)).toBe(false);
    expect(touches(ink([0.1, 0.5, 0.9, 0.5], 1, 0.022), 1, 0.5, 0.52, 1)).toBe(true);
  });

  it('a dot (one point) can be erased', () => {
    expect(touches(ink([0.4, 0.4]), 1, 0.405, 0.4, 1)).toBe(true);
  });

  it('touches a note inside its box only', () => {
    const n = note('Hello world');
    const b = noteBox(n, 1.414);
    expect(touches(n, 1, b.x + b.w / 2, b.y + b.h / 2, 1.414)).toBe(true);
    expect(touches(n, 1, b.x + b.w + 0.01, b.y, 1.414)).toBe(false);
  });

  it('eraseAt keeps the same list when nothing is touched', () => {
    const list = [ink([0.1, 0.1, 0.2, 0.1])];
    expect(eraseAt(list, 1, 0.9, 0.9, 1)).toBe(list);
    expect(eraseAt(list, 1, 0.15, 0.1, 1)).toEqual([]);
  });
});

describe('notes', () => {
  it('an empty note is dropped, a typed one keeps its text without trailing blanks', () => {
    const list = [note('')];
    expect(withNoteText(list, 'n', '   ')).toEqual([]);
    expect(withNoteText(list, 'n', 'OK pour moi \n')).toEqual([{ ...note(''), text: 'OK pour moi' }]);
  });

  it('a note box never leaves the page', () => {
    const b = noteBox(note('x'.repeat(500), 0.8, 0.95), 1.414);
    expect(b.x + b.w).toBeLessThanOrEqual(1);
    expect(b.y + b.h).toBeLessThanOrEqual(1);
  });
});

describe('inkPath', () => {
  it('draws in the pixels of the page asked for', () => {
    expect(inkPath(ink([0, 0, 0.5, 1]), 200, 300)).toBe('M 0.0 0.0 L 100.0 300.0');
    expect(inkPath(ink([0.5, 0.5]), 100, 100)).toBe('M 50.0 50.0 L 50.0 50.0');
  });
});
