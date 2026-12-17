// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TranscriptPanel.promises.test.tsx — the real panel hands the after-meeting
 * chain the right owner (doc 154 lot 2, verification pass).
 *
 * A one-track import with no measured voice has NO line of the owner: every
 * line reads « Audio: ». The panel must then send no owner, so the prompt asks
 * for no promise instead of a direction nobody can read. A two-track recording
 * sends the owner's track label.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import TranscriptPanel from './TranscriptPanel';
import type { UseRecorder } from './useRecorder';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;

function session(tracks: Record<string, unknown>): RecordingSession {
  return {
    id: 'rec1', startedAt: '2026-09-16T10:00:00.000Z', endedAt: '2026-09-16T10:30:00.000Z', systemAudio: false,
    tracks, dir: '/rec/rec1', label: 'Mémo',
  } as unknown as RecordingSession;
}

function recorder(s: RecordingSession): UseRecorder {
  return {
    caps: null, sessions: [s], active: null, systemAudioLive: false, systemAudioSilent: false, systemAudioFailure: null,
    levels: { me: 0, them: 0 }, busy: false, error: null, wantSystemAudio: false, setWantSystemAudio: vi.fn(),
    start: vi.fn(), stop: vi.fn(), remove: vi.fn(), reveal: vi.fn(), readiness: { engineReady: true, models: ['x'] },
    transcribing: null, transcribeError: null, transcribedAt: 0, transcribe: vi.fn(async () => undefined), cancelTranscribe: vi.fn(async () => undefined),
  } as unknown as UseRecorder;
}

function transcript(lines: Array<{ track: string; startMs: number; endMs: number; text: string }>) {
  const tracks: Record<string, { lines: number; durationMs: number }> = {};
  for (const l of lines) tracks[l.track] = { lines: (tracks[l.track]?.lines ?? 0) + 1, durationMs: 60_000 };
  return { version: 1, createdAt: '2026-09-16T10:31:00.000Z', model: 'x', device: 'cpu', language: 'fr', tracks, lines };
}

async function systemPromptFor(s: RecordingSession, lines: Parameters<typeof transcript>[0]): Promise<string> {
  window.mnemo.recorder.transcript = vi.fn().mockResolvedValue({ success: true, data: { state: 'ok', transcript: transcript(lines) } });
  window.mnemo.recorder.excerpt = vi.fn().mockResolvedValue({ success: true, data: { wav: new ArrayBuffer(1044) } });
  mock(window.mnemo.model.infer).mockResolvedValue({ success: true, text: '{"steps":[],"appointments":[],"promises":[]}' });
  render(<TranscriptPanel session={s} r={recorder(s)} onBack={vi.fn()} />);
  fireEvent.click(await screen.findByTestId('open-follow-up'));
  await waitFor(() => expect(mock(window.mnemo.model.infer)).toHaveBeenCalled());
  return (mock(window.mnemo.model.infer).mock.calls[0]![0] as { systemPrompt: string }).systemPrompt;
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  // The analysis is kept per recording (doc 112 §17.3): every test asks the model afresh.
  window.localStorage.clear();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

describe('TranscriptPanel → the owner the chain is given', () => {
  it('a one-track import with no measured voice sends NO owner: the prompt asks for no promise', async () => {
    const s = session({ solo: { file: 'solo.wav', bytes: 1000, durationMs: 60_000 } });
    const prompt = await systemPromptFor(s, [
      { track: 'solo', startMs: 1_000, endMs: 3_000, text: "je t'envoie le devis vendredi" },
      { track: 'solo', startMs: 5_000, endMs: 8_000, text: "d'accord" },
    ]);
    expect(prompt).toContain('give "promises": []');
    expect(prompt).not.toContain('The OWNER is');
  });

  it('a two-track recording sends the owner\'s track', async () => {
    const s = session({ me: { file: 'me.wav', bytes: 1000, durationMs: 60_000 }, them: { file: 'them.wav', bytes: 1000, durationMs: 60_000 } });
    const prompt = await systemPromptFor(s, [
      { track: 'me', startMs: 1_000, endMs: 3_000, text: "je t'envoie le devis vendredi" },
      { track: 'them', startMs: 5_000, endMs: 8_000, text: 'parfait' },
    ]);
    expect(prompt).toContain('The OWNER is');
    expect(prompt).not.toContain('give "promises": []');
  });
});
