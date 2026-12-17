// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The gallery's contact sheet. Its one hard constraint is memory: a far view
 * made of decoded bitmaps is the only one that could cost tens of megabytes, so
 * these tests pin down that it draws what the gallery already holds, asks that
 * same gallery for the next page instead of fetching one itself, and never
 * reaches for a picture whose bytes were evicted.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ImageGalleryFar, { type FarThumb, type FarVault } from './ImageGalleryFar';

const t = (key: string) => key;

const thumb = (id: number, url: string | null = `data:image/png;base64,AAA${id}`, filePath: string | null = `C:/p/${id}.jpg`): FarThumb =>
  ({ id, url, filePath, fileName: `${id}.jpg` });

const vault = (id: string, name: string, count = 10): FarVault => ({ workspaceId: id, name, count });

const base = {
  total: 0,
  vaults: [vault('w1', 'Photos')] as FarVault[] | null,
  selectedVaultId: 'w1' as string | null,
  onSelectVault: () => {},
  thumbs: [] as FarThumb[],
  onOpen: () => {},
  onNeedMore: () => {},
  loading: false,
  pendingNew: 0,
  t,
};

describe('ImageGalleryFar', () => {
  it('waits rather than claiming an empty gallery', () => {
    const { container } = render(<ImageGalleryFar {...base} total={null} vaults={null} />);
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('theia.gallery.empty')).toBeNull();
    expect(container.querySelector('.mnemo-spin')).toBeTruthy();
  });

  it('says the vault is empty once it knows', () => {
    render(<ImageGalleryFar {...base} />);
    expect(screen.getByText('theia.gallery.empty')).toBeTruthy();
  });

  it('shows the real total, and every picture it was handed', () => {
    const thumbs = Array.from({ length: 40 }, (_, i) => thumb(i));
    const { container } = render(<ImageGalleryFar {...base} total={1240} thumbs={thumbs} />);
    expect(screen.getByText('1240')).toBeTruthy();
    expect(screen.getByText('Photos')).toBeTruthy();
    // Every picture the gallery holds, not a sample: the sheet scrolls, and
    // what bounds memory is the gallery's own eviction, not a cap here.
    expect(container.querySelectorAll('img')).toHaveLength(40);
  });

  it('draws an empty frame for a thumbnail the gallery already dropped', () => {
    // Never a re-fetch: those bytes are exactly what this view refuses to spend.
    render(<ImageGalleryFar {...base} total={3} thumbs={[thumb(1), thumb(2, null), thumb(3)]} />);
    expect(document.querySelectorAll('img')).toHaveLength(2);
  });

  it('surfaces an ingestion in progress', () => {
    render(<ImageGalleryFar {...base} total={5} thumbs={[thumb(1)]} pendingNew={12} />);
    expect(screen.getByText('theia.gallery.incoming')).toBeTruthy();
  });

  it('stays quiet when nothing is being ingested', () => {
    render(<ImageGalleryFar {...base} total={5} thumbs={[thumb(1)]} />);
    expect(screen.queryByText('theia.gallery.incoming')).toBeNull();
  });

  it('asks for the next page when the sheet is scrolled to the end', () => {
    const onNeedMore = vi.fn();
    render(<ImageGalleryFar {...base} total={200} thumbs={[thumb(1)]} onNeedMore={onNeedMore} />);
    const sheet = screen.getByTestId('gallery-far-sheet');
    Object.defineProperty(sheet, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(sheet, 'clientHeight', { value: 500, configurable: true });
    sheet.scrollTop = 100;
    fireEvent.scroll(sheet);
    expect(onNeedMore).not.toHaveBeenCalled();

    sheet.scrollTop = 1400; // 2000 - 1400 - 500 = 100px left
    fireEvent.scroll(sheet);
    expect(onNeedMore).toHaveBeenCalled();
  });

  it('never asks twice while a page is already in flight', () => {
    const onNeedMore = vi.fn();
    render(<ImageGalleryFar {...base} total={200} thumbs={[thumb(1)]} loading onNeedMore={onNeedMore} />);
    const sheet = screen.getByTestId('gallery-far-sheet');
    Object.defineProperty(sheet, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(sheet, 'clientHeight', { value: 500, configurable: true });
    sheet.scrollTop = 1500;
    fireEvent.scroll(sheet);
    expect(onNeedMore).not.toHaveBeenCalled();
  });

  it('offers the other vaults, and says which one is showing', () => {
    const onSelectVault = vi.fn();
    render(
      <ImageGalleryFar
        {...base}
        total={12}
        thumbs={[thumb(1)]}
        vaults={[vault('w1', 'Photos', 12), vault('w2', 'Scans', 340)]}
        onSelectVault={onSelectVault}
      />,
    );
    const scans = screen.getByRole('button', { name: /Scans/ });
    expect(screen.getByRole('button', { name: /Photos/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(scans);
    expect(onSelectVault).toHaveBeenCalledWith('w2');
  });

  it('does not draw a vault row when there is only one vault', () => {
    // A single pill you cannot switch away from is decoration.
    render(<ImageGalleryFar {...base} total={12} thumbs={[thumb(1)]} />);
    expect(screen.queryByRole('button', { name: /Photos/ })).toBeNull();
  });

  it('pins the row height instead of trusting an aspect ratio', () => {
    // A grid item stretches to its row; with an auto row the cell took the
    // height of the photo inside it and object-fit blew up a vertical strip.
    // Every cell smeared. The row has to be definite.
    render(<ImageGalleryFar {...base} total={9} thumbs={[thumb(1)]} />);
    const sheet = screen.getByTestId('gallery-far-sheet');
    expect(sheet.style.gridAutoRows).toMatch(/px$/);
    const cellBox = sheet.querySelector('div') as HTMLElement;
    expect(cellBox.style.height).toBe('100%');
    expect(cellBox.style.aspectRatio).toBe('');
  });

  it('opens the viewer on a double-click, like the near view does', () => {
    const onOpen = vi.fn();
    render(<ImageGalleryFar {...base} total={2} thumbs={[thumb(7), thumb(8)]} onOpen={onOpen} />);
    const sheet = screen.getByTestId('gallery-far-sheet');
    const first = sheet.querySelector('div') as HTMLElement;
    // A single click must NOT open: at this distance the common intent is to
    // drag the window, and a click that opens a viewer would fight it.
    fireEvent.click(first);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.doubleClick(first);
    expect(onOpen).toHaveBeenCalledWith(7);
  });

  it('hands a right-click on a cell to the widget, with its id and screen point', () => {
    const onCellContextMenu = vi.fn();
    render(<ImageGalleryFar {...base} total={2} thumbs={[thumb(7), thumb(8)]} onCellContextMenu={onCellContextMenu} />);
    const cells = screen.getByTestId('gallery-far-sheet').querySelectorAll(':scope > div');
    const notCancelled = fireEvent.contextMenu(cells[1] as Element, { clientX: 300, clientY: 120 });
    expect(onCellContextMenu).toHaveBeenCalledWith(8, 300, 120);
    // The OS menu must not open on top of ours.
    expect(notCancelled).toBe(false);
  });

  describe('drag OUT onto the canvas (field: « ça s\'ancre pas dans le dashboard »)', () => {
    it('a cell with a path is draggable and carries the gallery-image payload', () => {
      render(<ImageGalleryFar {...base} total={1} thumbs={[thumb(1, 'data:image/png;base64,AAA', 'C:/vault/cat.jpg')]} />);
      const sheet = screen.getByTestId('gallery-far-sheet');
      const cell = sheet.querySelector('div') as HTMLElement;
      expect(cell.draggable).toBe(true);
      const setData = vi.fn();
      fireEvent.dragStart(cell, { dataTransfer: { setData, effectAllowed: '' } });
      const call = setData.mock.calls.find(c => c[0] === 'application/x-mnemo-images');
      expect(call).toBeTruthy();
      const refs = JSON.parse(String(call?.[1] ?? '[]')) as Array<{ filePath: string; fileName: string }>;
      expect(refs).toEqual([{ filePath: 'C:/vault/cat.jpg', fileName: '1.jpg', thumbDataUrl: 'data:image/png;base64,AAA' }]);
    });

    it('a cell with no path is not draggable', () => {
      render(<ImageGalleryFar {...base} total={1} thumbs={[thumb(1, null, null)]} />);
      const sheet = screen.getByTestId('gallery-far-sheet');
      const cell = sheet.querySelector('div') as HTMLElement;
      expect(cell.draggable).toBe(false);
    });
  });

  describe('drop-to-import, zoomed out (field: « dezoomer et clic autre part pour le poser »)', () => {
    // 🚨 THE DROP IS HANDLED NATIVELY, NOT WITH REACT'S onDrop (doc 96 §10.1):
    // a React onDrop prop here would silently never fire in the real app, so
    // these fire real 'drop'/'dragenter' DOM events rather than React's
    // synthetic dispatch, exercising the exact native listener the component
    // actually attaches.
    it('a real OS file drop calls onDropFiles with the files', () => {
      const onDropFiles = vi.fn();
      render(<ImageGalleryFar {...base} total={12} thumbs={[thumb(1)]} onDropFiles={onDropFiles} dropEnabled />);
      const root = screen.getByTestId('gallery-far');
      const file = new File([Uint8Array.from([1, 2, 3])], 'x.png', { type: 'image/png' });
      fireEvent.drop(root, { dataTransfer: { types: ['Files'], files: [file] } });
      expect(onDropFiles).toHaveBeenCalledWith([file]);
    });

    it('never calls onDropFiles when dropEnabled is false — nothing to land in', () => {
      const onDropFiles = vi.fn();
      render(<ImageGalleryFar {...base} total={12} thumbs={[thumb(1)]} onDropFiles={onDropFiles} dropEnabled={false} />);
      const root = screen.getByTestId('gallery-far');
      const file = new File([Uint8Array.from([1, 2, 3])], 'x.png', { type: 'image/png' });
      fireEvent.drop(root, { dataTransfer: { types: ['Files'], files: [file] } });
      expect(onDropFiles).not.toHaveBeenCalled();
    });

    it('shows the drop hint, naming the vault, while a file is dragged over', () => {
      render(<ImageGalleryFar {...base} total={12} thumbs={[thumb(1)]} onDropFiles={() => {}} dropEnabled />);
      const root = screen.getByTestId('gallery-far');
      fireEvent.dragEnter(root, { dataTransfer: { types: ['Files'] } });
      expect(screen.getByText('theia.gallery.dropHint')).toBeTruthy();
    });

    it('never shows the hint without a selected vault, even mid-drag', () => {
      render(<ImageGalleryFar {...base} total={12} thumbs={[thumb(1)]} selectedVaultId={null} onDropFiles={() => {}} dropEnabled />);
      const root = screen.getByTestId('gallery-far');
      fireEvent.dragEnter(root, { dataTransfer: { types: ['Files'] } });
      expect(screen.queryByText('theia.gallery.dropHint')).toBeNull();
    });

    it('is silent about the whole feature when no drag handlers are passed', () => {
      // Backward-compatible: a caller that never wires drag/drop gets a plain sheet.
      const { container } = render(<ImageGalleryFar {...base} total={12} thumbs={[thumb(1)]} />);
      const root = screen.getByTestId('gallery-far');
      const file = new File([Uint8Array.from([1, 2, 3])], 'x.png', { type: 'image/png' });
      expect(() => fireEvent.drop(root, { dataTransfer: { types: ['Files'], files: [file] } })).not.toThrow();
      expect(container.querySelector('[style*="dashed"]')).toBeNull();
    });
  });
});
