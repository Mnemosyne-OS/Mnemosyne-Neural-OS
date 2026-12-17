// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useHoverLinger — the zone stays hovered a moment after the pointer leaves,
 * so the way from the zone to an icon just outside it does not hide the icon
 * under the pointer going to press it (doc 31 §14.4, doc 59 §6.11).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useHoverLinger } from './useHoverLinger';

const MS = 1500;

function Zone() {
  const { hovered, ...handlers } = useHoverLinger(MS);
  return <div data-testid="zone" data-hovered={hovered ? 'yes' : 'no'} {...handlers} />;
}

const state = () => screen.getByTestId('zone').getAttribute('data-hovered');

describe('useHoverLinger', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('is hovered as soon as the pointer enters', () => {
    render(<Zone />);
    expect(state()).toBe('no');
    fireEvent.pointerEnter(screen.getByTestId('zone'));
    expect(state()).toBe('yes');
  });

  it('stays hovered for the whole delay after the pointer leaves, then lets go', () => {
    render(<Zone />);
    const zone = screen.getByTestId('zone');
    fireEvent.pointerEnter(zone);
    fireEvent.pointerLeave(zone);
    act(() => { vi.advanceTimersByTime(MS - 1); });
    expect(state()).toBe('yes');
    act(() => { vi.advanceTimersByTime(1); });
    expect(state()).toBe('no');
  });

  it('coming back before the delay runs out keeps it hovered, with no late let-go', () => {
    render(<Zone />);
    const zone = screen.getByTestId('zone');
    fireEvent.pointerEnter(zone);
    fireEvent.pointerLeave(zone);
    act(() => { vi.advanceTimersByTime(MS - 100); });
    fireEvent.pointerEnter(zone);
    act(() => { vi.advanceTimersByTime(MS * 2); });
    expect(state()).toBe('yes');
  });

  it('a second leave restarts the delay instead of keeping the first one', () => {
    render(<Zone />);
    const zone = screen.getByTestId('zone');
    fireEvent.pointerEnter(zone);
    fireEvent.pointerLeave(zone);
    act(() => { vi.advanceTimersByTime(MS - 100); });
    fireEvent.pointerEnter(zone);
    fireEvent.pointerLeave(zone);
    act(() => { vi.advanceTimersByTime(MS - 1); });
    expect(state()).toBe('yes');
  });

  it('leaves no timer behind when unmounted mid-delay', () => {
    const { unmount } = render(<Zone />);
    const zone = screen.getByTestId('zone');
    fireEvent.pointerEnter(zone);
    fireEvent.pointerLeave(zone);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
