// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HomeBanners, type HomeBanner } from './HomeBanners';

const base: HomeBanner = {
  id: 'a', eyebrow: 'Eyebrow', title: 'Title', subtitle: 'Sub', icon: 'x',
  accent: 'var(--hub-accent)', ctaLabel: 'Go', onCta: vi.fn(),
};

describe('HomeBanners badge', () => {
  it('shows the badge when the banner carries one', () => {
    render(<HomeBanners banners={[{ ...base, badge: 'Token saver' }]} />);
    expect(screen.getByTestId('home-banner-badge').textContent).toBe('Token saver');
  });

  it('shows no badge when the banner has none', () => {
    render(<HomeBanners banners={[base]} />);
    expect(screen.queryByTestId('home-banner-badge')).toBeNull();
  });
});
