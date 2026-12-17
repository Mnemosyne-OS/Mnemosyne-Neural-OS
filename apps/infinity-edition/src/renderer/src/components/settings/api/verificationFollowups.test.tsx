// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * verificationFollowups.test.tsx — rules the cold verification found held by
 * no test (its surviving mutants), plus the « not on disk » claim it caught.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, renderHook } from '@testing-library/react';
import { DownloadControl } from './EmbedModelList';
import { LocalModelList } from './LlmAccordion';
import { startingDownload } from './models.catalog';
import { resetMachineRamCache, useMachineRam } from './useMachineRam';

beforeEach(() => resetMachineRamCache());

describe('startingDownload (M41)', () => {
  it('starts with no percentage at all — a bar parked at 0 % reads as stuck', () => {
    expect(startingDownload()).toEqual({ status: 'downloading', progress: null, speed: '', eta: '' });
  });
});

describe('DownloadControl — « not on this machine » only once it is KNOWN (T5)', () => {
  it('while the installed list is read: no claim, no button', () => {
    render(<DownloadControl modelId="m" dl={undefined} onDownload={vi.fn()} onCancel={vi.fn()} presence="reading" />);
    expect(screen.queryByText(/Not on this machine yet/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('when the list could not be read: the doubt is said, the button stays', () => {
    render(<DownloadControl modelId="m" dl={undefined} onDownload={vi.fn()} onCancel={vi.fn()} presence="unknown" />);
    expect(screen.queryByText(/Not on this machine yet/)).toBeNull();
    expect(screen.getByText(/Could not check whether this model is already on this machine/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download from HuggingFace/ })).toBeInTheDocument();
  });
});

describe('LocalModelList — a model on disk is never filtered away (M33)', () => {
  it('keeps a downloaded superseded model on screen under « for my machine »', async () => {
    vi.mocked(window.mnemo.model.getSystemRam).mockResolvedValue({ totalGb: 32, freeGb: 20 });
    render(<LocalModelList selected="qwen35-2b-q4" onChange={vi.fn()} downloadedIds={new Set(['mistral-7b-q4'])} />);
    await screen.findByText('This machine: 32 GB of RAM');
    expect(screen.getByText('Mistral 7B (Q4)')).toBeInTheDocument();
    expect(screen.queryByText('Llama 3 8B (Q4)')).toBeNull();
  });
});

describe('useMachineRam — a failed read is not remembered (M38)', () => {
  it('asks again on the next mount after a failure', async () => {
    const probe = vi.mocked(window.mnemo.model.getSystemRam);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    probe.mockRejectedValueOnce(new Error('down'));
    const first = renderHook(() => useMachineRam());
    await waitFor(() => expect(first.result.current).toBeNull());
    first.unmount();

    probe.mockResolvedValueOnce({ totalGb: 16, freeGb: 8 });
    const second = renderHook(() => useMachineRam());
    await waitFor(() => expect(second.result.current).toBe(16));
    warn.mockRestore();
  });
});

describe('weightsGibFromBytes — the load check compares like with like (T7)', () => {
  it('converts in GiB, the unit free memory is read in', async () => {
    const { weightsGibFromBytes } = await import('./models.catalog');
    expect(weightsGibFromBytes(2 * 1024 ** 3)).toBe(2);
    expect(weightsGibFromBytes(undefined)).toBeUndefined();
    expect(weightsGibFromBytes(0)).toBeUndefined();
  });
});
