// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsContent.lens.test.tsx — the menu's lens on the Settings list (doc 59
 * §8.2): which buttons swell, the same setting as the rail's, a stronger swell
 * the farther the board is zoomed out, and the rows swelling out over the page
 * then instead of being cut by the column. jsdom lays nothing out: the list's
 * painted size against its layout size is stubbed, as the board's zoom draws it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import SettingsContent from './SettingsContent';
import { setLang } from '../../i18n/useI18n';
import { consumeSettingsDeepLink } from '../../lib/settingsDeepLink';
import { reloadDockLensPrefs, setDockLensPrefs } from '../shell/nav/dockLensPrefs';
import { LENS_MAX_SCALE, NAV_BUTTON_TRANSITION } from '../shell/nav/dockLens';
import { CANVAS_VIEW_EVENT } from '../canvas/canvasPan';

const model = () => window.mnemo.model as unknown as Record<'getConfig' | 'saveConfig', ReturnType<typeof vi.fn>>;

let frames: FrameRequestCallback[] = [];
let now = 0;
let rafSpies: Array<{ mockRestore: () => void }> = [];
function flush(count = 1): void {
  for (let i = 0; i < count; i++) {
    const run = frames;
    frames = [];
    now += 16;
    run.forEach(cb => cb(now));
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  reloadDockLensPrefs();
  model().getConfig.mockResolvedValue({});
  model().saveConfig.mockResolvedValue({ success: true });
  frames = [];
  now = 0;
  scrolled = 0;
  rafSpies = [
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.push(cb); return frames.length; }),
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frames = []; }),
  ];
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  rafSpies.forEach(spy => spy.mockRestore());
  Reflect.deleteProperty(window, 'matchMedia');
});

async function mountSettings() {
  await act(async () => { render(<SettingsContent onClose={() => {}} onReset={() => {}} />); });
}

function box(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

const list = () => screen.getByTestId('settings-rail-list');
const rows = () => [...list().querySelectorAll<HTMLElement>('[data-dock-lens]')];
/** The sidebar: the list's wrapper's parent. */
const sidebar = () => list().parentElement!.parentElement!;

/** Rows 37 px high every 39 px from the list's top, in a 600 px list, drawn at `zoom`. */
const ROW = 37;
const STEP = 39;
/** How far the list is scrolled, in layout px: its rows paint that much higher. */
let scrolled = 0;
function drawAt(zoom: number): void {
  const el = list();
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: 600 });
  el.getBoundingClientRect = () => box(1000 * zoom, 100 * zoom, 180 * zoom, 600 * zoom);
  rows().forEach((r, i) => {
    r.getBoundingClientRect = () => {
      const t = r.style.transform;
      const shift = Number(/translateY\((-?[\d.]+)px\)/.exec(t)?.[1] ?? 0);
      const scale = Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? 1);
      const h = ROW * scale;
      return box(1010 * zoom, (100 + STEP * i - scrolled + ROW / 2 + shift - h / 2) * zoom, 159 * zoom, h * zoom);
    };
  });
  act(() => { window.dispatchEvent(new Event(CANVAS_VIEW_EVENT)); });
}

/** The pointer on row `i`'s centre at rest, the list drawn at `zoom`. */
function hover(i: number, zoom: number): void {
  fireEvent.pointerMove(rows()[i]!, { clientX: 1050 * zoom, clientY: (100 + STEP * i + ROW / 2) * zoom });
}
const scaleOf = (el: HTMLElement) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] ?? 1);

describe('the lens on the Settings list', () => {
  it('makes every page of the list a lens entry; Reset and the search results are not', async () => {
    await mountSettings();
    expect(rows().length).toBeGreaterThan(10);
    expect(screen.getByRole('button', { name: 'Appearance' }).hasAttribute('data-dock-lens')).toBe(true);
    expect(screen.getByTestId('settings-rail-reset').hasAttribute('data-dock-lens')).toBe(false);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'theme' } });
    expect(list().querySelectorAll('[role="option"][data-dock-lens]')).toHaveLength(0);
  });

  it('lets CSS animate a row\'s colours only, never the transform the lens writes', async () => {
    await mountSettings();
    expect(rows().map(r => r.style.transition)).toEqual(rows().map(() => NAV_BUTTON_TRANSITION));
  });

  it('swells the row under the pointer, with the rail\'s setting; nothing with it off', async () => {
    await mountSettings();
    drawAt(1);
    hover(4, 1);
    flush(40);
    expect(scaleOf(rows()[4]!)).toBeGreaterThan(1.3);
    cleanup();
    setDockLensPrefs({ motion: 'off' });
    await mountSettings();
    drawAt(1);
    hover(4, 1);
    flush(40);
    expect(rows().every(r => r.style.transform === '')).toBe(true);
  });

  it('swells nothing under reduced motion', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {} }),
    });
    await mountSettings();
    drawAt(1);
    hover(4, 1);
    flush(40);
    expect(rows().every(r => r.style.transform === '')).toBe(true);
  });

  it('a scroll under a still pointer moves the swell to the row now under it', async () => {
    await mountSettings();
    drawAt(1);
    hover(4, 1);
    flush(60);
    scrolled = STEP; // the wheel brings row 5 under the pointer, which did not move
    fireEvent.scroll(list());
    flush(60);
    expect(scaleOf(rows()[5]!)).toBeGreaterThan(scaleOf(rows()[4]!));
  });

  it('swells more on a board zoomed out: the row under the pointer is seen at least as big as at 100 %', async () => {
    await mountSettings();
    drawAt(0.5);
    hover(4, 0.5);
    flush(60);
    // ×1.35 at 100 % = ×2.7 at 50 %, held at the ×2.4 ceiling.
    expect(scaleOf(rows()[4]!)).toBeGreaterThan(LENS_MAX_SCALE + 0.5);
  });

  it('at 100 %, the list stays in its column: clipped, rows growing from their icon', async () => {
    await mountSettings();
    drawAt(1);
    expect(list().classList.contains('settings-rail-far')).toBe(false);
    expect(sidebar().style.overflow).toBe('hidden');
    expect(list().style.pointerEvents).toBe('');
    expect(rows()[0]!.style.transformOrigin).toBe('left center');
  });

  it('zoomed out, the rows swell out over the page: no clip, and the page strip lets the pointer through', async () => {
    await mountSettings();
    drawAt(0.5);
    expect(list().classList.contains('settings-rail-far')).toBe(true);
    expect(sidebar().style.overflow).toBe('visible');
    expect(sidebar().style.zIndex).toBe('1');
    expect(list().style.marginLeft).toBe('-260px');
    expect(list().style.paddingLeft).toBe('260px');
    expect(list().style.pointerEvents).toBe('none');
    // The column itself still takes the pointer, gaps and padding included.
    expect((list().firstElementChild as HTMLElement).style.pointerEvents).toBe('auto');
    expect(rows()[0]!.style.transformOrigin).toBe('right center');
  });

  it('a board measured at 99.9 % is a board at 100 %: the rows stay in their column', async () => {
    await mountSettings();
    const el = list();
    Object.defineProperty(el, 'offsetHeight', { configurable: true, value: 600 });
    el.getBoundingClientRect = () => box(1000, 100, 180, 599.4);
    act(() => { window.dispatchEvent(new Event(CANVAS_VIEW_EVENT)); });
    expect(el.classList.contains('settings-rail-far')).toBe(false);
  });

  it('follows the board back to 100 %', async () => {
    await mountSettings();
    drawAt(0.5);
    expect(list().classList.contains('settings-rail-far')).toBe(true);
    drawAt(1);
    expect(list().classList.contains('settings-rail-far')).toBe(false);
  });

  it('the folded rail never swells out: its icons have no page to reach', async () => {
    await mountSettings();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Collapse panel' })); });
    drawAt(0.5);
    expect(list().classList.contains('settings-rail-far')).toBe(false);
    hover(4, 0.5);
    flush(60);
    expect(scaleOf(rows()[4]!)).toBeLessThanOrEqual(LENS_MAX_SCALE + 1e-6);
  });

  it('paints its tint through a variable, so the active row keeps its fill after a hover', async () => {
    await mountSettings();
    const active = rows().find(r => r.style.getPropertyValue('--rail-row-tint') === 'var(--bg-surface-hover)')!;
    const other = screen.getByRole('button', { name: 'Appearance' });
    expect(active).toBeTruthy();
    expect(active.style.background).toBe('var(--rail-row-tint)');
    fireEvent.mouseEnter(active);
    fireEvent.mouseLeave(active);
    expect(active.style.getPropertyValue('--rail-row-tint')).toBe('var(--bg-surface-hover)');
    fireEvent.mouseEnter(other);
    expect(other.style.getPropertyValue('--rail-row-tint')).toBe('var(--bg-surface)');
    fireEvent.mouseLeave(other);
    expect(other.style.getPropertyValue('--rail-row-tint')).toBe('transparent');
  });
});
