// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVoice.test.tsx — the failure paths of the three TTS engines, which had
 * no coverage at all despite being the only screen in onboarding that talks
 * to a cloud API (ElevenLabs) and downloads a model (local Piper) from inside
 * the step itself, not through the shared embed/LLM download plumbing other
 * steps use.
 *
 * What matters here is not that a happy path renders — it is that a rejected
 * key, a failed download and a crashed local engine all say something on
 * screen instead of leaving a spinner running or a button silently doing
 * nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepVoice from './StepVoice';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
  currentLang: () => 'en',
}));

// playPcmBase64 touches real Audio/AudioContext APIs jsdom does not implement.
// Only the failure paths are exercised here, so it is never called — mocked
// anyway so a future success-path test does not crash on import side effects.
vi.mock('../../widgets/chat/useTextToSpeech', () => ({
  playPcmBase64: vi.fn(),
}));

type Mock = ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetModelQueue();
  localStorage.clear();
  vi.clearAllMocks();
  // Fresh install: no local voice installed yet unless a test says otherwise.
  (window.mnemo.tts.localStatus as Mock).mockResolvedValue({
    success: true, data: { ready: false, hasSpeaker: false, speaker: null },
  });
});
afterEach(() => cleanup());

function mount(profile: Record<string, unknown> = {}) {
  const onNext = vi.fn();
  const r = render(<StepVoice profile={profile} onNext={onNext} />);
  return { onNext, ...r };
}

const enableVoice = () => fireEvent.click(screen.getByText('onboarding.voice.optYes'));
const pickEngine = (label: string) => fireEvent.click(screen.getByText(label));
const passwordInput = () => document.querySelector<HTMLInputElement>('input[type="password"]')!;

describe('StepVoice — ElevenLabs voice loading', () => {
  it('names the reason a key gets rejected, not just an empty voice list', async () => {
    (window.mnemo.tts.elevenVoices as Mock).mockResolvedValueOnce({ success: false, error: 'invalid_api_key' });
    mount();
    enableVoice();
    pickEngine('voice.ttsEleven');
    fireEvent.change(passwordInput(), { target: { value: 'sk_bad' } });
    fireEvent.click(screen.getByText('onboarding.voice.loadVoicesBtn'));
    await waitFor(() => expect(screen.getByText(/invalid_api_key/)).toBeTruthy());
  });

  it('surfaces a network failure instead of leaving the button spinning forever', async () => {
    (window.mnemo.tts.elevenVoices as Mock).mockRejectedValueOnce(new Error('network down'));
    mount();
    enableVoice();
    pickEngine('voice.ttsEleven');
    fireEvent.change(passwordInput(), { target: { value: 'sk_x' } });
    fireEvent.click(screen.getByText('onboarding.voice.loadVoicesBtn'));
    await waitFor(() => expect(screen.getByText(/network down/)).toBeTruthy());
    const loadBtn = screen.getByText('onboarding.voice.loadVoicesBtn').closest('button');
    expect(loadBtn, 'the button must recover, not stay disabled forever').not.toBeDisabled();
  });
});

describe('StepVoice — the local Piper download', () => {
  it('does not leave the voice stuck mid-download when the download fails', async () => {
    (window.mnemo.tts.localDownload as Mock).mockResolvedValueOnce({ success: false, error: 'disk full' });
    mount();
    enableVoice();
    pickEngine('voice.ttsLocal');
    // The voice's own button: the listening block below has one too.
    fireEvent.click(screen.getAllByText('voice.download')[0]!);
    await waitFor(() => expect(screen.getByText(/disk full/)).toBeTruthy());
    // The spinner state is cleared: the card offers Download again rather than
    // reading as permanently broken. (The progress listener belongs to the
    // onboarding's download line now, one for every download, not to this card.)
    expect(screen.queryByText(/voice\.downloading/)).toBeNull();
    expect(screen.getAllByText('voice.download').length).toBeGreaterThan(0);
  });

  it('surfaces a rejected download promise the same way as an explicit failure', async () => {
    (window.mnemo.tts.localDownload as Mock).mockRejectedValueOnce(new Error('ENOSPC'));
    mount();
    enableVoice();
    pickEngine('voice.ttsLocal');
    // The voice's own button: the listening block below has one too.
    fireEvent.click(screen.getAllByText('voice.download')[0]!);
    await waitFor(() => expect(screen.getByText(/ENOSPC/)).toBeTruthy());
    expect(screen.getAllByText('voice.download').length).toBeGreaterThan(0);
  });
});

describe('StepVoice — testing an already-installed local voice', () => {
  it('surfaces a failed local voice test instead of silence', async () => {
    (window.mnemo.tts.localStatus as Mock).mockResolvedValueOnce({
      success: true, data: { ready: true, hasSpeaker: false, speaker: null },
    });
    (window.mnemo.tts.localSpeak as Mock).mockResolvedValueOnce({ success: false, error: 'engine crashed' });
    mount();
    enableVoice();
    pickEngine('voice.ttsLocal');
    await waitFor(() => expect(screen.getByText('onboarding.voice.testVoiceBtn')).toBeTruthy());
    fireEvent.click(screen.getByText('onboarding.voice.testVoiceBtn'));
    await waitFor(() => expect(screen.getByText(/engine crashed/)).toBeTruthy());
  });
});

describe('StepVoice — what a fresh install starts on', () => {
  it('voice on, local neural engine, without a click: the engines are shown', () => {
    mount();
    expect(screen.getByTestId('voice-local-engines')).toBeTruthy();
  });

  it('a past « no » stays no: nothing of the engines is shown', () => {
    localStorage.setItem('mnemo:tts_enabled', 'false');
    mount();
    expect(screen.queryByTestId('voice-local-engines')).toBeNull();
  });
});
