// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageViewerWidget.strip.test — the filmstrip cap says how much it dropped.
 *
 * 🚨 The code claimed it already did. Right above the slice sat "Never a
 * silent cap: the strip label says what was dropped" — and the only thing that
 * happened was a `console.warn`. The caption showed `1/500` for a folder of
 * three thousand images, which is a truncation presenting itself as a complete
 * answer ([[truncation-must-announce-itself]]): the claim lived in a comment
 * and nowhere else, the shape family 1 of the review pass exists to catch.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

class IOStub {
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}
(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = IOStub;

import ImageViewerWidget from './ImageViewerWidget';

const readDir = vi.mocked(window.mnemo.dialog.readDir);
const readFile = vi.mocked(window.mnemo.dialog.readFile);

const DIR = 'C:/photos';
const folderOf = (n: number) => ({
  success: true,
  files: Array.from({ length: n }, (_, i) => ({
    name: `p${String(i).padStart(5, '0')}.jpg`,
    path: `${DIR}/p${String(i).padStart(5, '0')}.jpg`,
    isDirectory: false,
  })),
});

const shell = {
  id: 'images-1', initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as Omit<Parameters<typeof ImageViewerWidget>[0], 'paths'>;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  readFile.mockResolvedValue({ success: true, content: 'data:image/png;base64,AA==' } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the whole-folder filmstrip', () => {
  it('says how many it could not hold', async () => {
    readDir.mockResolvedValue(folderOf(3000) as never);
    render(<ImageViewerWidget {...shell} paths={[`${DIR}/p00000.jpg`]} />);
    await waitFor(() => expect(screen.getByText('Whole folder')).toBeTruthy());

    await act(async () => { fireEvent.click(screen.getByText('Whole folder')); });

    await waitFor(() => expect(screen.getByTestId('strip-capped')).toBeTruthy());
    expect(screen.getByTestId('strip-capped').textContent).toBe('of 3000');
    // The plain counter still says what the strip holds — the two together are
    // the honest reading.
    expect(screen.getByText('1/500')).toBeTruthy();
  });

  it('says nothing when the folder fits', async () => {
    readDir.mockResolvedValue(folderOf(12) as never);
    render(<ImageViewerWidget {...shell} paths={[`${DIR}/p00000.jpg`]} />);
    await waitFor(() => expect(screen.getByText('Whole folder')).toBeTruthy());

    await act(async () => { fireEvent.click(screen.getByText('Whole folder')); });

    await waitFor(() => expect(screen.getByText('1/12')).toBeTruthy());
    expect(screen.queryByTestId('strip-capped')).toBeNull();
  });

  it('drops the notice on the way back to the recall list, which was never capped', async () => {
    readDir.mockResolvedValue(folderOf(3000) as never);
    render(<ImageViewerWidget {...shell} paths={[`${DIR}/p00000.jpg`, `${DIR}/p00001.jpg`]} />);
    await act(async () => { fireEvent.click(screen.getByText('Whole folder')); });
    await waitFor(() => expect(screen.getByTestId('strip-capped')).toBeTruthy());

    await act(async () => { fireEvent.click(screen.getByText('Results')); });
    expect(screen.queryByTestId('strip-capped')).toBeNull();
  });
});
