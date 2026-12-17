// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useWidgetStyle.tsx — Widget window appearance (active outline + panel color)
 *
 * Lets the user tune, from Settings → Appearance:
 *   ✦ the COLOR and INTENSITY of the focused/selected widget outline
 *   ✦ an optional custom COLOR for the widget window body
 *
 * Persisted to localStorage under 'mnemo_widget_style' — keyed BY THEME — and
 * applied as inline CSS custom properties on <html>, overriding the baseline
 * defined in globals.css:
 *   --widget-active-border, --widget-active-shadow, --bg-panel, --accent-violet
 *   (with --text-on-accent, the ink of words written on a picked accent)
 *
 * Dark and light hold separate palettes: a colour chosen to glow against black
 * is wrong on paper, and someone who tunes the dark theme has not thereby
 * chosen anything about the light one. When a theme has no saved preference we
 * apply NOTHING for it and strip any override still on <html>, so its CSS
 * baseline governs. A MutationObserver keeps that in step with theme switches.
 *
 * Mirrors the pattern of useTheme.tsx (no Context provider; storage-event sync).
 *
 * Usage:
 *   const { prefs, setActiveColor, setActiveIntensity, setPanelColor, reset } = useWidgetStyle();
 */

import { useState, useEffect, useCallback } from 'react';
import { getStoredTheme, isThemeId, themeBase, THEMES, type ThemeId } from './useTheme';

// ── Types ──────────────────────────────────────────────────────────────────────
export interface WidgetStylePrefs {
  /** Hex color of the focused-widget outline/glow */
  activeColor: string;
  /** 0–100 — scales border opacity + glow strength */
  activeIntensity: number;
  /** Hex color for the widget window body, or null = theme default */
  panelColor: string | null;
  /**
   * Hex color for the widget TITLE BAR, or null = theme default.
   *
   * Drives its own `--widget-header-bg`, never `--bg-surface`: that variable is
   * the app's generic 4% wash (settings cards, hovers, chips…), so overriding it
   * to colour one bar would repaint half the UI.
   */
  headerColor: string | null;
  /**
   * Hex color of the canvas behind every widget, or null = theme default.
   * The background LAYERS (grid, neural, custom image) still draw on top —
   * this is the base they sit on, which nothing could reach before.
   */
  voidColor: string | null;
  /**
   * Hex color for the app-wide ACCENT, or null = theme default (the violet).
   * Drives `--accent-violet`, the one variable behind every active/selected
   * control (pills, rails, toggles, pickers) — which is exactly why components
   * must reference the variable and never the violet itself
   * (pinned by accentColorGuardrail.test.ts).
   */
  accentColor: string | null;
}

export const DEFAULT_WIDGET_STYLE: WidgetStylePrefs = {
  // Factory default: a light grey outline at 6% — barely-there, classy.
  activeColor: '#C8CCD4',
  activeIntensity: 6,
  panelColor: null,
  headerColor: null,
  voidColor: null,
  accentColor: null,
};

// ── Persistence ────────────────────────────────────────────────────────────────
const LS_KEY = 'mnemo_widget_style';
/** Same-window live-sync between hook instances. */
const CHANGE_EVENT = 'mnemo:widget-style-changed';

/**
 * Colours are saved PER THEME.
 *
 * They used to live in one flat object applied over whichever theme happened to
 * be active, so a palette tuned for the dark theme followed you into the light
 * one — where a body colour picked to glow against black is simply wrong. Each
 * theme is its own design problem; the storage says so.
 *
 * One entry per theme id (`{ dark: {…}, glass: {…}, … }`), each optional: a
 * theme with no entry falls through to the CSS baseline, which is the whole
 * point of "I only customised the dark one".
 */
type WidgetStyleStore = Partial<Record<ThemeId, WidgetStylePrefs>>;

/** Fills in every field, so a partially-written entry cannot yield undefined. */
function coerce(parsed: Partial<WidgetStylePrefs>): WidgetStylePrefs {
  return {
    activeColor: typeof parsed.activeColor === 'string' ? parsed.activeColor : DEFAULT_WIDGET_STYLE.activeColor,
    activeIntensity: typeof parsed.activeIntensity === 'number' ? parsed.activeIntensity : DEFAULT_WIDGET_STYLE.activeIntensity,
    panelColor: typeof parsed.panelColor === 'string' ? parsed.panelColor : null,
    headerColor: typeof parsed.headerColor === 'string' ? parsed.headerColor : null,
    voidColor: typeof parsed.voidColor === 'string' ? parsed.voidColor : null,
    accentColor: typeof parsed.accentColor === 'string' ? parsed.accentColor : null,
  };
}

/**
 * Reads the store, migrating the old flat shape on the way.
 *
 * A legacy object is attributed to the theme that is ACTIVE right now. That is
 * an inference, not a fact — the file does not record which theme it was tuned
 * against — but it is the only defensible one: those colours were being applied
 * to the current theme, and that is the appearance the user has been living
 * with. The other theme starts clean rather than inheriting a palette nobody
 * chose for it.
 */
export function parseStore(raw: string | null, currentTheme: ThemeId): {
  store: WidgetStyleStore;
  /** True when a legacy flat object was folded in — the caller rewrites storage. */
  migrated: boolean;
} {
  if (!raw) return { store: {}, migrated: false };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    // Legacy flat shape: recognisable by its own fields sitting at the top level.
    const isLegacy = 'activeColor' in parsed || 'panelColor' in parsed || 'accentColor' in parsed;
    if (isLegacy) {
      return { store: { [currentTheme]: coerce(parsed as Partial<WidgetStylePrefs>) }, migrated: true };
    }
    const store: WidgetStyleStore = {};
    for (const theme of Object.keys(THEMES) as ThemeId[]) {
      const entry = parsed[theme];
      if (entry && typeof entry === 'object') store[theme] = coerce(entry as Partial<WidgetStylePrefs>);
    }
    return { store, migrated: false };
  } catch (err) {
    // Corrupt JSON: no colours rather than a half-applied palette.
    console.warn('[useWidgetStyle] failed to parse stored widget-style palette:', err);
    return { store: {}, migrated: false };
  }
}

function readStore(): WidgetStyleStore {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LS_KEY);
  } catch (err) {
    console.warn('[useWidgetStyle] failed to read widget-style store:', err);
    return {};
  }
  const { store, migrated } = parseStore(raw, getStoredTheme());
  if (migrated) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(store));
    } catch (err) {
      console.warn('[useWidgetStyle] failed to persist migrated widget-style store:', err);
    }
  }
  return store;
}

/** The theme currently painted on <html> — the one every read/write targets. */
function activeTheme(): ThemeId {
  const painted = document.documentElement.getAttribute('data-theme');
  return isThemeId(painted) ? painted : 'dark';
}

function readPrefs(theme: ThemeId = activeTheme()): WidgetStylePrefs {
  return readStore()[theme] ?? { ...DEFAULT_WIDGET_STYLE };
}

/** Whether THIS theme has saved colours (else the CSS baseline rules for it). */
function hasSavedPrefs(theme: ThemeId = activeTheme()): boolean {
  return readStore()[theme] != null;
}

// ── Color helpers ────────────────────────────────────────────────────────────────
function hexToRgb(hex: string): [number, number, number] {
  const m = hex.replace('#', '');
  const n = m.length === 3 ? m.split('').map(c => c + c).join('') : m;
  const int = parseInt(n || '82BEFF', 16);
  if (Number.isNaN(int)) return [130, 190, 255];
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

/** Perceptual luminance test — true when the colour reads as "light". */
function isLightColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/**
 * Moves a colour toward white (`amount > 0`) or black (`amount < 0`), keeping
 * its hue. Used to derive a family from one pick rather than asking the user to
 * hand-match four swatches.
 */
function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const t = Math.max(-1, Math.min(1, amount));
  const mix = (c: number) => (t >= 0 ? c + (255 - c) * t : c * (1 + t));
  return `#${hex2(mix(r))}${hex2(mix(g))}${hex2(mix(b))}`;
}

/**
 * Shades `base` by `amount`, flipping direction only when that direction is
 * genuinely out of room.
 *
 * Asked for a canvas darker than pure black, a naive shade returns black again
 * and the window melts into its own background — the one failure harmonising
 * must not produce. The test is HEADROOM in channel space, not a luminance
 * delta: luminance is heavily compressed in the dark range, so a delta test
 * would call the perfectly good `#161619 → #0E0E10` step "too small" and flip it
 * into a light canvas under a dark window.
 */
function separate(base: string, amount: number): string {
  const [r, g, b] = hexToRgb(base);
  const headroom = amount >= 0 ? 255 - Math.max(r, g, b) : Math.min(r, g, b);
  return shade(base, headroom >= 8 ? amount : -amount);
}

/**
 * One colour in, a coherent window out.
 *
 * Picking a body colour used to leave three other swatches visibly out of tune,
 * and matching them by hand is exactly the kind of fiddling nobody finishes.
 *
 * The title bar and the outline step AWAY from the body — lighter on a dark
 * colour, darker on a light one — so they read as separate surfaces on either.
 *
 * The canvas always steps DARKER, whatever the body. That is not symmetry for
 * its own sake: both shipped themes do it (dark `#141416` under `#161619`,
 * light `#EBEBF0` under `#FFFFFF`), because a window is lit from in front and
 * the space behind it recedes. Deriving that direction from the theme instead
 * put a pale canvas under a dark window.
 *
 * Exported for the settings UI — and pure, so it is trivially testable.
 */
export function harmonizeFrom(body: string): {
  // Concrete strings, not the prefs' `string | null`: harmonising always
  // produces a colour for each surface, and saying so keeps callers free of
  // non-null assertions.
  panelColor: string; headerColor: string; voidColor: string; activeColor: string;
} {
  // One sign flip instead of two branches, so the two directions can never
  // drift apart as the amounts are tuned.
  const dir = isLightColor(body) ? -1 : 1;
  return {
    panelColor: body,
    headerColor: separate(body, dir * 0.10),
    voidColor: separate(body, -0.25),
    activeColor: separate(body, dir * 0.55),
  };
}

// Theme-independent text/border palettes, chosen to stay legible on a given
// widget body colour (mirror the dark/light values in globals.css). A custom
// body colour overrides the panel surface app-wide, so its text must follow the
// body's luminance — not the active theme — or the window becomes unreadable.
const SURFACE_TEXT_VARS = ['--text-primary', '--text-secondary', '--text-muted', '--border-subtle'] as const;
const TEXT_ON_LIGHT: Record<string, string> = {
  '--text-primary': '#1C1C1E',
  '--text-secondary': '#3A3A3C',
  '--text-muted': '#636366',
  '--border-subtle': 'rgba(60, 60, 67, 0.20)',
};
const TEXT_ON_DARK: Record<string, string> = {
  '--text-primary': '#F5F0E8',
  '--text-secondary': 'rgba(245, 240, 232, 0.45)',
  '--text-muted': 'rgba(245, 240, 232, 0.25)',
  '--border-subtle': 'rgba(255, 255, 255, 0.06)',
};

/**
 * The ink of a word written ON the accent fill (`--text-on-accent`): the
 * « principal » tag on Profile, the ✓ of every chosen tile, primary buttons.
 * Each theme sets its own for its own accent (white on the violet, near-black
 * on Tokyo Night's light blue, globals.css), and a picked accent kept the
 * theme's: white on a yellow pick read about 1.5:1 (second pass, 2026-11-14).
 * A picked accent brings the one of these two inks that contrasts more with
 * it. White and black because the better of the two reads at 4.58:1 at least
 * on ANY colour (the worst is a mid-grey near #777); a softer near-black such
 * as #1C1C1E leaves those greys near 4.1:1.
 */
const INK_ON_DARK_ACCENT = '#FFFFFF';
const INK_ON_LIGHT_ACCENT = '#000000';

/** WCAG relative luminance of a hex colour, 0–1. */
function relativeLuminance(hex: string): number {
  const linear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio of two hex colours, 1–21. */
function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The ink that reads best on this accent. */
function inkOnAccent(accent: string): string {
  return contrastRatio(accent, INK_ON_LIGHT_ACCENT) > contrastRatio(accent, INK_ON_DARK_ACCENT)
    ? INK_ON_LIGHT_ACCENT
    : INK_ON_DARK_ACCENT;
}

// ── Apply ────────────────────────────────────────────────────────────────────────
function buildActiveVars(prefs: WidgetStylePrefs): { border: string; shadow: string } {
  const [r, g, b] = hexToRgb(prefs.activeColor);
  const t = Math.max(0, Math.min(1, prefs.activeIntensity / 100));

  // Intensity maps directly to the outline opacity (so "6%" = 0.06 border).
  // The glow only ramps in past a low threshold, keeping subtle settings flat
  // (just a thin border, no halo).
  const borderA = +t.toFixed(3);
  const glow = Math.max(0, (t - 0.12) / 0.88); // 0 until 12%, → 1 at 100%
  const ringA = +(glow * 0.55).toFixed(3);
  const haloA = +(glow * 0.30).toFixed(3);
  const haloW = Math.round(glow * 42);

  const isLight = themeBase(activeTheme()) === 'light';
  const drop = isLight
    ? '0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(0,0,0,0.10)'
    : '0 8px 32px rgba(0,0,0,0.6)';

  return {
    border: `rgba(${r},${g},${b},${borderA})`,
    shadow: `0 0 0 1px rgba(${r},${g},${b},${ringA}), ${drop}, 0 0 ${haloW}px rgba(${r},${g},${b},${haloA})`,
  };
}

/** Writes the palette onto the root as CSS variables (exported for its test). */
export function applyWidgetStyle(prefs: WidgetStylePrefs): void {
  const root = document.documentElement.style;
  const { border, shadow } = buildActiveVars(prefs);
  root.setProperty('--widget-active-border', border);
  root.setProperty('--widget-active-shadow', shadow);

  if (prefs.panelColor) {
    const [r, g, b] = hexToRgb(prefs.panelColor);
    // Opaque, like the baseline: a chosen body colour is shown as chosen, and
    // nothing of the board behind bleeds through it.
    root.setProperty('--bg-panel', `rgb(${r},${g},${b})`);
    // Derive a legible text/border palette from the body colour's luminance so
    // the override never leaves pale text on a light body (or vice-versa).
    const palette = isLightColor(prefs.panelColor) ? TEXT_ON_LIGHT : TEXT_ON_DARK;
    for (const [k, v] of Object.entries(palette)) root.setProperty(k, v);
  } else {
    root.removeProperty('--bg-panel');
    for (const k of SURFACE_TEXT_VARS) root.removeProperty(k);
  }

  // Title bar — opaque on purpose. The baseline is a translucent wash over the
  // body, which is exactly why a custom body colour made the bar look "not
  // customisable": it was tinting through. A chosen colour is shown as chosen.
  if (prefs.headerColor) {
    const [r, g, b] = hexToRgb(prefs.headerColor);
    root.setProperty('--widget-header-bg', `rgb(${r},${g},${b})`);
  } else {
    root.removeProperty('--widget-header-bg');
  }

  // Canvas base. Fully opaque: the background LAYERS draw over it, so any alpha
  // here would let the desktop show through the whole app.
  if (prefs.voidColor) {
    const [r, g, b] = hexToRgb(prefs.voidColor);
    root.setProperty('--bg-void', `rgb(${r},${g},${b})`);
    // The particle backdrop (a brain, a face) paints its own ground over the board: it follows.
    root.setProperty('--brain-ground', prefs.voidColor);
  } else {
    root.removeProperty('--bg-void');
    root.removeProperty('--brain-ground');
  }

  // App-wide accent. Saved per theme like every other colour here: an accent
  // picked to carry against black is not the one that carries against paper.
  if (prefs.accentColor) {
    const [r, g, b] = hexToRgb(prefs.accentColor);
    root.setProperty('--accent-violet', `rgb(${r},${g},${b})`);
    // The words written on the accent follow it (inkOnAccent).
    root.setProperty('--text-on-accent', inkOnAccent(prefs.accentColor));
  } else {
    // The theme's accent comes back with the theme's own ink.
    root.removeProperty('--accent-violet');
    root.removeProperty('--text-on-accent');
  }
}

/** Remove all inline overrides so the CSS baseline governs again. */
function clearWidgetStyle(): void {
  const root = document.documentElement.style;
  root.removeProperty('--widget-active-border');
  root.removeProperty('--widget-active-shadow');
  root.removeProperty('--bg-panel');
  root.removeProperty('--widget-header-bg');
  root.removeProperty('--bg-void');
  root.removeProperty('--brain-ground');
  root.removeProperty('--accent-violet');
  root.removeProperty('--text-on-accent');
  for (const k of SURFACE_TEXT_VARS) root.removeProperty(k);
}

/**
 * Paint the active theme's colours, or strip every override if it has none.
 *
 * ⚠️ The `else` is the fix, not a tidy-up. The observer below used to re-apply
 * on a theme flip but never clear, so switching to a theme with no colours of
 * its own left the previous theme's inline overrides sitting on <html> — which
 * is precisely how a dark palette followed the user into daylight. Inline styles
 * outrank the stylesheet, so nothing downstream could undo them.
 */
function syncToActiveTheme(): void {
  if (hasSavedPrefs()) applyWidgetStyle(readPrefs());
  else clearWidgetStyle();
}

// ── Module-load: apply saved prefs before first paint + keep in sync on theme ──────
if (typeof document !== 'undefined') {
  syncToActiveTheme();

  // The theme attribute flipping means a different palette entirely — and the
  // drop-shadow depends on it too.
  const obs = new MutationObserver(syncToActiveTheme);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

// ── Hook ───────────────────────────────────────────────────────────────────────
export function useWidgetStyle() {
  const [prefs, setPrefs] = useState<WidgetStylePrefs>(() => readPrefs());
  /** Which theme these colours belong to — the Appearance page names it. */
  const [theme, setTheme] = useState<ThemeId>(activeTheme);

  // Cross-window (storage) + same-window (custom event) sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY) {
        setPrefs(readPrefs());
        syncToActiveTheme();
      }
    };
    const onLocal = () => setPrefs(readPrefs());
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, onLocal);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, onLocal);
    };
  }, []);

  // Follow the theme: the swatches must show the palette of the theme now on
  // screen, or the user edits dark while looking at light.
  useEffect(() => {
    const obs = new MutationObserver(() => {
      setTheme(activeTheme());
      setPrefs(readPrefs());
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  const commit = useCallback((next: WidgetStylePrefs) => {
    setPrefs(next);
    applyWidgetStyle(next);
    // Merge into the store so the OTHER theme's colours survive this write.
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ ...readStore(), [activeTheme()]: next }));
    } catch (err) {
      console.warn('[useWidgetStyle] failed to persist widget-style palette:', err);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const setActiveColor = useCallback((c: string) => commit({ ...readPrefs(), activeColor: c }), [commit]);
  const setActiveIntensity = useCallback((n: number) => commit({ ...readPrefs(), activeIntensity: n }), [commit]);
  const setPanelColor = useCallback((c: string | null) => commit({ ...readPrefs(), panelColor: c }), [commit]);
  const setHeaderColor = useCallback((c: string | null) => commit({ ...readPrefs(), headerColor: c }), [commit]);
  const setVoidColor = useCallback((c: string | null) => commit({ ...readPrefs(), voidColor: c }), [commit]);
  const setAccentColor = useCallback((c: string | null) => commit({ ...readPrefs(), accentColor: c }), [commit]);

  /** Derive the whole family from one colour (see harmonizeFrom). */
  const harmonize = useCallback(
    (body: string) => commit({ ...readPrefs(), ...harmonizeFrom(body) }),
    [commit],
  );

  /** Reset THIS theme only — the other one is not the user's problem right now. */
  const reset = useCallback(() => {
    setPrefs({ ...DEFAULT_WIDGET_STYLE });
    clearWidgetStyle();
    try {
      const rest = readStore();
      delete rest[activeTheme()];
      // Drop the key entirely once nothing is left, so `hasSavedPrefs` stays
      // honest and no empty husk lingers in storage.
      if (Object.keys(rest).length === 0) localStorage.removeItem(LS_KEY);
      else localStorage.setItem(LS_KEY, JSON.stringify(rest));
    } catch (err) {
      console.warn('[useWidgetStyle] failed to persist reset widget-style store:', err);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  /**
   * Reset EVERY theme's colours: the Appearance page's « Reset all », whose
   * question promises « the colors ». The store goes whole, the inline
   * overrides with it, and every reader hears it (other windows through the
   * storage event). Second pass, 2026-11-14: the page removed the store by a
   * copy of LS_KEY, which a renamed key would have left behind in silence.
   */
  const resetAll = useCallback(() => {
    setPrefs({ ...DEFAULT_WIDGET_STYLE });
    clearWidgetStyle();
    try {
      localStorage.removeItem(LS_KEY);
    } catch (err) {
      console.warn('[useWidgetStyle] failed to clear every theme\'s widget-style palette:', err);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { prefs, theme, setActiveColor, setActiveIntensity, setPanelColor, setHeaderColor, setVoidColor, setAccentColor, harmonize, reset, resetAll };
}
