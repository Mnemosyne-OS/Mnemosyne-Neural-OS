// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Forge 3D's model in Settings › Video (doc 235): the download is offered with
 * its size, the removal once installed, and a refusal or an unreadable state
 * is said, never swallowed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Forge3dSection from './Forge3dSection';

type Fn = ReturnType<typeof vi.fn>;
const f3 = () => window.mnemo.forge3d as unknown as { status: Fn; setup: Fn; remove: Fn };
const view = (over: Record<string, unknown>) => ({
  success: true,
  data: { supported: true, ready: false, busy: false, downloadBytes: 3_100_360_837, reason: 'FORGE_NOT_INSTALLED', ...over },
});

describe('Forge3dSection', () => {
  beforeEach(() => {
    for (const k of ['status', 'setup', 'remove'] as const) f3()[k].mockReset();
    f3().setup.mockResolvedValue(view({ ready: true, downloadBytes: 0, reason: null }));
    f3().remove.mockResolvedValue(view({}));
  });

  it('offers the download with its size and downloads on click', async () => {
    f3().status.mockResolvedValue(view({}));
    render(<Forge3dSection />);
    const button = await screen.findByRole('button', { name: /^download$/i });
    expect(document.body.textContent).toMatch(/GLB-3D-Coder 4B/);
    expect(document.body.textContent).toMatch(/to download/);
    fireEvent.click(button);
    await waitFor(() => expect(f3().setup).toHaveBeenCalledOnce());
  });

  it('once installed: ready, and the model can be removed', async () => {
    f3().status.mockResolvedValue(view({ ready: true, downloadBytes: 0, reason: null }));
    render(<Forge3dSection />);
    await screen.findByText(/ready/i);
    expect(screen.queryByRole('button', { name: /^download$/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /remove the model/i }));
    await waitFor(() => expect(f3().remove).toHaveBeenCalledOnce());
  });

  it('says so on a machine it does not run on, with no download', async () => {
    f3().status.mockResolvedValue(view({ supported: false, reason: 'FORGE_UNSUPPORTED' }));
    render(<Forge3dSection />);
    await screen.findByText(/Windows 64-bit only/i);
    expect(screen.queryByRole('button', { name: /^download$/i })).toBeNull();
  });

  it('a refused download is said with its code', async () => {
    f3().status.mockResolvedValue(view({}));
    f3().setup.mockResolvedValueOnce({ success: false, error: 'DOWNLOAD_STALLED:60s' });
    render(<Forge3dSection />);
    fireEvent.click(await screen.findByRole('button', { name: /^download$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('DOWNLOAD_STALLED:60s');
  });

  it('an unreadable state offers a retry', async () => {
    f3().status.mockResolvedValueOnce({ success: false, error: 'nope' }).mockResolvedValue(view({}));
    render(<Forge3dSection />);
    fireEvent.click(await screen.findByRole('button', { name: /retry/i }));
    await screen.findByRole('button', { name: /^download$/i });
  });
});
