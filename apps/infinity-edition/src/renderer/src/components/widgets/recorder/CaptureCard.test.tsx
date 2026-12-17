// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureCard.test — the live wave while recording, and what pressing REC
 * silences (doc 112 §15).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { UseRecorder } from './useRecorder';

const hoisted = vi.hoisted(() => ({ getLevel: null as (() => number) | null, stopPlayer: vi.fn() }));
vi.mock('./VoiceWave', () => ({
  default: (p: { getLevel: () => number }) => { hoisted.getLevel = p.getLevel; return null; },
}));
vi.mock('./sessionPlayer', () => ({ stop: hoisted.stopPlayer }));

import CaptureCard from './CaptureCard';

function rec(over: Partial<UseRecorder> = {}): UseRecorder {
  return {
    active: null, busy: false, caps: { systemAudio: true }, wantSystemAudio: true, setWantSystemAudio: vi.fn(),
    levels: { me: 0, them: 0 }, systemAudioLive: false, start: vi.fn(), stop: vi.fn(),
    ...over,
  } as unknown as UseRecorder;
}

const base = {
  now: Date.now(), sysLine: { text: '', warn: false }, importBusy: false,
  onBrowseFiles: vi.fn(), onBrowseFolder: vi.fn(), voice: null, onOpenVoice: vi.fn(),
};

afterEach(() => { cleanup(); hoisted.getLevel = null; vi.clearAllMocks(); });

describe('CaptureCard', () => {
  it('🎭 the other side counts in the wave only once its stream really flows', () => {
    const running = { active: { id: 'x', startedAt: new Date().toISOString() } } as Partial<UseRecorder>;
    const { rerender } = render(<CaptureCard {...base} r={rec({ ...running, levels: { me: 0, them: 0.5 }, systemAudioLive: false })} />);
    expect(hoisted.getLevel!()).toBe(0);
    rerender(<CaptureCard {...base} r={rec({ ...running, levels: { me: 0, them: 0.5 }, systemAudioLive: true })} />);
    expect(hoisted.getLevel!()).toBeGreaterThan(0);
  });

  it('🚨 pressing REC silences the recording being played first: the speakers would be recorded', () => {
    const r = rec();
    render(<CaptureCard {...base} r={r} />);
    fireEvent.click(screen.getByRole('button', { name: /record|enregistrer/i }));
    expect(hoisted.stopPlayer).toHaveBeenCalled();
    expect(r.start).toHaveBeenCalled();
    expect(hoisted.stopPlayer.mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(r.start).mock.invocationCallOrder[0]!);
  });
});
