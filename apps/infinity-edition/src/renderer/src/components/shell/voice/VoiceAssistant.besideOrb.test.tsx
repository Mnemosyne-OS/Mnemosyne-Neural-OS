// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * doc 159 §7, on the REAL session: an app the orb opens is asked BESIDE her —
 * a cartridge through its launcher, a built-in window through onAction.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({ listening: false, start: async () => {}, stop: () => {} }),
}));
const launched = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('../../widgets/launchApp', async (orig) => ({
  ...(await orig<typeof import('../../widgets/launchApp')>()),
  launchAppById: async (...args: unknown[]) => { launched.calls.push(args); return { success: true }; },
}));

import { VoiceAssistant } from './VoiceAssistant';

const getInstalled = () => window.mnemo.plugins.getInstalled as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  launched.calls = [];
  getInstalled().mockResolvedValue({ success: true, plugins: [{ id: 'mnemo-atlas', manifest: { displayName: 'Atlas', widgets: [{ id: 'main', name: 'Atlas' }] } }] });
});

describe('VoiceAssistant — what she opens lands beside her (doc 159 §7)', () => {
  it('a cartridge: the launcher is told', async () => {
    render(<VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} typedField />);
    // The installed apps are read once the session opens.
    await waitFor(() => expect(getInstalled()).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const input = screen.getByTestId('orb-typed').querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Ouvre Atlas' } });
    act(() => { fireEvent.submit(input.closest('form') as HTMLFormElement); });
    await waitFor(() => expect(launched.calls.length).toBe(1));
    expect(launched.calls[0]).toEqual(['mnemo-atlas', { besideOrb: true }]);
  });
});
