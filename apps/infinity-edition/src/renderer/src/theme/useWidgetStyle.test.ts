// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * harmonizeFrom — the one place a sign flip would silently produce an unusable
 * window (a title bar darker than an already-black body, a canvas brighter than
 * the window floating on it). Pure function, so it is pinned here directly.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { applyWidgetStyle, harmonizeFrom, parseStore, useWidgetStyle, DEFAULT_WIDGET_STYLE } from './useWidgetStyle';

/** Perceptual luminance, 0–1 — same weights the module uses. */
function lum(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

describe('harmonizeFrom', () => {
  it('keeps the body colour it was given', () => {
    expect(harmonizeFrom('#161619').panelColor).toBe('#161619');
  });

  it('lifts the title bar off a DARK body', () => {
    const body = '#161619';
    expect(lum(harmonizeFrom(body).headerColor)).toBeGreaterThan(lum(body));
  });

  it('sinks the title bar into a LIGHT body', () => {
    const body = '#F2F2F7';
    expect(lum(harmonizeFrom(body).headerColor)).toBeLessThan(lum(body));
  });

  it('always puts the canvas BEHIND the window, on light and dark alike', () => {
    // Both shipped themes do this (#141416 under #161619, #EBEBF0 under
    // #FFFFFF). Deriving the direction from the theme instead once produced a
    // pale canvas under a dark window.
    for (const body of ['#161619', '#FFFFFF', '#F2F2F7', '#2E5C8A', '#C8C8D0']) {
      const h = harmonizeFrom(body);
      expect(lum(h.voidColor), body).toBeLessThan(lum(body));
    }
  });

  it('never lets a surface collapse into the body, even at pure black/white', () => {
    // Asked for a canvas lighter than WHITE there is nowhere to go, so the step
    // has to flip rather than saturate — otherwise the window melts into its own
    // background, which is the one thing harmonising must not produce.
    for (const body of ['#FFFFFF', '#000000']) {
      const h = harmonizeFrom(body);
      for (const c of [h.headerColor, h.voidColor, h.activeColor]) {
        expect(Math.abs(lum(c) - lum(body)), `${body} → ${c}`).toBeGreaterThan(0.05);
      }
    }
  });

  it('always separates the outline from the body enough to see focus', () => {
    for (const body of ['#161619', '#FFFFFF', '#2E5C8A', '#F2F2F7', '#000000']) {
      const h = harmonizeFrom(body);
      expect(Math.abs(lum(h.activeColor) - lum(body)), body).toBeGreaterThan(0.08);
    }
  });

  it('stays inside the sRGB range at both extremes', () => {
    for (const body of ['#000000', '#FFFFFF']) {
      for (const c of Object.values(harmonizeFrom(body))) {
        expect(c, `${body} → ${c}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });
});

/**
 * parseStore — where a palette can silently cross from one theme to the other.
 */
describe('parseStore', () => {
  const FLAT = JSON.stringify({
    activeColor: '#82BEFF', activeIntensity: 40,
    panelColor: '#161619', headerColor: '#22222A', voidColor: '#0E0E10', accentColor: '#7c4dff',
  });

  it('nothing saved reads as nothing — not as defaults written to disk', () => {
    // The distinction matters: an absent entry means "let the CSS baseline
    // govern this theme", which is what makes "I only customised dark" work.
    expect(parseStore(null, 'dark')).toEqual({ store: {}, migrated: false });
  });

  it('a legacy flat palette lands on the theme that is active, and only it', () => {
    const { store, migrated } = parseStore(FLAT, 'dark');
    expect(migrated).toBe(true);
    expect(store.dark?.panelColor).toBe('#161619');
    // The other theme starts clean rather than inheriting a palette nobody
    // chose for it — the whole point of the split.
    expect(store.light).toBeUndefined();
  });

  it('…and lands on light when light is the one in use', () => {
    const { store } = parseStore(FLAT, 'light');
    expect(store.light?.panelColor).toBe('#161619');
    expect(store.dark).toBeUndefined();
  });

  it('keeps the two palettes apart once split', () => {
    const raw = JSON.stringify({
      dark: { panelColor: '#161619', accentColor: '#7c4dff' },
      light: { panelColor: '#FFFFFF', accentColor: '#0066CC' },
    });
    const { store, migrated } = parseStore(raw, 'dark');
    expect(migrated).toBe(false);
    expect(store.dark?.panelColor).toBe('#161619');
    expect(store.light?.panelColor).toBe('#FFFFFF');
    expect(store.dark?.accentColor).not.toBe(store.light?.accentColor);
  });

  it('a third theme keeps its own palette through a read', () => {
    // The parser used to walk ['dark', 'light'] only: a Tokyo Night entry was
    // dropped on every read, so its colours could be set and never come back.
    const raw = JSON.stringify({
      dark: { panelColor: '#161619' },
      'tokyo-night': { panelColor: '#16161e' },
    });
    const { store } = parseStore(raw, 'dark');
    expect(store['tokyo-night']?.panelColor).toBe('#16161e');
    expect(store.dark?.panelColor).toBe('#161619');
  });

  it('a legacy flat palette lands on Tokyo Night when it is the one in use', () => {
    const { store } = parseStore(FLAT, 'tokyo-night');
    expect(store['tokyo-night']?.panelColor).toBe('#161619');
    expect(store.dark).toBeUndefined();
  });

  it('fills the gaps of a partially-written entry instead of yielding undefined', () => {
    const { store } = parseStore(JSON.stringify({ dark: { panelColor: '#161619' } }), 'dark');
    expect(store.dark?.activeColor).toBe(DEFAULT_WIDGET_STYLE.activeColor);
    expect(store.dark?.accentColor).toBeNull();
  });

  it('corrupt storage yields no colours, never a half-applied palette', () => {
    expect(parseStore('{not json', 'dark')).toEqual({ store: {}, migrated: false });
  });
});

describe('applyWidgetStyle', () => {
  it('the board ground colour reaches the particle backdrop too, and leaves it with the colour', () => {
    const root = document.documentElement.style;
    applyWidgetStyle({ ...DEFAULT_WIDGET_STYLE, voidColor: '#141464' });
    expect(root.getPropertyValue('--bg-void')).toBe('rgb(20,20,100)');
    // A face or a brain on the board paints its own ground: it must be the board's.
    expect(root.getPropertyValue('--brain-ground')).toBe('#141464');
    applyWidgetStyle({ ...DEFAULT_WIDGET_STYLE, voidColor: null });
    expect(root.getPropertyValue('--brain-ground')).toBe('');
  });
});

/** WCAG contrast ratio of two #rrggbb colours (NaN for anything else). */
function contrast(a: string, b: string): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const luminance = (hex: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex.trim())) return NaN;
    const n = parseInt(hex.trim().slice(1), 16);
    return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  };
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Back to a bare <html>: no theme attribute, no inline colour, no store. */
function bareRoot(): void {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('style');
}

/**
 * The ink of a word written ON the accent: « principal » on Profile, the ✓ of
 * every chosen tile, a primary button. Each theme sets its own for its own
 * accent; a picked accent can be any colour, and a yellow pick under the dark
 * theme wrote those words white on yellow, about 1.5:1 (second pass,
 * 2026-11-14).
 */
describe('the ink on a picked accent (--text-on-accent)', () => {
  const ink = () => document.documentElement.style.getPropertyValue('--text-on-accent');
  afterEach(bareRoot);

  it('reads at 4.5:1 at least on any picked accent, the mid-greys included', () => {
    // #757575-#777777 sit where white and black are nearly as good: the worst case.
    for (const accent of ['#F5D142', '#FFFFFF', '#7C4DFF', '#0A84FF', '#3FD68A', '#757575', '#767676', '#777777', '#FF0000', '#3A0CA3', '#000000']) {
      applyWidgetStyle({ ...DEFAULT_WIDGET_STYLE, accentColor: accent });
      expect(contrast(ink(), accent), `${ink() || 'no ink'} on ${accent}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('hands the ink back to the theme with the accent', () => {
    applyWidgetStyle({ ...DEFAULT_WIDGET_STYLE, accentColor: '#F5D142' });
    expect(ink()).not.toBe('');
    applyWidgetStyle({ ...DEFAULT_WIDGET_STYLE, accentColor: null });
    expect(ink()).toBe('');
  });

  it('leaves with the colours on a reset: the theme\'s own ink is back on its own accent', () => {
    // clearWidgetStyle, also what a switch to a theme with no colours of its
    // own runs (syncToActiveTheme). That switch arrives through a
    // MutationObserver, which src/test/setup.ts replaces with a mock that
    // never calls back: the reset is the door to it here.
    const { result, unmount } = renderHook(() => useWidgetStyle());
    act(() => result.current.setAccentColor('#F5D142'));
    expect(ink()).not.toBe('');
    act(() => result.current.reset());
    expect(ink()).toBe('');
    unmount();
  });
});

/**
 * « Reset all » on the Appearance page clears every theme's colours. The page
 * removed the store by a copy of its key; a renamed key would have left every
 * colour in place with every test green (second pass, 2026-11-14). The hook
 * owns the store, so it owns that reset, and this test reads only through it.
 */
describe('resetAll', () => {
  afterEach(bareRoot);

  it('clears every theme\'s colours, not only the painted one', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    const light = renderHook(() => useWidgetStyle());
    act(() => light.result.current.setAccentColor('#123456'));
    light.unmount();

    document.documentElement.setAttribute('data-theme', 'dark');
    const dark = renderHook(() => useWidgetStyle());
    act(() => dark.result.current.setAccentColor('#654321'));
    act(() => dark.result.current.resetAll());
    expect(dark.result.current.prefs.accentColor).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--accent-violet')).toBe('');
    dark.unmount();

    // Back on light: its colour went too.
    document.documentElement.setAttribute('data-theme', 'light');
    const lightAgain = renderHook(() => useWidgetStyle());
    expect(lightAgain.result.current.prefs.accentColor).toBeNull();
    lightAgain.unmount();
  });
});
