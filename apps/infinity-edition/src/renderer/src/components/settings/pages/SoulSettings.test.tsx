// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SoulSettings.test.tsx — 2026-11-14 audit, PSY-3.
 *
 * « Forget this personality » cleared it at the first click (`soul:clear`
 * rewrites the default config and empties the prompt; only the original
 * soul.json brings it back), next to a switch that said nothing about what it
 * turns on. Someone who only wanted a pause could lose the personality.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SoulSettings from './SoulSettings';

const get = vi.mocked(window.mnemo.soul.get);
const clear = vi.mocked(window.mnemo.soul.clear);
const setEnabled = vi.mocked(window.mnemo.soul.setEnabled);

const SOUL = { enabled: true, source: 'psyche', name: 'Iris', archetype: 'INFJ', personaPrompt: 'p', personaBlock: 'b' };
const NONE = { enabled: false, source: 'none', name: '', personaPrompt: '', personaBlock: '' };

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('SoulSettings — the switch says what it does, forgetting asks first (PSY-3)', () => {
  it('the switch beside the name is labelled, in words and for screen readers', async () => {
    get.mockResolvedValue({ success: true, data: SOUL } as never);
    setEnabled.mockResolvedValue({ success: true, data: { ...SOUL, enabled: false } } as never);
    render(<SoulSettings />);

    const sw = await screen.findByRole('switch', { name: 'Use this personality' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Use this personality')).toBeInTheDocument();
    await userEvent.click(sw);
    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith(false));
    expect(clear).not.toHaveBeenCalled();
  });

  it('the first click on Forget only arms it and says what follows; the second one forgets', async () => {
    get.mockResolvedValue({ success: true, data: SOUL } as never);
    clear.mockResolvedValue({ success: true, data: NONE } as never);
    render(<SoulSettings />);

    await userEvent.click(await screen.findByRole('button', { name: /Forget this personality/ }));
    expect(clear).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('To get it back, import its soul.json file again.');

    await userEvent.click(screen.getByRole('button', { name: /Confirm forgetting/ }));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('switch', { name: 'Use this personality' })).not.toBeInTheDocument());
  });

  it('disarms after 4 s: a late second click arms again and forgets nothing', async () => {
    get.mockResolvedValue({ success: true, data: SOUL } as never);
    render(<SoulSettings />);
    const forget = await screen.findByRole('button', { name: /Forget this personality/ });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(forget);
      expect(screen.getByRole('button', { name: /Confirm forgetting/ })).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(4100); });
      fireEvent.click(screen.getByRole('button', { name: /Forget this personality/ }));
      expect(clear).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
