// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * designTokens.test.ts — the token collector cartridges rely on.
 *
 * Zero coverage before this file. The two traps: a cross-origin stylesheet
 * (Google Fonts) throws on `.cssRules` and must not take the whole collector
 * down with it, and a variable declared but resolving to an EMPTY string must
 * not be handed to a cartridge as if it were a real value.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { collectDesignTokens } from './designTokens';

function addStyleSheet(css: string): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  return style;
}

afterEach(() => {
  document.head.querySelectorAll('style').forEach(el => el.remove());
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-theme');
});

describe('collectDesignTokens', () => {
  it('collects a custom property declared on :root', () => {
    addStyleSheet(':root { --accent-violet: #a78bfa; }');
    expect(collectDesignTokens()['--accent-violet']).toBe('#a78bfa');
  });

  it('collects a custom property declared under [data-theme]', () => {
    // The selector only actually RESOLVES a value on <html> once that theme
    // is the one applied — the app always sets data-theme, so match that.
    document.documentElement.setAttribute('data-theme', 'dark');
    addStyleSheet('[data-theme="dark"] { --bg-void: #0a0a0a; }');
    expect(collectDesignTokens()['--bg-void']).toBe('#0a0a0a');
  });

  it('collects an inline override on <html> even when no sheet declares it', () => {
    document.documentElement.style.setProperty('--widget-header-bg', '#161619');
    expect(collectDesignTokens()['--widget-header-bg']).toBe('#161619');
  });

  it('ignores ordinary (non custom-property) declarations', () => {
    addStyleSheet(':root { color: red; --accent: blue; }');
    const tokens = collectDesignTokens();
    expect(tokens['--accent']).toBe('blue');
    expect(tokens['color']).toBeUndefined();
  });

  it('ignores rules that are not :root or [data-theme]', () => {
    addStyleSheet('.some-class { --should-not-leak: yes; }');
    expect(collectDesignTokens()['--should-not-leak']).toBeUndefined();
  });

  it('never hands out a variable whose name is seen but never actually resolves', () => {
    // The regex only checks that a selector STARTS WITH ":root" or
    // "[data-theme" — it does not check the rule actually applies to
    // <html>. A descendant selector like `:root .foo` passes that check and
    // gets its property NAME harvested, but the computed style on <html>
    // itself never resolves a VALUE for it (the rule targets a child, not
    // the root) — the exact shape a real, un-appliable rule produces. The
    // caller must not receive a phantom empty-string token for it.
    addStyleSheet(':root .never-applies-to-html { --declared-but-unresolved: red; }');
    expect(collectDesignTokens()).not.toHaveProperty('--declared-but-unresolved');
  });

  it('survives a cross-origin stylesheet whose cssRules throws (SecurityError)', () => {
    const crossOrigin = document.createElement('link');
    crossOrigin.rel = 'stylesheet';
    crossOrigin.href = 'https://fonts.googleapis.com/css2?family=Inter';
    document.head.appendChild(crossOrigin);
    // jsdom does not actually fetch it, so there is no real CSSStyleSheet to
    // spy on here — the production trap is exercised by a real cross-origin
    // sheet, which the unit environment cannot fabricate. This test pins that
    // an UNRELATED sheet present alongside it still yields its tokens, i.e. one
    // bad sheet cannot short-circuit the whole scan.
    addStyleSheet(':root { --still-collected: yes; }');
    expect(collectDesignTokens()['--still-collected']).toBe('yes');
    crossOrigin.remove();
  });
});
