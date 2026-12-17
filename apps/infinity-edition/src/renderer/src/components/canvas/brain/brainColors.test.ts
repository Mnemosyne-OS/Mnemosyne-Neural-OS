// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brainColors.test.ts — the brain's colours come from the stylesheet, and its
 * fallbacks are the stylesheet's own values.
 *
 * The fallbacks are a second copy of the palette (a missing token must not
 * paint the brain black). This test keeps the two copies equal: change a
 * `--brain-*` value in globals.css and forget the fallback, and it turns red.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBrainColors, wallpaperShowsThrough, THROUGH_GROUND, BOARD_IMAGE_ATTR } from './brainColors';
import { groundMode } from '@mnemosyne_os/avatar/brainBackdropModel';

const CSS = readFileSync(join(__dirname, '../../../styles/globals.css'), 'utf8');

/** The value globals.css gives a token (its first declaration, the dark block). */
function cssValue(name: string): string {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(CSS);
  if (!m?.[1]) throw new Error(`${name} is not declared in globals.css`);
  return m[1].trim();
}

afterEach(() => {
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute(BOARD_IMAGE_ATTR);
  vi.restoreAllMocks();
});

describe('wallpaperShowsThrough — the person’s picture on the board (field 2026-11-17)', () => {
  const root = document.documentElement;

  it('lets the picture through a dark ground even in a flat theme', () => {
    root.style.setProperty('--board-particles-blend', 'normal');
    expect(wallpaperShowsThrough('#0c0e1a')).toBe(false);
    root.setAttribute(BOARD_IMAGE_ATTR, '');
    expect(wallpaperShowsThrough('#0c0e1a')).toBe(true);
  });

  it('still never through a light ground: the points are ink there', () => {
    root.setAttribute(BOARD_IMAGE_ATTR, '');
    expect(wallpaperShowsThrough('#e9ebf1')).toBe(false);
  });

  it('globals.css blends the marked layer as light under the root mark, whatever the theme', () => {
    const rule = CSS.indexOf(`:root[${BOARD_IMAGE_ATTR}] .mnemo-bg-layer:has(> [data-through-wallpaper]) {`);
    expect(rule).toBeGreaterThan(-1);
    expect(CSS.slice(rule, CSS.indexOf('}', rule))).toMatch(/mix-blend-mode:\s*screen;/);
  });
});

describe('readBrainColors', () => {
  it('reads every colour from the CSS variables', () => {
    const root = document.documentElement;
    root.style.setProperty('--brain-ground', '#010203');
    root.style.setProperty('--brain-engine-agents', '#0a0b0c');
    const c = readBrainColors(root);
    expect(c.ground).toBe('#010203');
    expect(c.engines[4]).toBe('#0a0b0c');
  });

  it('falls back to exactly what globals.css declares, and says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // jsdom loads no stylesheet: every token is missing here.
    const c = readBrainColors(document.documentElement);
    expect(c.ground).toBe(cssValue('--brain-ground'));
    expect(c.base).toBe(cssValue('--brain-base'));
    expect(c.glow).toBe(cssValue('--brain-glow'));
    expect(c.engines).toEqual(['memory', 'vision', 'voice', 'hands', 'agents'].map(s => cssValue(`--brain-engine-${s}`)));
    readBrainColors(document.documentElement);
    const ground = warn.mock.calls.filter(([m]) => String(m).includes('--brain-ground'));
    expect(ground.length).toBeLessThanOrEqual(1);
  });

  it('the light theme redefines every brain colour, and a light ground', () => {
    const names = (block: string) => [...block.matchAll(/(--brain-[a-z-]+):/g)].map(m => m[1]).sort();
    const lightStart = CSS.indexOf('[data-theme="light"] {');
    const dark = names(CSS.slice(0, lightStart));
    const lightBlock = CSS.slice(lightStart, CSS.indexOf('\n}', lightStart));
    expect(dark).toHaveLength(8);
    expect(names(lightBlock)).toEqual(dark);
    // A missing one would fall back to the DARK default and paint ink on night.
    const ground = /--brain-ground:\s*#([0-9a-f]{6});/i.exec(lightBlock)?.[1] ?? '000000';
    expect(parseInt(ground.slice(0, 2), 16)).toBeGreaterThan(200);
  });
});

describe('wallpaperShowsThrough — the theme’s wallpaper behind the particles', () => {
  const root = document.documentElement;
  const theme = (blend: string) => root.style.setProperty('--board-particles-blend', blend);

  it('a theme that says nothing keeps the scene’s opaque ground', () => {
    // jsdom loads no stylesheet: the token is absent, as on a theme without one.
    expect(wallpaperShowsThrough('#0c0e1a')).toBe(false);
    theme('normal');
    expect(wallpaperShowsThrough('#0c0e1a')).toBe(false);
  });

  it('a theme with a wallpaper lets it through a dark ground', () => {
    theme('screen');
    expect(wallpaperShowsThrough('#0c0e1a')).toBe(true);
    // The three-digit notation is the same colour.
    expect(wallpaperShowsThrough('#000')).toBe(true);
  });

  it('never through a light ground: the points are ink there, light would wash them out', () => {
    theme('screen');
    expect(wallpaperShowsThrough('#e9ebf1')).toBe(false);
    expect(wallpaperShowsThrough('#ffffff')).toBe(false);
  });

  it('a ground it cannot read keeps the opaque ground it always had', () => {
    theme('screen');
    expect(wallpaperShowsThrough('rgb(12, 14, 26)')).toBe(false);
    expect(wallpaperShowsThrough('')).toBe(false);
  });

  it('the scene then clears to black: any other colour would tint the wallpaper', () => {
    expect(THROUGH_GROUND).toBe('#000000');
  });

  it('globals.css: flat by default, Glass and HUD say screen, and the marked layer is blended with it', () => {
    // The first declaration is the default every theme inherits.
    expect(cssValue('--board-particles-blend')).toBe('normal');
    for (const id of ['glass', 'hud']) {
      const at = CSS.indexOf(`[data-theme="${id}"] {`);
      expect(at, id).toBeGreaterThan(-1);
      expect(CSS.slice(at, CSS.indexOf('\n}', at)), id).toMatch(/--board-particles-blend:\s*screen;/);
    }
    for (const id of ['light', 'tokyo-night']) {
      const at = CSS.indexOf(`[data-theme="${id}"] {`);
      expect(CSS.slice(at, CSS.indexOf('\n}', at)), id).not.toContain('--board-particles-blend');
    }
    // On the layer, read from the mark of the scene's host right under it.
    const rule = CSS.indexOf('.mnemo-bg-layer:has(> [data-through-wallpaper]) {');
    expect(rule).toBeGreaterThan(-1);
    expect(CSS.slice(rule, CSS.indexOf('}', rule))).toMatch(/mix-blend-mode:\s*var\(--board-particles-blend\);/);
  });
});

describe('wallpaperShowsThrough — fed with the real stylesheet', () => {
  const root = document.documentElement;
  const BARE = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  /** The declarations of a theme's token block (the first rule its selector opens). */
  const block = (selector: string): string => {
    const at = BARE.indexOf(selector + ' {');
    expect(at, selector).toBeGreaterThan(-1);
    return BARE.slice(at, BARE.indexOf('\n}', at));
  };
  const value = (body: string, token: string): string | null =>
    new RegExp(`${token}:\\s*([^;]+);`).exec(body)?.[1]?.replace(/\s+/g, ' ').trim() ?? null;
  const BLOCKS: Record<string, string> = {
    dark: ':root,\n[data-theme="dark"]',
    light: '[data-theme="light"]',
    'tokyo-night': '[data-theme="tokyo-night"]',
    glass: '[data-theme="glass"]',
    hud: '[data-theme="hud"]',
  };
  const DEFAULT_BLEND = /--board-particles-blend:\s*([^;]+);/.exec(BARE)?.[1]?.trim() ?? null;

  it('a theme that draws a wallpaper on the board says so, and only such a theme', () => {
    // A theme given a wallpaper later and no blend would be covered by the scene again.
    for (const [id, selector] of Object.entries(BLOCKS)) {
      const body = block(selector);
      const wallpaper = value(body, '--board-wallpaper');
      const blend = value(body, '--board-particles-blend') ?? DEFAULT_BLEND;
      expect(wallpaper, id).not.toBeNull();
      expect(wallpaper !== 'none', `${id}: wallpaper against blend`).toBe(blend !== 'normal');
    }
  });

  it('each theme with its own ground and blend: through in Glass and HUD only', () => {
    const verdicts: Record<string, boolean> = {};
    for (const [id, selector] of Object.entries(BLOCKS)) {
      const body = block(selector);
      const ground = value(body, '--brain-ground');
      expect(ground, id).toMatch(/^#[0-9a-f]{6}$/i);
      root.style.setProperty('--board-particles-blend', value(body, '--board-particles-blend') ?? DEFAULT_BLEND ?? '');
      verdicts[id] = wallpaperShowsThrough(ground as string);
    }
    expect(verdicts).toEqual({ dark: false, light: false, 'tokyo-night': false, glass: true, hud: true });
  });

  it('judges every grey as the scene does, in linear rgb: none is ink for one and light for the other', () => {
    root.style.setProperty('--board-particles-blend', 'screen');
    const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    for (let n = 0; n < 256; n++) {
      const hex = `#${n.toString(16).padStart(2, '0').repeat(3)}`;
      const l = linear(n / 255);
      expect(wallpaperShowsThrough(hex), hex).toBe(groundMode(l, l, l) === 'night');
    }
    // A dark grey a person can pick for the board: read as raw sRGB it would count as day.
    expect(wallpaperShowsThrough('#666666')).toBe(true);
    // Uppercase, as a colour input can hand it over.
    expect(wallpaperShowsThrough('#0C0E1A')).toBe(true);
  });
});
