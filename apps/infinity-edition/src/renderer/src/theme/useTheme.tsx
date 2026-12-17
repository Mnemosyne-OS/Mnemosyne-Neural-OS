// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTheme.tsx — Global theme management hook for Mnemosyne OS
 *
 * Manages theme switching (dark / light / Tokyo Night / Glass / HUD) without a React Context Provider.
 * The selected theme is persisted to localStorage under 'mnemo_theme'
 * and applied as a data-theme attribute on the <html> element,
 * which drives the CSS custom property overrides in globals.css.
 *
 * Subscribes to storage events so multiple windows stay in sync.
 *
 * Usage:
 *   const { theme, setTheme } = useTheme();
 */

import { useState, useEffect, useCallback } from 'react';

// ── Types ──────────────────────────────────────────────────────────────────────
/** Every theme the app can paint, as stored and as set on <html data-theme>. */
export type ThemeId = 'dark' | 'light' | 'tokyo-night' | 'glass' | 'hud';

/**
 * The two grounds every theme is drawn on. A theme is a palette over one of
 * them: code that only needs "is the ground dark?" (the cartridge contract,
 * shadows, the onboarding orb) reads the base, never the theme's name, so a
 * theme added later needs no change there.
 */
export type ThemeBase = 'dark' | 'light';

/**
 * A theme the picker offers. Its name is not here: Settings › Appearance reads
 * it in the reader's language (appearanceLabels.themeNames).
 */
export interface ThemeOption {
  id: ThemeId;
  base: ThemeBase;
}

/** Every theme the picker offers, by id. */
export const THEMES: Record<ThemeId, ThemeOption> = {
  dark: {
    id: 'dark',
    base: 'dark',
  },
  light: {
    id: 'light',
    base: 'light',
  },
  // Palette ported from Tokyo Night by Enkia (MIT), see its block in globals.css.
  'tokyo-night': {
    id: 'tokyo-night',
    base: 'dark',
  },
  glass: {
    id: 'glass',
    base: 'dark',
  },
  // The house HUD of the cartridges (Lab 3D, Repo Discovery) as an app theme:
  // night ground, cyan lines, green for what is chosen, lit corner brackets on
  // the window shells. See its block in globals.css.
  hud: {
    id: 'hud',
    base: 'dark',
  },
};

/** True when a stored or painted value names a theme this build knows. */
export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEMES, value);
}

/** The ground a theme is drawn on. */
export function themeBase(theme: ThemeId): ThemeBase {
  return THEMES[theme].base;
}

/**
 * The ground currently painted on <html>. What cartridges receive as `theme`:
 * their SDK speaks dark | light, and the palette itself reaches them through
 * the design tokens (designTokens.ts).
 */
export function paintedThemeBase(): ThemeBase {
  const painted = document.documentElement.getAttribute('data-theme');
  return isThemeId(painted) ? themeBase(painted) : 'dark';
}

// ── Persistence ────────────────────────────────────────────────────────────────
const LS_KEY = 'mnemo_theme';
// The onboarding welcome step used to persist under this key; migrate on read.
const LEGACY_LS_KEY = 'mnemo:theme';

function readTheme(): ThemeId {
  try {
    const v = localStorage.getItem(LS_KEY);
    if (isThemeId(v)) return v;
    // The legacy key only ever held these two: it predates every other theme.
    const legacy = localStorage.getItem(LEGACY_LS_KEY);
    if (legacy === 'light' || legacy === 'dark') {
      localStorage.setItem(LS_KEY, legacy);
      localStorage.removeItem(LEGACY_LS_KEY);
      return legacy;
    }
  } catch (err) {
    console.warn('[useTheme] failed to read theme preference:', err);
  }
  return 'dark';
}

function applyTheme(theme: ThemeId): void {
  document.documentElement.setAttribute('data-theme', theme);
}

/** Current persisted theme. Safe to call outside React. */
export function getStoredTheme(): ThemeId {
  return readTheme();
}

/** Apply a theme and persist it. Safe to call outside React (onboarding). */
export function setGlobalTheme(theme: ThemeId): void {
  applyTheme(theme);
  try {
    localStorage.setItem(LS_KEY, theme);
  } catch (err) {
    console.warn('[useTheme] failed to persist theme preference:', err);
  }
}

/**
 * Apply the persisted theme to <html>. Must be called from the renderer entry
 * point: this module is otherwise only imported by the lazy-loaded Appearance
 * settings page, so a module-load side effect would not run until that chunk
 * loads — the app would boot dark and flip when Settings → Appearance opens.
 */
export function applyStoredTheme(): void {
  applyTheme(readTheme());
}

// ── Hook ───────────────────────────────────────────────────────────────────────
/** The persisted theme and its setter, kept in sync across windows. */
export function useTheme() {
  const [theme, setThemeState] = useState<ThemeId>(readTheme);

  // Sync when localStorage changes (e.g. other windows)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY && isThemeId(e.newValue)) {
        setThemeState(e.newValue);
        applyTheme(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setTheme = useCallback((t: ThemeId) => {
    setGlobalTheme(t);
    setThemeState(t);
  }, []);

  return { theme, setTheme };
}
