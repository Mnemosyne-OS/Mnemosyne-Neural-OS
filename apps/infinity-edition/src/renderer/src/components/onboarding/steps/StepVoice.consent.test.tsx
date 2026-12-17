// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The voice step's way out (Tony, 30/10):
 * - the orb's consent is not asked during onboarding: the step goes on and
 *   records nothing, the orb asks the text itself before its first
 *   conversation (VoiceAssistant, doc 184);
 * - with the voice on, a listening model is picked before going on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StepVoice from './StepVoice';
import { ORB_CONSENT_KEY, forgetSessionConsent } from '../../shell/voice/orbConsentModel';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../widgets/chat/useTextToSpeech', () => ({ playPcmBase64: vi.fn() }));

beforeEach(() => {
  resetModelQueue();
  localStorage.clear();
  forgetSessionConsent();
  (window.mnemo.tts.localStatus as ReturnType<typeof vi.fn>).mockResolvedValue({
    success: true, data: { ready: false, hasSpeaker: false, speaker: null },
  });
});
afterEach(() => cleanup());

const cont = () => fireEvent.click(screen.getByTestId('voice-continue'));

describe('StepVoice — the way out', () => {
  it('voice off: no text comes up, the step goes on, nothing is recorded', () => {
    const onNext = vi.fn();
    render(<StepVoice profile={{ voiceEnabled: false }} onNext={onNext} />);
    cont();
    expect(screen.queryByTestId('orb-consent')).toBeNull();
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(ORB_CONSENT_KEY)).toBeNull();
  });

  it('voice on: Continue waits for a listening model, then goes on with no consent asked', async () => {
    const onNext = vi.fn();
    render(<StepVoice profile={{ voiceEnabled: true }} onNext={onNext} />);
    expect(screen.getByTestId('voice-stt-missing')).toBeTruthy();
    cont();
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('voice-stt-Xenova/whisper-base'));
    expect(screen.queryByTestId('voice-stt-missing')).toBeNull();
    cont();
    expect(screen.queryByTestId('orb-consent')).toBeNull();
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(ORB_CONSENT_KEY)).toBeNull();
  });
});
