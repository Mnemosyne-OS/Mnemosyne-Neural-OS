// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Modèle » on the orb's ring (doc 31 §14.16). Tony, 2026-11-08, over the
 * ring: an icon to switch the model, cloud and local apart. Driven on the orb
 * fixed on the screen; the called orb wears the same hook.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import ScreenOrb from './ScreenOrb';
import OrbModelLoadHost from './OrbModelLoadHost';
import { writeScreenOrb } from './screenOrbStore';
import { writeOrbHelpClosed } from './orbHelpStore';
import { resetOrbListenForTests } from './orbListenStore';
import { ORB_MODEL_LOAD_EVENT } from './orbRingToolsModel';

type Fn = ReturnType<typeof vi.fn>;
const model = () => window.mnemo.model as unknown as { getConfig: Fn; getInstalled: Fn; isReady: Fn; saveConfig: Fn };
const tool = (key: string) => screen.getByTestId(`orb-ring-tool-${key}`);
const press = (key: string) => {
  fireEvent.pointerDown(tool(key), { button: 0 });
  fireEvent.pointerUp(tool(key), { button: 0 });
};

function pinned() {
  writeScreenOrb({ open: true, cx: 400, cy: 400 });
  render(<ScreenOrb />);
  fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
  model().getConfig.mockReset().mockResolvedValue({ mode: 'local', local: { activeModel: 'lfm3-1.7b' } });
  model().getInstalled.mockReset().mockResolvedValue([
    { id: 'lfm3-1.7b', label: 'LFM3 1.7B', task: 'llm' },
    { id: 'qwen35-2b', label: 'Qwen3.5 2B', task: 'llm' },
  ]);
  model().isReady.mockReset().mockResolvedValue(true);
  model().saveConfig.mockClear();
});

describe('« Modèle » on the ring', () => {
  it('names the active model, and a short press opens the list: cloud first, then local, under their headings', async () => {
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM3 1.7B'));
    press('model');
    const menu = await screen.findByTestId('orb-ring-menu-model');
    const text = menu.textContent ?? '';
    expect(text.indexOf('Cloud')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Cloud')).toBeLessThan(text.indexOf('Local'));
    expect(text.indexOf('Mnemosyne')).toBeLessThan(text.indexOf('Local'));
    expect(text.indexOf('Qwen3.5 2B')).toBeGreaterThan(text.indexOf('Local'));
    expect(screen.getByTestId('orb-ring-variant-lfm3-1.7b').getAttribute('aria-current')).toBe('true');
  });

  it('a cloud model switches the app model at once', async () => {
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM3 1.7B'));
    press('model');
    fireEvent.click(await screen.findByTestId('orb-ring-variant-mnemo-cloud'));
    await waitFor(() => expect(model().saveConfig).toHaveBeenCalledWith({ llmModel: 'mnemo-cloud' }));
  });

  it('a local model goes to the loading ritual over the board, never straight to the config', async () => {
    const heard = vi.fn();
    window.addEventListener(ORB_MODEL_LOAD_EVENT, heard);
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM3 1.7B'));
    press('model');
    fireEvent.click(await screen.findByTestId('orb-ring-variant-qwen35-2b'));
    expect(heard).toHaveBeenCalledOnce();
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ id: 'qwen35-2b', group: 'local' });
    expect(model().saveConfig).not.toHaveBeenCalled();
    window.removeEventListener(ORB_MODEL_LOAD_EVENT, heard);
  });
});

describe('OrbModelLoadHost', () => {
  it('draws the loading ritual for a local model, and ignores anything else', () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<OrbModelLoadHost />);
    act(() => { window.dispatchEvent(new CustomEvent(ORB_MODEL_LOAD_EVENT, { detail: { id: 'mnemo-cloud', label: 'Cloud row', group: 'cloud' } })); });
    expect(screen.queryByText(/Cloud row/)).toBeNull();
    act(() => { window.dispatchEvent(new CustomEvent(ORB_MODEL_LOAD_EVENT, { detail: { id: 'qwen35-2b', label: 'Qwen3.5 2B', group: 'local' } })); });
    expect(screen.getAllByText(/Qwen3.5 2B/).length).toBeGreaterThan(0);
    quiet.mockRestore();
  });
});
