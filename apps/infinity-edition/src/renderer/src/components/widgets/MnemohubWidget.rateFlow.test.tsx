// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Written by the verification pass f0e08999 (doc 70): the cable from the card to the gate.
 * from the card's ⋯ menu to "Rate this app", a star, Send, and the card
 * printing the average the gate answered. The title of f3bbb27a4 ("a vote
 * shows at once") is this flow; its tests only mount the dialog alone.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

const ID = '@mnemosyne-plugins/mnemo-reader';

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({
    success: true,
    data: {
      apps: [{ id: ID, name: 'mnemo-reader', displayName: 'MnemoReader', developer: 'yaka', version: '1.0.0', icon: '📚', description: 'Reads.', category: 'Productivity', type: 'widget', gitUrl: 'https://github.com/yaka/reader' }],
      version: '1', verified: true, source: 'network',
    },
  });
  mockMnemo.plugins.getInstalled.mockResolvedValue({
    success: true,
    plugins: [{ id: ID, version: '1.0.0', manifest: { version: '1.0.0', displayName: 'MnemoReader' } }],
  });
  mockMnemo.feedback.appRatings.mockResolvedValue({ success: true, data: { ratings: {} } });
  mockMnemo.feedback.appReviews.mockResolvedValue({ success: true, data: { reviews: [] } });
  mockMnemo.feedback.rateApp.mockResolvedValue({
    success: true,
    data: { created: true, vote: { stars: 5, updatedAt: '2026-10-03T10:00:00.000Z' }, rating: { avg: 5, count: 1 }, reviewBlocked: false },
  });
});
afterEach(() => {
  cleanup();
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
});

async function renderHub() {
  const canvasRef = createRef<HTMLDivElement>();
  await act(async () => {
    render(
      <MnemohubWidget
        id={'mnemohub' as never}
        initialX={0} initialY={0} zIndex={1}
        canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()}
        onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
  });
  await screen.findByText('MnemoReader');
}

describe('MnemohubWidget — rate from the card', () => {
  it('Rate this app → a star → Send: the card prints the gate\'s fresh average at once', async () => {
    await renderHub();
    // Unrated at first: no star glyph on the card.
    expect(screen.queryByText('★')).toBeNull();
    const rate = await screen.findByRole('button', { name: /rate this app/i });
    await act(async () => { fireEvent.click(rate); });
    const dialog = await screen.findByRole('dialog');
    await act(async () => { fireEvent.click(within(dialog).getAllByRole('radio')[4]!); });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Send' })); });
    await waitFor(() => expect(mockMnemo.feedback.rateApp).toHaveBeenCalledWith({ app: ID, stars: 5, text: undefined }));
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Close' })); });
    await waitFor(() => expect(screen.getByText('5.0')).toBeInTheDocument());
    // What the card says beside the number, measured (the count is 1 on every first vote).
    const countLine = screen.getByText('5.0').parentElement!.textContent;
    expect(countLine).toContain('5.0');
    console.log('[probe] card line after the first vote:', JSON.stringify(countLine));
  });
});
