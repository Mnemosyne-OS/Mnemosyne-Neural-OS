// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.ratings.test.tsx — the gate's averages reach the store cards
 * (doc 70). Each piece had its own test; this one exercises the seam: the
 * widget reads `feedback.appRatings`, keys it by catalog id, and the card
 * prints it. An app absent from the table prints no stars at all.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

const RATED = {
  id: '@mnemo/rated',
  name: 'rated',
  displayName: 'Rated App',
  developer: 'yaka',
  version: '1.0.0',
  icon: '◆',
  description: 'A rated cartridge.',
  category: 'Productivity',
  type: 'widget',
  gitUrl: 'https://github.com/yaka/rated',
};
// Carries an old seed rating in the catalog entry. Nobody voted for it, so it
// must never reach the card.
const UNRATED = {
  ...RATED, id: '@mnemo/unrated', name: 'unrated', displayName: 'Unrated App',
  gitUrl: 'https://github.com/yaka/unrated', rating: 4.8, ratingCount: 99,
};

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({
    success: true,
    data: { apps: [RATED, UNRATED], version: '1', verified: true, source: 'network' },
  });
  mockMnemo.feedback.appRatings.mockResolvedValue({
    success: true,
    data: { ratings: { '@mnemo/rated': { avg: 4.5, count: 12 } } },
  });
});
afterEach(() => {
  cleanup();
  mockMnemo.feedback.appRatings.mockResolvedValue({ success: true, data: { ratings: {} } });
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
  await screen.findByText('Rated App');
}

describe('MnemohubWidget — store ratings', () => {
  it('prints the gate average on the rated card only', async () => {
    await renderHub();
    await waitFor(() => expect(screen.getByText('4.5')).toBeInTheDocument());
    expect(screen.getAllByText('★')).toHaveLength(1);
  });

  it('prints no stars anywhere when the gate cannot be read', async () => {
    mockMnemo.feedback.appRatings.mockResolvedValue({ success: false, error: 'RATINGS_FAILED_502' });
    await renderHub();
    await screen.findByText('Unrated App');
    expect(screen.queryByText('★')).not.toBeInTheDocument();
    expect(screen.queryByText('0.0')).not.toBeInTheDocument();
    expect(screen.queryByText('4.8')).not.toBeInTheDocument();
  });
});
