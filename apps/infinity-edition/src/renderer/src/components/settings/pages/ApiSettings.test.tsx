// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.test.tsx — a mode switch must not leave a stale model selection
 * behind.
 *
 * Column 01 only ever shows LOCAL models once 'hybrid' (or 'local') is active,
 * so a cloud id picked while in 'cloud' mode (e.g. 'jina-cloud') becomes
 * invisible in the picker on switching to 'hybrid' — but without a fix, it
 * stayed in state. resolveDualEmbedding's hybrid branch then passed that id
 * straight through as if it were a local model name (see
 * models.catalog.test.ts for the engine-side guard). This pins the UI-side fix:
 * switching mode re-picks a valid model for the new mode's pool.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ApiSettings from './ApiSettings';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

function mount() {
  return render(<ApiSettings />);
}

const cloudModeBtn  = () => screen.getByText('api.col01.mode_cloud_label');
const hybridModeBtn = () => screen.getByText('api.col01.mode_hybrid_label');
const saveBtn        = () => screen.getByText('api.save');
const saveConfigMock = () => window.mnemo.model.saveConfig as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});
afterEach(() => cleanup());

describe('ApiSettings — switching mode does not leave a stale model behind', () => {
  it('re-picks a local model when a cloud pick survives cloud → hybrid', async () => {
    mount();
    fireEvent.click(cloudModeBtn());
    fireEvent.click(await screen.findByText('Jina AI (cloud)'));
    fireEvent.click(hybridModeBtn());
    fireEvent.click(saveBtn());

    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    const cfg = saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;

    expect(cfg.embeddingMode).toBe('hybrid');
    expect(cfg.embedModel).not.toBe('jina-cloud');
    const dual = cfg.dualEmbedding as { primary: { provider: string; model: string } };
    expect(dual.primary.provider).toBe('local-transformers');
    expect(dual.primary.model).not.toBe('jina-cloud');
  });
});

describe('ApiSettings — "unsaved" is cleared by the verdict, never before it', () => {
  it('keeps the unsaved badge when main refuses the save', async () => {
    saveConfigMock().mockResolvedValueOnce({ success: false, error: 'KEYSTORE_REFUSED' });
    mount();
    fireEvent.click(cloudModeBtn());
    expect(screen.getByText(/api\.unsaved/)).toBeTruthy();
    fireEvent.click(saveBtn());
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    // The refusal is said, and the badge stays: nothing reached the disk.
    await waitFor(() => expect(screen.getByText('api.keyStoreRefused')).toBeTruthy());
    expect(screen.getByText(/api\.unsaved/)).toBeTruthy();
  });

  it('clears the badge once main has confirmed the save', async () => {
    saveConfigMock().mockResolvedValueOnce({ success: true });
    mount();
    fireEvent.click(cloudModeBtn());
    expect(screen.getByText(/api\.unsaved/)).toBeTruthy();
    fireEvent.click(saveBtn());
    await waitFor(() => expect(screen.queryByText(/api\.unsaved/)).toBeNull());
  });
});

describe('ApiSettings — the key transfer is the first card of the Access tab', () => {
  // Field 2026-10-14: at the foot of the keys column nobody found it. The
  // columns became tabs (2026-10-22); it heads its own tab instead.
  it('renders once, in the first card of Access, before the keys', () => {
    mount();
    const cards = screen.getAllByTestId('key-transfer-card');
    expect(cards).toHaveLength(1);
    const panel = document.getElementById('api-panel-keys')!;
    expect(panel.firstElementChild!.contains(cards[0]!)).toBe(true);
    expect(panel.children).toHaveLength(2);
  });
});
