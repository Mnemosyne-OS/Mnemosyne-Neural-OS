// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureCard.music.test — the two mode tiles, and what the card stops saying
 * in music mode (doc 249 §6).
 *
 * In music mode no microphone is open, so nothing on the card may speak of
 * one: no « you » meter, no headset notice, no notice about the other people
 * of a call, no live transcript, no import, no voice button.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { UseRecorder } from './useRecorder';

const hoisted = vi.hoisted(() => ({ getLevel: null as (() => number) | null, stopPlayer: vi.fn(), liveMounted: vi.fn() }));
vi.mock('./VoiceWave', () => ({
  default: (p: { getLevel: () => number }) => { hoisted.getLevel = p.getLevel; return null; },
}));
vi.mock('./sessionPlayer', () => ({ stop: hoisted.stopPlayer }));
// The live transcript is a Whisper surface: mounting it at all is the defect.
vi.mock('./LiveToggle', () => ({
  default: () => { hoisted.liveMounted(); return <div data-testid="live-toggle" />; },
}));

import CaptureCard from './CaptureCard';

function rec(over: Partial<UseRecorder> = {}): UseRecorder {
  return {
    active: null, activeKind: null, mode: 'conversation', setMode: vi.fn(), busy: false,
    caps: { systemAudio: true }, wantSystemAudio: true, setWantSystemAudio: vi.fn(),
    levels: { me: 0, them: 0, mix: 0 }, systemAudioLive: false, start: vi.fn(), stop: vi.fn(),
    ...over,
  } as unknown as UseRecorder;
}

const base = {
  now: Date.now(), sysLine: { text: '', warn: false }, importBusy: false,
  onBrowseFiles: vi.fn(), onBrowseFolder: vi.fn(), voice: { ready: true, samples: 3 }, onOpenVoice: vi.fn(),
};
const running = (kind: 'music' | 'conversation'): Partial<UseRecorder> => ({
  active: { id: 'x', startedAt: new Date().toISOString() }, activeKind: kind,
});

afterEach(() => { cleanup(); hoisted.getLevel = null; vi.clearAllMocks(); });

describe('the two mode tiles', () => {
  it('are two radios, and the chosen one is marked', () => {
    render(<CaptureCard {...base} r={rec({ mode: 'music' })} />);
    const group = screen.getByRole('radiogroup');
    expect(group.getAttribute('aria-label')).toBeTruthy();
    const talk = screen.getByTestId('mode-conversation');
    const music = screen.getByTestId('mode-music');
    expect(talk.getAttribute('role')).toBe('radio');
    expect(music.getAttribute('aria-checked')).toBe('true');
    expect(talk.getAttribute('aria-checked')).toBe('false');
    // The accent is carried by one class, on the chosen tile only.
    expect(music.className).toContain('rec-mode-chosen');
    expect(talk.className).not.toContain('rec-mode-chosen');
  });

  it('a press chooses the mode', () => {
    const r = rec();
    render(<CaptureCard {...base} r={r} />);
    fireEvent.click(screen.getByTestId('mode-music'));
    expect(r.setMode).toHaveBeenCalledWith('music');
    fireEvent.click(screen.getByTestId('mode-conversation'));
    expect(r.setMode).toHaveBeenCalledWith('conversation');
  });

  it('are gone while a recording runs: a recording keeps the kind it started with', () => {
    render(<CaptureCard {...base} r={rec(running('music'))} />);
    expect(screen.queryByTestId('mode-music')).toBeNull();
    expect(screen.queryByTestId('mode-conversation')).toBeNull();
  });
});

describe('music mode at rest', () => {
  it('offers neither the speakers toggle, nor import, nor the voice button', () => {
    render(<CaptureCard {...base} r={rec({ mode: 'music' })} />);
    expect(screen.queryByTestId('speakers-toggle')).toBeNull();
    expect(screen.queryByTestId('import-open')).toBeNull();
    expect(screen.queryByTestId('open-voiceprint')).toBeNull();
    // The same card in conversation mode has all three.
    cleanup();
    render(<CaptureCard {...base} r={rec({ mode: 'conversation' })} />);
    expect(screen.getByTestId('speakers-toggle')).toBeTruthy();
    expect(screen.getByTestId('import-open')).toBeTruthy();
    expect(screen.getByTestId('open-voiceprint')).toBeTruthy();
  });

  it('says nothing about a headset, and still says the one line about the people who are recorded (doc 112 §4)', () => {
    render(<CaptureCard {...base} r={rec({ mode: 'music' })} />);
    expect(screen.queryByTestId('headset-notice')).toBeNull();
    // A take started during a call records the other side of the call.
    expect(screen.getByTestId('consent-notice')).toBeTruthy();
  });

  it('always draws its one line: ready is said, not only a refusal', () => {
    render(<CaptureCard {...base} sysLine={{ text: 'Records the computer\'s sound only.', warn: false }} r={rec({ mode: 'music' })} />);
    expect(screen.getByTestId('system-audio-line').textContent).toBe('Records the computer\'s sound only.');
    // In conversation mode a line with no refusal is not drawn at rest.
    cleanup();
    render(<CaptureCard {...base} sysLine={{ text: 'Ready, both sides.', warn: false }} r={rec({ mode: 'conversation' })} />);
    expect(screen.queryByTestId('system-audio-line')).toBeNull();
  });

  it('three states of the button: asking, cannot, ready', () => {
    // 🎭 Asking: the capabilities are not back. Off, and not called « cannot ».
    const { rerender } = render(<CaptureCard {...base} r={rec({ mode: 'music', caps: null })} />);
    expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(true);
    // Cannot: this machine has no system audio to give.
    rerender(<CaptureCard {...base} r={rec({ mode: 'music', caps: { systemAudio: false, systemAudioReason: 'unsupported-platform' } as never })} />);
    expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(true);
    // Ready.
    rerender(<CaptureCard {...base} r={rec({ mode: 'music' })} />);
    expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(false);
  });

  it('a conversation still records on a machine without system audio: the button stays on', () => {
    render(<CaptureCard {...base} r={rec({ mode: 'conversation', caps: { systemAudio: false, systemAudioReason: 'unsupported-platform' } as never })} />);
    expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(false);
  });

  it('pressing REC silences what is playing first: in this mode the speakers ARE the take', () => {
    const r = rec({ mode: 'music' });
    render(<CaptureCard {...base} r={r} />);
    fireEvent.click(screen.getByTestId('recorder-toggle'));
    expect(hoisted.stopPlayer).toHaveBeenCalled();
    expect(r.start).toHaveBeenCalled();
    expect(hoisted.stopPlayer.mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(r.start).mock.invocationCallOrder[0]!);
  });
});

describe('a music take being recorded', () => {
  it('shows ONE meter, the sound, and the clock; no microphone meter', () => {
    render(<CaptureCard {...base} r={rec({ ...running('music'), systemAudioLive: true, levels: { me: 0, them: 0, mix: 0.5 } })} />);
    expect(screen.getByTestId('recorder-elapsed')).toBeTruthy();
    const mix = screen.getByTestId('level-mix');
    expect(Number.parseInt(mix.style.width, 10)).toBeGreaterThan(0);
    // The two meters of a conversation are named after « You » and « Them ».
    expect(document.querySelectorAll('.rec-meter')).toHaveLength(1);
    expect(screen.queryByTestId('level-You')).toBeNull();
    expect(screen.queryByTestId('level-Them')).toBeNull();
  });

  it('🎭 the meter stays flat until a chunk really arrived', () => {
    render(<CaptureCard {...base} r={rec({ ...running('music'), systemAudioLive: false, levels: { me: 0, them: 0, mix: 0.5 } })} />);
    expect(screen.getByTestId('level-mix').style.width).toBe('0%');
    expect(hoisted.getLevel!()).toBe(0);
  });

  it('the wave follows the sound of the take, not a microphone', () => {
    render(<CaptureCard {...base} r={rec({ ...running('music'), systemAudioLive: true, levels: { me: 0, them: 0, mix: 0.5 } })} />);
    expect(hoisted.getLevel!()).toBeGreaterThan(0);
    cleanup();
    // A level on `me` alone moves nothing in this mode.
    render(<CaptureCard {...base} r={rec({ ...running('music'), systemAudioLive: true, levels: { me: 0.9, them: 0.9, mix: 0 } })} />);
    expect(hoisted.getLevel!()).toBe(0);
  });

  it('🚨 never mounts the live transcript', async () => {
    render(<CaptureCard {...base} r={rec(running('music'))} />);
    await new Promise(r => setTimeout(r, 30));
    expect(hoisted.liveMounted).not.toHaveBeenCalled();
    expect(screen.queryByTestId('live-toggle')).toBeNull();
    // A conversation does mount it: the guard is the mode, not a broken mock.
    cleanup();
    render(<CaptureCard {...base} r={rec(running('conversation'))} />);
    expect(await screen.findByTestId('live-toggle')).toBeTruthy();
  });

  it('follows the kind of the recording in flight, not the tile left chosen', () => {
    // A window that mounted mid-take, its own tile still on « conversation ».
    render(<CaptureCard {...base} r={rec({ ...running('music'), mode: 'conversation', systemAudioLive: true })} />);
    expect(screen.getByTestId('level-mix')).toBeTruthy();
    expect(screen.queryByTestId('headset-notice')).toBeNull();
    cleanup();
    // And the other way: a conversation in flight under a « music » tile.
    render(<CaptureCard {...base} r={rec({ ...running('conversation'), mode: 'music' })} />);
    expect(screen.queryByTestId('level-mix')).toBeNull();
    expect(screen.getByTestId('consent-notice')).toBeTruthy();
  });
});
