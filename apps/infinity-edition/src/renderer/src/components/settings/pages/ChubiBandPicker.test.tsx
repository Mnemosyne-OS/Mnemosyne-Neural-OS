// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ChubiBandPicker from './ChubiBandPicker';
import { CHUBI_BAND_KEY, readChubiBand, resetChubiBand } from '../../../lib/chubiBand';

// The test setup's 2D context is a partial stub (no ellipse): the drawing itself is chubiDraw's business.
const drawn = vi.hoisted(() => [] as string[]);
vi.mock('../../canvas/mascots/chubiDraw', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../canvas/mascots/chubiDraw')>();
  return { ...real, drawChubi: (...args: Parameters<typeof real.drawChubi>) => { drawn.push(args[1].id); } };
});

beforeEach(() => {
  window.localStorage.removeItem(CHUBI_BAND_KEY);
  resetChubiBand();
  drawn.length = 0;
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => cleanup());

describe('ChubiBandPicker', () => {
  it('shows the three named chubi and random, all ticked by default', () => {
    render(<ChubiBandPicker />);
    for (const m of ['chubi', 'one', 'chuba', 'random']) {
      expect(screen.getByTestId(`chubi-band-${m}`).getAttribute('aria-checked')).toBe('true');
    }
    expect(screen.getByText('One')).toBeTruthy();
    // Each named chubi is drawn on its tile.
    expect([...drawn].sort()).toEqual(['chuba', 'chubi', 'one']);
  });

  it('a click unticks a member and stores the band', () => {
    render(<ChubiBandPicker />);
    fireEvent.click(screen.getByTestId('chubi-band-random'));
    expect(screen.getByTestId('chubi-band-random').getAttribute('aria-checked')).toBe('false');
    expect(readChubiBand()).toEqual(['chubi', 'one', 'chuba']);
    expect(JSON.parse(window.localStorage.getItem(CHUBI_BAND_KEY) ?? '[]')).toEqual(['chubi', 'one', 'chuba']);
  });
});
