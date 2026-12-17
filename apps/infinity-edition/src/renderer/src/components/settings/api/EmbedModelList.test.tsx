// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbedModelList.test.tsx — the fourth status nobody rendered.
 *
 * `DownloadState.status` is `idle | downloading | ready | error` and
 * `HuggingFaceHub` really does emit the fourth one (twice, on two distinct
 * failure paths). Both controls in this file branched on the first three only,
 * so a failed download rendered an EMPTY div: the bar disappeared, no message
 * took its place, and the Download button never returned because it is bound to
 * `idle`. The model was unreachable from the panel until the page was remounted.
 *
 * What is pinned here is that the failure is SAID and that there is a way back —
 * and, on the mirror side, that a download still in flight is never mistaken for
 * a failed one.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EmbedModelList, DownloadControl } from './EmbedModelList';
import type { EmbedModel, DownloadState } from './models.catalog';

const MODEL: EmbedModel = {
  id: 'nomic-embed-v1.5', label: 'nomic-embed-text v1.5',
  dims: 768, local: true, size: '274 MB', tags: ['multilingual'],
};

function state(status: DownloadState['status'], progress = 0): DownloadState {
  return { status, progress, speed: '', eta: '' };
}

describe('EmbedModelList — a download that failed', () => {
  it('says it failed instead of rendering nothing', () => {
    render(
      <EmbedModelList
        models={[MODEL]} selected={MODEL.id} onSelect={vi.fn()}
        downloads={{ [MODEL.id]: state('error') }}
        onDownload={vi.fn()} onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText('Download failed')).toBeInTheDocument();
  });

  it('offers the way back, and retrying asks for THIS model', () => {
    const onDownload = vi.fn();
    render(
      <EmbedModelList
        models={[MODEL]} selected={MODEL.id} onSelect={vi.fn()}
        downloads={{ [MODEL.id]: state('error') }}
        onDownload={onDownload} onCancel={vi.fn()}
      />,
    );
    screen.getByText('Retry').click();
    expect(onDownload).toHaveBeenCalledWith(MODEL.id);
  });

  it('does not claim a failure while the download is still running', () => {
    render(
      <EmbedModelList
        models={[MODEL]} selected={MODEL.id} onSelect={vi.fn()}
        downloads={{ [MODEL.id]: state('downloading', 42) }}
        onDownload={vi.fn()} onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText('Download failed')).toBeNull();
    expect(screen.getByText('42.0%')).toBeInTheDocument();
  });

  it('leaves an unselected row alone — the failure belongs to the row that owns it', () => {
    // The controls only render under the SELECTED row; a failure on another model
    // must not paint this one.
    render(
      <EmbedModelList
        models={[MODEL]} selected="bge-base-en" onSelect={vi.fn()}
        downloads={{ [MODEL.id]: state('error') }}
        onDownload={vi.fn()} onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText('Download failed')).toBeNull();
  });
});

describe('DownloadControl — the same failure, the standalone control', () => {
  it('says it failed and retries the model it was given', () => {
    const onDownload = vi.fn();
    render(
      <DownloadControl
        modelId="qwen35-2b-q4" dl={state('error')}
        onDownload={onDownload} onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText('Download failed')).toBeInTheDocument();
    screen.getByText('Retry').click();
    expect(onDownload).toHaveBeenCalledWith('qwen35-2b-q4');
  });

  it('still shows the Download button when nothing has been tried yet', () => {
    render(
      <DownloadControl
        modelId="qwen35-2b-q4" dl={undefined}
        onDownload={vi.fn()} onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText('Download failed')).toBeNull();
    expect(screen.getByText(/Download from HuggingFace/)).toBeInTheDocument();
  });
});

describe('DownloadControl — the Download button is the primary action of its state', () => {
  // Field report 2026-09-26: the button wore the same surface and border as the
  // model cards around it, and read as one more row. A model that is not on disk
  // answers nothing, so the state says why and the button carries its weight.
  it('says the model is not on the machine yet, and the button names its size', () => {
    const onDownload = vi.fn();
    render(
      <DownloadControl
        modelId="mistral-7b-q4" dl={undefined} sizeLabel="4.4 GB"
        onDownload={onDownload} onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/Not on this machine yet/)).toBeInTheDocument();
    const button = screen.getByRole('button', { name: /Download from HuggingFace/ });
    expect(button).toHaveTextContent('4.4 GB');
    button.click();
    expect(onDownload).toHaveBeenCalledWith('mistral-7b-q4');
  });

  it('shows no size at all when none is known — never a guessed one', () => {
    render(
      <DownloadControl
        modelId="custom-abc" dl={undefined}
        onDownload={vi.fn()} onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /Download from HuggingFace/ })).not.toHaveTextContent('GB');
  });
});
