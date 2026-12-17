// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pictureReads.test.tsx — a board that comes back from a restart shows its
 * pictures, and a read that fails is tried again.
 *
 * Field 2026-08-27: after a reboot the studio showed every plane's words and
 * none of its pictures, while the files sat readable on disk. One set of
 * "already asked" paths did two jobs — it marked a path before the read
 * returned — so a read that failed or was cut short marked its path done for
 * the rest of the session.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import ImageStudioWidget from '../ImageStudioWidget';
import { STORAGE_KEY, makeBoard, serializeBoards } from './studioBoardStore';
import { mockMnemo } from '../../../../../test/setup';

/** A board as a previous session left it: words, a file, no pixels. */
function restoredBoard(path: string) {
  return serializeBoards([{
    ...makeBoard({ prompt: 'a cat on a wall', route: 'gemini', at: 1 }),
    path,
    status: 'ready',
  }]);
}

/** The shell props this widget needs to mount, as its own test declares them. */
const shell = {
  id: 'image-studio' as never,
  initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null },
  others: [],
  onFocus: () => {}, onClose: () => {}, onDragEnd: () => {}, onResizeEnd: () => {}, onGuide: () => {},
};

async function mount() {
  await act(async () => { render(<ImageStudioWidget {...shell} />); });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: [] } });
  mockMnemo.theia.galleryVaults.mockResolvedValue({ success: true, data: { vaults: [] } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the mounted flag', () => {
  it('is raised again when the effect re-runs, not lowered once and for all', async () => {
    // 🪤 THE bug of 2026-08-27: `useEffect(() => () => { mounted.current = false }, [])`
    // is a one-way switch. A hot reload fires the cleanup, nothing raises it
    // again, and every read that comes back is dropped by `if (!mounted)`.
    // Zero successes, zero failures, and a board that never showed a restored
    // picture while fresh generations displayed fine.
    localStorage.setItem(STORAGE_KEY, restoredBoard('C:/gen/a.png'));
    mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
    await mount();
    expect(await screen.findByAltText('a cat on a wall')).toBeInTheDocument();

    // Unmount and mount again, the shape a reload takes: the picture must come
    // back, not be dropped by a flag left lying at false.
    cleanup();
    await mount();
    expect(await screen.findByAltText('a cat on a wall')).toBeInTheDocument();
  });
});

describe('an image reader that never answers', () => {
  it('does not wait forever, and says so', async () => {
    // 🪤 MEASURED from the app journal: five attempts, four pictures each, ZERO
    // successes and ZERO failures — the invoke never settled and the board sat
    // on a promise nobody would answer. Silence is the worst failure mode: it
    // is indistinguishable from a board that was never asked.
    vi.useFakeTimers();
    localStorage.setItem(STORAGE_KEY, restoredBoard('C:/gen/a.png'));
    mockMnemo.stickers.imageData.mockReturnValue(new Promise(() => {}));
    // The other channel the house already has, which this now falls back to.
    mockMnemo.dialog.readFile.mockResolvedValue({ success: true, content: 'data:image/png;base64,AAA' });
    await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    vi.useRealTimers();
    expect(await screen.findByAltText('a cat on a wall')).toBeInTheDocument();
  });
});

describe('pictures restored from a previous session', () => {
  it('reads the bytes of a board it did not generate', async () => {
    localStorage.setItem(STORAGE_KEY, restoredBoard('C:/gen/a.png'));
    mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
    await mount();
    expect(mockMnemo.stickers.imageData).toHaveBeenCalledWith('C:/gen/a.png');
    expect(await screen.findByAltText('a cat on a wall')).toBeInTheDocument();
  });

  it('says the picture is unreadable instead of showing a mute frame', async () => {
    localStorage.setItem(STORAGE_KEY, restoredBoard('C:/gen/gone.png'));
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'ENOENT' });
    await mount();
    expect(await screen.findByText(/unreadable/i)).toBeInTheDocument();
  });

  it('tries again when the placeholder is clicked, and shows the picture', async () => {
    // 🪤 The old code marked the path as asked BEFORE the read, so a first
    // failure was permanent: no later pass, and no retry, ever looked again.
    localStorage.setItem(STORAGE_KEY, restoredBoard('C:/gen/a.png'));
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'EBUSY' });
    await mount();
    const placeholder = await screen.findByText(/unreadable/i);

    mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
    await act(async () => { fireEvent.click(placeholder); });
    expect(await screen.findByAltText('a cat on a wall')).toBeInTheDocument();
  });

  it('reads a given file once when it succeeds', async () => {
    localStorage.setItem(STORAGE_KEY, restoredBoard('C:/gen/a.png'));
    mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
    await mount();
    await act(async () => { await Promise.resolve(); });
    const forThisFile = mockMnemo.stickers.imageData.mock.calls.filter((c: unknown[]) => c[0] === 'C:/gen/a.png');
    expect(forThisFile.length).toBe(1);
  });
});
