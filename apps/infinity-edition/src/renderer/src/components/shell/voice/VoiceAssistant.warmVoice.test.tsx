// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb warms the voice it SPEAKS with (doc 31 §13.3).
 *
 * Read-aloud and the conversation may run two different local engines
 * (`readLocalEngine` / `readVoiceEngine`, the split of localTtsEngines.ts). The
 * orb used to warm read-aloud's engine when it opened and speak with its own:
 * its first word paid the whole cold start, a model it never used sat in VRAM,
 * and the title bar's « voicing » step looked for a warm-up of ITS engine that
 * nobody had started, so it said « making the voice » over a 45 s load.
 *
 * The harness is VoiceAssistant.island.test.tsx's, with the real warm-up
 * (ttsPipeline) instead of a stub.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import { useState } from 'react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

const mic = {
  results: [] as Array<(text: string, wav: ArrayBuffer | null) => void>,
  setListening: null as ((v: boolean) => void) | null,
};
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => {
    const [listening, setListening] = useState(false);
    mic.setListening = setListening;
    return {
      listening,
      start: async (_lang: unknown, onResult: (text: string, wav: ArrayBuffer | null) => void) => { mic.results.push(onResult); },
      stop: () => { setListening(false); },
    };
  },
}));

/** The voice: a stream that never plays, so the turn stays on « voicing ». */
const speech = { created: 0 };
vi.mock('../../widgets/chat/useTextToSpeech', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../widgets/chat/useTextToSpeech')>();
  return {
    ...real, // the REAL warmLocalIfConfigured: it is what this file pins
    useTextToSpeech: () => {
      const [loadingKey, setLoadingKey] = useState<string | null>(null);
      return {
        available: true, loadingKey, activeKey: null,
        speak: () => {}, toggle: () => {}, stop: () => { setLoadingKey(null); },
        speakStream: (key: string) => {
          speech.created += 1;
          setLoadingKey(key);
          return { push: () => {}, end: () => {} };
        },
      };
    },
  };
});

vi.mock('./useBargeIn', async (importOriginal) => {
  const real = await importOriginal<typeof import('./useBargeIn')>();
  return { ...real, useBargeIn: () => ({ start: vi.fn(), stop: vi.fn() }) };
});

import { VoiceAssistant } from './VoiceAssistant';
import { TTS_ENGINE_KEY } from '../../widgets/chat/ttsPreferences';
import { LOCAL_ENGINE_KEY, VOICE_ENGINE_KEY } from '../../widgets/chat/localTtsEngines';
import { resetOrbSimForTests } from './orbSimState';
import { resetVoiceStatusForTests, voiceStatus, voiceIslandLine, isWarming } from '../../../lib/voiceTurnStatus';

const t = (key: string, params?: Record<string, string | number>) => `${key}(${params?.name ?? ''})`;
const warmedEngines = () => vi.mocked(window.mnemo.tts.localWarm).mock.calls.map(c => c[0]);

beforeEach(() => {
  mic.results = []; mic.setListening = null; speech.created = 0;
  resetVoiceStatusForTests();
  vi.mocked(window.mnemo.tts.localWarm).mockClear();
  // A cold engine: main never answers within the test.
  vi.mocked(window.mnemo.tts.localWarm).mockReturnValue(new Promise(() => {}) as never);
  localStorage.setItem(TTS_ENGINE_KEY, 'local');
  localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');        // read-aloud
  localStorage.setItem(VOICE_ENGINE_KEY, 'chatterbox');  // the conversation: a declared split
});
afterEach(() => {
  cleanup();
  vi.mocked(window.mnemo.tts.localWarm).mockReset();
  localStorage.removeItem(TTS_ENGINE_KEY);
  localStorage.removeItem(LOCAL_ENGINE_KEY);
  localStorage.removeItem(VOICE_ENGINE_KEY);
  resetOrbSimForTests();
  resetVoiceStatusForTests();
});

describe('VoiceAssistant — the voice warmed at open is the one the orb speaks with', () => {
  it('🚨 with a split, opening the orb warms the CONVERSATION engine, and never read-aloud\'s', async () => {
    let warmDone!: (v: unknown) => void;
    vi.mocked(window.mnemo.tts.localWarm).mockReturnValue(new Promise(r => { warmDone = r; }) as never);
    render(<VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} onTurn={() => {}} />);
    await waitFor(() => expect(isWarming('tts', 'chatterbox')).toBe(true));
    expect(warmedEngines()).toContain('chatterbox');
    // A second model the orb never speaks with must not be loaded into VRAM for it.
    expect(warmedEngines()).not.toContain('xtts');

    // 🚨 The mic waits for the voice (Tony, 2026-10-18): no listener while it
    // loads, and the pill names the load, never « À l'écoute ».
    await waitFor(() => expect(voiceStatus()?.step).toMatchObject({ kind: 'waking', engine: 'tts', id: 'chatterbox' }));
    expect(mic.results.length).toBe(0);
    const line = voiceIslandLine(voiceStatus()!, Date.now(), t, false);
    expect(line.text).toContain('voiceAgent.island.loading(Chatterbox)');
    expect(line.tone).toBe('busy');

    act(() => { warmDone({ success: true }); });
    await waitFor(() => expect(mic.results.length).toBe(1));
  });
});
