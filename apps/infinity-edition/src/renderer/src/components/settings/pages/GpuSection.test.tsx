// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GpuSection.test.tsx — the preferred-GPU selector, and the two things it used
 * to assert without a measurement.
 *
 *  1. `hasDedicatedGpu()` read an EMPTY controller list as "no dedicated card",
 *     so picking High performance on a machine whose GPU list could not be read
 *     opened a modal telling its owner they have no dedicated GPU. The inline
 *     banner already guarded on `gpus.length > 0`; the modal — the path a
 *     person actually hits — did not.
 *  2. `profile.save()` REJECTS when it cannot write, and the result was neither
 *     awaited for failure nor caught: the restart notice appeared over a
 *     preference that never reached disk, and the old mode came back at the
 *     next boot with nothing said.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GpuSection from './GpuSection';

const metricsGet = vi.mocked(window.mnemo.metrics.get);
const profileGet = vi.mocked(window.mnemo.profile.get);
const profileSave = vi.mocked(window.mnemo.profile.save);

// jsdom has no scrollIntoView, and CustomSelect calls it when its list opens.
// Stubbed here rather than in the shared setup: it is this dropdown's need.
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => {}, writable: true });
});

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const withControllers = (controllers: unknown[]) =>
  ({ cpuLoad: 0, memUsed: 0, memTotal: 0, gpuInfo: { controllers } }) as never;

/** Opens the mode dropdown and picks "High performance". */
async function pickHighPerformance(): Promise<void> {
  const user = userEvent.setup();
  await user.click(screen.getByText('System choice'));
  await user.click(await screen.findByText(/High Performance/i));
}

describe('GpuSection', () => {
  it('confirms a dedicated card when the list really named one', async () => {
    profileGet.mockResolvedValue(null);
    metricsGet.mockResolvedValue(withControllers([{ model: 'NVIDIA GeForce RTX 4050' }]));
    profileSave.mockResolvedValue(true);
    render(<GpuSection />);
    await waitFor(() => expect(metricsGet).toHaveBeenCalled());

    await pickHighPerformance();

    await waitFor(() => expect(profileSave).toHaveBeenCalledWith({ gpuMode: 'high-performance' }));
    // Whatever the wording, it must not be the "no dedicated GPU" warning.
    await waitFor(() => expect(screen.queryByText(/saved without a check/i)).not.toBeInTheDocument());
  });

  it('does NOT tell an unmeasured machine it has no dedicated GPU', async () => {
    profileGet.mockResolvedValue(null);
    metricsGet.mockRejectedValue(new Error('probe blew up'));
    profileSave.mockResolvedValue(true);
    render(<GpuSection />);
    await waitFor(() => expect(metricsGet).toHaveBeenCalled());

    await pickHighPerformance();

    // The unknown gets its own sentence rather than borrowing the verdict.
    await waitFor(() => expect(screen.getByText(/saved without a check/i)).toBeInTheDocument());
  });

  it('treats an EMPTY controller list as unmeasured, not as "no card"', async () => {
    profileGet.mockResolvedValue(null);
    metricsGet.mockResolvedValue(withControllers([]));
    profileSave.mockResolvedValue(true);
    render(<GpuSection />);
    await waitFor(() => expect(metricsGet).toHaveBeenCalled());

    await pickHighPerformance();

    await waitFor(() => expect(screen.getByText(/saved without a check/i)).toBeInTheDocument());
  });

  it('says the preference was not stored, and does not ask for a restart', async () => {
    profileGet.mockResolvedValue(null);
    metricsGet.mockResolvedValue(withControllers([{ model: 'NVIDIA GeForce RTX 4050' }]));
    profileSave.mockRejectedValue(new Error('EROFS: read-only file system'));
    render(<GpuSection />);
    await waitFor(() => expect(metricsGet).toHaveBeenCalled());

    await pickHighPerformance();

    await waitFor(() =>
      expect(screen.getByTestId('gpu-save-error')).toHaveTextContent('EROFS: read-only file system'));
    // A restart is only worth asking for once the mode is on disk.
    expect(screen.queryByText(/next start of the app/i)).not.toBeInTheDocument();
    // 🚨 And the selector goes BACK to what the disk holds: a selector left on
    // "High performance" shows a choice that was never stored.
    expect(screen.getByText('System choice')).toBeInTheDocument();
    expect(screen.queryByText(/High Performance/i)).not.toBeInTheDocument();
  });
});
