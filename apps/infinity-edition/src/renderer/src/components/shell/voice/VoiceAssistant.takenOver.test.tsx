// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Two windows, one microphone (doc 31 §14.14, Tony 2026-10-16: « Micro : arrêt
 * sans erreur »). Main keeps ONE live Whisper stream (§12.11): a session in
 * another window that opens it takes it over, and this one's next read is
 * refused STREAM_TAKEN_OVER. Inside one window a newer session already closes
 * this one without a word (voiceSession); across windows it is the same
 * rule: the conversation ends, never an error in red.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, waitFor, screen } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

/** The error callback of each listen the session opened. */
const mic = { errors: [] as Array<(code: string) => void> };
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({
    listening: false,
    start: async (_lang: string | undefined, _onResult: unknown, onError: (code: string) => void) => { mic.errors.push(onError); },
    stop: () => {},
  }),
}));

import { VoiceAssistant } from './VoiceAssistant';

beforeEach(() => { mic.errors = []; });

function mount(onClose: () => void) {
  render(<VoiceAssistant open variant="inline" orbSize={120} onClose={onClose} lang="fr" widgets={[]} onAction={() => {}} />);
}

describe('VoiceAssistant — its stream taken by another window', () => {
  it('ends the conversation without an error', async () => {
    const onClose = vi.fn();
    mount(onClose);
    await waitFor(() => expect(mic.errors.length).toBeGreaterThanOrEqual(1));
    act(() => { mic.errors[0]!('STREAM_TAKEN_OVER'); });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(en.chat.voiceEngineBusy)).toBeNull();
  });

  it('a busy engine (another transcription running) is still said', async () => {
    const onClose = vi.fn();
    mount(onClose);
    await waitFor(() => expect(mic.errors.length).toBeGreaterThanOrEqual(1));
    act(() => { mic.errors[0]!('ENGINE_BUSY'); });
    expect(onClose).not.toHaveBeenCalled();
  });
});
