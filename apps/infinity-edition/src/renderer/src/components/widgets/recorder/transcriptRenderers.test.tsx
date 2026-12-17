// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcriptRenderers.test.tsx — every text that leaves the transcript panel
 * carries the same attribution, and every phase of a job has a sentence.
 *
 * Verifier pass, 2026-09-25 (doc 112): the Markdown export and the clipboard
 * built their own lines and dropped the echo mark and the voice verdict, so an
 * echoed sentence was filed twice under two speakers; and the `identifying`
 * phase showed a spinner over no text at all. The one test that pinned
 * `toModelText === toPlainText` did it WITHOUT options, where the two are
 * equal by construction.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import TranscriptPanel from './TranscriptPanel';
import type { UseRecorder } from './useRecorder';
import { toMarkdown, toModelText, toPlainText, type ThreadTurn } from './transcriptModel';

const SESSION: RecordingSession = {
  id: 'abc123',
  startedAt: '2026-09-16T10:00:00.000Z',
  endedAt: '2026-09-16T10:30:00.000Z',
  systemAudio: true,
  tracks: {
    me: { file: 'me.wav', bytes: 1_000_044, durationMs: 60_000 },
    them: { file: 'them.wav', bytes: 900_044, durationMs: 55_000 },
  },
  dir: '/recordings/abc123',
};

function recorder(over: Partial<UseRecorder> = {}): UseRecorder {
  return {
    caps: null, sessions: [SESSION], active: null, systemAudioLive: false,
    systemAudioSilent: false, systemAudioFailure: null, levels: { me: 0, them: 0 },
    busy: false, error: null, wantSystemAudio: true, setWantSystemAudio: vi.fn(),
    start: vi.fn(), stop: vi.fn(), remove: vi.fn(), reveal: vi.fn(), rename: vi.fn(),
    readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] },
    transcribing: null, transcribeError: null, transcribedAt: 0,
    transcribe: vi.fn(async () => undefined), cancelTranscribe: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    ...over,
  } as UseRecorder;
}

beforeEach(() => {
  cleanup();
  localStorage.setItem('mnemo_lang', 'en');
  window.mnemo.recorder.transcript = vi.fn().mockResolvedValue({ success: true, data: { state: 'none' } });
});

describe('the identifying phase has a sentence, like the other three', () => {
  it('the progress band says it is recognising the voices', async () => {
    render(<TranscriptPanel session={SESSION} r={recorder({
      transcribing: {
        sessionId: 'abc123', phase: 'identifying', track: null,
        doneMs: 115_000, totalMs: 115_000, startedAt: new Date(Date.now() - 20_000).toISOString(),
        tail: [], device: 'cpu',
      },
    })} onBack={vi.fn()} />);
    const band = await screen.findByTestId('transcribe-progress');
    expect(band.querySelector('span')?.textContent?.trim()).toBe('Recognising the voices…');
  });
});

describe('🚨 one attribution for every text that leaves the panel', () => {
  const LABELS = { me: 'You', them: 'Them', solo: 'Audio' };
  const VOICES = { owner: 'your enrolled voice', other: 'another voice' };
  const OPTS = { voices: VOICES, echoLabel: 'echo' };
  const turns: ThreadTurn[] = [
    { track: 'them', startMs: 1_000, endMs: 3_000, text: 'Tu tiens vraiment a m aider ?' },
    { track: 'me', startMs: 2_000, endMs: 4_000, text: 'Tu tiens vraiment a m aider ?', echo: true },
    { track: 'solo', startMs: 5_000, endMs: 8_000, text: 'C est moi.', speaker: 'owner' },
  ];

  it('the model text marks the echo and names the measured voice', () => {
    const model = toModelText(turns, LABELS, OPTS);
    expect(model).toContain('You [echo]:');
    expect(model).toContain(`Audio (${VOICES.owner})`);
  });

  it('the clipboard text is the model text, options included', () => {
    expect(toPlainText(turns, LABELS, OPTS)).toBe(toModelText(turns, LABELS, OPTS));
  });

  it('the Markdown export carries the same echo mark and voice', () => {
    const md = toMarkdown(turns, LABELS, 'Titre', OPTS);
    expect(md).toContain('**You** [echo]');
    expect(md).toContain(`**Audio (${VOICES.owner})**`);
    expect(md).not.toContain('**Them** [echo]');
  });
});
