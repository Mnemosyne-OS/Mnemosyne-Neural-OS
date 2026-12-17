// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalAgentsSection.test.tsx — the Settings section of doc 266.
 *
 * What must hold: the key never arrives with the status (only on a click), a
 * model that cannot act cannot be chosen, and the three data states render.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LocalAgentsSection from './LocalAgentsSection';

const WAIT = { timeout: 8000 };

const base = {
  enabled: true, running: true, model: 'lfm25-8b-a1b-q4', baseUrl: 'http://127.0.0.1:7439/v1', modelId: 'mnemosyne-local',
  models: [
    { id: 'lfm25-8b-a1b-q4', name: 'LFM2.5 8B', cannotAct: null },
    { id: 'lfm25-24b-a2b-q4', name: 'LFM2.5 24B', cannotAct: 'context-too-small' },
    { id: 'qwen35-2b-q4', name: 'Qwen 3.5 2B', cannotAct: 'not-server-engine' },
  ],
  localCallsToday: 3, dailyLocalCallCap: 2000,
};
const status = vi.fn();
const revealKey = vi.fn();
const setConfig = vi.fn();

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  status.mockReset(); revealKey.mockReset(); setConfig.mockReset();
  (window as unknown as { mnemo: unknown }).mnemo = { localAgents: { status, revealKey, setConfig } };
});

describe('LocalAgentsSection', () => {
  it('shows the address and model name, masks the key until asked', async () => {
    status.mockResolvedValue({ success: true, data: base });
    revealKey.mockResolvedValue({ success: true, data: { key: 'k'.repeat(64) } });
    render(<LocalAgentsSection />);
    expect(await screen.findByText('http://127.0.0.1:7439/v1', undefined, WAIT)).toBeTruthy();
    expect(screen.getByText('mnemosyne-local')).toBeTruthy();
    expect(screen.getByTestId('local-agents-key').textContent).not.toContain('k');
    expect(revealKey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    await waitFor(() => expect(screen.getByTestId('local-agents-key').textContent).toBe('k'.repeat(64)), WAIT);
  });

  it('greys out the models that cannot act, with the reason', async () => {
    status.mockResolvedValue({ success: true, data: base });
    render(<LocalAgentsSection />);
    const small = await screen.findByRole('option', { name: /LFM2.5 24B \(window under 64,000 tokens\)/ }, WAIT);
    expect((small as HTMLOptionElement).disabled).toBe(true);
    expect((screen.getByRole('option', { name: /Qwen 3\.5 2B \(cannot run agent tools\)/ }) as HTMLOptionElement).disabled).toBe(true);
    expect((screen.getByRole('option', { name: 'LFM2.5 8B' }) as HTMLOptionElement).disabled).toBe(false);
  });

  it('switching on sends enabled: true', async () => {
    status.mockResolvedValue({ success: true, data: { ...base, enabled: false, running: false } });
    setConfig.mockResolvedValue({ success: true, data: base });
    render(<LocalAgentsSection />);
    fireEvent.click(await screen.findByRole('checkbox', undefined, WAIT));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ enabled: true }), WAIT);
    expect(await screen.findByText('http://127.0.0.1:7439/v1', undefined, WAIT)).toBeTruthy();
  });

  it('says so when the status cannot be read', async () => {
    status.mockResolvedValue({ success: false, error: 'BOOM' });
    render(<LocalAgentsSection />);
    expect((await screen.findByRole('alert', undefined, WAIT)).textContent).toContain('BOOM');
  });
});
