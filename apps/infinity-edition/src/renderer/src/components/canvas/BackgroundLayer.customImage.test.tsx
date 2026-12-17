// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundLayer.customImage.test.tsx — the person's picture as the board's
 * wallpaper (field 2026-11-17: a sticker set as background, hidden whole by the
 * face's night ground).
 *
 * Two promises: the root carries the mark while the picture is SHOWN (loaded),
 * which is what lets the particle scene through; and a picture the home-fenced
 * reader refuses (another drive) is read by the sticker reader instead of
 * leaving an empty board.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import BackgroundLayer from './BackgroundLayer';
import { DEFAULT_BG_CONFIG, type BackgroundId } from '../../theme/useBackground';
import { BOARD_IMAGE_ATTR } from './brain/brainColors';
import { mockMnemo } from '../../../../test/setup';

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute(BOARD_IMAGE_ATTR);
});

const custom = new Set<BackgroundId>(['custom']);

describe('BackgroundLayer — the person’s picture', () => {
  it('marks the root while the picture is shown, and clears it when the layer goes', async () => {
    mockMnemo.dialog.readFile.mockResolvedValueOnce({ success: true, content: 'data:image/png;base64,AA' });
    const { rerender } = render(<BackgroundLayer layers={custom} customPath="C:/Users/me/pic.png" config={DEFAULT_BG_CONFIG} />);
    await waitFor(() => expect(document.documentElement.hasAttribute(BOARD_IMAGE_ATTR)).toBe(true));
    rerender(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} customPath="C:/Users/me/pic.png" config={DEFAULT_BG_CONFIG} />);
    await waitFor(() => expect(document.documentElement.hasAttribute(BOARD_IMAGE_ATTR)).toBe(false));
  });

  it('no mark while nothing could be read: an unread picture hides nothing', async () => {
    mockMnemo.dialog.readFile.mockResolvedValueOnce({ success: false, error: 'outside' });
    mockMnemo.stickers.imageData.mockResolvedValueOnce({ success: false });
    render(<BackgroundLayer layers={custom} customPath="D:/pics/pic.png" config={DEFAULT_BG_CONFIG} />);
    await waitFor(() => expect(mockMnemo.stickers.imageData).toHaveBeenCalledWith('D:/pics/pic.png'));
    expect(document.documentElement.hasAttribute(BOARD_IMAGE_ATTR)).toBe(false);
  });

  it('a picture on another drive is read by the sticker reader', async () => {
    mockMnemo.dialog.readFile.mockResolvedValueOnce({ success: false, error: 'outside' });
    mockMnemo.stickers.imageData.mockResolvedValueOnce({ success: true, data: 'data:image/png;base64,BB' });
    const { container } = render(<BackgroundLayer layers={custom} customPath="D:/pics/pic.png" config={DEFAULT_BG_CONFIG} />);
    await waitFor(() => expect((container.firstChild as HTMLElement | null)?.style.backgroundImage ?? '').toContain('base64,BB'));
    expect(document.documentElement.hasAttribute(BOARD_IMAGE_ATTR)).toBe(true);
  });
});
