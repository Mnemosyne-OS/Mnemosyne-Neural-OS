// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTheme.test.ts — the legacy-key migration, and the default nobody chose.
 *
 * `readTheme` (exercised here through `getStoredTheme`) had zero coverage
 * despite carrying a one-time migration: the onboarding welcome step used to
 * persist under a DIFFERENT key ('mnemo:theme'), and a first read after that
 * era must fold it into the current key ('mnemo_theme') and delete the old
 * one — silently getting this wrong either strands a chosen theme (reads back
 * as the 'dark' default forever) or leaves a stale legacy key that keeps
 * re-migrating on every read.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  getStoredTheme, setGlobalTheme, applyStoredTheme, THEMES,
  isThemeId, themeBase, paintedThemeBase, type ThemeId,
} from './useTheme';

const LS_KEY = 'mnemo_theme';
const LEGACY_LS_KEY = 'mnemo:theme';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('getStoredTheme', () => {
  it('defaults to dark when nothing was ever chosen', () => {
    expect(getStoredTheme()).toBe('dark');
  });

  it('reads back an explicitly stored theme', () => {
    localStorage.setItem(LS_KEY, 'light');
    expect(getStoredTheme()).toBe('light');
  });

  it('treats an unrecognised value as unset rather than crashing on it', () => {
    localStorage.setItem(LS_KEY, 'sepia');
    expect(getStoredTheme()).toBe('dark');
  });

  describe('legacy key migration', () => {
    it('folds a legacy-key theme into the current key, and stops carrying the old one', () => {
      localStorage.setItem(LEGACY_LS_KEY, 'light');
      expect(getStoredTheme()).toBe('light');
      // Migrated in place: the new key now holds it, the old one is gone —
      // so a second read does not need the legacy key to still answer 'light'.
      expect(localStorage.getItem(LS_KEY)).toBe('light');
      expect(localStorage.getItem(LEGACY_LS_KEY)).toBeNull();
    });

    it('the current key always wins over a leftover legacy key', () => {
      localStorage.setItem(LEGACY_LS_KEY, 'light');
      localStorage.setItem(LS_KEY, 'dark');
      expect(getStoredTheme()).toBe('dark');
      // Never touched: the legacy key is truly settings for a value that
      // already lost the race, not something to migrate on top of a real one.
      expect(localStorage.getItem(LEGACY_LS_KEY)).toBe('light');
    });

    it('an unrecognised legacy value is not migrated', () => {
      localStorage.setItem(LEGACY_LS_KEY, 'sepia');
      expect(getStoredTheme()).toBe('dark');
      expect(localStorage.getItem(LS_KEY)).toBeNull();
    });
  });

  it('stays on the default when storage itself throws', () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(getStoredTheme()).toBe('dark');
    vi.restoreAllMocks();
  });
});

describe('setGlobalTheme / applyStoredTheme', () => {
  it('applies the theme to <html> immediately', () => {
    setGlobalTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('persists so a later read (e.g. the next boot) sees it', () => {
    setGlobalTheme('light');
    expect(getStoredTheme()).toBe('light');
  });

  it('applyStoredTheme paints whatever was persisted, including the migrated legacy value', () => {
    localStorage.setItem(LEGACY_LS_KEY, 'light');
    applyStoredTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('defines every theme the picker can offer', () => {
    expect(Object.keys(THEMES).sort()).toEqual(['dark', 'glass', 'hud', 'light', 'tokyo-night']);
  });

  it('a third theme is read back after a restart, not turned into the default', () => {
    // The old guard only accepted 'dark' | 'light': a stored Tokyo Night
    // would have booted dark every time.
    setGlobalTheme('tokyo-night');
    document.documentElement.removeAttribute('data-theme');
    applyStoredTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('tokyo-night');
  });

  it('the legacy key is not a door for a theme it never held', () => {
    localStorage.setItem(LEGACY_LS_KEY, 'tokyo-night');
    expect(getStoredTheme()).toBe('dark');
    expect(localStorage.getItem(LS_KEY)).toBeNull();
  });
});

describe('every theme is painted by globals.css', () => {
  const css = readFileSync(join(__dirname, '..', 'styles', 'globals.css'), 'utf8');

  it('each theme the picker offers has its own block', () => {
    // A theme in THEMES without a block would be offered, picked, and draw the
    // dark baseline under another name.
    for (const id of Object.keys(THEMES)) {
      expect(css).toContain(`[data-theme="${id}"]`);
    }
  });

  it('Tokyo Night beats the :root blocks on <html> and still reaches a nested preview', () => {
    // A bare attribute selector ties with `:root` and wins only by its place
    // in the file; the picker's preview needs the bare one.
    expect(css).toMatch(/:root\[data-theme="tokyo-night"\],\s*\[data-theme="tokyo-night"\]\s*\{/);
  });

  it('Tokyo Night says where its palette comes from and under which licence', () => {
    expect(css).toContain('Copyright (c) 2018-present Enkia');
    expect(css).toContain('https://github.com/tokyo-night/tokyo-night-vscode-theme');
    // `/*!` survives minification, so the notice ships with the colours.
    expect(css).toMatch(/\/\*! ═+\s+THEME: TOKYO NIGHT/);
  });
});

describe('Glass — only the windows are glass', () => {
  const css = readFileSync(join(__dirname, '..', 'styles', 'globals.css'), 'utf8');
  /** The declarations of the first rule whose selector starts with `selector`. */
  const rule = (selector: string): string => {
    const at = css.indexOf(selector + ' {');
    expect(at, `no rule ${selector}`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf('}', at));
  };

  it('the root panel stays opaque: modals and menus have no blur to hide what is under them', () => {
    const glass = rule('[data-theme="glass"]');
    expect(glass).toMatch(/--bg-panel:\s*#[0-9a-f]{6};/i);
    // The glass is mixed from the panel, so a custom body colour tints it.
    expect(glass).toMatch(/--widget-panel-bg:\s*color-mix\(in srgb, var\(--bg-panel\) \d+%, transparent\);/);
    expect(glass).toMatch(/--widget-backdrop:\s*blur\(/);
  });

  it('light mode, which strips every blur, puts the window back on an opaque panel', () => {
    // Without this a weak machine (usePerfMode turns light mode on BY ITSELF)
    // gets translucent windows with no blur: the 2026-09-16 ghosting.
    expect(rule(':root[data-theme="glass"]:has(body.mnemo-perf-lite)'))
      .toMatch(/--widget-panel-bg:\s*var\(--bg-panel\);/);
  });

  it('inside a window both content grounds turn to glass, the menu ground does not', () => {
    const inWindow = rule(':root[data-theme="glass"] .mnemo-widget-panel');
    expect(inWindow).toMatch(/--bg-panel:\s*rgba\(/);
    expect(inWindow).toMatch(/--bg-void:\s*rgba\(/);
    expect(inWindow).not.toContain('--bg-menu');
  });

  it('a dialog, menu, list or tooltip raised inside a window blurs what it covers', () => {
    const raised = rule(':root[data-theme="glass"] .mnemo-widget-panel :is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"], [role="toolbar"], [role="status"])');
    expect(raised).toMatch(/backdrop-filter:\s*blur\(/);
  });

  it('a dialog raised inside a window paints the raised ground, since its nested blur cannot see the window', () => {
    const dialog = rule(':root[data-theme="glass"] .mnemo-widget-panel :is([role="dialog"], [role="alertdialog"])');
    expect(dialog).toMatch(/--bg-panel:\s*var\(--widget-raised-bg\)/);
    expect(dialog).toMatch(/--bg-void:\s*#0c0e1a/);
  });

  it('the raised ground is opaque but for a hair, mixed from the panel resolved on <html>', () => {
    // Mixed from --widget-panel-solid, never --bg-panel: inside a window
    // --bg-panel is the 4% wash, and the vault detail pane read through it.
    const glass = rule('[data-theme="glass"]');
    const m = glass.match(/--widget-raised-bg:\s*color-mix\(in srgb, var\(--widget-panel-solid\) (\d+)%, transparent\);/);
    expect(m, 'glass --widget-raised-bg').not.toBeNull();
    const pct = Number(m![1]);
    expect(pct).toBeGreaterThanOrEqual(90);
    expect(pct).toBeLessThan(100);
    // Every other theme: the solid panel itself.
    expect(css).toMatch(/--widget-raised-bg:\s*var\(--widget-panel-solid\);/);
  });

  it('light mode puts the raised ground back to fully opaque', () => {
    expect(rule(':root[data-theme="glass"]:has(body.mnemo-perf-lite)'))
      .toMatch(/--widget-raised-bg:\s*var\(--widget-panel-solid\);/);
  });

  it('names every token the picker preview reads, so a Glass card stays legible on a Light page', () => {
    // The preview is a nested [data-theme="glass"]: a token this block leaves
    // out is inherited from the page's theme, light ink on the night ground.
    const glass = rule('[data-theme="glass"]');
    for (const token of ['--bg-void', '--board-wallpaper', '--bg-panel', '--border-subtle', '--text-primary', '--text-muted', '--accent-violet', '--accent-danger', '--accent-warning-text', '--accent-success-text']) {
      expect(glass, token).toContain(`${token}:`);
    }
  });

  it('light mode puts the grounds INSIDE a window back to opaque too', () => {
    // Light mode kills the raised surfaces' blur as well: a washed popover
    // with no blur over the window's text is the ghosting, one level down.
    const inWindow = rule(':root[data-theme="glass"]:has(body.mnemo-perf-lite) .mnemo-widget-panel');
    // The opaque panel resolved on <html>: the rescoped one is the wash.
    expect(inWindow).toMatch(/--bg-panel:\s*var\(--widget-panel-solid\);/);
    expect(inWindow).toMatch(/--bg-void:\s*#[0-9a-f]{6};/i);
  });

  it('every theme names its wallpaper, so a preview never borrows the one on screen', () => {
    const selectors = [':root,\n[data-theme="dark"]', '[data-theme="light"]', '[data-theme="tokyo-night"]', '[data-theme="glass"]', '[data-theme="hud"]'];
    for (const selector of selectors) {
      expect(rule(selector)).toContain('--board-wallpaper:');
    }
  });

  it('the window tokens default to the opaque panel and no blur for every other theme', () => {
    expect(css).toMatch(/--widget-panel-bg:\s*var\(--bg-panel\);/);
    expect(css).toMatch(/--widget-panel-solid:\s*var\(--bg-panel\);/);
    expect(css).toMatch(/--widget-backdrop:\s*none;/);
  });
});

describe('HUD — the colours everywhere, the brackets on the window shells only', () => {
  const css = readFileSync(join(__dirname, '..', 'styles', 'globals.css'), 'utf8');
  /** The declarations of the first rule whose selector starts with `selector`. */
  const rule = (selector: string): string => {
    const at = css.indexOf(selector + ' {');
    expect(at, `no rule ${selector}`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf('}', at));
  };
  const BRACKETS = ':root[data-theme="hud"] .mnemo-widget-panel:not([data-widget-bare])::after';

  it('beats the :root blocks on <html> and still reaches a nested preview', () => {
    expect(css).toMatch(/:root\[data-theme="hud"\],\s*\[data-theme="hud"\]\s*\{/);
  });

  it('names every token the picker preview reads, so a HUD card stays the night on a Light page', () => {
    const hud = rule('[data-theme="hud"]');
    for (const token of ['--bg-void', '--board-wallpaper', '--bg-panel', '--border-subtle', '--text-primary', '--text-muted', '--accent-violet', '--accent-danger', '--accent-warning-text', '--accent-success-text']) {
      expect(hud, token).toContain(`${token}:`);
    }
  });

  it('keeps the panel opaque and asks for no blur: light mode has nothing to undo', () => {
    const hud = rule('[data-theme="hud"]');
    expect(hud).toMatch(/--bg-panel:\s*#[0-9a-f]{6};/i);
    expect(hud).not.toContain('--widget-panel-bg');
    expect(hud).not.toContain('--widget-backdrop');
  });

  it('what is chosen is green and its ink is dark: white on that green is unreadable', () => {
    const hud = rule('[data-theme="hud"]');
    expect(hud).toMatch(/--accent-violet:\s*#3fd68a;/);
    expect(hud).toMatch(/--text-on-accent:\s*#03130a;/);
  });

  it('squares the window shell, which reads its corner from the theme', () => {
    expect(rule('[data-theme="hud"]')).toMatch(/--widget-shell-radius:\s*0px;/);
    // Every other theme: the 14px the shell always had.
    expect(css).toMatch(/--widget-shell-radius:\s*14px;/);
    // The shell only. --widget-radius is read by the empty-desk line and the
    // scenario panel, which are not shells: squaring it squared them too.
    expect(rule('[data-theme="hud"]').replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/--widget-radius\s*:/);
    const shell = readFileSync(join(__dirname, '..', 'components', 'widgets', 'WidgetShell.tsx'), 'utf8');
    expect(shell).toContain("borderRadius: isMax ? 0 : 'var(--widget-shell-radius)'");
  });

  it('draws the brackets over the content and never takes a click', () => {
    const brackets = rule(BRACKETS);
    expect(brackets).toMatch(/pointer-events:\s*none;/);
    expect(brackets).toMatch(/position:\s*absolute;/);
    expect(brackets).toMatch(/z-index:\s*\d+;/);
    // Four corners, two strokes each.
    expect(brackets.match(/linear-gradient\(var\(--hud-c\), var\(--hud-c\)\)/g)).toHaveLength(8);
  });

  it('a chromeless window gets no brackets, the focused one gets them lit', () => {
    expect(css).not.toContain(':root[data-theme="hud"] .mnemo-widget-panel::after');
    expect(rule(':root[data-theme="hud"] .mnemo-widget-panel[data-widget-active]:not([data-widget-bare])::after'))
      .toMatch(/--hud-c:\s*var\(--hud-bracket-lit\);/);
    const shell = readFileSync(join(__dirname, '..', 'components', 'widgets', 'WidgetShell.tsx'), 'utf8');
    expect(shell).toContain("data-widget-bare={selfContained ? '' : undefined}");
    expect(shell).toContain("data-widget-active={isActive ? '' : undefined}");
  });

  it('is read back after a restart and reaches a cartridge as dark', () => {
    setGlobalTheme('hud');
    document.documentElement.removeAttribute('data-theme');
    applyStoredTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('hud');
    expect(paintedThemeBase()).toBe('dark');
  });
});

describe('themeBase / paintedThemeBase — what cartridges are told', () => {
  it('every theme is drawn on dark or light', () => {
    for (const id of Object.keys(THEMES) as ThemeId[]) {
      expect(['dark', 'light']).toContain(themeBase(id));
    }
    expect(themeBase('tokyo-night')).toBe('dark');
  });

  it('a painted Tokyo Night reaches a cartridge as dark, never as its name', () => {
    // The cartridge SDK speaks dark | light; the palette rides on the tokens.
    document.documentElement.setAttribute('data-theme', 'tokyo-night');
    expect(paintedThemeBase()).toBe('dark');
    document.documentElement.setAttribute('data-theme', 'light');
    expect(paintedThemeBase()).toBe('light');
  });

  it('an unknown or missing attribute reads as dark', () => {
    document.documentElement.setAttribute('data-theme', 'sepia');
    expect(paintedThemeBase()).toBe('dark');
    document.documentElement.removeAttribute('data-theme');
    expect(paintedThemeBase()).toBe('dark');
  });

  it('isThemeId does not accept a key inherited from Object', () => {
    expect(isThemeId('toString')).toBe(false);
    expect(isThemeId(null)).toBe(false);
    expect(isThemeId('tokyo-night')).toBe(true);
  });
});
