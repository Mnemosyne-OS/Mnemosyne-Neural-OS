// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb and the title bar's pill, on the REAL session (field, Tony,
 * 2026-10-15): the pill read « À l'écoute · barge-in » while the orb was still
 * loading its voice.
 *
 * Two causes, two pins:
 *  1. the barge-in monitor opened the microphone when the voice stream was
 *     CREATED — up to ~45 s before a cold XTTS played a sample. It must arm
 *     when audio starts, and not before.
 *  2. the pill took its words from the door's label. The orb now publishes its
 *     step (lib/voiceTurnStatus): « listening » only once the listener is live.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import { useState } from 'react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

/** The listener: its `listening` flag is driven by the test. */
const mic = {
  results: [] as Array<(text: string, wav: ArrayBuffer | null) => void>,
  speechEnds: [] as Array<() => void>,
  setListening: null as ((v: boolean) => void) | null,
};
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => {
    const [listening, setListening] = useState(false);
    mic.setListening = setListening;
    return {
      listening,
      start: async (
        _lang: unknown, onResult: (text: string, wav: ArrayBuffer | null) => void, _onError: unknown, onSpeechEnd?: () => void,
      ) => { mic.results.push(onResult); if (onSpeechEnd) mic.speechEnds.push(onSpeechEnd); },
      stop: () => { setListening(false); },
    };
  },
}));

/** The voice: a stream whose audio starts only when the test says so. */
const speech = { created: 0, starts: [] as Array<() => void> };
vi.mock('../../widgets/chat/useTextToSpeech', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../widgets/chat/useTextToSpeech')>();
  return {
    ...real,
    warmLocalIfConfigured: () => {},
    useTextToSpeech: () => {
      const [loadingKey, setLoadingKey] = useState<string | null>(null);
      const [activeKey, setActiveKey] = useState<string | null>(null);
      return {
        available: true, loadingKey, activeKey,
        speak: () => {}, toggle: () => {},
        stop: () => { setLoadingKey(null); setActiveKey(null); },
        speakStream: (key: string) => {
          speech.created += 1;
          setLoadingKey(key);
          return {
            push: (_text: string, onStart?: () => void) => {
              speech.starts.push(() => { setLoadingKey(null); setActiveKey(key); onStart?.(); });
            },
            end: () => {},
          };
        },
      };
    },
  };
});

const barge = { start: vi.fn(), stop: vi.fn() };
vi.mock('./useBargeIn', async (importOriginal) => {
  const real = await importOriginal<typeof import('./useBargeIn')>();
  return { ...real, useBargeIn: () => barge };
});

import { VoiceAssistant } from './VoiceAssistant';
import { BARGEIN_KEY } from './useBargeIn';
import { resetOrbSimForTests } from './orbSimState';
import { resetVoiceStatusForTests, voiceStatus } from '../../../lib/voiceTurnStatus';

function mount() {
  render(<VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} onTurn={() => {}} />);
}
const stepKind = () => voiceStatus()?.step.kind;

beforeEach(() => {
  mic.results = []; mic.speechEnds = []; mic.setListening = null;
  speech.created = 0; speech.starts = [];
  barge.start.mockClear(); barge.stop.mockClear();
  localStorage.setItem(BARGEIN_KEY, '1');
  resetVoiceStatusForTests();
});
afterEach(() => {
  cleanup();
  localStorage.removeItem(BARGEIN_KEY);
  resetOrbSimForTests();
  resetVoiceStatusForTests();
});

describe('VoiceAssistant — the title bar\'s pill says what the turn is doing', () => {
  it('🚨 while the transcription engine starts, the step is « waking », never « listening »', async () => {
    mount();
    await waitFor(() => expect(mic.results.length).toBe(1));
    expect(stepKind()).toBe('waking');
    // The listener goes live: only now.
    act(() => { mic.setListening!(true); });
    await waitFor(() => expect(stepKind()).toBe('listening'));
  });

  it('🚨 barge-in is armed when the answer\'s AUDIO starts, not when its voice stream is created', async () => {
    mount();
    await waitFor(() => expect(mic.results.length).toBe(1));
    act(() => { mic.setListening!(true); });
    // A turn that ends in speech: the model refuses, the orb says its apology.
    vi.mocked(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'stub' } as never);
    act(() => { mic.results[0]!('Quelle heure est-il à Tokyo ?', null); });
    await waitFor(() => expect(speech.created).toBe(1));
    await waitFor(() => expect(speech.starts.length).toBeGreaterThanOrEqual(1));

    // The voice is being made (a cold XTTS: up to ~45 s): no microphone, and the pill says so.
    expect(barge.start).not.toHaveBeenCalled();
    await waitFor(() => expect(stepKind()).toBe('voicing'));

    act(() => { speech.starts[0]!(); });
    expect(barge.start).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(stepKind()).toBe('speaking'));
  });

  it('🚨 a barge-in mic that did not open is said once, and not tried again on the next sentence', async () => {
    mount();
    await waitFor(() => expect(mic.results.length).toBe(1));
    act(() => { mic.setListening!(true); });
    vi.mocked(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'stub' } as never);
    act(() => { mic.results[0]!('Quelle heure est-il à Tokyo ?', null); });
    await waitFor(() => expect(speech.starts.length).toBeGreaterThanOrEqual(1));
    expect(document.querySelector('[data-testid="orb-bargein-off"]')).toBeNull();

    act(() => { speech.starts[0]!(); });
    expect(barge.start).toHaveBeenCalledTimes(1);
    // The monitor reports that the system refused the microphone.
    const onFailure = barge.start.mock.calls[0]![1] as (code: string) => void;
    act(() => { onFailure('MIC_REFUSED'); });

    const line = await waitFor(() => {
      const el = document.querySelector('[data-testid="orb-bargein-off"]');
      expect(el).not.toBeNull();
      return el!;
    });
    // The reason is the one the wake word and the Guard already give.
    expect(line.textContent).toMatch(/Interrupt by speaking is unavailable|Interruption à la voix indisponible/);
    expect(line.textContent).toMatch(/refuses the microphone|Micro refusé/);

    // The next sentence's audio starts: a refused prompt stays refused, no new try.
    act(() => { speech.starts[0]!(); });
    expect(barge.start).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('[data-testid="orb-bargein-off"]')).toHaveLength(1);
  });

  it('the sentence ends: « transcription », then the turn takes the text and it is not any more', async () => {
    mount();
    await waitFor(() => expect(mic.results.length).toBe(1));
    act(() => { mic.setListening!(true); });
    await waitFor(() => expect(stepKind()).toBe('listening'));
    // The listener keeps its flag up through the final pass (useConversationListen).
    act(() => { mic.speechEnds[0]!(); });
    await waitFor(() => expect(stepKind()).toBe('transcribing'));
    // The model never answers here: the turn stays on the answer, not on the transcription.
    vi.mocked(window.mnemo.model.infer).mockReturnValueOnce(new Promise(() => {}) as never);
    act(() => { mic.results[0]!('Raconte-moi l’histoire de Rome', null); });
    await waitFor(() => expect(stepKind()).toBe('thinking'));
  });

  it('closed, the orb leaves the pill', async () => {
    mount();
    await waitFor(() => expect(voiceStatus()).not.toBeNull());
    cleanup();
    expect(voiceStatus()).toBeNull();
  });
});
