// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.selfhosted.test.tsx — Settings › Intelligence after an install
 * configured through the ONBOARDING wizard (doc 97, verification pass of
 * 2026-09-30).
 *
 * The wizard writes the server address through `model.saveConfig` only, never
 * `localStorage['mnemo:ai-config']`. The page read its address from that key
 * alone and sends the field on EVERY save (its presence is what lets main clear
 * it), so its first save after a wizard install erased the address and moved
 * the route to the page's default provider.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ApiSettings from './ApiSettings';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const saveConfigMock = () => window.mnemo.model.saveConfig as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear(); // a wizard install never wrote mnemo:ai-config
});
afterEach(() => cleanup());

const getConfigMock = () => window.mnemo.model.getConfig as ReturnType<typeof vi.fn>;

describe('first Settings save after a wizard-configured self-hosted install', () => {
  it('keeps the address and the route that main holds', async () => {
    getConfigMock().mockResolvedValueOnce({ cloud: { provider: 'selfhosted', baseUrl: 'http://10.0.0.12:8000/v1' } });
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    // Any unrelated change makes the page dirty: here, the embedding mode.
    fireEvent.click(screen.getByText('api.col01.mode_cloud_label'));
    await waitFor(() => {
      fireEvent.click(screen.getByText('api.save'));
      expect(saveConfigMock()).toHaveBeenCalled();
    });
    const cfg = saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
    expect(cfg.selfHostedBaseUrl).toBe('http://10.0.0.12:8000/v1');
    expect(cfg.llmModel).toBe('selfhosted');
  });

  it('an address typed in the page is never overwritten by the late answer', async () => {
    localStorage.setItem('mnemo:ai-config', JSON.stringify({ selfHostedBaseUrl: 'http://typed:9000/v1' }));
    getConfigMock().mockResolvedValueOnce({ cloud: { provider: 'gemini', baseUrl: 'http://old:8000/v1' } });
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    fireEvent.click(screen.getByText('api.col01.mode_cloud_label'));
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    const cfg = saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
    expect(cfg.selfHostedBaseUrl).toBe('http://typed:9000/v1');
    expect(cfg.llmModel).not.toBe('selfhosted');
  });
});

describe('a context window main refused (verification pass, 2026-10-17)', () => {
  it('says it was not saved, in the place of the tick', async () => {
    getConfigMock().mockResolvedValueOnce({ cloud: { provider: 'selfhosted', baseUrl: 'http://localhost:11434/v1' } });
    saveConfigMock().mockResolvedValueOnce({ success: true, windowRefused: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    fireEvent.click(screen.getByText('api.col01.mode_cloud_label'));
    fireEvent.click(screen.getByText('api.save'));
    expect((await screen.findByTestId('api-key-save-error')).textContent).toContain('api.selfHosted.contextWindowNotSaved');
    expect(screen.queryByText('api.saved'), 'drew "saved" over a window that was not saved').toBeNull();
  });
});
