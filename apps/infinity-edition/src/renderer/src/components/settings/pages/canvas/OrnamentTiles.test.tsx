// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrnamentTiles.test.tsx — the canvas section as tiles.
 *
 * What the tiles owe the user: a state that is TRUE at a glance (off says off,
 * empty says none — never a zero dressed as content), one drawer at a time,
 * and a clock style that actually reaches the store the canvas reads.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import OrnamentTiles from './OrnamentTiles';
import { readOrnaments } from '../../../canvas/ornaments/useOrnaments';
import { mockMnemo } from '../../../../../../test/setup';

const LS_KEY = 'mnemo_canvas_ornaments';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); });

async function renderTiles() {
  await act(async () => { render(<OrnamentTiles />); });
}

/** The gear of one tile — by id, since the open drawer repeats its title. */
function gearOf(id: string): HTMLElement {
  const tile = document.querySelector(`[data-ornament-tile="${id}"]`) as HTMLElement;
  return within(tile).getByRole('button', { name: 'Configure' });
}

describe('OrnamentTiles', () => {
  it('shows one tile per family, and no drawer until a gear is clicked', async () => {
    await renderTiles();
    for (const title of ['Clock', 'Weather', 'World clocks', 'Photo frames', 'Stickers']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(screen.getAllByRole('button', { name: 'Configure' })).toHaveLength(5);
    expect(screen.queryByText('Digital')).not.toBeInTheDocument();
  });

  it('tells the truth at a glance: off is off, empty is none', async () => {
    await renderTiles();
    // Two families are off (clock, weather), three are empty collections.
    expect(screen.getAllByText('Off')).toHaveLength(2);
    expect(screen.getAllByText('None')).toHaveLength(3);
  });

  it('counts what is actually there', async () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      tzClocks: [{ id: 'a', tz: 'Asia/Tokyo', label: 'Tokyo', x: 1, y: 1 }],
      stickers: [
        { id: 's1', path: 'C:/a.png', x: 1, y: 1, w: 120 },
        { id: 's2', path: 'C:/b.png', x: 1, y: 1, w: 120 },
      ],
    }));
    await renderTiles();
    expect(screen.getByText('1 clocks')).toBeInTheDocument();
    expect(screen.getByText('2 stickers')).toBeInTheDocument();
  });

  it('opens ONE drawer at a time', async () => {
    await renderTiles();
    fireEvent.click(gearOf('clock'));
    expect(screen.getByRole('button', { name: 'Analog' })).toBeInTheDocument();

    fireEvent.click(gearOf('tzClocks'));
    // The clock drawer is gone, the world-clock picker is in.
    expect(screen.queryByRole('button', { name: 'Analog' })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/City, country/i)).toBeInTheDocument();
  });

  it('a second click on the same gear closes the drawer', async () => {
    await renderTiles();
    fireEvent.click(gearOf('clock'));
    fireEvent.click(gearOf('clock'));
    expect(screen.queryByRole('button', { name: 'Analog' })).not.toBeInTheDocument();
  });

  it('the clock style reaches the store the canvas reads', async () => {
    await renderTiles();
    fireEvent.click(gearOf('clock'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Analog' })); });

    expect(readOrnaments().clockStyle).toBe('analog');
    // And the tile now says so instead of "Digital".
    expect(screen.getAllByText('Analog').length).toBeGreaterThan(0);
  });

  it('the world-clock picker offers a spread of the world, with local times', async () => {
    await renderTiles();
    fireEvent.click(gearOf('tzClocks'));
    // Not "Africa/Abidjan": the empty query answers with named cities.
    expect(screen.getByTitle('Europe/Paris')).toBeInTheDocument();
    expect(screen.getByTitle('Asia/Tokyo')).toBeInTheDocument();
  });

  it('adds a world clock from the picker', async () => {
    await renderTiles();
    fireEvent.click(gearOf('tzClocks'));
    await act(async () => { fireEvent.click(screen.getByTitle('Asia/Tokyo')); });

    const clocks = readOrnaments().tzClocks;
    expect(clocks).toHaveLength(1);
    expect(clocks[0]?.tz).toBe('Asia/Tokyo');
  });

  /**
   * 2026-11-14, decor-gear-only-door: the tile was a div with no click, and
   * the drawer's only door a grey 24 px gear named in a tooltip.
   */
  describe('the doors of a tile', () => {
    const tileOf = (id: string) => document.querySelector(`[data-ornament-tile="${id}"]`) as HTMLElement;

    it('opens its drawer from its title, not only from the gear', async () => {
      await renderTiles();
      fireEvent.click(within(tileOf('clock')).getByRole('button', { name: 'Clock' }));
      expect(screen.getByRole('button', { name: 'Analog' })).toBeInTheDocument();
    });

    it('says « Add… » in words on the photo and sticker tiles, and opens the file picker', async () => {
      await renderTiles();
      await act(async () => { fireEvent.click(within(tileOf('photos')).getByRole('button', { name: 'Add a photo…' })); });
      expect(mockMnemo.dialog.selectFile).toHaveBeenCalledTimes(1);
      expect(within(tileOf('stickers')).getByRole('button', { name: 'Add a sticker…' })).toBeInTheDocument();
    });

    it('gives the weather tile with no city two words, not a path to this very page', async () => {
      localStorage.setItem(LS_KEY, JSON.stringify({ weather: { on: true, city: '' } }));
      await renderTiles();
      expect(tileOf('weather')).toHaveTextContent('City to choose');
      expect(tileOf('weather')).not.toHaveTextContent('Settings ›');
    });
  });

  /**
   * 2026-11-14, sticker-list-filenames: a sticker of the library read
   * « noto-1f525.gif » in this list; ten of them could not be told apart.
   */
  describe('the list of a picture family', () => {
    const STICKER = 'C:/stickers/noto-1f525.gif';

    it('shows each sticker as its picture, the file name in its tooltip', async () => {
      mockMnemo.stickers.fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });
      localStorage.setItem(LS_KEY, JSON.stringify({ stickers: [{ id: 's1', path: STICKER, x: 1, y: 1, w: 120 }] }));
      await renderTiles();
      await act(async () => { fireEvent.click(gearOf('stickers')); });

      const picture = await screen.findByRole('img', { name: 'noto-1f525.gif' });
      expect(picture).toHaveAttribute('src', 'data:image/png;base64,AA');
      expect(screen.queryByText('noto-1f525.gif')).not.toBeInTheDocument();
      expect(document.querySelector(`[data-ornament-item="${STICKER}"]`)).toHaveAttribute('title', STICKER);
      // The remove button is a 28 px target.
      expect(screen.getByRole('button', { name: 'Remove' }).getAttribute('style')).toContain('width: 28px');
    });

    it('keeps the file name in words when the picture cannot be read', async () => {
      mockMnemo.stickers.fileThumb.mockResolvedValue({ success: false, error: 'ENOENT' });
      localStorage.setItem(LS_KEY, JSON.stringify({ stickers: [{ id: 's1', path: STICKER, x: 1, y: 1, w: 120 }] }));
      await renderTiles();
      await act(async () => { fireEvent.click(gearOf('stickers')); });

      expect(await screen.findByText('noto-1f525.gif')).toBeInTheDocument();
      expect(screen.queryByRole('img', { name: 'noto-1f525.gif' })).not.toBeInTheDocument();
    });
  });
});
