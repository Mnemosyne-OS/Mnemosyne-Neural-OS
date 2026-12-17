// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * cssTokenDrift.test.ts — a `var(--name)` written without a fallback must be a
 * name `globals.css` actually carries.
 *
 * 🚨 THE RULE ALREADY EXISTED IN WRITING AND NOTHING ENFORCED IT.
 * `cockpit/cockpitPalette.test.ts` forbids fallbacks in its colour strings and
 * justifies that by saying "a bare token is checked by the undefined-token
 * guard, a fallback hides from it". There was no such guard. The defect it was
 * written after — a pill asking for `var(--accent-success)`, a name the
 * stylesheet never defined, silently rendering grey for two days — was fixed,
 * the lesson was written down, and the mechanism was never built.
 *
 * Measured on 2026-09-17 across the renderer: two more had grown since.
 * `var(--bg-hover)` in `CockpitCardView` (no fallback, so the fill that makes a
 * card read as "at home" painted nothing), and `var(--text-danger)` at three
 * call sites, which had a fallback and therefore always showed a dark-theme red
 * on the light theme's white panels. Both are the same accident: a plausible
 * name that nobody checked.
 *
 * 🎭 What this guard promises, and what it does not. It reads TEXT: it can say
 * a name is never declared, it cannot say a declared name resolves on <html>
 * (`theme/designTokens.test.ts` covers that at runtime), and it says NOTHING
 * about a `var(--x, fallback)` — a fallback is a deliberate choice to survive a
 * missing token, and refusing them all would flag `var(--font-mono, monospace)`
 * in the same breath as a typo.
 *
 * A name set from JavaScript at runtime is declared by code and not by the
 * sheet, so it is listed below WITH the line that sets it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const RENDERER = path.join(__dirname, '..');
const GLOBALS = path.join(__dirname, 'globals.css');

/**
 * Custom properties written by the renderer at runtime rather than declared in
 * the sheet. Each one names the module that sets it — a line here without a
 * setter is how this list turns into an allowlist for typos.
 */
const SET_AT_RUNTIME = new Set([
  '--mnemo-pan-x',   // canvas/SpatialCanvas.tsx
  '--mnemo-pan-y',   // canvas/SpatialCanvas.tsx
  '--mnemo-zoom',    // canvas/SpatialCanvas.tsx
  '--chat-zoom',     // widgets/chat/useChatFontScale.tsx
  '--fan',           // canvas/gesture/SpreadIllustration.tsx (per-finger inline style)
  '--ts-topic',      // settings/pages/spine/TopicStudioPanel.tsx (per-chip inline style, topicColor)
  '--a',             // onboarding/BackupRestore.tsx (per-stream inline style, its angle)
  '--x0',            // onboarding/ChunkInjection.tsx (per-chunk inline style, start position)
  '--y0',            // onboarding/ChunkInjection.tsx (per-chunk inline style, start position)
  '--y1',            // onboarding/ChunkInjection.tsx (per-chunk inline style, end position)
  '--sx',            // onboarding/SpinesStage.tsx (per-drop inline style, start x)
  '--ex',            // onboarding/SpinesStage.tsx (per-drop inline style, end x)
  '--wpr-slide-ms',  // widgets/wallet/WalletPromoRotator.tsx (inline style, slide duration)
  '--dx',            // widgets/wallet/WalletPromoRotator.tsx (per-spark inline style, x drift)
  '--dy',            // widgets/wallet/WalletPromoRotator.tsx (per-spark inline style, y drift)
  '--delay',         // widgets/wallet/WalletPromoRotator.tsx (per-spark inline style, start delay)
  '--rows',          // widgets/chatimport/ImportLanding.tsx (inline style on the field, its row count)
  '--d',             // widgets/chatimport/ImportLanding.tsx (per-cell inline style, its delay)
  '--w',             // widgets/chatimport/ScanPanel.tsx (per-cell inline style, its weight)
  '--i',             // widgets/chatimport/ScanPanel.tsx (per-cell and per-month inline style, its index)
  '--rail-row-tint', // settings/SettingsContent.tsx (per-row inline style, railRowTint; read by the row's own inline background, and by globals.css for a row the lens swells in the far view)
]);

/** Every renderer source file, tests excluded. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'assets') continue;
      sources(full, out);
      continue;
    }
    if (!/\.(ts|tsx|css)$/.test(entry.name)) continue;
    if (/\.test\.tsx?$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
}

/** `--name:` anywhere in the stylesheet — every theme block, not just `:root`. */
function declaredTokens(css: string): Set<string> {
  const names = new Set<string>();
  for (const m of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) names.add(m[1]!);
  return names;
}

/** `var(--name)` with NO comma before the closing paren. */
const BARE_VAR = /var\(\s*(--[a-zA-Z0-9-]+)\s*\)/g;

/**
 * Block comments out. Both languages here use the same delimiters, and both
 * carry prose that NAMES the syntax — `globals.css`'s own header says "always
 * use var(--xxx)" and a jsdoc in the gesture view says a canvas cannot paint
 * `var(--x)`. Scanning those is how a guard reports two defects that are two
 * sentences, and a guard nobody believes is a guard nobody keeps.
 */
function stripBlockComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

export function undefinedBareTokens(src: string, declared: Set<string>): string[] {
  const missing: string[] = [];
  for (const m of stripBlockComments(src).matchAll(BARE_VAR)) {
    const name = m[1]!;
    if (declared.has(name) || SET_AT_RUNTIME.has(name)) continue;
    missing.push(name);
  }
  return missing;
}

describe('every bare var(--token) in the renderer is a token globals.css carries', () => {
  const declared = declaredTokens(fs.readFileSync(GLOBALS, 'utf-8'));
  const files = sources(RENDERER);

  it('🚨 no renderer file asks for a colour nobody defined', () => {
    const offenders: string[] = [];
    let scanned = 0;

    for (const file of files) {
      const src = fs.readFileSync(file, 'utf-8');
      if (!src.includes('var(--')) continue;
      scanned += 1;
      // A stylesheet injected from a module (`topicStudioCss.ts`) declares its
      // own `--name:` and reads it in the same text: that name IS defined, by
      // the same file. A typo is still caught, since nothing declares it.
      const here = new Set([...declared, ...declaredTokens(stripBlockComments(src))]);
      for (const name of new Set(undefinedBareTokens(src, here))) {
        offenders.push(`${path.relative(RENDERER, file)} — ${name}`);
      }
    }

    expect(offenders).toEqual([]);
    // 🎭 A walk that stopped walking is green for the wrong reason. Hundreds of
    // files use a token today; a floor far under that still catches a broken
    // traversal without pinning a number that churns.
    expect(scanned).toBeGreaterThan(100);
    expect(declared.size).toBeGreaterThan(50);
  });

  it('🎭 the guard can fail, and it leaves fallbacks alone', () => {
    // A guard proves nothing until it has been shown to go red on the exact
    // text it was written for.
    const known = new Set(['--bg-surface-hover']);
    expect(undefinedBareTokens("background: 'var(--bg-hover)'", known)).toEqual(['--bg-hover']);
    expect(undefinedBareTokens("background: 'var(--bg-surface-hover)'", known)).toEqual([]);
    // A fallback is a decision, not an accident — out of scope on purpose.
    expect(undefinedBareTokens("color: 'var(--text-danger, #ff6b6b)'", known)).toEqual([]);
    // Whitespace inside the call must not smuggle a name past the pattern.
    expect(undefinedBareTokens('var( --nope )', known)).toEqual(['--nope']);
    // Prose about the syntax is prose. Both real cases are block comments.
    expect(undefinedBareTokens('/* always use var(--xxx) */', known)).toEqual([]);
    expect(undefinedBareTokens('/* a */ var(--nope)', known)).toEqual(['--nope']);
  });
});
