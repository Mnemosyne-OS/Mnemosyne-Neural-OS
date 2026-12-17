// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NvidiaSettings.refusal.test.tsx — a refused save is a refused save (doc 169 §3).
 *
 * `model:saveConfig` answers a refusal instead of throwing; the switch used
 * to stay flipped and ask for a restart over a backend that was never
 * stored. Promoted from the review's probe.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import NvidiaSettings from './NvidiaSettings';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

const metricsGet = vi.mocked(window.mnemo.metrics.get);
const getConfig = vi.mocked(window.mnemo.model.getConfig);
const saveConfig = vi.mocked(window.mnemo.model.saveConfig);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('NVIDIA: a refused save is a refused save', () => {
  it('puts the switch back, names the refusal, and asks for no restart', async () => {
    setLang('en');
    getConfig.mockResolvedValue({ local: { gpuBackend: 'cpu' } } as never);
    metricsGet.mockResolvedValue({ cpuLoad: 0, memUsed: 0, memTotal: 0, gpuInfo: { controllers: [{ model: 'NVIDIA GeForce RTX 4050' }] } } as never);
    saveConfig.mockResolvedValue({ success: false, error: 'DISK_WRITE_FAILED' } as never);

    render(<NvidiaSettings />);
    const sw = await screen.findByRole('switch');
    expect(sw).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(sw);
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('DISK_WRITE_FAILED'));
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText(en.nvidia.restartBtn)).toBeNull();
  });
});
