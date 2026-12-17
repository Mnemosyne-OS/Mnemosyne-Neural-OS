// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Glass's four lights move on the board (globals.css). These rules are what
 * keeps them cheap: a transform only (the compositor moves painted pictures,
 * the gradients are never repainted), paused while a window is dragged or
 * full screen, off in light mode and for reduced motion.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
const canvas = readFileSync(join(__dirname, '..', 'components', 'canvas', 'SpatialCanvas.tsx'), 'utf8');

/** The body of the first rule whose selector list contains `selector`. */
function ruleBody(selector: string): string {
  const at = css.indexOf(selector);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', at);
  return css.slice(open + 1, css.indexOf('}', open));
}

/** The text of one @keyframes block. */
function keyframes(name: string): string {
  const at = css.indexOf(`@keyframes ${name} {`);
  expect(at, name).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('\n}', at));
}

const LIGHTS = [1, 2, 3, 4];

describe("Glass's moving lights", () => {
  it('animates transform and nothing else, on four paths of their own', () => {
    for (const n of LIGHTS) {
      const frames = keyframes(`mnemo-blob-${n}`);
      const props = [...frames.matchAll(/\{\s*([a-z-]+)\s*:/g)].map(m => m[1]);
      expect(props.length, `blob ${n}`).toBeGreaterThanOrEqual(3);
      expect(new Set(props), `blob ${n}`).toEqual(new Set(['transform']));
    }
    const durations = LIGHTS.map(n => /animation-duration:\s*(\d+)s/.exec(ruleBody(`.mnemo-board-blob:nth-child(${n})`))?.[1]);
    expect(new Set(durations).size).toBe(4);
  });

  it('starts each light where the still wallpaper had it, so a stopped board looks the same', () => {
    for (const n of LIGHTS) {
      const still = /transform:\s*([^;]+);/.exec(ruleBody(`.mnemo-board-blob:nth-child(${n})`))?.[1]?.trim();
      expect(keyframes(`mnemo-blob-${n}`)).toContain(`0%   { transform: ${still} scale(1); }`);
    }
  });

  it('shows the lights in Glass only, and the wallpaper as drawn elsewhere', () => {
    expect(ruleBody('.mnemo-board-blob {')).toContain('display: none');
    expect(ruleBody(':root[data-theme="glass"] .mnemo-board-blob {')).toContain('display: block');
    expect(ruleBody('.mnemo-board-wallpaper {')).toContain('background-image: var(--board-wallpaper)');
  });

  it('pauses while a window moves or is full screen, stops in light mode and for reduced motion', () => {
    expect(ruleBody('body.mnemo-widget-interacting .mnemo-board-blob')).toContain('animation-play-state: paused');
    expect(css).toContain('body.mnemo-has-max .mnemo-board-blob');
    // !important on both: the Glass rules are more specific and won without it.
    expect(ruleBody('body.mnemo-perf-lite .mnemo-board-blob')).toContain('animation: none !important');
    expect(ruleBody('body.mnemo-perf-lite .mnemo-board-blob')).toContain('will-change: auto !important');
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {\n  .mnemo-board-blob'));
    expect(reduced.slice(0, 200)).toContain('animation: none !important');
    expect(reduced.slice(0, 200)).toContain('will-change: auto !important');
  });

  it('keeps the avatar\'s face clear with a still veil, never a mask on the moving lights', () => {
    const body = ruleBody(':root[data-theme="glass"] body:has([data-avatar-face] > [data-through-wallpaper]) .mnemo-board-face-veil');
    expect(body).toContain('display: block');
    expect(ruleBody('.mnemo-board-face-veil {')).toContain('display: none');
    // A mask over the moving layer re-rendered it every frame: the avatar stuttered.
    const wallpaperRules = css.slice(css.indexOf('.mnemo-board-wallpaper {'), css.indexOf('@keyframes mnemo-blob-1'));
    expect(wallpaperRules).not.toMatch(/mask-image|mask-composite/);
    expect(ruleBody('.mnemo-board-face-veil')).not.toContain('animation');
    // The bust, not a circle: two wide shapes, thick at the centre, gone at the edge, eased.
    const shapes = body.split(/\),\s*radial-gradient/);
    expect(shapes).toHaveLength(2);
    for (const s of shapes) {
      expect(s).toMatch(/at 50% \d+%, color-mix\(in srgb, var\(--bg-void\) \d+%, transparent\) 0%/);
      expect(s).toMatch(/transparent 100%\)?;?\s*$/);
      expect(s.match(/var\(--bg-void\) \d+%, transparent\) \d+%/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    }
  });

  it('keeps the lights dim enough that muted text stays at 4.5:1 where they stack', () => {
    // tools/glass-lights-contrast-probe.mjs: 0.62 is the highest opacity whose
    // worst point over an hour stays above 4.5:1 (no blur in the model).
    const glass = ruleBody(':root[data-theme="glass"] .mnemo-board-blob {');
    const opacity = Number(/opacity:\s*([\d.]+)/.exec(glass)?.[1]);
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThanOrEqual(0.62);
  });

  it('reads the four lights from the theme, as the still wallpaper does', () => {
    for (const n of LIGHTS) {
      expect(ruleBody(`.mnemo-board-blob:nth-child(${n})`)).toContain(`var(--glass-light-${n})`);
      expect(css).toMatch(new RegExp(`--board-wallpaper:[\\s\\S]*?var\\(--glass-light-${n}\\)`));
    }
  });

  it('veils the bust only under a face, not under the plain particle brain', () => {
    const layer = readFileSync(join(__dirname, '..', 'components', 'canvas', 'BackgroundLayer.tsx'), 'utf8');
    expect(layer.match(/data-avatar-face=""/g)).toHaveLength(1);
    expect(layer.indexOf('data-avatar-face=""')).toBeLessThan(layer.indexOf('const intensity'));
  });

  it('is painted by its own layer, four lights inside, not by the board box', () => {
    expect(canvas).toContain('className="mnemo-board-wallpaper"');
    expect(canvas.match(/className="mnemo-board-blob"/g)).toHaveLength(4);
    expect(canvas).not.toContain("backgroundImage: 'var(--board-wallpaper)'");
  });
});
