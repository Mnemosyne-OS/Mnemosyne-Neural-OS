// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageGalleryWidget.test.tsx — the gallery (doc 86 §13).
 * What the widget owes: vault pills from the IPC, a thumb grid for the
 * selected vault, the three honest states, and a click that opens the in-app
 * viewer with the CURRENT selection as its filmstrip.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act, within } from '@testing-library/react';

// The shell needs live canvas refs — the GRID logic is what this file tests.
vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// jsdom has no IntersectionObserver; the sentinel effect needs a quiet stub.
class IOStub {
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}
(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = IOStub;

import ImageGalleryWidget from './ImageGalleryWidget';

const galleryVaults = vi.mocked(window.mnemo.theia.galleryVaults);
const galleryImages = vi.mocked(window.mnemo.theia.galleryImages);
const toVault = vi.mocked(window.mnemo.capture.toVault);

const shell = {
  x: 0, y: 0, w: 760, h: 600, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as Parameters<typeof ImageGalleryWidget>[0];

let dispatched: Array<{ paths: string[]; startIndex: number }>;
const onOpen = (e: Event): void => {
  dispatched.push((e as CustomEvent<{ paths: string[]; startIndex: number }>).detail);
};

beforeEach(() => {
  localStorage.clear();
  dispatched = [];
  window.addEventListener('mnemo:open-images', onOpen);
  galleryVaults.mockResolvedValue({
    success: true,
    data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', count: 2 }] },
  });
  galleryImages.mockResolvedValue({
    success: true,
    data: {
      images: [
        { chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: 'data:image/webp;base64,AA==', createdAt: null, rating: null, pinned: false },
        { chronicleId: 2, filePath: 'C:/p/b.jpg', fileName: 'b.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false },
      ],
      total: 2,
    },
  });
});
afterEach(() => {
  window.removeEventListener('mnemo:open-images', onOpen);
  cleanup();
  vi.clearAllMocks();
});

describe('ImageGalleryWidget', () => {
  it('lists image-holding vaults and renders the first page of thumbs', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('CERAMIK')).toBeTruthy());
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    expect(galleryImages).toHaveBeenCalledWith({ workspaceId: 'ceramik', offset: 0, limit: 48 });
  });

  it('a DOUBLE-click opens the viewer with the selection as filmstrip, at the clicked image', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('b.jpg')).toBeTruthy());
    fireEvent.doubleClick(screen.getByTitle('b.jpg'));
    expect(dispatched).toEqual([{ paths: ['C:/p/a.jpg', 'C:/p/b.jpg'], startIndex: 1 }]);
  });

  it('click selects, Ctrl toggles, and the selection toolbar counts honestly', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    fireEvent.click(screen.getByTitle('a.jpg'));
    expect(dispatched).toEqual([]); // a single click no longer opens the viewer
    expect(screen.getByText(/1 selected/i)).toBeTruthy();
    fireEvent.click(screen.getByTitle('b.jpg'), { ctrlKey: true });
    expect(screen.getByText(/2 selected/i)).toBeTruthy();
    fireEvent.click(screen.getByTitle('b.jpg'), { ctrlKey: true }); // toggle off
    expect(screen.getByText(/1 selected/i)).toBeTruthy();
  });

  it('Shift-click ranges from the anchor', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('b.jpg')).toBeTruthy());
    fireEvent.click(screen.getByTitle('a.jpg'));
    fireEvent.click(screen.getByTitle('b.jpg'), { shiftKey: true });
    expect(screen.getByText(/2 selected/i)).toBeTruthy();
  });

  it('dragging a selection carries the typed image-collection payload for the chat', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('b.jpg')).toBeTruthy());
    fireEvent.click(screen.getByTitle('a.jpg'));
    fireEvent.click(screen.getByTitle('b.jpg'), { ctrlKey: true });
    const setData = vi.fn();
    fireEvent.dragStart(screen.getByTitle('a.jpg'), { dataTransfer: { setData, effectAllowed: '' } });
    const call = setData.mock.calls.find(c => c[0] === 'application/x-mnemo-images');
    expect(call).toBeTruthy();
    const refs = JSON.parse(String(call?.[1] ?? '[]')) as Array<{ filePath: string }>;
    expect(refs.map(r => r.filePath)).toEqual(['C:/p/a.jpg', 'C:/p/b.jpg']);
  });

  it('the context menu sends the selection to the chat as an attach event', async () => {
    const attached: unknown[] = [];
    const onAttach = (e: Event): void => { attached.push((e as CustomEvent).detail); };
    window.addEventListener('mnemo:attach-images', onAttach);
    try {
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
      fireEvent.contextMenu(screen.getByTitle('a.jpg'));
      // The label lives in the toolbar AND the menu — the menu renders last.
      const sendBtns = screen.getAllByText(/send to chat/i);
      const lastSend = sendBtns[sendBtns.length - 1];
      expect(lastSend).toBeTruthy();
      if (lastSend) fireEvent.click(lastSend);
      expect(attached).toEqual([{ images: [{ filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: 'data:image/webp;base64,AA==' }] }]);
    } finally {
      window.removeEventListener('mnemo:attach-images', onAttach);
    }
  });

  it('delete asks the human through OUR panel, trashes via IPC, and only the settled rows leave', async () => {
    vi.mocked(window.mnemo.theia.galleryDelete).mockResolvedValue({
      success: true, data: { deleted: 1, failed: [] },
    });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    fireEvent.click(screen.getByTitle('a.jpg'));
    fireEvent.contextMenu(screen.getByTitle('a.jpg'));
    const [deleteBtn] = screen.getAllByText(/delete/i);
    if (deleteBtn) fireEvent.click(deleteBtn);
    // The themed confirm panel — never Chromium's native chrome.
    expect(screen.getByText(/go to the trash/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Delete', { exact: true }));
    await waitFor(() => expect(window.mnemo.theia.galleryDelete).toHaveBeenCalledWith({
      workspaceId: 'ceramik', filePaths: ['C:/p/a.jpg'],
    }));
    await waitFor(() => expect(screen.queryByTitle('a.jpg')).toBeNull());
    expect(screen.getByTitle('b.jpg')).toBeTruthy();
  });

  it('cancelling the panel deletes NOTHING', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    fireEvent.click(screen.getByTitle('a.jpg'));
    fireEvent.contextMenu(screen.getByTitle('a.jpg'));
    const [deleteBtn] = screen.getAllByText(/delete/i);
    if (deleteBtn) fireEvent.click(deleteBtn);
    expect(screen.getByText(/go to the trash/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Cancel', { exact: true }));
    expect(window.mnemo.theia.galleryDelete).not.toHaveBeenCalled();
    expect(screen.queryByText(/go to the trash/i)).toBeNull();
  });

  it('the cell wears FIVE stars: click the nth = that rating, re-click clears; the pin pins', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    const cell = screen.getByTitle('a.jpg');
    fireEvent.click(within(cell).getByTitle('3'));
    await waitFor(() => expect(window.mnemo.theia.imageMetaSet).toHaveBeenCalledWith({
      workspaceId: 'ceramik', chronicleIds: [1], patch: { rating: 3 },
    }));
    // The row patched in place — the same star now CLEARS.
    fireEvent.click(within(cell).getByTitle('3'));
    await waitFor(() => expect(window.mnemo.theia.imageMetaSet).toHaveBeenCalledWith({
      workspaceId: 'ceramik', chronicleIds: [1], patch: { rating: null },
    }));
    fireEvent.click(within(cell).getByTitle('Pin', { exact: true }));
    await waitFor(() => expect(window.mnemo.theia.imageMetaSet).toHaveBeenCalledWith({
      workspaceId: 'ceramik', chronicleIds: [1], patch: { pinned: true },
    }));
    // The quick actions never selected nor opened anything.
    expect(screen.queryByText(/1 selected/i)).toBeNull();
    expect(dispatched).toEqual([]);
  });

  it('a pending capture shows ∞ GHOST cells until the index pass lands the truth', async () => {
    const onIndexed = vi.mocked(window.mnemo.theia.onIndexed);
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:capture-pending', {
        detail: { workspaceId: 'ceramik', count: 2 },
      }));
    });
    expect(screen.getAllByTitle(/incoming/i)).toHaveLength(2);
    // The pass settles → the reload replaces the placeholders with the truth.
    galleryVaults.mockResolvedValue({
      success: true,
      data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', count: 4 }] },
    });
    const cb = onIndexed.mock.calls[0]?.[0];
    await act(async () => { cb?.({ derived: 2, spinesAssigned: 0, at: 'now' }); await Promise.resolve(); });
    await waitFor(() => expect(screen.queryByTitle(/incoming/i)).toBeNull());
  });

  it('a capture sent to ANOTHER vault greets you when you arrive — and survives the switch', async () => {
    galleryVaults.mockResolvedValue({
      success: true,
      data: { vaults: [
        { workspaceId: 'ceramik', name: 'CERAMIK', count: 2 },
        { workspaceId: 'fleurs', name: 'Fleurs', count: 3 },
      ] },
    });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:capture-pending', {
        detail: { workspaceId: 'fleurs', count: 3 },
      }));
    });
    // CERAMIK is displayed — Fleurs' wait is not its to show.
    expect(screen.queryByTitle(/incoming/i)).toBeNull();
    fireEvent.click(screen.getByText('Fleurs'));
    await waitFor(() => expect(screen.getAllByTitle(/incoming/i)).toHaveLength(3));
    // Switching away and back never erases a pending wait.
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(screen.queryByTitle(/incoming/i)).toBeNull());
    fireEvent.click(screen.getByText('Fleurs'));
    await waitFor(() => expect(screen.getAllByTitle(/incoming/i)).toHaveLength(3));
  });

  it('a vault created from the capture picker appears as a spinner GHOST pill until counted', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('CERAMIK')).toBeTruthy());
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:capture-pending', { detail: { vaultName: 'Screens' } }));
    });
    expect(screen.getByText('Screens')).toBeTruthy(); // the newborn, spinning
    // The census counts it → the ghost pill yields to the real one.
    galleryVaults.mockResolvedValue({
      success: true,
      data: { vaults: [
        { workspaceId: 'ceramik', name: 'CERAMIK', count: 2 },
        { workspaceId: 'screens', name: 'Screens', count: 1 },
      ] },
    });
    const cb = vi.mocked(window.mnemo.theia.onIndexed).mock.calls[0]?.[0];
    await act(async () => { cb?.({ derived: 1, spinesAssigned: 0, at: 'now' }); await Promise.resolve(); });
    await waitFor(() => expect(screen.getAllByText('Screens')).toHaveLength(1)); // the real pill only
  });

  it('the pinned chip and the star threshold reload with SERVER-side filters', async () => {
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    fireEvent.click(screen.getByText('Pinned', { exact: true }));
    await waitFor(() => {
      const last = galleryImages.mock.calls[galleryImages.mock.calls.length - 1]?.[0];
      expect(last).toEqual({ workspaceId: 'ceramik', offset: 0, limit: 48, pinnedOnly: true });
    });
    fireEvent.click(screen.getByTitle('≥ 3'));
    await waitFor(() => {
      const last = galleryImages.mock.calls[galleryImages.mock.calls.length - 1]?.[0];
      expect(last).toEqual({ workspaceId: 'ceramik', offset: 0, limit: 48, pinnedOnly: true, minRating: 3 });
    });
  });

  it('« Edit… » opens the edit room on the WHOLE selection', async () => {
    const opened: unknown[] = [];
    const onEdit = (e: Event): void => { opened.push((e as CustomEvent).detail); };
    window.addEventListener('mnemo:edit-images', onEdit);
    try {
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
      fireEvent.click(screen.getByTitle('a.jpg'));
      fireEvent.click(screen.getByTitle('b.jpg'), { ctrlKey: true });
      fireEvent.contextMenu(screen.getByTitle('a.jpg'));
      fireEvent.click(screen.getByText('Edit…', { exact: true }));
      expect(opened).toEqual([{
        workspaceId: 'ceramik',
        items: [
          { chronicleId: 1, fileName: 'a.jpg', filePath: 'C:/p/a.jpg' },
          { chronicleId: 2, fileName: 'b.jpg', filePath: 'C:/p/b.jpg' },
        ],
      }]);
    } finally {
      window.removeEventListener('mnemo:edit-images', onEdit);
    }
  });

  it('category pills render from the first page and clicking one FILTERS the reload', async () => {
    galleryImages.mockResolvedValue({
      success: true,
      data: {
        images: [{ chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }],
        total: 1,
        categories: [{ spine: 'DYNAMIC_IMG_TASSE', count: 5 }],
      },
    });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('cup')).toBeTruthy());
    fireEvent.click(screen.getByText('cup'));
    await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: 'ceramik', offset: 0, spine: 'DYNAMIC_IMG_TASSE' }),
    ));
    // « All » clears the filter — back to the unfiltered listing.
    fireEvent.click(screen.getByText('All', { exact: true }));
    await waitFor(() => {
      const last = galleryImages.mock.calls[galleryImages.mock.calls.length - 1]?.[0];
      expect(last).toEqual({ workspaceId: 'ceramik', offset: 0, limit: 48 });
    });
  });

  it('right-click a category pill → rename; typing an EXISTING category hints the merge', async () => {
    galleryImages.mockResolvedValue({
      success: true,
      data: {
        images: [{ chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }],
        total: 1,
        categories: [
          { spine: 'DYNAMIC_IMG_TASSE', count: 5 },
          { spine: 'DYNAMIC_IMG_MUG', count: 2 },
        ],
      },
    });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('cup')).toBeTruthy());
    fireEvent.contextMenu(screen.getByText('cup'));
    const input = screen.getByDisplayValue('cup');
    // An EXISTING category's name → the panel SAYS it will merge, with count.
    fireEvent.change(input, { target: { value: 'mug' } });
    expect(screen.getByText(/merges into « mug » \(2\)/i)).toBeTruthy();
    // A new name → plain rename, no merge hint.
    fireEvent.change(input, { target: { value: 'mugs à café' } });
    expect(screen.queryByText(/merges into/i)).toBeNull();
    fireEvent.click(screen.getByText('Apply', { exact: true }));
    await waitFor(() => expect(window.mnemo.theia.spineRename).toHaveBeenCalledWith({
      workspaceId: 'ceramik', fromSpine: 'DYNAMIC_IMG_TASSE', toLabel: 'mugs à café',
    }));
  });

  it('a translated pill: Apply on the untouched name renames nothing, the shown name of another pill merges into it (field 2026-10-21)', async () => {
    galleryImages.mockResolvedValue({
      success: true,
      data: {
        images: [{ chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }],
        total: 1,
        categories: [
          { spine: 'DYNAMIC_IMG_TASSE', count: 5 },
          { spine: 'DYNAMIC_IMG_THEIERE', count: 3 },
        ],
      },
    });
    vi.mocked(window.mnemo.theia.spineRename).mockClear();
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('cup')).toBeTruthy());
    fireEvent.contextMenu(screen.getByText('cup'));
    fireEvent.click(screen.getByText('Apply', { exact: true }));
    expect(window.mnemo.theia.spineRename).not.toHaveBeenCalled();

    fireEvent.contextMenu(screen.getByText('cup'));
    const input = screen.getByDisplayValue('cup');
    fireEvent.change(input, { target: { value: 'Teapot' } });
    expect(screen.getByText(/merges into « teapot » \(3\)/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Apply', { exact: true }));
    // Sent as the words main folds back to THEIERE, never « Teapot » (→ a new TEAPOT).
    await waitFor(() => expect(window.mnemo.theia.spineRename).toHaveBeenCalledWith({
      workspaceId: 'ceramik', fromSpine: 'DYNAMIC_IMG_TASSE', toLabel: 'theiere',
    }));
  });

  it('the timeline groups by day — today reads « Today », older days wear their date', async () => {
    galleryImages.mockResolvedValue({
      success: true,
      data: {
        images: [
          { chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: new Date().toISOString(), rating: null, pinned: false },
          { chronicleId: 2, filePath: 'C:/p/b.jpg', fileName: 'b.jpg', thumbDataUrl: null, createdAt: '2020-01-05 10:00:00', rating: null, pinned: false },
        ],
        total: 2,
      },
    });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Today')).toBeTruthy());
    expect(screen.getByText(/2020/)).toBeTruthy(); // the old batch keeps its own section
  });

  it('an index pass settling on OUR vault makes the new images appear on their own', async () => {
    const onIndexed = vi.mocked(window.mnemo.theia.onIndexed);
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
    // The pass landed one more image: the pills now count 3, the page holds it.
    galleryVaults.mockResolvedValue({
      success: true,
      data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', count: 3 }] },
    });
    galleryImages.mockResolvedValue({
      success: true,
      data: {
        images: [
          { chronicleId: 3, filePath: 'C:/p/new.jpg', fileName: 'new.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false },
          { chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false },
          { chronicleId: 2, filePath: 'C:/p/b.jpg', fileName: 'b.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false },
        ],
        total: 3,
      },
    });
    const cb = onIndexed.mock.calls[0]?.[0];
    expect(cb).toBeTruthy();
    await act(async () => { cb?.({ derived: 1, spinesAssigned: 0, at: 'now' }); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByTitle('new.jpg')).toBeTruthy());
  });

  it('the boot mount-settled push turns an early empty census into the real one', async () => {
    const onAllMounted = vi.mocked(window.mnemo.vault.onAllMounted);
    // The widget mounted mid-boot: the census is honestly incomplete.
    galleryVaults.mockResolvedValue({ success: true, data: { vaults: [] } });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText(/no images/i)).toBeTruthy());
    // The mount stream settles — the vaults exist now.
    galleryVaults.mockResolvedValue({
      success: true,
      data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', count: 2 }] },
    });
    const cb = onAllMounted.mock.calls[0]?.[0];
    expect(cb).toBeTruthy();
    await act(async () => { cb?.({ at: 'now' }); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByText('CERAMIK')).toBeTruthy());
    await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
  });

  it('the order-proof belt: a missed push still resolves via the bounded retry ladder', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      galleryVaults.mockResolvedValue({ success: true, data: { vaults: [] } });
      render(<ImageGalleryWidget {...shell} />);
      await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
      expect(screen.getByText(/no images/i)).toBeTruthy();
      galleryVaults.mockResolvedValue({
        success: true,
        data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', count: 2 }] },
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      expect(screen.getByText('CERAMIK')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('no image-holding vault → the empty state, never a blank hole', async () => {
    galleryVaults.mockResolvedValue({ success: true, data: { vaults: [] } });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText(/aucune image|no images/i)).toBeTruthy());
  });

  it('an IPC failure surfaces as the error state', async () => {
    galleryVaults.mockResolvedValue({ success: false, error: 'boom' });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('boom')).toBeTruthy());
  });

  it('one-shot add: pick folder → create vault → images-only target, one gesture', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('C:/Photos/Atelier');
    vi.mocked(window.mnemo.theia.status).mockResolvedValue({
      success: true,
      data: {
        config: { enabled: true }, engineReady: true, modelReady: true, warm: true,
        device: 'cpu', modelId: 'm', indexRunning: false, activeJob: null,
      },
    } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/infinity' });
    vi.mocked(window.mnemo.vault.create).mockResolvedValue({
      success: true, manifest: { absolutePath: 'C:/infinity/atelier', displayName: 'Atelier' },
    } as Awaited<ReturnType<typeof window.mnemo.vault.create>>);

    render(<ImageGalleryWidget {...shell} />);
    fireEvent.click(screen.getByTitle(/image folder|dossier d'images/i));
    await waitFor(() => expect(screen.getByDisplayValue('Atelier')).toBeTruthy());
    fireEvent.click(screen.getByText(/create and index/i));

    await waitFor(() => expect(window.mnemo.vault.create).toHaveBeenCalledWith(
      expect.objectContaining({ parentDir: 'C:/infinity', displayName: 'Atelier', type: 'CREATIVE' }),
    ));
    expect(window.mnemo.vault.setDocWatch).toHaveBeenCalledWith(
      'C:/infinity/atelier',
      expect.objectContaining({ path: 'C:/Photos/Atelier', enabled: true, extensions: expect.arrayContaining(['.bmp', '.jpg']) }),
    );
  });

  it('a failed target attach rolls back the seconds-old vault — no orphan, no same-name twin', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('C:/Photos/Atelier');
    vi.mocked(window.mnemo.theia.status).mockResolvedValue({
      success: true,
      data: {
        config: { enabled: true }, engineReady: true, modelReady: true, warm: true,
        device: 'cpu', modelId: 'm', indexRunning: false, activeJob: null,
      },
    } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/infinity' });
    vi.mocked(window.mnemo.vault.create).mockResolvedValue({
      success: true, manifest: { absolutePath: 'C:/infinity/atelier', displayName: 'Atelier' },
    } as Awaited<ReturnType<typeof window.mnemo.vault.create>>);
    vi.mocked(window.mnemo.vault.setDocWatch).mockResolvedValue({ success: false, error: 'TARGET_OVERLAP' });
    vi.mocked(window.mnemo.vault.delete).mockResolvedValue({ success: true });

    render(<ImageGalleryWidget {...shell} />);
    fireEvent.click(screen.getByTitle(/image folder|dossier d'images/i));
    await waitFor(() => expect(screen.getByDisplayValue('Atelier')).toBeTruthy());
    fireEvent.click(screen.getByText(/create and index/i));

    await waitFor(() => expect(window.mnemo.vault.delete).toHaveBeenCalledWith(
      { path: 'C:/infinity/atelier', deleteDocs: false },
    ));
    await waitFor(() => expect(screen.getByText(/already watched/i)).toBeTruthy());
  });

  it('a vault switch mid-fetch discards the STALE reply — never vault A under vault B\'s pill', async () => {
    galleryVaults.mockResolvedValue({
      success: true,
      data: { vaults: [
        { workspaceId: 'a', name: 'ALPHA', count: 1 },
        { workspaceId: 'b', name: 'BRAVO', count: 1 },
      ] },
    });
    let resolveA: ((v: Awaited<ReturnType<typeof window.mnemo.theia.galleryImages>>) => void) | null = null;
    galleryImages.mockImplementation(({ workspaceId }) => {
      if (workspaceId === 'a') {
        return new Promise(res => { resolveA = res; }); // A hangs until we say so
      }
      return Promise.resolve({
        success: true,
        data: { images: [{ chronicleId: 9, filePath: 'C:/p/beta.jpg', fileName: 'beta.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }], total: 1 },
      });
    });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('BRAVO')).toBeTruthy());
    fireEvent.click(screen.getByText('BRAVO')); // switch while A's fetch is in flight
    await waitFor(() => expect(screen.getByTitle('beta.jpg')).toBeTruthy());
    await act(async () => {
      resolveA?.({
        success: true,
        data: { images: [{ chronicleId: 1, filePath: 'C:/p/alpha.jpg', fileName: 'alpha.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }], total: 1 },
      });
      await Promise.resolve();
    });
    expect(screen.queryByTitle('alpha.jpg')).toBeNull(); // the stale reply was discarded
    expect(screen.getByTitle('beta.jpg')).toBeTruthy();
  });

  it('engine not installed → the INSTALLABLE panel right there, and NOTHING is created', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('C:/Photos/Atelier');
    vi.mocked(window.mnemo.theia.status).mockResolvedValue({
      success: true,
      data: {
        config: { enabled: false }, engineReady: false, modelReady: false, warm: false,
        device: '', modelId: 'm', indexRunning: false, activeJob: null,
      },
    } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);

    render(<ImageGalleryWidget {...shell} />);
    fireEvent.click(screen.getByTitle(/image folder|dossier d'images/i));
    await waitFor(() => expect(screen.getByDisplayValue('Atelier')).toBeTruthy());
    fireEvent.click(screen.getByText(/create and index/i));

    // The dead-end walk to Settings became an install chain in place.
    await waitFor(() => expect(screen.getByText(/vision engine/i)).toBeTruthy());
    expect(screen.getByText('Install', { exact: true })).toBeTruthy();
    expect(window.mnemo.vault.create).not.toHaveBeenCalled();
  });

  describe('the post-create poll', () => {
    const flushMicro = async (): Promise<void> => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    };

    const armCreateMocks = (): void => {
      vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('C:/Photos/Atelier');
      vi.mocked(window.mnemo.theia.status).mockResolvedValue({
        success: true,
        data: {
          config: { enabled: true }, engineReady: true, modelReady: true, warm: true,
          device: 'cpu', modelId: 'm', indexRunning: false, activeJob: null,
        },
      } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);
      vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/infinity' });
      vi.mocked(window.mnemo.vault.create).mockResolvedValue({
        success: true, manifest: { absolutePath: 'C:/infinity/atelier', displayName: 'Atelier' },
      } as Awaited<ReturnType<typeof window.mnemo.vault.create>>);
      // Explicit: clearAllMocks keeps implementations, and the rollback test
      // above leaves setDocWatch failing.
      vi.mocked(window.mnemo.vault.setDocWatch).mockResolvedValue({
        success: true,
      } as Awaited<ReturnType<typeof window.mnemo.vault.setDocWatch>>);
    };

    /** Walk the one-shot to the 'done' phase under fake timers. */
    const reachDone = async (): Promise<void> => {
      render(<ImageGalleryWidget {...shell} />);
      await act(flushMicro);
      fireEvent.click(screen.getByTitle(/image folder|dossier d'images/i));
      await act(flushMicro);
      fireEvent.click(screen.getByText(/create and index/i));
      await act(flushMicro);
      expect(window.mnemo.vault.setDocWatch).toHaveBeenCalled();
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
      armCreateMocks();
      // A PRE-EXISTING vault already carries the name 'Atelier'.
      galleryVaults.mockResolvedValue({
        success: true,
        data: { vaults: [{ workspaceId: 'old-atelier', name: 'Atelier', count: 5 }] },
      });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('never presents a pre-existing same-name vault as the finished import (review 2026-08-24)', async () => {
      await reachDone();
      // Tick 1: only the OLD 'Atelier' exists — the poll must NOT select it.
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(screen.getByText(/vault created/i)).toBeTruthy(); // still waiting
      // The REAL new vault surfaces with a fresh workspaceId.
      galleryVaults.mockResolvedValue({
        success: true,
        data: { vaults: [
          { workspaceId: 'old-atelier', name: 'Atelier', count: 5 },
          { workspaceId: 'new-atelier', name: 'Atelier', count: 1 },
        ] },
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(screen.queryByText(/vault created/i)).toBeNull(); // panel dismissed
      expect(galleryImages).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'new-atelier' }));
    });

    it('an expired poll SAYS the import is still working — never an eternal spinner', async () => {
      await reachDone();
      for (let i = 0; i < 18; i++) {
        await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      }
      expect(screen.getByText(/still ingesting/i)).toBeTruthy();
    });
  });

  describe('drop-to-import — an OS file dropped straight on the widget', () => {
    it('an image file lands in the DISPLAYED vault — no picker, no vault-choosing step', async () => {
      toVault.mockResolvedValue({ success: true, data: { saved: 1, failed: [] } });
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
      const file = new File([Uint8Array.from([1, 2, 3])], 'new.png', { type: 'image/png' });
      await act(async () => {
        fireEvent.drop(screen.getByTitle('a.jpg'), { dataTransfer: { types: ['Files'], files: [file] } });
        await Promise.resolve();
      });
      await waitFor(() => expect(toVault).toHaveBeenCalledWith({
        workspaceId: 'ceramik',
        items: [expect.objectContaining({ suggestedName: 'new.png', mime: 'image/png', bytesBase64: expect.any(String) })],
      }));
      await waitFor(() => expect(screen.getByText(/1 photo\(s\) added/i)).toBeTruthy());
    });

    it('a non-image file is filtered out — never imported', async () => {
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
      const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
      fireEvent.drop(screen.getByTitle('a.jpg'), { dataTransfer: { types: ['Files'], files: [file] } });
      await new Promise(r => setTimeout(r, 10));
      expect(toVault).not.toHaveBeenCalled();
      // The overlay invited the drop; a drop that vanishes without a word
      // reads as a dead control.
      expect(screen.getByText(/nothing dropped was an image/i)).toBeTruthy();
    });

    it('one unreadable file does not sink the batch — the readable one lands, the notice counts both', async () => {
      toVault.mockResolvedValue({ success: true, data: { saved: 1, failed: [] } });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        render(<ImageGalleryWidget {...shell} />);
        await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
        const good = new File([Uint8Array.from([1, 2, 3])], 'good.png', { type: 'image/png' });
        // Not a Blob: the FileReader refuses it, which is what an OS file that
        // vanished between the drag and the read looks like from here.
        const bad = { name: 'bad.png', type: 'image/png' } as unknown as File;
        await act(async () => {
          fireEvent.drop(screen.getByTitle('a.jpg'), { dataTransfer: { types: ['Files'], files: [good, bad] } });
          await Promise.resolve();
        });
        await waitFor(() => expect(toVault).toHaveBeenCalledWith({
          workspaceId: 'ceramik',
          items: [expect.objectContaining({ suggestedName: 'good.png' })],
        }));
        await waitFor(() => expect(screen.getByText(/1 photo\(s\) added, 1 could not be read or saved/i)).toBeTruthy());
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('skipped'), expect.anything());
      } finally {
        warn.mockRestore();
      }
    });

    it('an in-app image-collection drag (no Files type) is left alone — never treated as an import', async () => {
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByTitle('a.jpg')).toBeTruthy());
      fireEvent.drop(screen.getByTitle('a.jpg'), {
        dataTransfer: { types: ['application/x-mnemo-images', 'text/plain'], files: [] },
      });
      await new Promise(r => setTimeout(r, 10));
      expect(toVault).not.toHaveBeenCalled();
    });
  });

  describe('persistence across a remount (app restart / widget close-reopen)', () => {
    it('the last-viewed vault is restored', async () => {
      galleryVaults.mockResolvedValue({
        success: true,
        data: { vaults: [
          { workspaceId: 'ceramik', name: 'CERAMIK', count: 2 },
          { workspaceId: 'fleurs', name: 'Fleurs', count: 3 },
        ] },
      });
      const { unmount } = render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByText('Fleurs')).toBeTruthy());
      fireEvent.click(screen.getByText('Fleurs'));
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'fleurs' }),
      ));
      unmount();
      galleryImages.mockClear();
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'fleurs' }),
      ));
    });

    it('a remembered vault that no longer exists falls back to the first one honestly', async () => {
      localStorage.setItem('mnemo:gallery-last-vault', 'ghost-vault');
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ceramik' }),
      ));
    });

    it('the chosen category survives the remount, per vault', async () => {
      galleryImages.mockResolvedValue({
        success: true,
        data: {
          images: [{ chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }],
          total: 1,
          categories: [{ spine: 'DYNAMIC_IMG_TASSE', count: 5 }],
        },
      });
      const { unmount } = render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByText('cup')).toBeTruthy());
      fireEvent.click(screen.getByText('cup'));
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ceramik', spine: 'DYNAMIC_IMG_TASSE' }),
      ));
      unmount();
      galleryImages.mockClear();
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ceramik', spine: 'DYNAMIC_IMG_TASSE' }),
      ));
    });

    it('reopened on a remembered category, the pills and « All » are there, and « All » leads back', async () => {
      // Outside tester, 2026-10-21: « when I select a tag … I can't get back to
      // the main gallery ». The pills were read from unfiltered pages only, and
      // a reopened gallery's first page is already filtered.
      localStorage.setItem('mnemo:gallery-category-by-vault', JSON.stringify({ ceramik: 'DYNAMIC_IMG_TASSE' }));
      galleryImages.mockResolvedValue({
        success: true,
        data: {
          images: [{ chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }],
          total: 1,
          categories: [{ spine: 'DYNAMIC_IMG_TASSE', count: 5 }],
        },
      });
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ceramik', offset: 0, spine: 'DYNAMIC_IMG_TASSE' }),
      ));
      await waitFor(() => expect(screen.getByText('cup')).toBeTruthy());
      expect(galleryImages.mock.calls.every(([req]) => req.spine === 'DYNAMIC_IMG_TASSE')).toBe(true);
      fireEvent.click(screen.getByText('All', { exact: true }));
      await waitFor(() => {
        const last = galleryImages.mock.calls[galleryImages.mock.calls.length - 1]?.[0];
        expect(last).toEqual({ workspaceId: 'ceramik', offset: 0, limit: 48 });
      });
      expect(JSON.parse(localStorage.getItem('mnemo:gallery-category-by-vault') ?? '{}')).toEqual({});
    });

    it('a remembered category the vault no longer has still offers « All »', async () => {
      // No pill to press (its images were moved or deleted): the filter on
      // screen must keep its off switch anyway, or the grid stays empty for good.
      localStorage.setItem('mnemo:gallery-category-by-vault', JSON.stringify({ ceramik: 'DYNAMIC_IMG_GONE' }));
      galleryImages.mockResolvedValue({ success: true, data: { images: [], total: 0, categories: [] } });
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByText('All', { exact: true })).toBeTruthy());
      fireEvent.click(screen.getByText('All', { exact: true }));
      await waitFor(() => {
        const last = galleryImages.mock.calls[galleryImages.mock.calls.length - 1]?.[0];
        expect(last).toEqual({ workspaceId: 'ceramik', offset: 0, limit: 48 });
      });
    });

    it('another vault\'s pills never stand under the vault being loaded', async () => {
      galleryVaults.mockResolvedValue({
        success: true,
        data: { vaults: [
          { workspaceId: 'ceramik', name: 'CERAMIK', count: 2 },
          { workspaceId: 'fleurs', name: 'Fleurs', count: 3 },
        ] },
      });
      galleryImages.mockImplementation(async (req) => req.workspaceId === 'fleurs'
        ? new Promise(() => {}) // still loading: nothing measured for Fleurs yet
        : { success: true, data: { images: [], total: 0, categories: [{ spine: 'DYNAMIC_IMG_TASSE', count: 5 }] } });
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByText('cup')).toBeTruthy());
      fireEvent.click(screen.getByText('Fleurs'));
      await waitFor(() => expect(screen.queryByText('cup')).toBeNull());
    });

    it('a vault switch clears back to that vault\'s OWN remembered category (or none)', async () => {
      galleryVaults.mockResolvedValue({
        success: true,
        data: { vaults: [
          { workspaceId: 'ceramik', name: 'CERAMIK', count: 2 },
          { workspaceId: 'fleurs', name: 'Fleurs', count: 3 },
        ] },
      });
      galleryImages.mockResolvedValue({
        success: true,
        data: {
          images: [{ chronicleId: 1, filePath: 'C:/p/a.jpg', fileName: 'a.jpg', thumbDataUrl: null, createdAt: null, rating: null, pinned: false }],
          total: 1,
          categories: [{ spine: 'DYNAMIC_IMG_TASSE', count: 5 }],
        },
      });
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByText('cup')).toBeTruthy());
      fireEvent.click(screen.getByText('cup')); // CERAMIK now remembers 'tasse'
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ceramik', spine: 'DYNAMIC_IMG_TASSE' }),
      ));
      fireEvent.click(screen.getByText('Fleurs')); // Fleurs has no remembered category
      await waitFor(() => {
        const last = galleryImages.mock.calls[galleryImages.mock.calls.length - 1]?.[0];
        expect(last).toEqual({ workspaceId: 'fleurs', offset: 0, limit: 48 });
      });
      fireEvent.click(screen.getByText('CERAMIK')); // back to CERAMIK — 'tasse' is still on
      await waitFor(() => expect(galleryImages).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ceramik', spine: 'DYNAMIC_IMG_TASSE' }),
      ));
    });
  });
});

describe('ImageGalleryWidget — « quelque chose va arriver ici » (G28)', () => {
  const withPending = () => galleryVaults.mockResolvedValue({
    success: true,
    data: { vaults: [
      { workspaceId: 'ceramik', name: 'CERAMIK', count: 2, pending: 0 },
      { workspaceId: 'vias', name: 'Vias', count: 0, pending: 31 },
    ] },
  });

  it('a vault that still owes derivations is listed with a spinner and its count, even at 0 counted images', async () => {
    withPending();
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Vias')).toBeTruthy());
    expect(screen.getByTestId('gallery-pending-vias').textContent).toContain('31 pending');
    expect(screen.queryByTestId('gallery-pending-ceramik')).toBeNull();
  });

  it('selecting it shows ghost cells for what is coming, named with the count', async () => {
    withPending();
    galleryImages.mockResolvedValue({ success: true, data: { images: [], total: 0 } });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Vias')).toBeTruthy());
    fireEvent.click(screen.getByText('Vias'));
    await waitFor(() => expect(screen.getAllByTitle(/31 image\(s\) on their way/).length).toBe(24));
  });

  it('while something is pending the pills are re-read every 10 s; with nothing pending, no poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      withPending();
      render(<ImageGalleryWidget {...shell} />);
      await waitFor(() => expect(screen.getByText('Vias')).toBeTruthy());
      const before = galleryVaults.mock.calls.length;
      // The pass settles: the next read says nothing is owed any more.
      galleryVaults.mockResolvedValue({ success: true, data: { vaults: [
        { workspaceId: 'ceramik', name: 'CERAMIK', count: 2, pending: 0 },
        { workspaceId: 'vias', name: 'Vias', count: 31, pending: 0 },
      ] } });
      await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
      expect(galleryVaults.mock.calls.length).toBe(before + 1);
      await waitFor(() => expect(screen.queryByTestId('gallery-pending-vias')).toBeNull());
      await act(async () => { await vi.advanceTimersByTimeAsync(21_000); });
      expect(galleryVaults.mock.calls.length).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('an unknown pending (null) shows neither a spinner nor a zero', async () => {
    galleryVaults.mockResolvedValue({ success: true, data: { vaults: [
      { workspaceId: 'ceramik', name: 'CERAMIK', count: 2, pending: null },
    ] } });
    render(<ImageGalleryWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('CERAMIK')).toBeTruthy());
    expect(screen.queryByTestId('gallery-pending-ceramik')).toBeNull();
  });
});
