// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * titleBarDragRegion.test.ts — `no-drag` never escapes the title bar.
 *
 * The window is frameless: the ONLY thing that moves it is the
 * `-webkit-app-region: drag` region on `.titlebar-drag-region`. Chromium builds
 * that region from layout boxes and applies each one in tree order — a `drag`
 * box unions, a `no-drag` box subtracts — WITHOUT intersecting either with the
 * overflow clip of its ancestors.
 *
 * So a control that is scrolled out of sight inside a widget still subtracts its
 * full border box from the title bar. That is not hypothetical: with the rule
 * written as a bare `button, input, select…`, the Settings widget's microphone
 * <select>, scrolled 86px above its own scroll container and invisible on
 * screen, cut a 583px hole across the CENTRE of the title bar. The window
 * stopped dragging there, with nothing to see and nothing in the DOM under the
 * cursor but the title bar itself.
 *
 * html/body/#root already declare `no-drag`, and nothing outside
 * `.titlebar-drag-region` declares `drag` — so a `no-drag` selector that is
 * neither rooted nor scoped to the title bar can only ever punch a hole.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

const CSS = join(__dirname, '../../styles/globals.css');

/** The root elements, which legitimately declare `no-drag` for the whole page. */
const ROOT_SELECTOR = /^(html|body|#root)$/;

/**
 * Every `selector { … }` block whose body declares `-webkit-app-region: no-drag`.
 * Comments go first: prose about the rule would otherwise read as a selector.
 */
function noDragSelectors(css: string): string[] {
  const out: string[] = [];
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1] ?? '';
    const body = match[2] ?? '';
    if (!/-webkit-app-region\s*:\s*no-drag/.test(body)) continue;
    out.push(...selector.split(',').map(s => s.trim()).filter(Boolean));
  }
  return out;
}

// walks the source tree: past 15 s when a large test zone shares the disk
describe('title bar drag region', { timeout: 60_000 }, () => {
  const css = readFileSync(CSS, 'utf-8');

  it('declares `drag` on the title bar', () => {
    expect(css).toMatch(/\.titlebar-drag-region\s*\{[^}]*-webkit-app-region:\s*drag/);
  });

  it('scopes every `no-drag` selector to the title bar or to a root element', () => {
    const stray = noDragSelectors(css).filter(
      s => !s.includes('.titlebar-drag-region') && !ROOT_SELECTOR.test(s),
    );
    expect(stray).toEqual([]);
  });

  /**
   * The same hole, made by an inline style: the navigation rail, docked on top
   * and collapsed, hides at -56px over the title bar, and its inline `no-drag`
   * erased the whole bar (field, 2026-10-27). Only what the title bar renders
   * may carry an inline app region.
   */
  it('keeps inline `WebkitAppRegion` to the components the title bar renders', () => {
    const titleBarFiles = new Set([
      'TitleBar.tsx', 'EmbedHoldControl.tsx', 'GuardBadge.tsx', 'RemoteAgentsBadge.tsx', 'WorkHeaderReadout.tsx',
      // The command palette chip (2026-11-17): TitleBar imports it and draws it in the bar.
      'PaletteChip.tsx',
      // The diagnostic port badge (doc 284 lot 5): TitleBar draws it beside RemoteAgentsBadge.
      'EgressPortBadge.tsx',
      // The internet cut (doc 284 §13): TitleBar draws it beside EgressPortBadge.
      'InternetCutSwitch.tsx',
    ]);
    const src = join(__dirname, '../..');
    const stray = (readdirSync(src, { recursive: true }) as string[])
      .filter(f => f.endsWith('.tsx') && !f.includes('.test.'))
      .filter(f => /WebkitAppRegion\s*:/.test(readFileSync(join(src, f), 'utf-8')))
      .filter(f => !titleBarFiles.has(basename(f)));
    expect(stray).toEqual([]);
  });

  it('keeps `user-select: text` on form controls, which is not scoped', () => {
    expect(css).toMatch(/button,\s*input,\s*textarea,\s*select,\s*a,\s*\[role="button"\]\s*\{[^}]*user-select:\s*text/);
  });
});
