// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Glyphs.test.tsx — the shared 12-grid line-art icon set (doc 59 §3.1).
 *
 * Pure decoration: every glyph must render as an `aria-hidden` SVG (it never
 * carries meaning of its own — the label sits beside it), honour its `size`
 * prop, and default to 11px when the caller does not pass one. GlyphEye is
 * the one glyph with a second visual state (open/closed) worth pinning.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import {
  GlyphLock, GlyphGlobe, GlyphNote, GlyphBolt, GlyphWarning, GlyphChip,
  GlyphCloud, GlyphBulb, GlyphMoon, GlyphPause, GlyphSeek, GlyphCode,
  GlyphFolder, GlyphEye, GlyphTrash,
} from './Glyphs';

const ALL_GLYPHS = [
  ['GlyphLock', GlyphLock], ['GlyphGlobe', GlyphGlobe], ['GlyphNote', GlyphNote],
  ['GlyphBolt', GlyphBolt], ['GlyphWarning', GlyphWarning], ['GlyphChip', GlyphChip],
  ['GlyphCloud', GlyphCloud], ['GlyphBulb', GlyphBulb], ['GlyphMoon', GlyphMoon],
  ['GlyphPause', GlyphPause], ['GlyphSeek', GlyphSeek], ['GlyphCode', GlyphCode],
  ['GlyphFolder', GlyphFolder], ['GlyphTrash', GlyphTrash],
] as const;

describe.each(ALL_GLYPHS)('%s', (_name, Glyph) => {
  it('renders as an aria-hidden svg, invisible to the screen reader', () => {
    const { container } = render(<Glyph />);
    const svg = container.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('defaults to size 11', () => {
    const { container } = render(<Glyph />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('width', '11');
    expect(svg).toHaveAttribute('height', '11');
  });

  it('honours a custom size', () => {
    const { container } = render(<Glyph size={24} />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('width', '24');
    expect(svg).toHaveAttribute('height', '24');
  });
});

describe('GlyphEye', () => {
  it('draws no slash when open (default)', () => {
    const { container } = render(<GlyphEye />);
    // Open state = 2 shapes (outline + pupil), no slash line.
    expect(container.querySelectorAll('path')).toHaveLength(1);
  });

  it('draws the slash line when closed', () => {
    const { container } = render(<GlyphEye open={false} />);
    expect(container.querySelectorAll('path')).toHaveLength(2);
  });

  it('is still aria-hidden and sized like the rest of the kit', () => {
    const { container } = render(<GlyphEye size={16} />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '16');
  });
});
