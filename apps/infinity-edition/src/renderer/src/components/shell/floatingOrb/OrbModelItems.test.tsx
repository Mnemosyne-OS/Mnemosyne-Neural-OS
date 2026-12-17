// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The model part of the board orb's menu (doc 31 §14.15): the same list as
 * the chat's model pill, the active model checked; a cloud pick switches the
 * app's model at once, a local pick goes to the host's loading ritual.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useI18n } from '../../../i18n/useI18n';
import OrbModelItems from './OrbModelItems';

type Fn = ReturnType<typeof vi.fn>;
const model = () => window.mnemo.model as unknown as { getConfig: Fn; getInstalled: Fn; isReady: Fn; saveConfig: Fn; getCloudKeyStatus: Fn };

function Items({ onPickLocal = vi.fn(), onClose = vi.fn() }: { onPickLocal?: Fn; onClose?: Fn }) {
  const { t } = useI18n();
  return <OrbModelItems t={t} onPickLocal={onPickLocal} onClose={onClose} />;
}

beforeEach(() => {
  model().getConfig.mockReset().mockResolvedValue({ mode: 'local', local: { activeModel: 'lfm3-1.7b' } });
  model().getInstalled.mockReset().mockResolvedValue([
    { id: 'lfm3-1.7b', label: 'LFM3 1.7B', task: 'llm' },
    { id: 'qwen35-2b', label: 'Qwen3.5 2B', task: 'llm' },
  ]);
  model().isReady.mockReset().mockResolvedValue(true);
  model().saveConfig.mockClear();
});

describe('OrbModelItems', () => {
  it('lists the cloud and local models that can answer, the active one checked', async () => {
    render(<Items />);
    const active = await screen.findByTestId('orb-model-lfm3-1.7b');
    expect(active.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('orb-model-qwen35-2b').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('orb-model-mnemo-cloud')).toBeTruthy();
  });

  it('a cloud pick switches the app model at once and closes the menu', async () => {
    const onClose = vi.fn();
    const onPickLocal = vi.fn();
    render(<Items onClose={onClose} onPickLocal={onPickLocal} />);
    fireEvent.click(await screen.findByTestId('orb-model-mnemo-cloud'));
    expect(onClose).toHaveBeenCalledOnce();
    await waitFor(() => expect(model().saveConfig).toHaveBeenCalledWith({ llmModel: 'mnemo-cloud' }));
    expect(onPickLocal).not.toHaveBeenCalled();
  });

  it('a local pick goes to the loading ritual, never straight to the config', async () => {
    const onPickLocal = vi.fn();
    render(<Items onPickLocal={onPickLocal} />);
    fireEvent.click(await screen.findByTestId('orb-model-qwen35-2b'));
    expect(onPickLocal).toHaveBeenCalledWith(expect.objectContaining({ id: 'qwen35-2b', group: 'local' }));
    expect(model().saveConfig).not.toHaveBeenCalled();
  });

  it('picking the active model only closes the menu', async () => {
    const onClose = vi.fn();
    const onPickLocal = vi.fn();
    render(<Items onClose={onClose} onPickLocal={onPickLocal} />);
    fireEvent.click(await screen.findByTestId('orb-model-lfm3-1.7b'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onPickLocal).not.toHaveBeenCalled();
    expect(model().saveConfig).not.toHaveBeenCalled();
  });

  it('an unreadable config is said', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    model().getConfig.mockReset().mockRejectedValue(new Error('IPC down'));
    render(<Items />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read/i);
    quiet.mockRestore();
  });
});
