// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModelList.test.tsx — a download in flight stays visible on its own row.
 *
 * The full download control only renders under the SELECTED card. Field report
 * 2026-09-26: a download started on Mistral kept running while another row was
 * selected, and nothing on screen said so. The row itself now carries the state.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalModelList } from './LlmAccordion';
import { localModelSizeLabel, type DownloadState } from './models.catalog';

function dl(status: DownloadState['status'], progress: number | null): DownloadState {
  return { status, progress, speed: '', eta: '' };
}

describe('LocalModelList — per-row download state', () => {
  it('shows the measured percentage on a row that is NOT selected', () => {
    render(
      <LocalModelList
        selected="qwen35-2b-q4" onChange={vi.fn()}
        downloads={{ 'mistral-7b-q4': dl('downloading', 42.7) }}
      />,
    );
    expect(screen.getByText('↓ 42 %')).toBeInTheDocument();
  });

  it('shows a dash, never 0 %, when the size was not reported yet', () => {
    render(
      <LocalModelList
        selected="qwen35-2b-q4" onChange={vi.fn()}
        downloads={{ 'mistral-7b-q4': dl('downloading', null) }}
      />,
    );
    expect(screen.getByText('↓ —')).toBeInTheDocument();
    expect(screen.queryByText(/0 %/)).toBeNull();
  });

  it('marks a failed download on its row', () => {
    render(
      <LocalModelList
        selected="qwen35-2b-q4" onChange={vi.fn()}
        downloads={{ 'mistral-7b-q4': dl('error', null) }}
      />,
    );
    expect(screen.getByText('Download failed')).toBeInTheDocument();
  });

  it('shows nothing extra when nothing is downloading', () => {
    render(<LocalModelList selected="qwen35-2b-q4" onChange={vi.fn()} downloads={{}} />);
    expect(screen.queryByText(/^↓ /)).toBeNull();
  });
});

describe('localModelSizeLabel', () => {
  it('reads the size off the row description', () => {
    expect(localModelSizeLabel('mistral-7b-q4')).toBe('4.4 GB');
    expect(localModelSizeLabel('qwen38-27b-q4')).toBe('16.5 GB');
  });

  it('answers undefined for an id with no row — no invented size', () => {
    expect(localModelSizeLabel('custom-something')).toBeUndefined();
  });
});
