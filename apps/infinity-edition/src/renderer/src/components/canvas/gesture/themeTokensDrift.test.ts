// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * themeTokensDrift.test.ts — the gesture HUD, live view, calibration panel and
 * the cockpit's pulse take their colours from the theme (rule 12), never from
 * a literal. A literal is allowed only as the FALLBACK of a `var(--token, …)`.
 *
 * ⚠️ The full-screen gesture studio is deliberately NOT listed
 * (ImmersiveHandsStage.tsx, GestureTutorialContent.tsx, GestureStudio.tsx,
 * which replaced GestureImmersiveTutorial.tsx on 2026-10-01): its black-out
 * is a designed surface that ignores the theme on purpose.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FILES = [
  'GestureHud.tsx',
  'GestureLiveView.tsx',
  'GestureCalibrationPanel.tsx',
  '../cockpit/cockpitCss.ts',
];

/** Every hsl()/hsla()/rgb()/rgba() literal that is NOT the fallback of a var(). */
function strayColourLiterals(src: string): string[] {
  const stray: string[] = [];
  const re = /\b(?:hsla?|rgba?)\([^)]*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const before = src.slice(Math.max(0, m.index - 80), m.index);
    // `var(--x, <literal>)` — the literal sits right after the token's comma —
    // or the fallback of GestureLiveView's canvas-side `cssToken('--x', <literal>)`.
    if (/(?:var\(--[\w-]+,\s*|cssToken\('--[\w-]+',\s*')$/.test(before)) continue;
    stray.push(m[0]);
  }
  return stray;
}

describe('gesture/cockpit colours come from the theme', () => {
  for (const file of FILES) {
    it(`${file} has no colour literal outside a var() fallback`, () => {
      const src = readFileSync(resolve(__dirname, file), 'utf8');
      expect(strayColourLiterals(src)).toEqual([]);
    });
  }

  it('the detector sees a literal and forgives a fallback', () => {
    expect(strayColourLiterals("color: 'hsl(140,60%,55%)'")).toEqual(['hsl(140,60%,55%)']);
    expect(strayColourLiterals("color: 'var(--accent-success-text, hsl(140,60%,55%))'")).toEqual([]);
    expect(strayColourLiterals("cssToken('--accent-danger-text', 'hsl(0,80%,60%)')")).toEqual([]);
  });
});
