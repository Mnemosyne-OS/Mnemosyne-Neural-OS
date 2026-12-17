// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrandIcons.test.tsx — the three inline brand marks render as self-contained
 * SVG (no remote asset fetch, per the packaged-app constraint documented at
 * the top of the source file) and honour the `size` prop the buttons rely on
 * to stay visually aligned with their neighbours.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { DiscordIcon, RedditIcon, XTwitterIcon } from './BrandIcons';

afterEach(cleanup);

describe.each([
  ['DiscordIcon', DiscordIcon],
  ['RedditIcon', RedditIcon],
  ['XTwitterIcon', XTwitterIcon],
] as const)('%s', (_name, Icon) => {
  it('renders an inline <svg> with no external reference (no <image>/<use> href)', () => {
    const { container } = render(<Icon />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(container.querySelector('image, use')).toBeNull();
  });

  it('is hidden from assistive tech (decorative — the button carries the label)', () => {
    const { container } = render(<Icon />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('defaults to 12px and honours an explicit size', () => {
    const { container: def } = render(<Icon />);
    expect(def.querySelector('svg')?.getAttribute('width')).toBe('12');
    cleanup();
    const { container: sized } = render(<Icon size={20} />);
    expect(sized.querySelector('svg')?.getAttribute('width')).toBe('20');
    expect(sized.querySelector('svg')?.getAttribute('height')).toBe('20');
  });
});
