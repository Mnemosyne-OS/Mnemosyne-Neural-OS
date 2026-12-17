// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockAlign — the icons' place on the rail (doc 59 §8.3): the offset that
 * puts them on the middle of the whole bar, and the two spacers that carry it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import { SPACER_SHRINK, centerOffset, dockSpacerStyles, useDockCenterOffset } from './dockAlign';

/**
 * What the flex layout does with the two spacers when the icons fit: each
 * gets its basis plus half of what is left. Returns the icons' centre.
 */
function laidOutCenter(content: { start: number; end: number }, iconsLength: number, lead: number, trail: number): number {
  const free = content.end - content.start - iconsLength - lead - trail;
  const leadLength = lead + free / 2;
  return content.start + leadLength + iconsLength / 2;
}

describe('centerOffset', () => {
  it('is 0 when the scroller already sits on the middle of the bar', () => {
    expect(centerOffset({ start: 200, end: 800 }, { start: 0, end: 1000 })).toBe(0);
  });

  it('puts the icons on the bar\'s middle, not the scroller\'s, whichever side is longer', () => {
    const bar = { start: 0, end: 1600 };
    // A short left side (orb + pager) and a long right side (the tools), as on a top rail.
    for (const content of [{ start: 150, end: 1300 }, { start: 400, end: 1500 }]) {
      const offset = centerOffset(content, bar);
      const { lead, trail } = dockSpacerStyles('center', offset);
      const basis = (s: typeof lead): number => Number.parseFloat(String(s?.flex).split(' ')[2] ?? '0');
      expect(laidOutCenter(content, 500, basis(lead), basis(trail))).toBe(800);
    }
  });
});

describe('dockSpacerStyles', () => {
  it('adds nothing at the start: the layout that shipped first', () => {
    expect(dockSpacerStyles('start', 120)).toEqual({ lead: null, trail: null });
  });

  it('pushes the icons to the end with one growing spacer before them', () => {
    const { lead, trail } = dockSpacerStyles('end', 120);
    expect(lead?.flex).toBe(`1 ${SPACER_SHRINK} 0px`);
    expect(trail).toBeNull();
  });

  it('centres with two spacers, the offset on the side that must reach farther', () => {
    expect(dockSpacerStyles('center', 80)).toMatchObject({ lead: { flex: `1 ${SPACER_SHRINK} 80px` }, trail: { flex: `1 ${SPACER_SHRINK} 0px` } });
    expect(dockSpacerStyles('center', -80)).toMatchObject({ lead: { flex: `1 ${SPACER_SHRINK} 0px` }, trail: { flex: `1 ${SPACER_SHRINK} 80px` } });
  });

  it('lets every spacer shrink to nothing, and before any button, so the icons keep their size', () => {
    // A button shrinks with a factor of 1: the spacer must be far above it.
    expect(SPACER_SHRINK).toBeGreaterThanOrEqual(10000);
    for (const align of ['end', 'center'] as const) {
      const { lead, trail } = dockSpacerStyles(align, 80);
      for (const s of [lead, trail]) if (s) expect(s).toMatchObject({ minWidth: 0, minHeight: 0 });
      expect(String(lead?.flex).split(' ')[1]).toBe(String(SPACER_SHRINK));
    }
  });
});

describe('useDockCenterOffset', () => {
  function rect(left: number, width: number): DOMRect {
    return { left, right: left + width, top: 0, bottom: 52, width, height: 52, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
  }

  type Watch = Parameters<typeof useDockCenterOffset>[4];
  function Probe({ enabled, onOffset, watch }: { enabled: boolean; onOffset: (n: number) => void; watch: Watch }) {
    const bar = document.getElementById('bar');
    const dock = document.getElementById('dock');
    onOffset(useDockCenterOffset(dock, bar, false, enabled, watch));
    return null;
  }

  it('measures the dock\'s content box against the bar, and again when either resizes', () => {
    const observed: Element[] = [];
    let fire: () => void = () => {};
    const watch = (cb: () => void) => {
      fire = cb;
      return { observe: (el: Element) => { observed.push(el); }, disconnect: () => {} };
    };
    const bar = document.createElement('nav'); bar.id = 'bar';
    const dock = document.createElement('div'); dock.id = 'dock';
    dock.style.paddingLeft = '8px'; dock.style.paddingRight = '4px';
    bar.appendChild(dock); document.body.appendChild(bar);
    bar.getBoundingClientRect = () => rect(0, 1600);
    let dockLeft = 150;
    dock.getBoundingClientRect = () => rect(dockLeft, 1150);
    Object.defineProperty(dock, 'clientWidth', { get: () => 1150 });

    const seen: number[] = [];
    render(<Probe enabled onOffset={n => seen.push(n)} watch={watch} />);
    // Content box 158..1296 → 1600 − 1454.
    expect(seen.at(-1)).toBe(146);
    expect(observed).toEqual([dock, bar]);

    dockLeft = 200;
    act(() => fire());
    expect(seen.at(-1)).toBe(46);
    bar.remove();
  });

  it('stays at 0 and measures nothing when the icons are not centred', () => {
    const watch = vi.fn(() => ({ observe: () => {}, disconnect: () => {} }));
    const seen: number[] = [];
    render(<Probe enabled={false} onOffset={n => seen.push(n)} watch={watch} />);
    expect(seen.every(n => n === 0)).toBe(true);
    expect(watch).not.toHaveBeenCalled();
  });

  it('measures along Y on a column rail, and stops watching when it unmounts', () => {
    const disconnect = vi.fn();
    const watch = () => ({ observe: () => {}, disconnect });
    const bar = document.createElement('nav'); bar.id = 'bar';
    const dock = document.createElement('div'); dock.id = 'dock';
    dock.style.paddingTop = '8px'; dock.style.paddingBottom = '4px';
    bar.appendChild(dock); document.body.appendChild(bar);
    // A left rail: the bar spans 0..1000 down the screen, the dock 150..750.
    bar.getBoundingClientRect = () => ({ left: 0, right: 52, top: 0, bottom: 1000, width: 52, height: 1000, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    dock.getBoundingClientRect = () => ({ left: 0, right: 52, top: 150, bottom: 750, width: 52, height: 600, x: 0, y: 150, toJSON: () => ({}) } as DOMRect);
    Object.defineProperty(dock, 'clientHeight', { get: () => 600 });
    Object.defineProperty(dock, 'clientWidth', { get: () => 52 });
    const seen: number[] = [];
    function Column() {
      seen.push(useDockCenterOffset(document.getElementById('dock'), document.getElementById('bar'), true, true, watch));
      return null;
    }
    const view = render(<Column />);
    // Content box 158..746 → 1000 − 904. Along X it would be 52 − 2 × (0 + 52 − 0) …, never 96.
    expect(seen.at(-1)).toBe(96);
    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
    bar.remove();
  });
});
