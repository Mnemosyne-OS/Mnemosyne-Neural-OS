// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * designTokens.ts — the shell's live design tokens, as one serializable map.
 *
 * The single source of design truth is globals.css (plus the inline overrides
 * Settings → Appearance writes on <html>: custom accent, panel/header/canvas
 * colors). Cartridges run in iframes in TOTAL CSS isolation, so none of that
 * ever reached them — the boilerplate was already styled with `var(--bg-void,…)`
 * fallbacks that could only ever fall back.
 *
 * This module collects the CURRENT computed value of every custom property the
 * theme declares, so the host (PluginWidget) can broadcast them. Collection is
 * dynamic on purpose: a variable added to globals.css tomorrow flows to
 * cartridges with no list to maintain here.
 */

/**
 * Every custom property declared by the theme stylesheets (`:root` /
 * `[data-theme]` rules) or inline on `<html>`, with its COMPUTED value —
 * theme resolution and Appearance overrides included, `var()` chains resolved.
 */
export function collectDesignTokens(): Record<string, string> {
  const names = new Set<string>();

  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet (e.g. the Google Fonts import) — not ours
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule && /(^|,)\s*(:root|\[data-theme)/.test(rule.selectorText)) {
        for (const prop of Array.from(rule.style)) {
          if (prop.startsWith('--')) names.add(prop);
        }
      }
    }
  }

  // Inline overrides may name variables no sheet declares (--widget-header-bg
  // exists in the baseline, but a future override might not).
  for (const prop of Array.from(document.documentElement.style)) {
    if (prop.startsWith('--')) names.add(prop);
  }

  const computed = getComputedStyle(document.documentElement);
  const tokens: Record<string, string> = {};
  for (const name of names) {
    const value = computed.getPropertyValue(name).trim();
    if (value) tokens[name] = value;
  }
  return tokens;
}
