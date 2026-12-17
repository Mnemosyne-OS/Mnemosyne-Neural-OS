// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TranscriptPanel.test — the SEAM again: what the panel SAYS about the answer
 * main gave it.
 *
 * transcriptModel is pinned on its own, so what matters here is the thing no
 * unit can see: that four different reasons for having no transcript produce
 * four different sentences, that a bar is only drawn over a measured total,
 * and that the state band and the thread agree about the same recording.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';
import TranscriptPanel from './TranscriptPanel';
import { pause as pauseSessionPlayer, play as playSessionFrom } from './sessionPlayer';

// The real player, with its pause watched: a line press must silence the whole recording.
vi.mock('./sessionPlayer', async (importOriginal) => {
  const real = await importOriginal<typeof import('./sessionPlayer')>();
  return { ...real, pause: vi.fn(real.pause), play: vi.fn() };
});
import type { UseRecorder } from './useRecorder';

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
  label: 'Standup',
};

const TRANSCRIPT: RecordingTranscript = {
  version: 1,
  createdAt: '2026-09-16T10:31:00.000Z',
  model: 'faster-whisper-large-v3-turbo',
  device: 'cuda',
  language: 'fr',
  tracks: { me: { lines: 1, durationMs: 60_000 }, them: { lines: 1, durationMs: 55_000 } },
  lines: [
    { track: 'me', startMs: 3_000, endMs: 5_000, text: 'On commence par le café' },
    { track: 'them', startMs: 9_000, endMs: 11_000, text: 'Je partage mon écran' },
  ],
};

function recorder(over: Partial<UseRecorder> = {}): UseRecorder {
  return {
    caps: null, sessions: [SESSION], active: null, systemAudioLive: false,
    systemAudioSilent: false, systemAudioFailure: null, levels: { me: 0, them: 0 },
    busy: false, error: null, wantSystemAudio: true, setWantSystemAudio: vi.fn(),
    start: vi.fn(), stop: vi.fn(), remove: vi.fn(), reveal: vi.fn(),
    readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] },
    transcribing: null, transcribeError: null, transcribedAt: 0,
    transcribe: vi.fn(async () => undefined), cancelTranscribe: vi.fn(async () => undefined),
    ...over,
  } as UseRecorder;
}

const job = (over: Partial<TranscribeJob> = {}): TranscribeJob => ({
  sessionId: 'abc123', phase: 'transcribing', track: 'me',
  doneMs: 30_000, totalMs: 115_000, startedAt: new Date(Date.now() - 20_000).toISOString(),
  tail: [], device: 'cuda',
  ...over,
});

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.mnemo.recorder.transcript = vi.fn().mockResolvedValue({ success: true, data: { state: 'none' } });
  window.mnemo.recorder.excerpt = vi.fn().mockResolvedValue({ success: true, data: { wav: new ArrayBuffer(44 + 1000) } });
  // jsdom has neither of these, and the player uses both.
  URL.createObjectURL = vi.fn(() => 'blob:excerpt');
  URL.revokeObjectURL = vi.fn();
});

/**
 * 🪤 Restored here and not only in the test that installs them: a fake clock
 * makes `findBy*` unable to advance, so that test times out — and a timed-out
 * test's own `finally` never runs. The fake clock then leaks into every test
 * after it, each of which fails for a reason that has nothing to do with it.
 * Measured: one clock test cost thirteen failures and three minutes.
 */
afterEach(() => {
  vi.useRealTimers();
});

const show = (r: UseRecorder = recorder()) =>
  render(<TranscriptPanel session={SESSION} r={r} onBack={vi.fn()} />);

describe('who was speaking', () => {
  const WITH_VOICE: RecordingTranscript = {
    ...TRANSCRIPT,
    tracks: { solo: { lines: 3, durationMs: 60_000 } },
    lines: [
      { track: 'solo', startMs: 1_000, endMs: 3_000, text: 'ma question', speaker: 'owner' },
      { track: 'solo', startMs: 5_000, endMs: 8_000, text: 'sa reponse', speaker: 'other' },
      { track: 'solo', startMs: 20_000, endMs: 23_000, text: 'enrhume', speaker: 'near' },
    ],
  };

  it('marks the owner, and marks nothing at all for everyone else', async () => {
    // 🚨 On an imported recording almost every line is somebody else. A badge
    // on each of them would be a wall saying what the absence already says —
    // and it would also be indistinguishable, at a glance, from a recording
    // nobody measured.
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: WITH_VOICE } });
    show();
    expect((await screen.findByTestId('speaker-owner')).textContent).toBe('You');
    // 🚨 And the two marks do not say the same thing. A near miss wearing the
    // certain label claims a measurement that was not made — it is the same
    // line the person may be about to claim as a cold, not a match.
    expect(screen.getByTestId('speaker-near').textContent).toBe('Probably you');
    expect(screen.queryByTestId('speaker-other')).toBeNull();
  });

  it('says nothing when nobody is enrolled', async () => {
    // 🎭 The ordinary case, and it must not look like "you were not speaking".
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    show();
    await screen.findByText(/On commence par le caf/i);
    expect(screen.queryByTestId('speaker-owner')).toBeNull();
    expect(screen.queryByTestId('speaker-near')).toBeNull();
  });
});

describe('the live tail, while it works', () => {
  const first: RecordingTranscript['lines'][number] =
    { track: 'me', startMs: 3_000, endMs: 5_000, text: 'On commence par le cafe' };
  const heard = [
    first,
    { track: 'me' as const, startMs: 6_000, endMs: 8_000, text: 'et ensuite le budget' },
  ];

  it('shows the words instead of a bar over a silent hour', async () => {
    show(recorder({ transcribing: job({ tail: heard }) }));
    const tail = await screen.findByTestId('transcribe-tail');
    expect(tail.textContent).toContain('On commence par le cafe');
    expect(tail.textContent).toContain('et ensuite le budget');
    // Inside the progress band: it is a tail of work in flight, and must not
    // be mistaken for the document, which does not exist yet.
    expect(screen.getByTestId('transcribe-progress').contains(tail)).toBe(true);
  });

  it('never puts the words of ANOTHER recording on this screen', async () => {
    show(recorder({ transcribing: job({ sessionId: 'other', tail: heard }) }));
    await screen.findByText(/Another recording is being transcribed/i);
    expect(screen.queryByTestId('transcribe-tail')).toBeNull();
  });

  it('is absent, not empty, before the first words', async () => {
    // 🎭 An empty frame reads as a transcription that found nothing.
    show(recorder({ transcribing: job({ tail: [] }) }));
    await screen.findByTestId('transcribe-progress');
    expect(screen.queryByTestId('transcribe-tail')).toBeNull();
  });

  it('explains the order only where there IS an order', async () => {
    // Two tracks are transcribed one after the other, so the live order is not
    // the conversation's — that has to be said.
    show(recorder({ transcribing: job({ tail: heard }) }));
    await screen.findByText(/one after the other/i);
    cleanup();
    // One track has no order to explain, and a caveat about a situation the
    // person is not in is noise on the screen they are watching.
    const solo = {
      ...SESSION,
      tracks: { solo: { file: 'audio.wav', bytes: 1_000_044, durationMs: 60_000 } },
    };
    render(<TranscriptPanel session={solo} r={recorder({
      transcribing: job({ track: 'solo', tail: [{ ...first, track: 'solo' }] }),
    })} onBack={vi.fn()} />);
    await screen.findByTestId('transcribe-tail');
    expect(screen.queryByText(/one after the other/i)).toBeNull();
  });
});

describe('why there is no transcript', () => {
  it('says it is still asking, never that the machine cannot', async () => {
    // 🎭 `readiness: null` is the state of the first few hundred milliseconds.
    // Telling somebody to install an engine they already have is worse than
    // saying nothing.
    show(recorder({ readiness: null }));
    await screen.findByText(/Checking what this machine/i);
    expect(screen.queryByTestId('transcribe-button')).toBeNull();
  });

  it('sends the engine-less machine somewhere different from the model-less one', async () => {
    show(recorder({ readiness: { engineReady: false, models: [] } }));
    await screen.findByText(/engine is not installed/i);
    cleanup();

    show(recorder({ readiness: { engineReady: true, models: [] } }));
    await screen.findByText(/No transcription model/i);
    // Both are dead ends for the button, and they are NOT the same dead end.
    expect(screen.queryByTestId('transcribe-button')).toBeNull();
  });

  it('names the other recording rather than greying this button out in silence', async () => {
    show(recorder({ transcribing: job({ sessionId: 'other' }) }));
    await screen.findByText(/Another recording is being transcribed/i);
    expect(screen.queryByTestId('transcribe-button')).toBeNull();
  });

  it('offers the button when the machine is ready', async () => {
    show();
    const btn = await screen.findByTestId('transcribe-button');
    expect(btn.textContent).toMatch(/Transcribe/);
  });

  it('refuses the recording that is still running', async () => {
    // Its wav files are open and their headers still say zero: transcribing it
    // would write the first minutes of a meeting still going as THE transcript.
    show(recorder({ active: { id: SESSION.id, startedAt: SESSION.startedAt } }));
    await screen.findByText(/still running/i);
    expect(screen.queryByTestId('transcribe-button')).toBeNull();
  });

  it('says the refusal in words if it arrives from main', async () => {
    show(recorder({ transcribeError: 'IS_RECORDING' }));
    const line = await screen.findByTestId('transcribe-error');
    expect(line.textContent).toMatch(/still running/i);
    expect(line.textContent).not.toMatch(/IS_RECORDING/);
  });
});

describe('a job in flight', () => {
  it('draws a bar over a measured total', async () => {
    show(recorder({ transcribing: job() }));
    const bar = await screen.findByTestId('transcribe-bar');
    expect(bar.style.width).toBe('26%'); // 30000 / 115000
  });

  it('draws NO bar when the audio length was never measured', async () => {
    // A bar that cannot be filled is a number nobody has. The clock stays.
    show(recorder({ transcribing: job({ totalMs: null }) }));
    await screen.findByTestId('transcribe-progress');
    expect(screen.queryByTestId('transcribe-bar')).toBeNull();
    expect(screen.getByTestId('transcribe-elapsed').textContent).toMatch(/0:2\d/);
  });

  it('runs its own clock off the job\'s start, so it moves while the sidecar is silent', async () => {
    // `shouldAdvanceTime` keeps real time flowing under the fake clock, which
    // is what lets findBy* still poll. The phase here is `loading`: the
    // sidecar emits nothing at all while a 1.6 GB model comes off disk, and
    // this counter is the only proof of life on screen.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show(recorder({ transcribing: job({ phase: 'loading', track: null, doneMs: 0 }) }));
    const before = (await screen.findByTestId('transcribe-elapsed')).textContent;
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(screen.getByTestId('transcribe-elapsed').textContent).not.toBe(before);
  });

  it('keeps counting while progress events keep arriving', async () => {
    // 🪤 The defect this exists for: the clock effect depended on the job
    // OBJECT, and main sends a fresh snapshot per segment. Every event tore
    // the interval down and started a new one, so it never reached its first
    // tick — the counter froze for exactly as long as the transcription was
    // producing segments, which is the whole time it matters. The test above
    // missed it because nothing re-renders during it.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const base = job({ doneMs: 0 });
    const { rerender } = render(
      <TranscriptPanel session={SESSION} r={recorder({ transcribing: base })} onBack={vi.fn()} />,
    );
    const before = (await screen.findByTestId('transcribe-elapsed')).textContent;

    // 🪤 Snapshots arrive every 240 ms and NEVER stop: with the old dependency
    // the interval is torn down before its first tick, for ever. There is
    // deliberately no quiet gap at the end — an earlier version left 1200 ms of
    // silence after the loop, which gave the last interval time to fire and let
    // the mutant survive. Two whole seconds pass here, in 240 ms steps.
    for (let i = 1; i <= 10; i++) {
      await act(async () => { vi.advanceTimersByTime(240); });
      rerender(
        <TranscriptPanel
          session={SESSION}
          r={recorder({ transcribing: { ...base, doneMs: i * 1000 } })}
          onBack={vi.fn()}
        />,
      );
    }
    expect(screen.getByTestId('transcribe-elapsed').textContent).not.toBe(before);
  });

  it('stops the job when asked', async () => {
    const r = recorder({ transcribing: job() });
    show(r);
    fireEvent.click(await screen.findByText('Stop'));
    expect(r.cancelTranscribe).toHaveBeenCalled();
  });

  it('says a cancel cost nothing rather than printing a pipe error', async () => {
    show(recorder({ transcribeError: 'CANCELLED' }));
    const line = await screen.findByTestId('transcribe-error');
    expect(line.textContent).toMatch(/Nothing was saved/i);
    expect(line.textContent).not.toMatch(/CANCELLED/);
  });

  it('shows a real failure with its code', async () => {
    show(recorder({ transcribeError: 'Whisper sidecar not running' }));
    expect((await screen.findByTestId('transcribe-error')).textContent)
      .toMatch(/Whisper sidecar not running/);
  });
});

describe('the transcript itself', () => {
  beforeEach(() => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
  });

  it('reads as a conversation, with both speakers and their timecodes', async () => {
    show();
    await screen.findByText(/On commence par le café/);
    expect(screen.getByTestId('turn-me-3000')).toBeTruthy();
    expect(screen.getByTestId('turn-them-9000')).toBeTruthy();
    expect(screen.getByText('0:03')).toBeTruthy();
  });

  it('names the model and the device that produced it, without the Settings star', async () => {
    show();
    // The reason it took the time it took, and the thing to change if the
    // reading is poor.
    const head = await screen.findByText(/Whisper Large v3 Turbo.*cuda.*fr/);
    // 🪤 The regex above matches with or without it, so the star has to be
    // asserted on its own: it marks the recommended row in Settings and reads
    // as a stray character next to a device name.
    expect(head.textContent).not.toContain('★');
  });

  it('offers to transcribe AGAIN, not to transcribe', async () => {
    show();
    await waitFor(() => expect(screen.getByTestId('transcribe-button').textContent)
      .toMatch(/again/i));
  });

  it('filters on a search and says when nothing matches', async () => {
    show();
    const box = await screen.findByPlaceholderText(/Search this conversation/i);
    fireEvent.change(box, { target: { value: 'ECRAN' } });
    await waitFor(() => expect(screen.queryByText(/On commence/)).toBeNull());
    expect(screen.getByTestId('turn-them-9000')).toBeTruthy();

    fireEvent.change(box, { target: { value: 'zzz' } });
    await screen.findByText(/Nothing matches/i);
  });

  it('plays the passage a line came from', async () => {
    const play = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(play);

    show();
    await screen.findByTestId('turn-them-9000');
    fireEvent.click(screen.getAllByLabelText(/Play this passage/i)[1]!);

    await waitFor(() => expect(window.mnemo.recorder.excerpt).toHaveBeenCalled());
    // The bounded slice main can actually answer: this line, plus a tail.
    expect(window.mnemo.recorder.excerpt).toHaveBeenCalledWith('abc123', 'them', 9000, expect.any(Number));
    await waitFor(() => expect(play).toHaveBeenCalled());
  });

  it('copies the conversation with its speakers', async () => {
    window.mnemo.dialog.copyText = vi.fn().mockResolvedValue({ success: true });
    show();
    fireEvent.click(await screen.findByTestId('copy-transcript'));
    await waitFor(() => expect(screen.getByTestId('copy-transcript').dataset.copied).toBe('yes'));
    const text = (window.mnemo.dialog.copyText as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as string;
    expect(text).toContain('You: On commence par le café');
    expect(text).toContain('Them: Je partage mon écran');
  });

  it('does NOT confirm a copy main said it refused', async () => {
    // 🪤 Found by mutation: the first version of this asserted on a '✓' that
    // is a lucide icon, never text, so it passed with the check hard-coded to
    // true. A tick for a clipboard write that failed is the interface lying
    // about the one thing the person cannot verify without leaving.
    window.mnemo.dialog.copyText = vi.fn().mockResolvedValue({ success: false, error: 'NOPE' });
    show();
    fireEvent.click(await screen.findByTestId('copy-transcript'));
    await waitFor(() => expect(window.mnemo.dialog.copyText).toHaveBeenCalled());
    expect(screen.getByTestId('copy-transcript').dataset.copied).toBe('no');
  });
});

describe('the speakers coming back into the microphone', () => {
  /** Verbatim from the first real recording: a film on the speakers, and the
   *  mic hearing it. The `me` line is the film, not the human. */
  const WITH_ECHO: RecordingTranscript = {
    ...TRANSCRIPT,
    lines: [
      { track: 'them', startMs: 24_500, endMs: 27_000, text: "Le fait que je ne supporte pas qu'on me touche." },
      { track: 'me', startMs: 24_800, endMs: 27_200, text: "Le fait que je ne supporte pas qu'on me touche." },
      { track: 'me', startMs: 40_000, endMs: 42_000, text: "Bon, je vais couper le son deux minutes." },
    ],
  };

  beforeEach(() => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: WITH_ECHO } });
  });

  it('marks the echoed line and leaves the human one alone', async () => {
    show();
    await screen.findByTestId('echo-24800');
    // 🚨 Marked, never removed: the person has to be able to disagree.
    expect(screen.getByText(/Bon, je vais couper le son/)).toBeTruthy();
    expect(screen.queryByTestId('echo-40000')).toBeNull();
  });

  it('explains the class of line once, and names the fix', async () => {
    show();
    await screen.findByText(/A headset keeps the two voices apart/i);
  });

  it('hides them only when asked, and says how many', async () => {
    show();
    const toggle = await screen.findByTestId('echo-toggle');
    expect(toggle.textContent).toMatch(/\(1\)/);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByTestId('echo-24800')).toBeNull());
    // The human's own line stays, and so does the other track.
    expect(screen.getByText(/Bon, je vais couper le son/)).toBeTruthy();
    expect(screen.getByTestId('turn-them-24500')).toBeTruthy();
  });

  it('offers no switch when there is nothing to hide', async () => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    show();
    await screen.findByText(/On commence par le café/);
    // A switch for a condition that is not happening is furniture.
    expect(screen.queryByTestId('echo-toggle')).toBeNull();
  });
});

describe('a long turn', () => {
  it('shows the range it covers, not only where it began', async () => {
    // With a start alone, a paragraph covering fifteen seconds reads as if it
    // all happened at that instant — which is what made "you" look like it
    // spoke before "them" on the first real recording.
    window.mnemo.recorder.transcript = vi.fn().mockResolvedValue({
      success: true,
      data: {
        state: 'ok',
        transcript: {
          ...TRANSCRIPT,
          lines: [{ track: 'them', startMs: 6_000, endMs: 20_000, text: 'Très bien, et ensuite on verra.' }],
        },
      },
    });
    show();
    await screen.findByText(/0:06 → 0:20/);
  });

  it('leaves a short turn with its single timecode', async () => {
    // The default mock says "no transcript"; this describe has no beforeEach,
    // so the transcript has to be posed here.
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    show();
    await screen.findByText('0:03');
    expect(screen.queryByText(/0:03 →/)).toBeNull();
  });
});

describe('the other two outcomes', () => {
  it('tells a broken transcript file apart from a missing one', async () => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'unreadable' } });
    show();
    // Saying "not transcribed yet" here would offer a button that silently
    // overwrites a file somebody may want back.
    await screen.findByText(/cannot be read/i);
  });

  it('calls an empty transcript a RESULT, not an empty panel', async () => {
    window.mnemo.recorder.transcript = vi.fn().mockResolvedValue({
      success: true, data: { state: 'ok', transcript: { ...TRANSCRIPT, lines: [] } },
    });
    show();
    await screen.findByText(/No speech was found/i);
  });

  it('re-reads the transcript when a job finishes', async () => {
    const r = recorder();
    const { rerender } = render(<TranscriptPanel session={SESSION} r={r} onBack={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.recorder.transcript).toHaveBeenCalledTimes(1));
    // `transcribedAt` ticking is what tells this view the file on disk changed.
    rerender(<TranscriptPanel session={SESSION} r={recorder({ transcribedAt: 42 })} onBack={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.recorder.transcript).toHaveBeenCalledTimes(2));
  });
});

describe('naming it from the header', () => {
  it('renames from where somebody has just read the thing', async () => {
    const rename = vi.fn(async () => undefined);
    render(<TranscriptPanel session={SESSION} r={recorder({ rename })} onBack={vi.fn()} />);

    fireEvent.click(await screen.findByTestId('transcript-rename'));
    const input = screen.getByTestId('transcript-rename-input');
    fireEvent.change(input, { target: { value: 'Point client' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });

    expect(rename).toHaveBeenCalledWith('abc123', 'Point client');
  });

  it('keeps the date under the title once there is a name', async () => {
    // The same rule as the row in the list: the title carries the name, so the
    // date has to live somewhere.
    render(<TranscriptPanel session={SESSION} r={recorder()} onBack={vi.fn()} />);
    const title = await screen.findByText(/Standup/);
    expect(title.closest('div')!.parentElement!.textContent).toContain('Sep 16');
  });

  it('starts from the name the recording has, not from its date', async () => {
    render(<TranscriptPanel session={SESSION} r={recorder()} onBack={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('transcript-rename'));
    expect((screen.getByTestId('transcript-rename-input') as HTMLInputElement).value).toBe('Standup');
  });

  it('does not offer it while that recording is running', async () => {
    // Same refusal as the list, for the same reason: the manifest is rewritten
    // from the live session when it stops.
    render(
      <TranscriptPanel
        session={SESSION}
        r={recorder({ active: { id: 'abc123', startedAt: SESSION.startedAt } })}
        onBack={vi.fn()}
      />,
    );
    await screen.findByText(/Standup/);
    expect(screen.queryByTestId('transcript-rename')).toBeNull();
  });
});

describe('a recording whose audio was deleted (doc 112 §14)', () => {
  const NO_AUDIO: RecordingSession = {
    ...SESSION, tracks: {}, audioRemoved: { at: '2026-10-21T10:00:00.000Z', bytes: 1_900_088, durationMs: 60_000 },
  };
  beforeEach(() => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
  });

  it('keeps the words, and offers no control that can only fail', async () => {
    render(<TranscriptPanel session={NO_AUDIO} r={recorder({ sessions: [NO_AUDIO] })} onBack={vi.fn()} />);
    await screen.findByText(/On commence par le café/);
    // No play button on a turn whose audio is gone, and no « transcribe again ».
    expect(screen.queryByRole('button', { name: /play|écouter/i })).toBeNull();
    expect(screen.queryByTestId('transcribe-button')).toBeNull();
  });
});

describe('the whole recording plays from the panel (doc 112 §15)', () => {
  it('offers the player before any transcript exists', async () => {
    render(<TranscriptPanel session={SESSION} r={recorder()} onBack={vi.fn()} />);
    expect(await screen.findByTestId('session-player')).toBeTruthy();
    expect(screen.getByTestId('session-time').textContent).toBe('0:00 / 1:00');
  });

  it('keeps it while the transcription runs', async () => {
    render(<TranscriptPanel session={SESSION} r={recorder({ transcribing: job() })} onBack={vi.fn()} />);
    expect(await screen.findByTestId('transcribe-progress')).toBeTruthy();
    expect(screen.getByTestId('session-player')).toBeTruthy();
  });

  it('⛔ not while this recording is still being written', () => {
    const r = recorder({ active: { id: SESSION.id } as UseRecorder['active'] });
    render(<TranscriptPanel session={SESSION} r={r} onBack={vi.fn()} />);
    expect(screen.queryByTestId('session-player')).toBeNull();
  });

  it('a line played PAUSES the whole recording first: one sound at a time, and its place kept', async () => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    render(<TranscriptPanel session={SESSION} r={recorder()} onBack={vi.fn()} />);
    await screen.findByText(/On commence par le café/);
    const linePlays = screen.getAllByRole('button', { name: /Play this passage/i });
    fireEvent.click(linePlays[0]!);
    expect(pauseSessionPlayer).toHaveBeenCalled();
  });

  it('shows the transcription ring while it runs', async () => {
    render(<TranscriptPanel session={SESSION} r={recorder({ transcribing: job() })} onBack={vi.fn()} />);
    expect(await screen.findByTestId('transcribe-hud')).toBeTruthy();
  });

  it('a timecode starts the whole recording there, after silencing the line excerpt', async () => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    render(<TranscriptPanel session={SESSION} r={recorder()} onBack={vi.fn()} />);
    await screen.findByText(/On commence par le café/);
    fireEvent.click(screen.getByTestId('seek-3000'));
    expect(playSessionFrom).toHaveBeenCalledWith(SESSION, 3_000);
  });

  it('⛔ once the audio is gone the timecode is plain text again', async () => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    const noAudio = { ...SESSION, tracks: {} };
    render(<TranscriptPanel session={noAudio} r={recorder({ sessions: [noAudio] })} onBack={vi.fn()} />);
    await screen.findByText(/On commence par le café/);
    expect(screen.queryByTestId('seek-3000')).toBeNull();
  });

  it('🚨 another recording running: nothing plays here, and the panel says why', async () => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    const r = recorder({ active: { id: 'other', startedAt: new Date().toISOString() } as UseRecorder['active'] });
    render(<TranscriptPanel session={SESSION} r={r} onBack={vi.fn()} />);
    await screen.findByText(/On commence par le café/);
    expect(screen.queryByTestId('session-player')).toBeNull();
    expect(screen.getByTestId('listen-blocked')).toBeTruthy();
    expect(screen.queryByTestId('seek-3000')).toBeNull();
    expect(screen.queryByRole('button', { name: /Play this passage/i })).toBeNull();
  });
});


describe('opened from afar on a view (doc 112 §17.2)', () => {
  const okTranscript = () => {
    window.mnemo.recorder.transcript = vi.fn()
      .mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    // Its own mock: the shared no-op of the setup answers for many methods at once.
    window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: false, error: 'NOT_IN_TEST' });
  };
  const showAt = (initialView: 'thread' | 'summary' | 'tasks') =>
    render(<TranscriptPanel session={SESSION} r={recorder()} onBack={vi.fn()} initialView={initialView} />);

  it('« summary » lands on the summary page once the thread is read, and spends nothing', async () => {
    okTranscript();
    showAt('summary');
    expect(await screen.findByTestId('summary-run')).toBeTruthy();
    expect(screen.queryByTestId('open-summary')).toBeNull();
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('« tasks » lights up the tasks button and gives it the focus, and does NOT press it', async () => {
    okTranscript();
    showAt('tasks');
    const button = await screen.findByTestId('open-follow-up');
    await waitFor(() => expect(button.dataset.lit).toBe('yes'));
    expect(document.activeElement).toBe(button);
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('the light goes out on its own', async () => {
    // Faked BEFORE the render (the timer is set when the light comes on), and
    // still moving on its own so that findBy can wait (see afterEach above).
    vi.useFakeTimers({ shouldAdvanceTime: true });
    okTranscript();
    showAt('tasks');
    const button = await screen.findByTestId('open-follow-up');
    await waitFor(() => expect(button.dataset.lit).toBe('yes'));
    act(() => { vi.advanceTimersByTime(4_100); });
    expect(button.dataset.lit).toBe('no');
  });

  it('« thread » is the panel as the list opens it: no summary, nothing lit', async () => {
    okTranscript();
    showAt('thread');
    const button = await screen.findByTestId('open-follow-up');
    expect(button.dataset.lit).toBe('no');
    expect(screen.queryByTestId('summary-run')).toBeNull();
  });

  it('⛔ « tasks » from afar on a recording not transcribed: once a transcription lands later, the button does NOT light up on its own', async () => {
    const transcript = vi.fn().mockResolvedValue({ success: true, data: { state: 'none' } });
    window.mnemo.recorder.transcript = transcript;
    window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: false, error: 'NOT_IN_TEST' });
    const { rerender } = render(<TranscriptPanel session={SESSION} r={recorder()} onBack={vi.fn()} initialView="tasks" />);
    expect(await screen.findByText('This recording has not been transcribed yet.')).toBeTruthy();
    // A transcription finishes: the file is there now and the panel reads it again.
    transcript.mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
    rerender(<TranscriptPanel session={SESSION} r={recorder({ transcribedAt: 42 })} onBack={vi.fn()} initialView="tasks" />);
    const button = await screen.findByTestId('open-follow-up');
    await new Promise((r) => setTimeout(r, 50));
    expect(button.dataset.lit).toBe('no');
    expect(document.activeElement).not.toBe(button);
  });

  it('⛔ no transcript yet: the panel says so and stays; a summary asked from afar is dropped', async () => {
    showAt('summary');
    expect(await screen.findByText('This recording has not been transcribed yet.')).toBeTruthy();
    expect(screen.queryByTestId('summary-run')).toBeNull();
  });
});
