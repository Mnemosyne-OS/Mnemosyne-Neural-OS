// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppearanceSettings.test.tsx — the page mounts in four tabs, each tab shows
 * its own cards only, and the names it shows are translated.
 *
 * The page printed the data modules' English labels (« Dark Void »,
 * « Grid », « Lucide Color ») in every language. They now come from
 * appearanceLabels; the guard here is that none of those English labels is
 * on screen, since the i18n completeness test only proves a key exists.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import AppearanceSettings from './AppearanceSettings';
import { DEFAULT_DOCK_LENS_PREFS, DOCK_LENS_PREFS_KEY, getDockLensPrefs, reloadDockLensPrefs, setDockLensPrefs } from '../../shell/nav/dockLensPrefs';

afterEach(() => { cleanup(); localStorage.clear(); });

const panel = (id: string) => document.getElementById(`appearance-panel-${id}`);

describe('AppearanceSettings', () => {
  it('mounts four tabs, and a tab shows its own panel only', () => {
    render(<AppearanceSettings />);

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(tab => tab.textContent)).toEqual(['Style', 'Background', 'Board', 'Performance']);
    expect(panel('style')).not.toHaveAttribute('hidden');
    expect(panel('board')).toHaveAttribute('hidden');

    fireEvent.click(tabs[2]!);
    expect(panel('board')).not.toHaveAttribute('hidden');
    expect(panel('style')).toHaveAttribute('hidden');
    expect(screen.getByRole('region', { name: 'Decor' })).toBeInTheDocument();
    // Mounted while hidden: a hidden tab's cards are still in the document
    // (role queries skip hidden nodes unless asked).
    expect(screen.queryByRole('region', { name: 'Graphics card' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Graphics card', hidden: true })).toBeInTheDocument();
  });

  it('shows translated names, never the data modules\' English labels', () => {
    render(<AppearanceSettings />);

    expect(screen.getByRole('button', { name: /^dark$/i })).toBeInTheDocument();
    // Each theme card under its own name, once: a card wired to another theme's
    // key would show that name twice and its own never.
    for (const name of [/^light$/i, /^tokyo night$/i, /^glass$/i, /^hud$/i]) {
      expect(screen.getAllByRole('button', { name }), String(name)).toHaveLength(1);
    }
    expect(screen.getByText('Lucide color')).toBeInTheDocument();
    expect(screen.getByText('Squares and glow')).toBeInTheDocument();
    for (const english of ['Dark Void', 'iOS Light', 'Lucide Color', 'Ruled damier + glow', 'Your own image']) {
      expect(screen.queryByText(english)).not.toBeInTheDocument();
    }
  });

  it('draws each theme card with its own theme, whatever theme the page is in', () => {
    // The preview is scoped by data-theme to the theme it pictures; without it
    // every card would show the theme on screen four times.
    render(<AppearanceSettings />);
    for (const id of ['dark', 'light', 'tokyo-night', 'glass', 'hud']) {
      expect(document.querySelector(`#appearance-panel-style [data-theme="${id}"]`), id).not.toBeNull();
    }
  });

  it('marks the chosen theme with the accent and a ✓, and no other (chosen-state-invisible)', () => {
    // The chosen card differed by a 1.5 px violet border on a near-identical
    // fill, with no mark: in the dark theme it read as unchosen.
    render(<AppearanceSettings />);
    const cards = within(screen.getByRole('region', { name: 'Theme' })).getAllByRole('button');
    const chosen = cards.filter(card => card.getAttribute('aria-pressed') === 'true');
    expect(chosen).toHaveLength(1);
    expect(chosen[0]?.querySelector('[data-chosen-mark]')).not.toBeNull();
    expect(chosen[0]?.getAttribute('style')).toContain('var(--accent-soft)');
    for (const card of cards.filter(c => c !== chosen[0])) {
      expect(card.querySelector('[data-chosen-mark]')).toBeNull();
    }
  });

  it('puts « Menu effect » and the icon position in the Icons card of the Style tab (doc 59 §8.1, §8.3)', () => {
    render(<AppearanceSettings />);
    const preview = screen.getByTestId('dock-lens-preview');
    expect(preview.closest('[role="tabpanel"]')?.id).toBe('appearance-panel-style');
    // In the same card as the packs, not a card of its own.
    const packCard = screen.getByTestId('dock-align-center').closest('section');
    expect(packCard?.contains(preview)).toBe(true);
    expect(packCard?.textContent).toContain('Lucide');
    expect(screen.getByTestId('dock-align-center').closest('[role="tabpanel"]')?.id).toBe('appearance-panel-style');
  });

  it('opens the reset confirmation from the page header', () => {
    render(<AppearanceSettings />);

    fireEvent.click(screen.getByRole('button', { name: 'Reset appearance' }));
    expect(screen.getByRole('dialog', { name: 'Reset appearance' })).toBeInTheDocument();
  });

  /**
   * The endless board is the standard and the reset never touches it
   * (doc 59 §6.12, field 2026-10-26: a « reset the colours » locked the board,
   * and the zoom, the pan and every parked window went with the theme).
   */
  describe('the reset leaves the endless board alone', () => {
    const resetEverything = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset appearance' }));
      fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
      // The modal closed: the reset ran, it did not bail.
      expect(screen.queryByRole('dialog', { name: 'Reset appearance' })).not.toBeInTheDocument();
    };

    it('keeps an unlocked board unlocked', () => {
      localStorage.setItem('mnemo_canvas_unlocked', 'on');
      render(<AppearanceSettings />);
      resetEverything();
      expect(localStorage.getItem('mnemo_canvas_unlocked')).toBe('on');
    });

    it('writes nothing about the board when no choice was made', () => {
      render(<AppearanceSettings />);
      resetEverything();
      expect(localStorage.getItem('mnemo_canvas_unlocked')).toBeNull();
    });

    it('still resets what it names: the rail side and the window-fit switch', () => {
      localStorage.setItem('mnemo_widget_viewport_cap', 'on');
      render(<AppearanceSettings />);
      resetEverything();
      expect(localStorage.getItem('mnemo_widget_viewport_cap')).toBe('off');
    });

    it('puts the menu effect back to the magnify, no blur, no halo (doc 59 §8.1)', () => {
      reloadDockLensPrefs();
      setDockLensPrefs({ motion: 'elastic', blur: true, halo: true, align: 'center' });
      render(<AppearanceSettings />);
      resetEverything();
      expect(getDockLensPrefs()).toEqual(DEFAULT_DOCK_LENS_PREFS);
      expect(JSON.parse(localStorage.getItem(DOCK_LENS_PREFS_KEY) ?? '{}')).toEqual(DEFAULT_DOCK_LENS_PREFS);
    });

    it('turns every background layer off but the grid, Physics included', () => {
      // Second pass, 2026-11-14: the reset walked a hand-written list of
      // layers that had left Physics out, so the MuJoCo scene stayed on the
      // board after a question that promises « the background ».
      localStorage.setItem('mnemo_background', JSON.stringify(['grid', 'physics', 'neural']));
      render(<AppearanceSettings />);
      resetEverything();
      expect(JSON.parse(localStorage.getItem('mnemo_background') ?? 'null')).toEqual(['grid']);
    });

    it('clears the colours of every theme, not only the one painted (reset-all-keeps-other-theme-colors)', () => {
      // The hook's reset clears the painted theme only, and the reset paints
      // dark first: the light theme's colours came back with the light theme.
      const tuned = { activeColor: '#C8CCD4', activeIntensity: 6, panelColor: '#FF0000', headerColor: null, voidColor: null, accentColor: '#00FF00' };
      localStorage.setItem('mnemo_widget_style', JSON.stringify({ dark: tuned, light: tuned, hud: tuned }));
      render(<AppearanceSettings />);
      resetEverything();
      expect(localStorage.getItem('mnemo_widget_style')).toBeNull();
    });
  });

  it('draws the reset confirmation in the danger colours, text on a tint (reset-all-button-unreadable)', () => {
    // It painted --accent-danger-text as its background and --accent-danger-hover
    // as its text: red on red, about 1.05:1 in the light theme.
    render(<AppearanceSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset appearance' }));

    const style = screen.getByRole('button', { name: 'Reset all' }).getAttribute('style') ?? '';
    expect(style).toContain('var(--accent-danger-bg)');
    expect(style).toContain('color: var(--accent-danger-text)');
    expect(style).not.toContain('--accent-danger-hover');
  });

  it('names the window colour « Window header », apart from the board\'s « Title bar » card (two-title-bars)', () => {
    render(<AppearanceSettings />);
    // The colour of each window's header, on the Style tab.
    expect(screen.getByRole('checkbox', { name: 'Window header' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Title bar' })).not.toBeInTheDocument();
    // The app's top bar keeps its card on the Board tab.
    expect(screen.getByRole('region', { name: 'Title bar', hidden: true })).toBeInTheDocument();
  });

  /**
   * 2026-11-14, accent-behind-checkbox: the accent swatch hid behind a
   * « Custom accent » box, next to a « Preview » pill that looked like a
   * button. The swatch now shows the colour in force from the start.
   */
  describe('the accent colour', () => {
    it('offers its swatch at once, and a pick sets the override for this theme', () => {
      render(<AppearanceSettings />);
      const swatch = screen.getByLabelText('Accent color');
      expect(swatch).toHaveAttribute('type', 'color');
      // « Preview » is left on the window picture only, not as a pill by the swatch.
      expect(screen.getAllByText('Preview')).toHaveLength(1);

      fireEvent.change(swatch, { target: { value: '#123456' } });

      expect(localStorage.getItem('mnemo_widget_style')).toContain('#123456');
    });

    it('hands the colour back to the theme from « Theme color », shown only over a picked colour', () => {
      render(<AppearanceSettings />);
      expect(screen.queryByRole('button', { name: 'Theme color' })).not.toBeInTheDocument();

      fireEvent.change(screen.getByLabelText('Accent color'), { target: { value: '#123456' } });
      fireEvent.click(screen.getByRole('button', { name: 'Theme color' }));

      expect(localStorage.getItem('mnemo_widget_style') ?? '').not.toContain('#123456');
      expect(screen.queryByRole('button', { name: 'Theme color' })).not.toBeInTheDocument();
    });
  });
});
