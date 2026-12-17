// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatFar against the other views of the orb (doc 31 §14.14, the night pass of
 * 2026-10-16): « one microphone » holds both ways here too. Talking to her
 * already ended a listen; a listen asked for from another orb (the one fixed
 * on the screen) did not end her spoken session, and two listeners in one
 * window have the newer one silence the other without a word (§14.12).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { requestOrbListen, resetOrbListenForTests } from '../../shell/floatingOrb/orbListenStore';

vi.mock('../../shell/voice/VoiceAssistant', () => ({
  VoiceAssistant: () => <div data-testid="voice-session" />,
}));
vi.mock('../../shell/voice/OrbAura', () => ({
  default: () => <canvas data-testid="orb-aura" />,
}));

import ChatFar from './ChatFar';

const base = {
  onStartVoice: () => {},
  voiceActions: [],
  onVoiceAction: () => {},
  onVoiceTurn: () => {},
  lang: 'fr',
  t: (k: string) => k,
};

beforeEach(() => { resetOrbListenForTests(); });
afterEach(() => { resetOrbListenForTests(); });

describe('ChatFar — one microphone, both ways', () => {
  it('a listen asked for elsewhere ends her spoken session', () => {
    const onCloseVoice = vi.fn();
    render(<ChatFar {...base} voiceOpen onCloseVoice={onCloseVoice} />);
    act(() => { requestOrbListen(); });
    expect(onCloseVoice).toHaveBeenCalledTimes(1);
  });

  it('zoomed in, the session running as one row over the chat ends the same way', () => {
    const onCloseVoice = vi.fn();
    render(<ChatFar {...base} voiceOpen compact onCloseVoice={onCloseVoice} />);
    act(() => { requestOrbListen(); });
    expect(onCloseVoice).toHaveBeenCalledTimes(1);
  });

  it('at rest first, then her session opens, then a listen is asked for: it ends', () => {
    const onCloseVoice = vi.fn();
    const view = render(<ChatFar {...base} voiceOpen={false} onCloseVoice={onCloseVoice} />);
    view.rerender(<ChatFar {...base} voiceOpen onCloseVoice={onCloseVoice} />);
    act(() => { requestOrbListen(); });
    expect(onCloseVoice).toHaveBeenCalledTimes(1);
  });

  it('no session running: a listen closes nothing', () => {
    const onCloseVoice = vi.fn();
    render(<ChatFar {...base} voiceOpen={false} onCloseVoice={onCloseVoice} />);
    act(() => { requestOrbListen(); });
    expect(onCloseVoice).not.toHaveBeenCalled();
  });

  it('a session opened while a listen is still starting is not ended by it', () => {
    const onCloseVoice = vi.fn();
    act(() => { requestOrbListen(); });
    render(<ChatFar {...base} voiceOpen onCloseVoice={onCloseVoice} />);
    expect(onCloseVoice).not.toHaveBeenCalled();
  });
});
