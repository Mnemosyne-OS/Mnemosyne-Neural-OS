// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * KitStrip.test.tsx — a charter that rides must be VISIBLE while it rides.
 *
 * The strip was added because the kit lived only in the palette, and the
 * palette is closed by default: references were leaving with every paid
 * generation and nothing on screen said so.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import KitStrip from './KitStrip';
import { mockMnemo } from '../../../../../test/setup';
import type { BrandKit } from './brandKit';

const KIT: BrandKit = {
  id: 'k1',
  name: 'Mnemosyne',
  picks: [
    { filePath: 'C:\\v\\logo.png', name: 'logo.png', workspaceId: 'w1' },
    { filePath: 'C:\\v\\colors.png', name: 'colors.png', workspaceId: 'w1' },
  ],
  browse: { workspaceId: 'w1', spine: '', pinnedOnly: false },
};

const VAULTS = [{ workspaceId: 'w1', name: 'Brand' }, { workspaceId: 'w2', name: 'Photos' }];

const base: React.ComponentProps<typeof KitStrip> = {
  kit: KIT,
  vaults: VAULTS,
  charterVaultName: '',
  inspiration: null,
  onDropInspiration: () => {},
  enabled: true,
  onToggle: () => {},
  blocked: false,
  refsMax: 4,
  onOpenPalette: () => {},
};

async function mount(props: Partial<typeof base> = {}) {
  await act(async () => { render(<KitStrip {...base} {...props} />); });
}

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.stickers.fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('when there is nothing to show', () => {
  it('is absent with no kit at all', async () => {
    await mount({ kit: null });
    expect(screen.queryByTestId('kit-strip')).not.toBeInTheDocument();
  });

  it('is absent for a kit holding no pictures', async () => {
    // An empty kit is not a charter: a strip for it would claim one is applied.
    await mount({ kit: { ...KIT, picks: [] } });
    expect(screen.queryByTestId('kit-strip')).not.toBeInTheDocument();
  });
});

describe('what it shows', () => {
  it('shows the pictures themselves, not a count', async () => {
    await mount();
    await waitFor(() => expect(screen.getByAltText('logo.png')).toBeInTheDocument());
    expect(screen.getByAltText('colors.png')).toBeInTheDocument();
    expect(screen.getByText('Mnemosyne')).toBeInTheDocument();
  });

  it('stays visible when the kit is switched OFF', async () => {
    // Knowing a charter exists and is NOT applied is as useful as the reverse,
    // and it is the only way back to the switch without hunting the palette.
    await mount({ enabled: false });
    expect(screen.getByTestId('kit-strip')).toBeInTheDocument();
    expect(screen.getByText('off')).toBeInTheDocument();
  });

  it('names a reference that has moved, before anything is spent', async () => {
    // 🪤 Found at send time, this is a refusal after the prompt is written.
    // Found here, it costs nothing and names the file to fix.
    mockMnemo.stickers.fileThumb.mockImplementation((p: string) => Promise.resolve(
      p.includes('logo') ? { success: false, error: 'ENOENT' } : { success: true, data: 'data:image/png;base64,AAA' },
    ));
    await mount();
    expect(await screen.findByText(/logo\.png/)).toBeInTheDocument();
    expect(screen.queryByText(/colors\.png/)).not.toBeInTheDocument();
  });

  it('carries the refusal when the route takes no references', async () => {
    await mount({ blocked: true, refsMax: 0 });
    expect(await screen.findByText(/carries no references/i)).toBeInTheDocument();
  });

  it('says how many the route carries when the kit is simply too big', async () => {
    // Two different refusals, two different gestures: change route, or untick.
    await mount({ blocked: true, refsMax: 1 });
    expect(await screen.findByText(/more pictures than this route carries \(1\)/i)).toBeInTheDocument();
  });
});

describe('the switch', () => {
  it('turns the charter off from where it is read', async () => {
    const onToggle = vi.fn();
    await mount({ onToggle });
    fireEvent.click(screen.getByLabelText('Use it for the next image'));
    expect(onToggle).toHaveBeenCalledWith(false);
  });
});

describe('where the pictures come from', () => {
  it('names the source vault next to the kit, without opening the palette', async () => {
    // "Which vault does this draw on" was answerable only from inside the
    // palette, which is the same mistake as hiding the kit itself.
    await mount();
    expect(await screen.findByText(/Brand/)).toBeInTheDocument();
  });

  it('names BOTH when a kit spans two vaults', async () => {
    await mount({
      kit: {
        ...KIT,
        picks: [
          { filePath: 'C:\v\logo.png', name: 'logo.png', workspaceId: 'w1' },
          { filePath: 'C:\v\shot.png', name: 'shot.png', workspaceId: 'w2' },
        ],
      },
    });
    expect(await screen.findByText(/Brand, Photos/)).toBeInTheDocument();
  });

  it('says nothing rather than guessing on a kit stored before this existed', async () => {
    // 🚨 An older kit records no source. Naming the browsing vault would be a
    // guess rendered as a fact.
    await mount({
      kit: { ...KIT, picks: [{ filePath: 'C:\v\logo.png', name: 'logo.png' }] },
    });
    await screen.findByTestId('kit-strip');
    expect(screen.queryByText(/Brand/)).not.toBeInTheDocument();
  });
});

describe('the written charter', () => {
  it('appears for a kit that holds ONLY words, with no pictures at all', async () => {
    // 🪤 Keyed on pictures alone, such a kit rewrote every prompt from memory
    // with nothing on screen saying so: the same defect this strip exists to
    // fix, one step further along.
    await mount({ kit: { ...KIT, picks: [] }, charterVaultName: 'Notes' });
    expect(screen.getByTestId('kit-strip')).toBeInTheDocument();
    expect(screen.getByText(/Notes/)).toBeInTheDocument();
  });

  it('is still absent when a kit has neither pictures nor a charter', async () => {
    await mount({ kit: { ...KIT, picks: [] }, charterVaultName: '' });
    expect(screen.queryByTestId('kit-strip')).not.toBeInTheDocument();
  });

  it('does not inherit a route refusal it has no references to be refused', async () => {
    // A charter-only kit sends no picture: a route that carries none refuses
    // nothing here, and saying otherwise would block a send for no reason.
    await mount({ kit: { ...KIT, picks: [] }, charterVaultName: 'Notes', blocked: true, refsMax: 0 });
    expect(screen.queryByText(/carries no references/i)).not.toBeInTheDocument();
  });
});

describe('a picture pasted for this piece of work', () => {
  const PASTED = 'data:image/png;base64,AAA';

  it('shows itself even when there is no kit at all', async () => {
    // It feeds the next image, so it has to be visible, kit or no kit.
    await mount({ kit: { ...KIT, picks: [] }, inspiration: PASTED });
    expect(screen.getByTestId('kit-strip')).toBeInTheDocument();
    expect(screen.getByAltText('Pasted for this piece of work')).toBeInTheDocument();
  });

  it('sits apart from the kit, and can be dropped from where it is seen', async () => {
    const onDropInspiration = vi.fn();
    await mount({ inspiration: PASTED, onDropInspiration });
    fireEvent.click(screen.getByLabelText('Remove the pasted picture'));
    expect(onDropInspiration).toHaveBeenCalled();
  });

  it('is absent when nothing was pasted and no kit is on', async () => {
    await mount({ kit: { ...KIT, picks: [] }, inspiration: null });
    expect(screen.queryByTestId('kit-strip')).not.toBeInTheDocument();
  });
});

describe('a tile goes onto the board by dragging it (doc 92 §28)', () => {
  it('a readable tile carries its path; a missing one cannot be dragged', async () => {
    mockMnemo.stickers.fileThumb.mockImplementation(async (p: string) => (
      p.includes('colors') ? { success: false, error: 'ENOENT' } : { success: true, data: 'data:image/png;base64,AAA' }
    ));
    await mount();
    const tile = await screen.findByTestId('kit-tile-logo.png');
    const store = new Map<string, string>();
    fireEvent.dragStart(tile, { dataTransfer: { effectAllowed: 'none', setData: (k: string, v: string) => store.set(k, v) } });
    expect(store.get('application/x-mnemo-kit-image')).toBe(KIT.picks[0]?.filePath);
    await waitFor(() => expect(screen.getByTestId('kit-tile-colors.png').getAttribute('draggable')).toBe('false'));
  });
});
