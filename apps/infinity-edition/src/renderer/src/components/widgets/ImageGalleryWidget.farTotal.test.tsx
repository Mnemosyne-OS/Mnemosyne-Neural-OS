// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageGalleryWidget.farTotal.test.tsx — the CABLE between the widget's count
 * and the contact sheet that draws it.
 *
 * `ImageGalleryFar` already separates "nobody has answered" (`total: null` →
 * « — » and a spinner) from "this vault is empty" (`0` → the empty line), and
 * its own tests pin both. What nothing exercised was the widget deciding which
 * of the two it hands over — and it got it wrong: `total` is a plain number
 * reset to 0 on every vault switch, and the guard only asked whether the vault
 * LIST had arrived. So between the census landing and the first page coming
 * back, the sheet printed a big « 0 » and « no images » for a vault whose own
 * pill said otherwise (the fabricated-value family: absent is not zero).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// The window is FAR for the whole of this file — that is the view under test.
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => true }));

class IOStub {
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}
(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = IOStub;

import ImageGalleryWidget from './ImageGalleryWidget';

const galleryVaults = vi.mocked(window.mnemo.theia.galleryVaults);
const galleryImages = vi.mocked(window.mnemo.theia.galleryImages);

const shell = {
  x: 0, y: 0, w: 760, h: 600, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as Parameters<typeof ImageGalleryWidget>[0];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  galleryVaults.mockResolvedValue({
    success: true,
    data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', count: 1240 }] },
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the gallery seen from across the board', () => {
  it('says « — » while the page is still in flight, never a 0 nobody measured', async () => {
    // The census answers; the page does not — the exact window the bug lived in.
    let releasePage: (() => void) | undefined;
    galleryImages.mockReturnValue(new Promise(resolve => {
      releasePage = () => resolve({
        success: true,
        data: { images: [], total: 1240 },
      } as unknown as Awaited<ReturnType<typeof window.mnemo.theia.galleryImages>>);
    }) as ReturnType<typeof window.mnemo.theia.galleryImages>);

    render(<ImageGalleryWidget {...shell} />);
    // The vault row is up — the list HAS arrived, which is what the old guard
    // mistook for "the count has arrived".
    await waitFor(() => expect(screen.getByTestId('gallery-far')).toBeTruthy());
    await waitFor(() => expect(screen.getAllByText('CERAMIK').length).toBeGreaterThan(0));

    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('No images in your vaults yet')).toBeNull();

    await act(async () => { releasePage?.(); });
    await waitFor(() => expect(screen.getByText('1240')).toBeTruthy());
  });

  it('goes back to « — » on a vault SWITCH, where the list was known all along', async () => {
    galleryVaults.mockResolvedValue({
      success: true,
      // Pill counts deliberately different from the page totals below: the
      // pills print their own number, and a shared value would make the
      // assertions ambiguous about WHICH number is on screen.
      data: { vaults: [
        { workspaceId: 'ceramik', name: 'CERAMIK', count: 11 },
        { workspaceId: 'photos', name: 'PHOTOS', count: 22 },
      ] },
    });
    galleryImages.mockResolvedValue({
      success: true,
      data: { images: [], total: 1240 },
    } as unknown as Awaited<ReturnType<typeof window.mnemo.theia.galleryImages>>);

    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('1240')).toBeTruthy());

    // The second vault's page hangs: the census is long since answered, so
    // only the per-vault flag can tell the sheet nobody has counted yet.
    let releasePage: (() => void) | undefined;
    galleryImages.mockReturnValue(new Promise(resolve => {
      releasePage = () => resolve({
        success: true, data: { images: [], total: 7 },
      } as unknown as Awaited<ReturnType<typeof window.mnemo.theia.galleryImages>>);
    }) as ReturnType<typeof window.mnemo.theia.galleryImages>);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /PHOTOS/ })); });
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('1240')).toBeNull();

    await act(async () => { releasePage?.(); });
    await waitFor(() => expect(screen.getByText('7')).toBeTruthy());
  });

  it('still says 0 and « empty » once the vault has actually answered zero', async () => {
    galleryImages.mockResolvedValue({
      success: true,
      data: { images: [], total: 0 },
    } as unknown as Awaited<ReturnType<typeof window.mnemo.theia.galleryImages>>);

    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('0')).toBeTruthy());
    expect(screen.getByText('No images in your vaults yet')).toBeTruthy();
  });
});
