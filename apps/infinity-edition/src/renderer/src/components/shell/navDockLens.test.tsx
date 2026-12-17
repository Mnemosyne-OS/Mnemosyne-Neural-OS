// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * navDockLens.test — the dock lens wired into the real rail (doc 59 §8.1).
 *
 * useDockLens.test holds the paint loop on a stub dock; these hold what only
 * NavBar decides: which buttons are lens entries, and when the lens is on
 * (the setting, reduced motion, a drag in progress), with the rail's axis,
 * the setting's motion and effects, and the scroller's three listeners passed
 * through. jsdom lays nothing out, so the rail's boxes are stubbed as a left
 * or a top rail draws them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import NavBar from './NavBar';
import { reloadDockLensPrefs, setDockLensPrefs } from './nav/dockLensPrefs';
import { LENS_ELASTIC_MAX_SCALE, NAV_BUTTON_TRANSITION } from './nav/dockLens';

let frames: FrameRequestCallback[] = [];
let now = 0;
/** Only these two are restored: restoring every mock would empty window.mnemo's fakes. */
let rafSpies: Array<{ mockRestore: () => void }> = [];
/** How far the dock is scrolled along the rail, in px: its entries paint that much earlier. */
let scrolled = 0;

function flush(count = 1): void {
  for (let i = 0; i < count; i++) {
    const run = frames;
    frames = [];
    now += 16;
    run.forEach(cb => cb(now));
  }
}

function box(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/** First entry's start at rest along the stubbed rail; one entry every 40 px. */
const FIRST = 68;

interface Rail { entries: HTMLElement[]; scroller: HTMLElement; vertical: boolean }

function renderRail(side: 'left' | 'top' = 'left'): Rail {
  localStorage.setItem('mnemo_nav_side', side);
  const vertical = side === 'left';
  const view = render(
    <NavBar
      activeWidgets={[]}
      onToggleWidget={vi.fn()}
      onOpenSettings={vi.fn()}
      onOpenGovernance={vi.fn()}
      onOrganizeGrid={vi.fn()}
      onToggleSolo={vi.fn()}
      soloActive={false}
    />,
  );
  const entries = [...view.container.querySelectorAll<HTMLElement>('[data-dock-lens]')];
  if (entries.length < 4) throw new Error(`the rail drew ${entries.length} lens entries`);
  // The dock scroller: the first ancestor that scrolls along the rail.
  let scroller = entries[0]!.parentElement;
  const along = vertical ? 'overflowY' : 'overflowX';
  while (scroller && scroller.style[along] !== 'auto') scroller = scroller.parentElement;
  if (!scroller) throw new Error('no dock scroller around the entries');
  scroller.getBoundingClientRect = () => (vertical ? box(0, 60, 52, 700) : box(60, 0, 1200, 52));
  entries.forEach((el, i) => {
    // As a browser reports it: the rest box under the transform the lens wrote.
    el.getBoundingClientRect = () => {
      const t = el.style.transform;
      const shift = Number(/translate[XY]\((-?[\d.]+)px\)/.exec(t)?.[1] ?? 0);
      const scale = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
      const size = 36 * scale;
      const start = FIRST + 40 * i - scrolled + 18 + shift - size / 2;
      return vertical ? box(26 - size / 2, start, size, size) : box(start, 26 - size / 2, size, size);
    };
  });
  return { entries, scroller, vertical };
}

/** The pointer on the centre (at rest, unscrolled) of entry `i`. */
function hover({ entries, vertical }: Rail, i: number): void {
  const along = FIRST + 40 * i + 18;
  fireEvent.pointerMove(entries[i]!, vertical ? { clientX: 26, clientY: along } : { clientX: along, clientY: 26 });
}

const scaleOf = (el: HTMLElement) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] ?? 1);
const atRest = (entries: HTMLElement[]) => entries.every(e => e.style.transform === '' && e.style.filter === '');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  reloadDockLensPrefs();
  window.mnemo.governance.getDuplicateClusters = vi.fn().mockResolvedValue({ success: true, data: { clusters: [] } });
  frames = [];
  now = 0;
  scrolled = 0;
  rafSpies = [
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.push(cb); return frames.length; }),
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { /* the queue is flushed by hand */ }),
  ];
});
afterEach(() => {
  cleanup();
  rafSpies.forEach(spy => spy.mockRestore());
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('the dock lens on the rail', () => {
  it('makes every dock entry a lens entry, and no system button', () => {
    renderRail();
    const dockItem = screen.getByRole('button', { name: (_n, el) => el.getAttribute('data-nav-item') === 'wallet' });
    expect(dockItem.hasAttribute('data-dock-lens')).toBe(true);
    const tools = screen.getByRole('button', { name: (_n, el) => el.getAttribute('data-nav-item') === 'sys-tools' });
    expect(tools.hasAttribute('data-dock-lens')).toBe(false);
  });

  it('lets CSS animate the colours of a lens entry, never its transform', () => {
    // A transition on `transform` (`all`) would smooth every frame the lens
    // writes, and the rest position read back from the painted box would drift.
    const { entries } = renderRail();
    expect(entries.map(e => e.style.transition)).toEqual(entries.map(() => NAV_BUTTON_TRANSITION));
  });

  it('swells the entry under the pointer with the setting as shipped, along a column', () => {
    const rail = renderRail('left');
    hover(rail, 2);
    flush(30);
    expect(scaleOf(rail.entries[2]!)).toBeGreaterThan(1.3);
    expect(rail.entries[1]!.style.transform).toMatch(/translateY\(-/);
    expect(rail.entries.map(e => e.style.transform).join(' ')).not.toMatch(/translateX/);
  });

  it('on a rail docked on top, slides the entries along the row', () => {
    const rail = renderRail('top');
    hover(rail, 2);
    flush(30);
    expect(scaleOf(rail.entries[2]!)).toBeGreaterThan(1.3);
    expect(rail.entries[1]!.style.transform).toMatch(/translateX\(-/);
    expect(rail.entries.map(e => e.style.transform).join(' ')).not.toMatch(/translateY/);
  });

  it('relaxes to no transform at all once the pointer leaves the dock', () => {
    const rail = renderRail();
    hover(rail, 2);
    flush(30);
    fireEvent.pointerLeave(rail.scroller);
    flush(120);
    expect(atRest(rail.entries)).toBe(true);
  });

  it('moves the swell to the entry a scroll brings under a still pointer', () => {
    const rail = renderRail();
    hover(rail, 2);
    flush(60);
    scrolled = 40; // the wheel brings entry 3 under the pointer, which did not move
    fireEvent.scroll(rail.scroller);
    flush(60);
    expect(scaleOf(rail.entries[3]!)).toBeGreaterThan(scaleOf(rail.entries[2]!));
  });

  it('swells nothing with the setting off', () => {
    setDockLensPrefs({ motion: 'off' });
    const rail = renderRail();
    hover(rail, 2);
    flush(30);
    expect(atRest(rail.entries)).toBe(true);
  });

  it('swells nothing under reduced motion', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    const rail = renderRail();
    hover(rail, 2);
    flush(30);
    expect(atRest(rail.entries)).toBe(true);
  });

  it('drops back to rest as soon as an entry is dragged', () => {
    const rail = renderRail();
    hover(rail, 2);
    flush(30);
    expect(rail.entries[2]!.style.transform).not.toBe('');
    fireEvent.dragStart(rail.entries[1]!, { dataTransfer: { setData: () => {}, effectAllowed: '' } });
    expect(atRest(rail.entries)).toBe(true);
  });

  it('passes the chosen motion and effects through: an elastic overshoot, a blur, a halo', () => {
    setDockLensPrefs({ motion: 'elastic', blur: true, halo: true });
    const rail = renderRail();
    hover(rail, 2);
    let peak = 1;
    for (let f = 0; f < 40; f++) {
      flush();
      peak = Math.max(peak, scaleOf(rail.entries[2]!));
    }
    expect(peak).toBeGreaterThan(LENS_ELASTIC_MAX_SCALE + 0.08);
    expect(rail.entries[2]!.style.filter).toMatch(/drop-shadow\(/);
    expect(rail.entries[rail.entries.length - 1]!.style.filter).toMatch(/blur\(/);
  });
});

describe('the icons\' place on the rail (doc 59 §8.3)', () => {
  const spacer = (rail: Rail, which: 'lead' | 'trail') => rail.scroller.querySelector<HTMLElement>(`:scope > [data-dock-spacer="${which}"]`);

  it('adds no spacer at the start, the layout that shipped first', () => {
    const rail = renderRail('top');
    expect(rail.scroller.getAttribute('data-dock-align')).toBe('start');
    expect(spacer(rail, 'lead')).toBeNull();
    expect(spacer(rail, 'trail')).toBeNull();
  });

  it('pushes the icons to the end with a spacer before the first one', () => {
    setDockLensPrefs({ align: 'end' });
    const rail = renderRail('top');
    expect(rail.scroller.firstElementChild).toBe(spacer(rail, 'lead'));
    expect(spacer(rail, 'trail')).toBeNull();
  });

  it('centres with a spacer on each side, around every icon and drop zone', () => {
    setDockLensPrefs({ align: 'center' });
    const rail = renderRail('left');
    expect(rail.scroller.firstElementChild).toBe(spacer(rail, 'lead'));
    expect(rail.scroller.lastElementChild).toBe(spacer(rail, 'trail'));
    // The lens still finds every entry: the spacers are not lens entries.
    expect(spacer(rail, 'lead')?.hasAttribute('data-dock-lens')).toBe(false);
  });
});

describe('the rail outline while an item is dragged over it', () => {
  it('goes away after a drop that stopped propagating, as a drop on a folder does (field 2026-11-17)', () => {
    const rail = renderRail('top');
    const dataTransfer = { dropEffect: 'none', getData: () => '' };
    fireEvent.dragOver(rail.scroller, { dataTransfer });
    expect(rail.scroller.style.outline).toContain('var(--accent)');
    // A folder's drop handler stops the event before it reaches the window,
    // and the dragged button has left the DOM, so no dragend follows.
    const target = rail.entries[0]!;
    target.addEventListener('drop', e => e.stopPropagation());
    fireEvent.drop(target, { dataTransfer });
    expect(rail.scroller.style.outline).not.toContain('var(--accent)');
  });
});

describe('centred icons sit on the middle of the whole bar (doc 59 §8.3)', () => {
  it('gives the lead spacer the measured offset between the dock and the bar', () => {
    setDockLensPrefs({ align: 'center' });
    localStorage.setItem('mnemo_nav_side', 'top');
    // A top rail 1600 wide; the dock from 100 to 1200 (a short orb side, a long tools side).
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('data-testid') === 'nav') return box(0, 0, 1600, 52);
      if (this.hasAttribute('data-dock-align')) return box(100, 0, 1100, 52);
      return box(0, 0, 0, 0);
    });
    const widths = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-dock-align') ? 1100 : 0;
    });
    try {
      const view = render(
        <NavBar activeWidgets={[]} onToggleWidget={vi.fn()} onOpenSettings={vi.fn()} onOpenGovernance={vi.fn()} onOrganizeGrid={vi.fn()} onToggleSolo={vi.fn()} soloActive={false} />,
      );
      const dock = view.container.querySelector<HTMLElement>('[data-dock-align]')!;
      const lead = dock.querySelector<HTMLElement>(':scope > [data-dock-spacer="lead"]')!;
      const trail = dock.querySelector<HTMLElement>(':scope > [data-dock-spacer="trail"]')!;
      // Content box 108..1196 (8 and 4 px of padding): 1600 − 1304 = 296 px more on the lead side.
      expect(lead.style.flex).toMatch(/ 296px$/);
      expect(trail.style.flex).toMatch(/ 0px$/);
    } finally {
      rects.mockRestore();
      widths.mockRestore();
    }
  });
});
