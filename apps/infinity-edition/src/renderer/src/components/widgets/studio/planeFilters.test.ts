// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * planeFilters.test.ts — adjustments that cost nothing and lie about nothing.
 *
 * Every knob here is a CSS filter, so the module weighs zero bytes in the build
 * and the browser does the work. What has to hold is the arithmetic around it:
 * a value out of range must not reach the compositor, an untouched knob must
 * not make a plane look adjusted, and a plane with nothing set must produce no
 * filter property at all.
 */
import { describe, it, expect } from 'vitest';
import { ADJUSTMENTS, clampAdjust, cleanAdjust, filterCss, isAdjusted } from './planeFilters';

describe('what reaches the compositor', () => {
  it('writes nothing at all when nothing was touched', () => {
    // An empty string REMOVES the property; 'none' would still put the element
    // on a compositor layer of its own, for no reason.
    expect(filterCss({})).toBe('');
    expect(filterCss(undefined)).toBe('');
    expect(filterCss({ brightness: 100, contrast: 100 })).toBe('');
  });

  it('writes each knob in the unit CSS expects', () => {
    expect(filterCss({ brightness: 120 })).toBe('brightness(120%)');
    expect(filterCss({ hue: -40 })).toBe('hue-rotate(-40deg)');
    expect(filterCss({ saturation: 0 })).toBe('saturate(0%)');
  });

  it('keeps the order stable, so the same plane never renders two ways', () => {
    expect(filterCss({ contrast: 130, brightness: 90 })).toBe('brightness(90%) contrast(130%)');
  });

  it('builds the black point out of the two filters CSS actually has', () => {
    // There is no CSS black point: shadows down, highlights held, which is a
    // brightness below one paired with the matching contrast above it.
    expect(filterCss({ blackPoint: 20 })).toBe('brightness(0.800) contrast(1.200)');
  });
});

describe('what a stored plane is allowed to carry', () => {
  it('clamps a value to its own range', () => {
    expect(clampAdjust('brightness', 5000)).toBe(200);
    expect(clampAdjust('brightness', -50)).toBe(20);
    expect(clampAdjust('hue', 900)).toBe(180);
  });

  it('answers the neutral for a number that is not one', () => {
    expect(clampAdjust('contrast', Number.NaN)).toBe(100);
    expect(clampAdjust('hue', Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('drops a knob sitting on its neutral rather than storing it', () => {
    // An untouched knob must not make a plane read as adjusted.
    expect(cleanAdjust({ brightness: 100, contrast: 130 })).toEqual({ contrast: 130 });
  });

  it('ignores anything that is not a number, from any version of the board', () => {
    expect(cleanAdjust({ brightness: '120', nonsense: 4 })).toEqual({});
    expect(cleanAdjust(null)).toEqual({});
    expect(cleanAdjust('yes')).toEqual({});
  });

  it('clamps on the way in, not only on the way to the screen', () => {
    expect(cleanAdjust({ saturation: 9999 })).toEqual({ saturation: 200 });
  });
});

describe('isAdjusted', () => {
  it('is false for nothing, and for every knob at rest', () => {
    expect(isAdjusted(undefined)).toBe(false);
    expect(isAdjusted({})).toBe(false);
    expect(isAdjusted(Object.fromEntries(ADJUSTMENTS.map(a => [a.key, a.neutral])))).toBe(false);
  });

  it('is true as soon as one knob moved', () => {
    expect(isAdjusted({ hue: 15 })).toBe(true);
  });
});

describe('opacity (doc 92 §23)', () => {
  it('reaches the one filter string the board and the exports share', () => {
    expect(filterCss({ opacity: 40 })).toBe('opacity(40%)');
    expect(filterCss({ opacity: 100 })).toBe('');
  });

  it('never below 5 %: a plane at 0 is a plane nobody finds again', () => {
    expect(clampAdjust('opacity', 0)).toBe(5);
    expect(clampAdjust('opacity', 250)).toBe(100);
    expect(cleanAdjust({ opacity: 100 })).toEqual({});
    expect(cleanAdjust({ opacity: 30 })).toEqual({ opacity: 30 });
    expect(isAdjusted({ opacity: 30 })).toBe(true);
  });
});
