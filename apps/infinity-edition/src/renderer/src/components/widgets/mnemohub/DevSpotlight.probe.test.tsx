// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevSpotlight.probe — verification probe (doc 131 §8 rule 4).
 *
 * The rotating tile had no test: 8 s rotation, pause while hovered/focused,
 * ⛔ no rotation under prefers-reduced-motion, arrows and dots.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { DevSpotlight, type DevSlide } from './DevSpotlight';

const t = (key: string, vars?: Record<string, string | number>) => vars ? `${key} ${JSON.stringify(vars)}` : key;

const slides: DevSlide[] = [
  { id: 'a', icon: 'A', accent: 'var(--x)', eyebrowKey: 'e.a', titleKey: 't.a', bodyKey: 'b.a', cta: { labelKey: 'cta.a', onClick: vi.fn() } },
  { id: 'b', icon: 'B', accent: 'var(--x)', eyebrowKey: 'e.b', titleKey: 't.b', bodyKey: 'b.b', code: 'npm run b' },
  { id: 'c', icon: 'C', accent: 'var(--x)', eyebrowKey: 'e.c', titleKey: 't.c', bodyKey: 'b.c' },
];

function setReducedMotion(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true, writable: true,
    value: vi.fn().mockImplementation((q: string) => ({ matches: q.includes('reduce') && matches, media: q, addEventListener: () => {}, removeEventListener: () => {} })),
  });
}

beforeEach(() => { vi.useFakeTimers(); setReducedMotion(false); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('DevSpotlight', () => {
  it('rotates to the next slide after 8 s', () => {
    render(<DevSpotlight t={t} slides={slides} />);
    expect(screen.getByText('t.a')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(8_000); });
    expect(screen.getByText('t.b')).toBeInTheDocument();
  });

  it('⛔ never rotates on its own under prefers-reduced-motion, arrows still work', () => {
    setReducedMotion(true);
    render(<DevSpotlight t={t} slides={slides} />);
    // Two ticks, not a multiple of the slide count: a 1st version advanced
    // 30 s = 3 ticks on 3 slides, which wraps back to the first slide and let
    // the « rotate anyway » mutant survive.
    act(() => { vi.advanceTimersByTime(16_000); });
    expect(screen.getByText('t.a')).toBeInTheDocument();
    expect(screen.queryByText('t.c')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'hub.banner.next' }));
    expect(screen.getByText('t.b')).toBeInTheDocument();
  });

  it('pauses while hovered, resumes after', () => {
    render(<DevSpotlight t={t} slides={slides} />);
    const tile = screen.getByText('t.a').closest('aside')!;
    fireEvent.mouseEnter(tile);
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(screen.getByText('t.a')).toBeInTheDocument();
    fireEvent.mouseLeave(tile);
    act(() => { vi.advanceTimersByTime(8_000); });
    expect(screen.getByText('t.b')).toBeInTheDocument();
  });

  it('the previous arrow wraps to the last slide, the CTA calls its handler, the code line is shown', () => {
    render(<DevSpotlight t={t} slides={slides} />);
    fireEvent.click(screen.getByRole('button', { name: 'cta.a' }));
    expect(slides[0]!.cta!.onClick).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'hub.banner.prev' }));
    expect(screen.getByText('t.c')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'hub.banner.prev' }));
    expect(screen.getByText('npm run b')).toBeInTheDocument();
  });

  it('renders nothing for no slides, and no arrows for one slide', () => {
    const { container } = render(<DevSpotlight t={t} slides={[]} />);
    expect(container.innerHTML).toBe('');
    cleanup();
    render(<DevSpotlight t={t} slides={[slides[0]!]} />);
    expect(screen.queryByRole('button', { name: 'hub.banner.next' })).toBeNull();
  });
});
