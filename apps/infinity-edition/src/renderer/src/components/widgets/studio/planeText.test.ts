// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * planeText.test.ts — words on the board, laid out the same way twice.
 *
 * The one thing that must hold: the board and the export break lines in the
 * same places. Two wrappers would mean a title that fits on screen and runs off
 * the page it was written for, and nobody would see it until the export.
 */
import { describe, it, expect } from 'vitest';
import {
  TEXT_FONTS, TEXT_MAX_SIZE, TEXT_MIN_SIZE, systemFamilyOf, systemFontStack, textDecorationCss,
  cleanText, fontCss, layoutLines, makeText, textHeight,

} from './planeText';

/** A measurer where every character is one unit wide. */
const per = (s: string) => s.length;

describe('what a stored text may be', () => {
  it('starts empty, because a placeholder left in ships as the placeholder', () => {
    expect(makeText().value).toBe('');
  });

  it('keeps a size inside the bounds it will be measured at', () => {
    expect(cleanText({ value: 'x', size: 9999 })!.size).toBe(TEXT_MAX_SIZE);
    expect(cleanText({ value: 'x', size: 0 })!.size).toBe(TEXT_MIN_SIZE);
    expect(cleanText({ value: 'x', size: Number.NaN })!.size).toBe(makeText().size);
  });

  it('refuses a colour that is not one', () => {
    // It lands in a canvas fillStyle: "red; drop table" must not travel.
    expect(cleanText({ value: 'x', color: 'javascript:alert(1)' })!.color).toBe(makeText().color);
    expect(cleanText({ value: 'x', color: '#00ff88' })!.color).toBe('#00ff88');
  });

  it('refuses a typeface it does not ship', () => {
    expect(cleanText({ value: 'x', font: 'Comic Sans' })!.font).toBe(makeText().font);
    expect(cleanText({ value: 'x', font: TEXT_FONTS[1].stack })!.font).toBe(TEXT_FONTS[1].stack);
  });

  it('is nothing at all when there are no words', () => {
    // A plane with a text object but no `value` is not a text plane.
    expect(cleanText(undefined)).toBeUndefined();
    expect(cleanText({ size: 12 })).toBeUndefined();
  });
});

describe('where the lines break', () => {
  it('keeps the breaks someone typed', () => {
    const text = { ...makeText(), value: 'one\ntwo' };
    expect(layoutLines(text, 100, per)).toEqual(['one', 'two']);
  });

  it('keeps an empty line, because a blank line is a choice', () => {
    const text = { ...makeText(), value: 'one\n\ntwo' };
    expect(layoutLines(text, 100, per)).toEqual(['one', '', 'two']);
  });

  it('wraps to the plane it is written on', () => {
    const text = { ...makeText(), value: 'aaa bbb ccc' };
    expect(layoutLines(text, 7, per)).toEqual(['aaa bbb', 'ccc']);
  });

  it('never drops a word too long to fit, it gives it its own line', () => {
    // Losing a word silently is worse than a line that overflows.
    const text = { ...makeText(), value: 'hi enormous' };
    expect(layoutLines(text, 4, per)).toEqual(['hi', 'enormous']);
  });
});

describe('the type, described once', () => {
  it('spells a font shorthand a canvas and a stylesheet both read', () => {
    const text = { ...makeText(), size: 20, weight: 700 as const };
    expect(fontCss(text)).toContain('700 20px');
    // An export scales the layout up; the type has to scale with it.
    expect(fontCss(text, 2)).toContain('700 40px');
  });

  it('gives a plane a height, since a text has no picture to take one from', () => {
    const text = { ...makeText(), size: 10 };
    expect(textHeight(text, 3)).toBe(36);
    // Never zero: a plane of no height cannot be clicked back into.
    expect(textHeight(text, 0)).toBeGreaterThan(0);
  });
});

describe('italic, underline, strike and the fonts of this machine (doc 92 §22)', () => {
  it('keeps the three styles only when they are really on', () => {
    const on = cleanText({ ...makeText(), value: 'x', italic: true, underline: true, strike: true });
    expect(on).toMatchObject({ italic: true, underline: true, strike: true });
    const off = cleanText({ ...makeText(), value: 'x', italic: 'yes', underline: 1 });
    expect(off?.italic).toBeUndefined();
    expect(off?.underline).toBeUndefined();
  });

  it('an italic face is said in the one font description the board and the export share', () => {
    expect(fontCss({ ...makeText(), italic: true })).toMatch(/^italic 700 48px /);
    expect(fontCss(makeText())).toMatch(/^700 48px /);
  });

  it('underline and strike are one CSS line value, or nothing', () => {
    expect(textDecorationCss({ ...makeText(), underline: true, strike: true })).toBe('underline line-through');
    expect(textDecorationCss(makeText())).toBe('');
  });

  it('a system family round-trips, and a stack that could break CSS or HTML is refused', () => {
    const stack = systemFontStack('Built Titling Rg');
    expect(systemFamilyOf(stack)).toBe('Built Titling Rg');
    expect(cleanText({ ...makeText(), value: 'x', font: stack })?.font).toBe(stack);
    for (const bad of ['"x"; color: red", sans-serif', 'Comic Sans', '"a\\b", sans-serif', '"<b>", sans-serif']) {
      expect(cleanText({ ...makeText(), value: 'x', font: bad })?.font).toBe(TEXT_FONTS[0].stack);
    }
  });
});
