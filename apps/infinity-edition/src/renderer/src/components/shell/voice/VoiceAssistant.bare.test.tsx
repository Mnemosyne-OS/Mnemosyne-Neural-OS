// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The bare session: the pinned orb « orb only » (doc 156 §6).
 *
 * Field 2026-10-14 (Tony, over a YouTube page): the orb out of Mnemosyne
 * talked in a dark panel full of words; he wanted the orb and its motion
 * alone. Pinned here on the REAL session (the aura and the microphone are
 * stubbed): bare draws the orb you press and not one word, the same session
 * without `bare` draws its words (so the first check discriminates), and an
 * error the colour alone cannot explain brings the words back and tells the
 * host to make room for them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: (p: { around?: number }) => <canvas data-testid="orb-aura" data-around={p.around} /> }));
// The pill that names what loads (70de63cd3) speaks on purpose and has its own
// tests (OrbIsland.test.tsx); here only the session's own words are counted.
vi.mock('./OrbIsland', () => ({ OrbIsland: () => null }));
// The loader measures an SVG path, which jsdom does not lay out.
vi.mock('../InfinityLoader', () => ({ default: () => null }));

/** The microphone's error callback, captured from the last listen the session started. */
const mic = { onError: null as null | ((code: string) => void) };
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({
    listening: false,
    start: async (_lang: string | undefined, _onResult: unknown, onError: (code: string) => void) => { mic.onError = onError; },
    stop: () => {},
  }),
}));

import { VoiceAssistant } from './VoiceAssistant';

function mount(bare: boolean, onNeedsWords = vi.fn()) {
  const view = render(
    <VoiceAssistant
      open
      variant="inline"
      orbSize={120}
      onClose={() => {}}
      lang="fr"
      widgets={[]}
      onAction={() => {}}
      bare={bare}
      onNeedsWords={onNeedsWords}
    />,
  );
  return { ...view, onNeedsWords };
}

beforeEach(() => {
  mic.onError = null;
  localStorage.removeItem('mnemo:orb_face');
});

describe('VoiceAssistant — bare (the pinned orb « orb only »)', () => {
  // [DOC-31 §14.14] Field 2026-10-16: the light drawn beside her on the board.
  // It is now placed just before her, at the middle of the session, measuring nothing.
  it('places her light just before the orb you press, centred on her', async () => {
    mount(true);
    const aura = await screen.findByTestId('orb-aura');
    expect(aura.nextElementSibling?.matches('button[data-orb-anchor]')).toBe(true);
    expect(aura.getAttribute('data-around')).toBe('128');
  });

  it('draws the orb you press and not one word', () => {
    const { container, onNeedsWords } = mount(true);
    expect(screen.getByTestId('voice-bare')).toBeTruthy();
    expect(container.querySelector('button[data-orb-anchor]')).not.toBeNull();
    // No status line, no starters, no « Terminer »: nothing to read at all.
    expect(container.textContent?.trim()).toBe('');
    expect(container.querySelectorAll('button')).toHaveLength(1);
    expect(onNeedsWords).toHaveBeenLastCalledWith(false);
  });

  it('draws its words without `bare` (the check above is not vacuous)', () => {
    const { container } = mount(false);
    expect(screen.queryByTestId('voice-bare')).toBeNull();
    expect(container.textContent?.trim()).not.toBe('');
  });

  it('brings the words back for an error, and tells the host to make room', async () => {
    const { container, onNeedsWords } = mount(true);
    // A press on the orb opens the microphone, which refuses.
    act(() => { (container.querySelector('button[data-orb-anchor]') as HTMLButtonElement).click(); });
    await waitFor(() => expect(mic.onError).not.toBeNull());
    act(() => { mic.onError?.('mic-denied'); });
    expect(screen.queryByTestId('voice-bare')).toBeNull();
    expect(container.textContent).toContain('⚠');
    expect(onNeedsWords).toHaveBeenLastCalledWith(true);
  });

  it('tells the host the words are gone when the session ends', () => {
    const { unmount, onNeedsWords } = mount(true);
    onNeedsWords.mockClear();
    unmount();
    expect(onNeedsWords).toHaveBeenCalledWith(false);
  });
});
