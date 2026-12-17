// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceStage.test.tsx — the stage of « La voix » shows the voice picked on the
 * left: its name and line, cloning only for an engine that clones, and what it
 * can and cannot do.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import VoiceStage from './VoiceStage';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
  currentLang: () => 'fr',
}));
afterEach(() => cleanup());

describe('VoiceStage', () => {
  it('shows Piper with no cloning card', () => {
    render(<VoiceStage engine="local" local="piper" />);
    expect(screen.getByTestId('voice-stage-name').textContent).toBe('Piper');
    expect(screen.queryByTestId('voice-stage-clone')).toBeNull();
  });

  it('shows Qwen3-TTS with Voice Studio in motion and the cloning card', () => {
    render(<VoiceStage engine="local" local="qwen3" />);
    expect(screen.getByTestId('voice-stage-name').textContent).toBe('Qwen3-TTS');
    expect(screen.getByTestId('voice-studio-motion')).toBeTruthy();
    expect(screen.getByTestId('voice-stage-clone')).toBeTruthy();
  });

  it('shows the system voice by its own name, offline and without a card', () => {
    render(<VoiceStage engine="system" />);
    expect(screen.getByTestId('voice-stage-name').textContent).toBe('onboarding.voiceStage.nameSystem');
    expect(screen.getByText('onboarding.voiceStage.tagline_system')).toBeTruthy();
  });

  it('falls quiet when the voice is kept silent: locked, with where it comes back', () => {
    render(<VoiceStage engine="local" local="qwen3" muted />);
    expect(screen.getByTestId('onboarding-voice-stage-muted')).toBeTruthy();
    expect(screen.getByText('onboarding.voiceStage.mutedBody')).toBeTruthy();
    expect(screen.queryByTestId('voice-stage-name')).toBeNull();
  });
});
