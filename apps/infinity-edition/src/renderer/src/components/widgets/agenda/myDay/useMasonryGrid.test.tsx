// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { masonrySpan, useMasonryGrid } from './useMasonryGrid';

function Grid({ heights }: { heights: number[] }) {
  const ref = useMasonryGrid();
  return (
    <div data-testid="grid" ref={ref}>
      {heights.map((h, i) => <section key={i} data-h={h} />)}
    </div>
  );
}

describe('useMasonryGrid', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('spans the card height plus the 16 px gap in 4 px rows', () => {
    expect(masonrySpan(0)).toBe(4);
    expect(masonrySpan(100)).toBe(29);
    expect(masonrySpan(101)).toBe(30);
  });

  it('gives each card its own span, so a short card does not take the row height', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { height: Number(this.dataset.h ?? 0) } as DOMRect;
    });
    const { getByTestId, unmount } = render(<Grid heights={[300, 900]} />);
    const grid = getByTestId('grid');
    const [short, tall] = Array.from(grid.children) as HTMLElement[];
    expect(grid.classList.contains('is-masonry')).toBe(true);
    expect(short!.style.gridRowEnd).toBe('span 79');
    expect(tall!.style.gridRowEnd).toBe('span 229');
    act(() => unmount());
  });

  it('stays a plain grid without ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { getByTestId } = render(<Grid heights={[300]} />);
    expect(getByTestId('grid').classList.contains('is-masonry')).toBe(false);
  });
});
