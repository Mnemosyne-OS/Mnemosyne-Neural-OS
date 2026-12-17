// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  foldProperty, isFoldTransitionEnd, foldExtentPx, toolsFoldStyle, foldInnerStyle,
  FOLD_FALLBACK_PX,
} from './navToolsFold';

describe('navToolsFold — which property carries the fold', () => {
  it('folds along the rail axis, not always the height', () => {
    expect(foldProperty('width')).toBe('max-width');
    expect(foldProperty('height')).toBe('max-height');
  });

  it('a horizontal fold gives back WIDTH and constrains no height', () => {
    const closed = toolsFoldStyle({ open: false, axis: 'width', measured: 236, animating: false, reducedMotion: false });
    expect(closed.maxWidth).toBe('0px');
    // The original bug in one assertion: a max-height of 0 on a row hides the
    // buttons and reserves their width anyway.
    expect(closed.maxHeight).toBeUndefined();
  });

  it('a vertical fold gives back HEIGHT and constrains no width', () => {
    const closed = toolsFoldStyle({ open: false, axis: 'height', measured: 236, animating: false, reducedMotion: false });
    expect(closed.maxHeight).toBe('0px');
    expect(closed.maxWidth).toBeUndefined();
  });

  it('leaves the cross axis alone — the group still fills the rail', () => {
    const row = toolsFoldStyle({ open: false, axis: 'width', measured: 236, animating: false, reducedMotion: false });
    expect(row.height).toBe('100%');
    const col = toolsFoldStyle({ open: false, axis: 'height', measured: 236, animating: false, reducedMotion: false });
    expect(col.width).toBe('100%');
  });

  it('opens to the extent that was measured', () => {
    expect(toolsFoldStyle({ open: true, axis: 'width', measured: 212, animating: false, reducedMotion: false }).maxWidth)
      .toBe('212px');
    expect(toolsFoldStyle({ open: true, axis: 'height', measured: 212, animating: false, reducedMotion: false }).maxHeight)
      .toBe('212px');
  });
});

describe('navToolsFold — an unmeasured box is not a measured zero', () => {
  it('falls back to the constant when nothing measured', () => {
    expect(foldExtentPx(null)).toBe(FOLD_FALLBACK_PX);
    expect(foldExtentPx(undefined)).toBe(FOLD_FALLBACK_PX);
  });

  it('falls back when the measurement came back as zero', () => {
    // First paint, jsdom, a rail that has never been laid out: the box reports
    // 0 and believing it would fold an OPEN group shut.
    expect(foldExtentPx(0)).toBe(FOLD_FALLBACK_PX);
  });

  it('an open group is never 0px wide, whatever the measurement says', () => {
    for (const measured of [null, 0, -3]) {
      const open = toolsFoldStyle({ open: true, axis: 'width', measured, animating: false, reducedMotion: false });
      expect(open.maxWidth).toBe(`${FOLD_FALLBACK_PX}px`);
    }
  });

  it('keeps a real measurement rather than the constant', () => {
    expect(foldExtentPx(412)).toBe(412);
  });
});

describe('navToolsFold — the transition-end guard', () => {
  it('matches the property of its own axis', () => {
    expect(isFoldTransitionEnd('max-width', 'width')).toBe(true);
    expect(isFoldTransitionEnd('max-height', 'height')).toBe(true);
  });

  it('ignores the other axis and unrelated properties', () => {
    // The shipped guard spelled 'max-height' on both axes: on a row it never
    // fired, and the group stayed clipped for the rest of the session.
    expect(isFoldTransitionEnd('max-height', 'width')).toBe(false);
    expect(isFoldTransitionEnd('max-width', 'height')).toBe(false);
    expect(isFoldTransitionEnd('opacity', 'width')).toBe(false);
  });
});

describe('navToolsFold — clipping and motion', () => {
  it('clips while it moves and releases the popups once open', () => {
    expect(toolsFoldStyle({ open: true, axis: 'width', measured: 236, animating: true, reducedMotion: false }).overflow)
      .toBe('hidden');
    expect(toolsFoldStyle({ open: true, axis: 'width', measured: 236, animating: false, reducedMotion: false }).overflow)
      .toBe('visible');
    expect(toolsFoldStyle({ open: false, axis: 'width', measured: 236, animating: false, reducedMotion: false }).overflow)
      .toBe('hidden');
  });

  it('a folded group takes no clicks', () => {
    expect(toolsFoldStyle({ open: false, axis: 'width', measured: 236, animating: false, reducedMotion: false }).pointerEvents)
      .toBe('none');
    expect(toolsFoldStyle({ open: true, axis: 'width', measured: 236, animating: false, reducedMotion: false }).pointerEvents)
      .toBe('auto');
  });

  it('springs on the way out and not on the way back in', () => {
    const opening = String(toolsFoldStyle({ open: true, axis: 'width', measured: 236, animating: true, reducedMotion: false }).transition);
    const closing = String(toolsFoldStyle({ open: false, axis: 'width', measured: 236, animating: true, reducedMotion: false }).transition);
    // An overshoot past 1 is what makes it elastic; against a hard floor of 0 it
    // would only be clamped away.
    expect(opening).toContain('1.56');
    expect(closing).not.toContain('1.56');
    expect(opening).toContain('max-width');
    expect(closing).toContain('max-width');
  });

  it('holds still when the machine asks for less motion', () => {
    expect(toolsFoldStyle({ open: true, axis: 'width', measured: 236, animating: false, reducedMotion: true }).transition)
      .toBe('none');
  });
});

describe('navToolsFold — the inner wrapper', () => {
  it('keeps its natural size along the folded axis', () => {
    // Flex children of a 0px box shrink to nothing; the wrapper is what stops
    // the fold from snapping and what keeps the measurement honest.
    expect(foldInnerStyle('width').width).toBe('max-content');
    expect(foldInnerStyle('height').height).toBe('max-content');
  });

  it('lays the buttons along the rail', () => {
    expect(foldInnerStyle('width').flexDirection).toBe('row');
    expect(foldInnerStyle('height').flexDirection).toBe('column');
  });
});
