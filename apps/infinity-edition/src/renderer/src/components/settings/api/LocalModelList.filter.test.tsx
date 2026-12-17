// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModelList.filter.test.tsx — the list opens on what THIS machine can host.
 *
 * Field report 2026-09-26: « un selector qui filtre la taille et qui se cale
 * spécial pour la machine, bouton faire apparaître les autres ».
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalModelList } from './LlmAccordion';
import { resetMachineRamCache } from './useMachineRam';

function setRam(totalGb: number | null) {
  const model = window.mnemo.model as unknown as { getSystemRam: ReturnType<typeof vi.fn> };
  model.getSystemRam.mockReset();
  if (totalGb === null) model.getSystemRam.mockRejectedValue(new Error('no probe'));
  else model.getSystemRam.mockResolvedValue({ totalGb, freeGb: 1 });
}

beforeEach(() => {
  resetMachineRamCache();
});

describe('LocalModelList — size filter', () => {
  it('opens on « for my machine »: a model too heavy for 8 GB waits behind the button', async () => {
    setRam(7.8);
    render(<LocalModelList selected="qwen35-2b-q4" onChange={vi.fn()} />);
    await screen.findByText('This machine: 8 GB of RAM');
    expect(screen.getByRole('radio', { name: 'For this machine' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByText('Qwen3.8 27B (Q4)')).toBeNull();
    expect(screen.queryByText('Llama 3 8B (Q4)')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Show the \d+ others/ }));
    expect(screen.getByText('Qwen3.8 27B (Q4)')).toBeInTheDocument();
    expect(screen.getAllByText('Too heavy').length).toBeGreaterThan(0);
  });

  it('the selected model stays on screen even when the filter would hide it', async () => {
    setRam(7.8);
    render(<LocalModelList selected="qwen38-27b-q4" onChange={vi.fn()} />);
    await screen.findByText('This machine: 8 GB of RAM');
    expect(screen.getByText('Qwen3.8 27B (Q4)')).toBeInTheDocument();
  });

  it('an unreadable machine hides nothing and says so', async () => {
    setRam(null);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<LocalModelList selected="qwen35-2b-q4" onChange={vi.fn()} />);
    await screen.findByText(/memory is unknown/);
    expect(screen.getByText('Qwen3.8 27B (Q4)')).toBeInTheDocument();
    expect(screen.queryByText('Too heavy')).toBeNull();
    warn.mockRestore();
  });

  it('a size band narrows the list', async () => {
    setRam(64);
    render(<LocalModelList selected="qwen38-27b-q4" onChange={vi.fn()} />);
    await screen.findByText('This machine: 64 GB of RAM');
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    await waitFor(() => expect(screen.queryByText('Gemma 4 12B (Q4)')).toBeNull());
    expect(screen.getByText('Ministral 3 3B (Q4)')).toBeInTheDocument();
  });
});
