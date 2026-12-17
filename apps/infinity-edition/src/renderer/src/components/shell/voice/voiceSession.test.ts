// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * One microphone, one conversation. Two sessions can now be started from two
 * places (the fullscreen assistant, and the orb the chat shows at a distance),
 * and both drive the same recorder and the same TTS pipeline.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  claimVoiceSession, releaseVoiceSession, voiceSessionOwner, onVoiceTakeover,
} from './voiceSession';

beforeEach(() => {
  releaseVoiceSession(voiceSessionOwner() ?? '');
});

describe('voiceSession', () => {
  it('nobody holds the microphone to begin with', () => {
    expect(voiceSessionOwner()).toBeNull();
  });

  it('a claim takes it, and tells the room', () => {
    const seen = vi.fn();
    const off = onVoiceTakeover(seen);
    claimVoiceSession('overlay');
    expect(voiceSessionOwner()).toBe('overlay');
    expect(seen).toHaveBeenCalledWith('overlay');
    off();
  });

  it('takes over rather than refusing: pressing an orb always does something', () => {
    claimVoiceSession('overlay');
    const seen = vi.fn();
    const off = onVoiceTakeover(seen);
    claimVoiceSession('chat-canvas');
    expect(voiceSessionOwner()).toBe('chat-canvas');
    // The previous owner learns it must stand down.
    expect(seen).toHaveBeenCalledWith('chat-canvas');
    off();
  });

  it('re-claiming for the same session says nothing', () => {
    claimVoiceSession('chat-canvas');
    const seen = vi.fn();
    const off = onVoiceTakeover(seen);
    claimVoiceSession('chat-canvas');
    // Otherwise a re-render would tell the session to close itself.
    expect(seen).not.toHaveBeenCalled();
    off();
  });

  it('a late release never evicts whoever took over', () => {
    claimVoiceSession('overlay');
    claimVoiceSession('chat-canvas');
    releaseVoiceSession('overlay');
    expect(voiceSessionOwner()).toBe('chat-canvas');
  });

  it('releasing the current session frees the microphone', () => {
    claimVoiceSession('chat-canvas');
    releaseVoiceSession('chat-canvas');
    expect(voiceSessionOwner()).toBeNull();
  });
});
