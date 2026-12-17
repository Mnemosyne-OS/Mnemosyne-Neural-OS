// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Video, two tabs (2026-10-23): Editing and 3D, then NVIDIA,
 * which was its own rail entry. The NVIDIA tab reads the model config, the
 * GPU list and the text encoder's state, so it is mounted at its first
 * visit only (doc 169): opening Video for ffmpeg must not pay for it.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import VideoSettings from './VideoSettings';
import { consumeSettingsDeepLink, installDoorLink, openSettingsAt } from '../../../lib/settingsDeepLink';

const metricsGet = vi.mocked(window.mnemo.metrics.get);
const getConfig = vi.mocked(window.mnemo.model.getConfig);
const embedStatus = vi.mocked(window.mnemo.embedSpace.status);

const TAB_KEY = 'mnemo:video_settings_tab';

beforeEach(() => { localStorage.removeItem(TAB_KEY); });
afterEach(() => { cleanup(); vi.clearAllMocks(); consumeSettingsDeepLink(); });

describe('Settings › Video — the NVIDIA tab', () => {
  it('opens on Editing and asks nothing about the graphics card', async () => {
    render(<VideoSettings />);
    await waitFor(() => expect(window.mnemo.videoTools.status).toHaveBeenCalled());

    expect(screen.getByRole('tab', { name: /^GPU$/ })).toHaveAttribute('aria-selected', 'false');
    expect(getConfig).not.toHaveBeenCalled();
    expect(metricsGet).not.toHaveBeenCalled();
    expect(embedStatus).not.toHaveBeenCalled();
    expect(window.mnemo.model.getStatus).not.toHaveBeenCalled();
    expect(screen.queryByTestId('nvidia-detection')).toBeNull();
  });

  it('mounts the NVIDIA cards at the first visit, and remembers the tab', async () => {
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    metricsGet.mockResolvedValue({ cpuLoad: 0, memUsed: 0, memTotal: 0, gpuInfo: { controllers: [{ model: 'NVIDIA GeForce RTX 4050' }] } } as never);
    render(<VideoSettings />);

    fireEvent.click(screen.getByRole('tab', { name: /^GPU$/ }));
    await waitFor(() =>
      expect(screen.getByTestId('nvidia-detection')).toHaveTextContent('NVIDIA GeForce RTX 4050'));
    expect(localStorage.getItem(TAB_KEY)).toBe('nvidia');
  });

  it('🚨 an install door lands on Editing even when NVIDIA is remembered, and never mounts it', async () => {
    localStorage.setItem(TAB_KEY, 'nvidia');
    openSettingsAt(installDoorLink('video'));
    render(<VideoSettings />);
    await waitFor(() => expect(window.mnemo.videoTools.status).toHaveBeenCalled());

    expect(screen.getByRole('tab', { name: /^GPU$/ })).toHaveAttribute('aria-selected', 'false');
    expect(metricsGet).not.toHaveBeenCalled();
    expect(embedStatus).not.toHaveBeenCalled();
    // Served for that visit only: the remembered tab stays the person's pick.
    expect(localStorage.getItem(TAB_KEY)).toBe('nvidia');
    expect(consumeSettingsDeepLink()).toBeNull();
  });

  // 2026-11-14 (settings-toggle-10px): what ffmpeg is for was 10.5 px muted,
  // the smallest and greyest line of the card, read before a download.
  it('says what ffmpeg is for at the Settings sub-line size', async () => {
    render(<VideoSettings />);
    const sub = await screen.findByText('Joins and cuts films, on this computer. Used by the apps that offer it.');
    expect(sub.style.fontSize).toBe('12px');
  });

  it('a remembered NVIDIA tab mounts its cards on arrival', async () => {
    localStorage.setItem(TAB_KEY, 'nvidia');
    getConfig.mockResolvedValue({ local: { gpuBackend: 'auto' } } as never);
    render(<VideoSettings />);

    expect(screen.getByRole('tab', { name: /^GPU$/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(metricsGet).toHaveBeenCalled());
  });
});
