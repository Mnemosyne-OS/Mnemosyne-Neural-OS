// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb out of Mnemosyne wears the same options as the orbs in it (doc 31
 * §14.17, Tony 2026-11-08: every orb in every state). Her gear and « Modèle »
 * open over the board: their events cross the relay, and bring Mnemosyne to
 * the front.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

import FloatingOrbApp from './FloatingOrbApp';
import { ORB_MODEL_LOAD_EVENT, ORB_STUDIO_OPEN_EVENT } from './orbRingToolsModel';
import { ORB_RELAY_EVENTS, ORB_RELAY_RAISES } from '../../../../../shared/windows/floatingOrbModel';

type Fn = ReturnType<typeof vi.fn>;
const model = () => window.mnemo.model as unknown as { getConfig: Fn; getInstalled: Fn; isReady: Fn };
const tool = (key: string) => screen.getByTestId(`orb-ring-tool-${key}`);
const press = (key: string) => {
  fireEvent.pointerDown(tool(key), { button: 0 });
  fireEvent.pointerUp(tool(key), { button: 0 });
};

beforeEach(() => {
  localStorage.setItem('mnemo:orb_bare', 'false');
  vi.mocked(window.mnemo.orbFloat.relay).mockClear();
  model().getConfig.mockReset().mockResolvedValue({ mode: 'local', local: { activeModel: 'lfm3-1.7b' } });
  model().getInstalled.mockReset().mockResolvedValue([
    { id: 'lfm3-1.7b', label: 'LFM3 1.7B', task: 'llm' },
    { id: 'qwen35-2b', label: 'Qwen3.5 2B', task: 'llm' },
  ]);
  model().isReady.mockReset().mockResolvedValue(true);
});

describe('the orb out of Mnemosyne, aligned', () => {
  it('wears the gear and « Modèle » beside her mode, open mind, way home and close', () => {
    render(<FloatingOrbApp />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    const keys = Array.from(document.querySelectorAll('[data-testid^="orb-ring-tool-"]'))
      .map(el => el.getAttribute('data-testid')?.replace('orb-ring-tool-', ''));
    expect(keys).toEqual(['customize', 'model', 'mode', 'mind', 'bringBack', 'close']);
  });

  it('her gear reaches the board through the relay', async () => {
    render(<FloatingOrbApp />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    press('customize');
    await waitFor(() => expect(window.mnemo.orbFloat.relay).toHaveBeenCalledWith(ORB_STUDIO_OPEN_EVENT, null));
  });

  it('a local model picked on her ring reaches the loading ritual on the board, through the relay', async () => {
    render(<FloatingOrbApp />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM3 1.7B'));
    press('model');
    fireEvent.click(await screen.findByTestId('orb-ring-variant-qwen35-2b'));
    await waitFor(() => expect(window.mnemo.orbFloat.relay).toHaveBeenCalledWith(
      ORB_MODEL_LOAD_EVENT, expect.objectContaining({ id: 'qwen35-2b', group: 'local' }),
    ));
  });

  it('both events are relayable and bring Mnemosyne to the front', () => {
    for (const e of [ORB_STUDIO_OPEN_EVENT, ORB_MODEL_LOAD_EVENT]) {
      expect(ORB_RELAY_EVENTS as readonly string[]).toContain(e);
      expect(ORB_RELAY_RAISES as readonly string[]).toContain(e);
    }
  });
});
