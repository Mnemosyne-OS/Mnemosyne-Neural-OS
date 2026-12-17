// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * importModel — the rules the window's wording depends on.
 *
 * Three of them decide whether the screen tells the truth about an import:
 * which refusal gets which sentence, whether "accounted for" may be claimed at
 * all, and whether a number nobody measured is allowed to render as a zero.
 */
import { describe, it, expect } from 'vitest';
import {
  IMPORT_ERROR_KEYS, accountingVerdict, byDay, canImport, clockOf,
  daySpan, humanBytes, importErrorKey, showsRawCode,
} from './importModel';

describe('importErrorKey', () => {
  it.each(Object.keys(IMPORT_ERROR_KEYS))('maps %s to its own sentence', code => {
    expect(importErrorKey(code)).toBe(IMPORT_ERROR_KEYS[code]);
  });

  it('gives every refusal a DIFFERENT sentence', () => {
    // Folded into one line, two of them would send the person to do the one
    // thing that cannot help (doc 90: three refusals, three phrases).
    const keys = Object.values(IMPORT_ERROR_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('falls back for a code it has no sentence for, and says to print it', () => {
    expect(importErrorKey('EPERM')).toBe('chatImport.error.unknown');
    expect(showsRawCode('EPERM')).toBe(true);
    expect(showsRawCode('TOO_LARGE')).toBe(false);
    expect(showsRawCode(undefined)).toBe(false);
  });
});

describe('accountingVerdict', () => {
  // 🎭 Three answers, not two. A reader that counts per FILE has no
  // per-conversation total, and printing 0 of 0 there is a clean bill of
  // health nobody gave.
  it.each([
    ['balanced when everything is accounted for', 10, 10, 'balanced'],
    ['balanced when more is accounted than seen', 10, 11, 'balanced'],
    ['short when something vanished', 10, 9, 'short'],
    ['unmeasured when the reader counts per file', null, null, 'unmeasured'],
    ['unmeasured when only one half is known', 10, null, 'unmeasured'],
  ] as const)('%s', (_what, seen, kept, want) => {
    expect(accountingVerdict(seen, kept)).toBe(want);
  });

  it('does not treat a measured zero as unmeasured', () => {
    // An empty conversation IS a measurement; an unread one is not.
    expect(accountingVerdict(0, 0)).toBe('balanced');
  });
});

describe('byDay', () => {
  const b = (day: string | null) => ({ day });

  it('groups consecutive bursts of the same day', () => {
    expect(byDay([b('2026-08-15'), b('2026-08-15'), b('2026-08-16')]).map(s => s.bursts.length))
      .toEqual([2, 1]);
  });

  // A day heading appearing twice means the export is out of order, which is a
  // thing to SEE. Sorting would tidy the evidence away.
  it('never merges two runs of the same day across another one', () => {
    expect(byDay([b('2026-08-15'), b('2026-08-16'), b('2026-08-15')]).map(s => s.day))
      .toEqual(['2026-08-15', '2026-08-16', '2026-08-15']);
  });

  it('keeps an undated run as its own section', () => {
    expect(byDay([b(null), b('2026-08-15')]).map(s => s.day)).toEqual([null, '2026-08-15']);
  });
});

describe('clockOf and daySpan', () => {
  it('reads the wall clock out of a naive stamp', () => {
    expect(clockOf('2026-08-15T16:55:48')).toBe('16:55');
  });

  it('gives no time rather than midnight', () => {
    expect(clockOf(null)).toBeNull();
    expect(clockOf('2026-08')).toBeNull();
  });

  it('gives no span rather than an empty one', () => {
    expect(daySpan(null, '2026-08-16T00:00:00')).toBeNull();
    expect(daySpan('2026-08-15T09:00:00', '2026-08-16T09:00:00')).toEqual(['2026-08-15', '2026-08-16']);
  });
});

describe('humanBytes', () => {
  // 🎭 A size nobody measured renders as a dash: `0 B` and "not read" say
  // opposite things about whether the file was opened.
  it.each([
    [null, '—'],
    [undefined, '—'],
    [Number.NaN, '—'],
    [-1, '—'],
    [0, '0 B'],
    [900, '900 B'],
    [2048, '2.0 KB'],
    [5 * 1024 * 1024, '5.0 MB'],
    [64 * 1024 * 1024, '64 MB'],
  ])('%s renders as %s', (bytes, want) => {
    expect(humanBytes(bytes as number)).toBe(want);
  });
});

describe('canImport', () => {
  it('refuses an empty selection, a missing vault, and a busy window', () => {
    expect(canImport([], false, 'ws')).toBe(false);
    expect(canImport(['a'], false, null)).toBe(false);
    expect(canImport(['a'], true, 'ws')).toBe(false);
    expect(canImport(['a'], false, 'ws')).toBe(true);
  });
});
