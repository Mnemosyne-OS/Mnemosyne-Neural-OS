// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModelList — Settings › Models offers a server-only model (Carbon-X) only
 * where llama-server would run it (doc 76 §11.7, the rule of blockedModels.ts).
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalModelList } from './LlmAccordion';
import { resetMachineRamCache } from './useMachineRam';
import { resetLocalServerRunsCache } from './useLocalServerRuns';

const CARBON_X = 'Carbon-X 14B DNA (Q4)';

function machine(platform: string, backend: string): void {
  const mnemo = window.mnemo as unknown as {
    window: { platform: string };
    model: Record<string, ReturnType<typeof vi.fn>>;
  };
  mnemo.window.platform = platform;
  mnemo.model.getSystemRam = vi.fn().mockResolvedValue({ totalGb: 32, freeGb: 20 });
  mnemo.model.getGpu = vi.fn().mockResolvedValue({ available: true, backend });
}

async function showAll(): Promise<void> {
  await screen.findByText('This machine: 32 GB of RAM');
  await waitFor(() => expect(window.mnemo.model.getGpu).toHaveBeenCalled());
  const more = screen.queryByRole('button', { name: /Show the \d+ others/ });
  if (more) fireEvent.click(more);
}

beforeEach(() => { resetMachineRamCache(); resetLocalServerRunsCache(); });

describe('LocalModelList — the server-only row', () => {
  it('is offered on Windows with an NVIDIA card', async () => {
    machine('win32', 'cuda');
    render(<LocalModelList selected="qwen35-2b-q4" onChange={vi.fn()} />);
    await showAll();
    await waitFor(() => expect(screen.getByText(CARBON_X)).toBeInTheDocument());
  });

  it('is absent on a Mac, even behind « show the others »', async () => {
    machine('darwin', 'metal');
    render(<LocalModelList selected="qwen35-2b-q4" onChange={vi.fn()} />);
    await showAll();
    expect(screen.queryByText(CARBON_X)).toBeNull();
  });

  it('stays on a Mac once downloaded, so the file can still be seen and deleted', async () => {
    machine('darwin', 'metal');
    render(<LocalModelList selected="qwen35-2b-q4" onChange={vi.fn()} downloadedIds={new Set(['carbon-x-14b-q4'])} />);
    await showAll();
    expect(screen.getByText(CARBON_X)).toBeInTheDocument();
  });
});
