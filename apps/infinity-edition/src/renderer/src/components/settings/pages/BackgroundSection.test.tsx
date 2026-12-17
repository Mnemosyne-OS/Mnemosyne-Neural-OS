// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundSection.test.tsx — Settings › Appearance › Background says what
 * the board really draws (2026-11-14).
 *
 * bg-light-mode-silent: the light mode strips six layers from the board, and
 * the page said so for Physics and Brain only. Neural, Infinity and the rest
 * lit their tile over a board that did not move, with no word why.
 *
 * bg-avatar-face-unremovable: a worn face is drawn in the brain layer's place
 * even with every tile off. Nothing here named it, and the Figure row it
 * overrides stayed on screen.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import BackgroundSection from './BackgroundSection';
import { LIGHT_MODE_CUT_LAYERS } from './appearance/lightModeLayers';
import { MAIN_AVATAR_ID, patchAvatar, readAvatarBook, writeAvatarBook } from '../../../theme/useAvatars';

const LAYERS = 'mnemo_background';
const PERF = 'mnemo_perf_mode';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('BackgroundSection', () => {
  describe('under light mode', () => {
    it('names every lit layer the light mode turns off, once, with the way to Performance', () => {
      localStorage.setItem(PERF, 'on');
      localStorage.setItem(LAYERS, JSON.stringify(['grid', 'neural', 'infinity']));
      const openPerformance = vi.fn();
      render(<BackgroundSection onOpenPerformance={openPerformance} />);

      const line = screen.getByRole('status');
      expect(line).toHaveTextContent('Light mode turns off: Infinity and Neural.');
      // The grid stays on the board in light mode: it is not named.
      expect(line).not.toHaveTextContent('Grid');

      fireEvent.click(screen.getByRole('button', { name: 'Performance' }));
      expect(openPerformance).toHaveBeenCalledTimes(1);
    });

    it('offers no « Play » under light mode, where the scene is off the board', () => {
      // Second pass, 2026-11-14: a click there was refused without a word, the
      // sentence under the button having left with the light-mode line.
      localStorage.setItem(PERF, 'on');
      localStorage.setItem(LAYERS, JSON.stringify(['physics']));
      render(<BackgroundSection onOpenPerformance={vi.fn()} />);

      expect(screen.getByRole('status')).toHaveTextContent('Light mode turns off: Physics.');
      expect(screen.queryByRole('button', { name: 'Play with the background' })).not.toBeInTheDocument();
    });

    it('offers « Play » again once the light mode is off', () => {
      localStorage.setItem(PERF, 'off');
      localStorage.setItem(LAYERS, JSON.stringify(['physics']));
      render(<BackgroundSection onOpenPerformance={vi.fn()} />);

      expect(screen.getByRole('button', { name: 'Play with the background' })).toBeInTheDocument();
    });

    it('says nothing when the light mode is off', () => {
      localStorage.setItem(PERF, 'off');
      localStorage.setItem(LAYERS, JSON.stringify(['grid', 'neural', 'infinity']));
      render(<BackgroundSection onOpenPerformance={vi.fn()} />);

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('cuts the very layers the board cuts (BackgroundLayer HEAVY_LAYERS)', () => {
      // The board's list is private to its file: read from the source, so a
      // layer added on one side only fails here.
      const source = readFileSync(join(__dirname, '../../canvas/BackgroundLayer.tsx'), 'utf8');
      const match = /const HEAVY_LAYERS = new Set<BackgroundId>\(\[([^\]]*)\]\)/.exec(source);
      expect(match, 'HEAVY_LAYERS not found in BackgroundLayer.tsx').not.toBeNull();
      const board = (match?.[1] ?? '').split(',').map(s => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
      expect([...LIGHT_MODE_CUT_LAYERS].sort()).toEqual(board.sort());
    });
  });

  it('marks a lit layer with the accent and a ✓, an unlit one with neither (chosen-state-invisible)', () => {
    // A lit tile was 0.07 against 0.04 of white in the dark theme: it read unlit.
    localStorage.setItem(PERF, 'off');
    localStorage.setItem(LAYERS, JSON.stringify(['grid']));
    render(<BackgroundSection onOpenPerformance={vi.fn()} />);

    const lit = screen.getAllByRole('button', { pressed: true });
    expect(lit).toHaveLength(1);
    expect(lit[0]).toHaveTextContent('Grid');
    expect(lit[0]?.querySelector('[data-chosen-mark]')).not.toBeNull();
    expect(lit[0]?.getAttribute('style')).toContain('var(--accent-soft)');
    for (const tile of screen.getAllByRole('button', { pressed: false })) {
      expect(tile.querySelector('[data-chosen-mark]')).toBeNull();
    }
  });

  describe('with a face worn on the board', () => {
    beforeEach(() => {
      writeAvatarBook(patchAvatar(readAvatarBook(), MAIN_AVATAR_ID, { name: 'Irina', face: { face: 'woman' } }));
    });

    it('says whose face the brain tile draws, and opens the Avatar Studio where it is changed', async () => {
      localStorage.setItem(PERF, 'off');
      const heard = vi.fn();
      window.addEventListener('mnemo:open-avatar-studio', heard);
      try {
        await act(async () => { render(<BackgroundSection onOpenPerformance={vi.fn()} />); });

        expect(screen.getByText('Face: Irina')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open the Avatar Studio' }));
        expect(heard).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener('mnemo:open-avatar-studio', heard);
      }
    });

    it('leaves the Figure row out of the brain options: the face sets the figure', async () => {
      localStorage.setItem(PERF, 'off');
      localStorage.setItem(LAYERS, JSON.stringify(['brain']));
      await act(async () => { render(<BackgroundSection onOpenPerformance={vi.fn()} />); });

      fireEvent.click(screen.getByRole('button', { name: 'Options' }));

      expect(screen.getByText('Quality')).toBeInTheDocument();
      expect(screen.queryByText('Figure')).not.toBeInTheDocument();
    });

    /**
     * Second pass, 2026-11-14: a worn face is drawn in the brain layer's place,
     * tile lit or not (BackgroundLayer), so that is what the light mode takes
     * off the board. The line said « Brain » under an unlit Brain tile, and
     * never named the face that left.
     */
    it('under light mode, names the worn face as what goes, not an unlit Brain tile', async () => {
      localStorage.setItem(PERF, 'on');
      localStorage.setItem(LAYERS, JSON.stringify(['grid', 'neural']));
      await act(async () => { render(<BackgroundSection onOpenPerformance={vi.fn()} />); });

      const line = screen.getByRole('status');
      expect(line).toHaveTextContent('Light mode turns off: Neural and Irina (face).');
      expect(line).not.toHaveTextContent('Brain');
    });

    it('names the face too when the Brain tile is lit: the board draws the face there', async () => {
      localStorage.setItem(PERF, 'on');
      localStorage.setItem(LAYERS, JSON.stringify(['brain']));
      await act(async () => { render(<BackgroundSection onOpenPerformance={vi.fn()} />); });

      expect(screen.getByRole('status')).toHaveTextContent('Light mode turns off: Irina (face).');
    });
  });
});
