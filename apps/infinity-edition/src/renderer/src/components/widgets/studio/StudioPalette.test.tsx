// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioPalette.test.tsx — a panel must not be clipped by the frame it lives in.
 *
 * It shipped as a floating window that positioned itself against the VIEWPORT
 * while living inside a widget-sized box (field 2026-08-28, screenshot): on a
 * folded canvas it hung off the right edge with half its controls unreachable.
 * What is held here is the property that makes that impossible — it is in the
 * flow, not over it — and the module memory that the rewrite had to keep.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StudioPalette from './StudioPalette';

/** The width the studio hands it. Owned by the widget, never by this file:
 *  a component module that also exports a constant is one React Fast Refresh
 *  cannot reload, and it killed the canvas once over exactly this. */
const PALETTE_W = 236;

const MODULES = [
  { id: 'layers', labelKey: 'imageStudio.layers', body: <p>the layer list</p>, openByDefault: true },
  { id: 'adjust', labelKey: 'imageStudio.adjustments', body: <p>the five sliders</p> },
];

function show(onClose = vi.fn()) {
  render(<StudioPalette modules={MODULES} width={PALETTE_W} onClose={onClose} />);
  return onClose;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(cleanup);

describe('where it sits', () => {
  it('is in the flow rather than floating over the board', () => {
    // 🚨 The whole bug: `position: absolute` with coordinates clamped to the
    // window meant the panel could leave the widget entirely.
    show();
    const dock = screen.getByTestId('studio-palette');
    expect(dock.style.position).not.toBe('absolute');
    expect(dock.style.position).not.toBe('fixed');
  });

  it('asks for a width the shell can grow by, and a floor under it', () => {
    show();
    const dock = screen.getByTestId('studio-palette');
    expect(dock.style.width).toBe(`${PALETTE_W}px`);
    // It gives ground on a widget too narrow to grow, but only so far: a
    // column narrower than this stops being readable.
    expect(parseInt(dock.style.minWidth, 10)).toBeGreaterThan(0);
    expect(parseInt(dock.style.minWidth, 10)).toBeLessThan(PALETTE_W);
  });
});

describe('the modules', () => {
  it('opens the one marked open, and leaves the others folded', () => {
    show();
    expect(screen.getByText('the layer list')).toBeInTheDocument();
    expect(screen.queryByText('the five sliders')).not.toBeInTheDocument();
  });

  it('remembers what was folded, across a close and a reopen', () => {
    show();
    fireEvent.click(screen.getByText('Adjustments'));
    expect(screen.getByText('the five sliders')).toBeInTheDocument();
    cleanup();
    show();
    expect(screen.getByText('the five sliders')).toBeInTheDocument();
  });

  it('survives a localStorage that hands back rubbish', () => {
    // User data that outlived an app version must cost the memory, never the
    // panel.
    localStorage.setItem('mnemo_studio_palette_open', '{not json');
    show();
    expect(screen.getByText('the layer list')).toBeInTheDocument();
  });

  it('closes when asked', () => {
    const onClose = show();
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalled();
  });
});
