// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TheiaGpuPrompt.test.tsx — the « Pressé ? » card (doc 86 GPU offer).
 * What it owes: silent until main pushes a hint; three honest exits (switch
 * with a validated result or the error shown, keep-CPU closes without config,
 * never-again writes config); the pass is never held hostage.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import TheiaGpuPrompt from './TheiaGpuPrompt';

type Hint = { pendingCount: number; gpuName: string | null; wheelsPresent: boolean };

/** Mount with a captured push channel — the test plays main's role. */
function mountWithHintChannel(): (p: Hint) => void {
  let push: ((p: Hint) => void) | null = null;
  vi.mocked(window.mnemo.theia.onGpuHint).mockImplementation((cb) => { push = cb; return () => {}; });
  render(<TheiaGpuPrompt />);
  expect(push).not.toBeNull();
  return (p) => act(() => { push!(p); });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('TheiaGpuPrompt', () => {
  it('renders NOTHING until main pushes a hint', () => {
    const { container } = render(<TheiaGpuPrompt />);
    expect(container.innerHTML).toBe('');
  });

  it('a hint shows the measured stakes: count, CPU minutes, GPU name', () => {
    const push = mountWithHintChannel();
    push({ pendingCount: 1000, gpuName: 'RTX Test', wheelsPresent: false });
    // 1000 × 0.42 s ≈ 7 min — the ETA is computed, never invented.
    expect(screen.getByText(/1000/).textContent).toContain('7');
    expect(screen.getByText(/RTX Test/)).toBeTruthy();
    expect(screen.getByText(/2\.4/)).toBeTruthy(); // wheels absent → download told
  });

  it('« switch » upgrades, then says the validated outcome', async () => {
    vi.mocked(window.mnemo.theia.upgradeGpu).mockResolvedValue({ success: true, data: { device: 'cuda' } });
    const push = mountWithHintChannel();
    push({ pendingCount: 600, gpuName: null, wheelsPresent: true });
    fireEvent.click(screen.getByText('Switch to GPU'));
    await waitFor(() => expect(screen.getByText(/GPU active/)).toBeTruthy());
    expect(window.mnemo.theia.upgradeGpu).toHaveBeenCalled();
  });

  it('a failed switch shows the ERROR — never a fake success', async () => {
    vi.mocked(window.mnemo.theia.upgradeGpu).mockResolvedValue({ success: false, error: 'NO_CUDA_GPU' });
    const push = mountWithHintChannel();
    push({ pendingCount: 600, gpuName: 'RTX Test', wheelsPresent: true });
    fireEvent.click(screen.getByText('Switch to GPU'));
    await waitFor(() => expect(screen.getByText(/NO_CUDA_GPU/)).toBeTruthy());
    expect(screen.queryByText(/GPU active/)).toBeNull();
  });

  it('« keep the CPU » closes without touching config', () => {
    const push = mountWithHintChannel();
    push({ pendingCount: 600, gpuName: null, wheelsPresent: false });
    fireEvent.click(screen.getByText('Keep the CPU'));
    expect(screen.queryByText(/In a hurry/)).toBeNull();
    expect(window.mnemo.theia.dismissGpuHint).not.toHaveBeenCalled();
  });

  it('« never again » writes the standing choice', async () => {
    const push = mountWithHintChannel();
    push({ pendingCount: 600, gpuName: null, wheelsPresent: false });
    fireEvent.click(screen.getByText("Don't offer again"));
    await waitFor(() => expect(window.mnemo.theia.dismissGpuHint).toHaveBeenCalled());
    expect(screen.queryByText(/In a hurry/)).toBeNull();
  });
});
