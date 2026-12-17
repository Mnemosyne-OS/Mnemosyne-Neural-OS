// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DockLensSection — Settings › Appearance › Style, Icons card: the menu's
 * hover effect (doc 59 §8.1) and the icons' place on the rail (§8.3). The
 * choice is written to the store the rail reads, and the preview strip is a
 * real lens with the rail's spacers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import DockLensSection from './DockLensSection';
import { getDockLensPrefs, reloadDockLensPrefs, setDockLensPrefs } from '../../shell/nav/dockLensPrefs';
import { LENS_ELASTIC_MAX_SCALE, LENS_RAIL_BAND_PX } from '../../shell/nav/dockLens';

beforeEach(() => {
  localStorage.clear();
  reloadDockLensPrefs();
});
afterEach(() => { vi.useRealTimers(); });

const previewButtons = () => [...screen.getByTestId('dock-lens-preview').querySelectorAll<HTMLButtonElement>('[data-dock-lens]')];

describe('DockLensSection', () => {
  it('shows the three motions, the magnify chosen by default', () => {
    render(<DockLensSection />);
    expect(screen.getByTestId('dock-lens-motion-off').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('dock-lens-motion-smooth').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('dock-lens-motion-elastic').getAttribute('aria-checked')).toBe('false');
  });

  it('offers the three positions, the start of the rail chosen by default, and writes the pick', () => {
    localStorage.setItem('mnemo_nav_side', 'top');
    render(<DockLensSection />);
    expect(screen.getByTestId('dock-align-start').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('dock-align-start').getAttribute('aria-label')).toBe('Left');
    fireEvent.click(screen.getByTestId('dock-align-center'));
    expect(getDockLensPrefs().align).toBe('center');
    expect(screen.getByTestId('dock-align-center').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('dock-align-start').getAttribute('aria-checked')).toBe('false');
  });

  it('names the positions top and bottom when the rail is a column', () => {
    localStorage.setItem('mnemo_nav_side', 'right');
    render(<DockLensSection />);
    expect(screen.getByTestId('dock-align-start').getAttribute('aria-label')).toBe('Top');
    expect(screen.getByTestId('dock-align-end').getAttribute('aria-label')).toBe('Bottom');
    // The word shows on hover too: the chip itself is only an icon.
    expect(screen.getByTestId('dock-align-end').getAttribute('title')).toBe('Bottom');
  });

  it('keeps the position open while the motion is off: it is not an effect', () => {
    setDockLensPrefs({ motion: 'off' });
    render(<DockLensSection />);
    expect(screen.getByTestId('dock-align-end')).not.toBeDisabled();
    fireEvent.click(screen.getByTestId('dock-align-end'));
    expect(getDockLensPrefs().align).toBe('end');
  });

  it('plays the position in the preview strip with the spacers of the rail', () => {
    render(<DockLensSection />);
    const strip = screen.getByTestId('dock-lens-preview');
    const spacers = () => [...strip.children].filter(c => c.getAttribute('aria-hidden') === 'true');
    expect(spacers()).toHaveLength(0);
    fireEvent.click(screen.getByTestId('dock-align-end'));
    expect(spacers()).toHaveLength(1);
    expect(strip.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByTestId('dock-align-center'));
    expect(spacers()).toHaveLength(2);
  });

  it('writes the chosen motion to the store the rail reads', () => {
    render(<DockLensSection />);
    fireEvent.click(screen.getByTestId('dock-lens-motion-elastic'));
    expect(getDockLensPrefs().motion).toBe('elastic');
    expect(screen.getByTestId('dock-lens-motion-elastic').getAttribute('aria-checked')).toBe('true');
  });

  it('ticks and unticks the effects one by one', () => {
    render(<DockLensSection />);
    fireEvent.click(screen.getByTestId('dock-lens-effect-blur'));
    expect(getDockLensPrefs()).toMatchObject({ blur: true, halo: false });
    fireEvent.click(screen.getByTestId('dock-lens-effect-halo'));
    fireEvent.click(screen.getByTestId('dock-lens-effect-blur'));
    expect(getDockLensPrefs()).toMatchObject({ blur: false, halo: true });
  });

  it('greys the effects out while the motion is off: they have nothing to ride on', () => {
    render(<DockLensSection />);
    fireEvent.click(screen.getByTestId('dock-lens-motion-off'));
    expect((screen.getByTestId('dock-lens-effect-blur') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('dock-lens-effect-halo') as HTMLButtonElement).disabled).toBe(true);
  });

  it('draws a preview strip of real lens buttons', () => {
    render(<DockLensSection />);
    expect(previewButtons().length).toBeGreaterThanOrEqual(5);
  });

  it('says an effect is not pressed while it is greyed out, even when it stays ticked underneath', () => {
    setDockLensPrefs({ motion: 'off', blur: true });
    render(<DockLensSection />);
    // The tick is kept for when a motion comes back; what is shown and what a
    // screen reader hears must agree that it does nothing now.
    expect(screen.getByTestId('dock-lens-effect-blur').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('dock-lens-motion-smooth'));
    expect(screen.getByTestId('dock-lens-effect-blur').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the preview buttons out of the Tab order: they do nothing', () => {
    render(<DockLensSection />);
    expect(previewButtons().every(b => b.tabIndex === -1)).toBe(true);
  });

  it('gives the strip the rail\'s own band inside its border, so an elastic peak is not cut here', () => {
    render(<DockLensSection />);
    const strip = screen.getByTestId('dock-lens-preview');
    expect(parseFloat(strip.style.height) - 2 * parseFloat(strip.style.borderWidth)).toBe(LENS_RAIL_BAND_PX);
  });

  it('opens a preview label above or below its button even when the rail is a column', () => {
    // The rail docked on the left asks for sideways bubbles; the preview is a
    // row, where a sideways bubble covers the next icons.
    localStorage.setItem('mnemo_nav_side', 'left');
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    render(<DockLensSection />);
    const btn = previewButtons()[2]!;
    btn.getBoundingClientRect = () => ({ left: 400, right: 436, top: 500, bottom: 536, width: 36, height: 36, x: 400, y: 500, toJSON: () => ({}) });
    fireEvent.mouseEnter(btn);
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.getByRole('tooltip').style.transform).toContain('translateX(-50%)');
  });
});

describe('the preview strip plays the choice', () => {
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  let spies: Array<{ mockRestore: () => void }> = [];
  const flush = (count = 1): void => {
    for (let i = 0; i < count; i++) {
      const run = frames;
      frames = [];
      now += 16;
      run.forEach(cb => cb(now));
    }
  };
  const box = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  /** The strip as a browser lays it out: 13 px in (border + padding), a button every 40 px. */
  function mountPreview(): HTMLButtonElement[] {
    render(<DockLensSection />);
    const strip = screen.getByTestId('dock-lens-preview');
    strip.getBoundingClientRect = () => box(0, 0, 400, 53);
    const buttons = previewButtons();
    buttons.forEach((el, i) => {
      el.getBoundingClientRect = () => {
        const t = el.style.transform;
        const shift = Number(/translateX\((-?[\d.]+)px\)/.exec(t)?.[1] ?? 0);
        const scale = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
        const size = 36 * scale;
        return box(13 + 40 * i + 18 + shift - size / 2, 26.5 - size / 2, size, size);
      };
    });
    return buttons;
  }
  const scaleOf = (el: HTMLElement) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] ?? 1);
  const hover = (buttons: HTMLElement[], i: number) => fireEvent.pointerMove(buttons[i]!, { clientX: 13 + 40 * i + 18, clientY: 26 });
  const atRest = (buttons: HTMLElement[]) => buttons.every(b => b.style.transform === '' && b.style.filter === '');

  beforeEach(() => {
    frames = [];
    now = 0;
    spies = [
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.push(cb); return frames.length; }),
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frames = []; }),
    ];
  });
  afterEach(() => {
    spies.forEach(s => s.mockRestore());
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('swells the hovered button as shipped, and relaxes when the pointer leaves', () => {
    const b = mountPreview();
    hover(b, 4);
    flush(60);
    expect(scaleOf(b[4]!)).toBeGreaterThan(1.3);
    expect(scaleOf(b[3]!)).toBeGreaterThan(1);
    fireEvent.pointerLeave(screen.getByTestId('dock-lens-preview'));
    flush(120);
    expect(atRest(b)).toBe(true);
  });

  it('does nothing with the motion on None', () => {
    setDockLensPrefs({ motion: 'off' });
    const b = mountPreview();
    hover(b, 4);
    flush(30);
    expect(atRest(b)).toBe(true);
  });

  it('does nothing under reduced motion', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {} }),
    });
    const b = mountPreview();
    hover(b, 4);
    flush(30);
    expect(atRest(b)).toBe(true);
  });

  it('plays the elastic (an overshoot), the blur (far buttons) and the halo (the aimed one)', () => {
    setDockLensPrefs({ motion: 'elastic', blur: true, halo: true });
    const b = mountPreview();
    hover(b, 4);
    let peak = 1;
    for (let f = 0; f < 60; f++) { flush(); peak = Math.max(peak, scaleOf(b[4]!)); }
    // Past its own target by a visible share: an overshoot, not a slower magnify.
    expect(peak).toBeGreaterThan(LENS_ELASTIC_MAX_SCALE + 0.08);
    expect(b[8]!.style.filter).toMatch(/blur\(/);
    expect(b[4]!.style.filter).toMatch(/drop-shadow\(/);
    expect(b[4]!.style.filter).not.toMatch(/blur\(/);
  });

  it('a click on a motion chip changes what the strip does at once', () => {
    const b = mountPreview();
    hover(b, 4);
    flush(60);
    fireEvent.click(screen.getByTestId('dock-lens-motion-off'));
    expect(atRest(b)).toBe(true);
    hover(b, 4);
    flush(30);
    expect(atRest(b)).toBe(true);
  });
});
