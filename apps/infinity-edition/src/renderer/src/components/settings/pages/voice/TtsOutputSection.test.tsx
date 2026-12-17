// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TtsOutputSection.test.tsx — the cloning recorder, and the download it can stop.
 *
 * The one that hurts: `getUserMedia` pends for as long as the human takes to
 * answer the OS permission prompt. If Settings is closed in the meantime, the
 * unmount cleanup has already run and NOTHING would ever stop the recorder that
 * then starts — it ran its full 60 s cap and WROTE the result, overwriting
 * `speaker.wav`, a recording of the user's own voice that nothing can fetch
 * back, with whatever the room contained.
 *
 * And `tts:localCancel` answers `{ success: true, stopped: false }` when it has
 * no job to abort. `stopped` was measured, transmitted, and read by nobody, so
 * a Stop click that did nothing left the row saying "Stopping…" for the rest of
 * the session over a download that was still running.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { StrictMode } from 'react';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import { TtsOutputSection } from './TtsOutputSection';
import { mockMnemo } from '../../../../../../test/setup';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../../lib/settingsDeepLink';
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import es from '../../../../i18n/locales/es.json';
import de from '../../../../i18n/locales/de.json';
import pt from '../../../../i18n/locales/pt.json';
import ru from '../../../../i18n/locales/ru.json';
import zh from '../../../../i18n/locales/zh.json';

const t = (k: string) => k;

const originalMediaDevices = navigator.mediaDevices;
const OriginalRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;

function fakeStream() {
  const stop = vi.fn();
  return { stream: { getTracks: () => [{ stop }] } as unknown as MediaStream, stop };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo:tts_engine', 'local');
  mockMnemo.tts.localStatus.mockResolvedValue({ success: true, data: { ready: true, speaker: null } });
  mockMnemo.tts.piperInstalled.mockResolvedValue({ success: true, data: { voices: [] } });
  mockMnemo.runtime.list.mockResolvedValue({ success: true, data: { runtimes: [] } });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'mediaDevices', { value: originalMediaDevices, configurable: true });
  (globalThis as { MediaRecorder?: unknown }).MediaRecorder = OriginalRecorder;
});

async function mount() {
  await act(async () => { render(<TtsOutputSection t={t} volume={1} />); });
}

/** The clone recorder of whichever cloning engine card rendered first. */
async function cloneButton(): Promise<HTMLElement> {
  return waitFor(
    () => screen.getAllByText('voice.clone')[0]!.closest('button') as HTMLElement,
    { timeout: 8000 },
  );
}

describe('TtsOutputSection — the mic never outlives the panel', () => {
  it('closes a stream that arrives AFTER Settings was closed, and records nothing', async () => {
    const { stream, stop } = fakeStream();
    let release!: (s: MediaStream) => void;
    const pending = new Promise<MediaStream>(res => { release = res; });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockReturnValue(pending) }, configurable: true,
    });
    const built = vi.fn();
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = function () {
      built();
      return { start: vi.fn(), stop: vi.fn(), state: 'recording' };
    };

    await mount();
    const btn = await cloneButton();
    act(() => { fireEvent.click(btn); });
    cleanup();                                       // the human closes Settings
    await act(async () => { release(stream); await Promise.resolve(); });

    expect(stop).toHaveBeenCalled();                 // the mic light goes out
    expect(built).not.toHaveBeenCalled();            // nothing starts recording
    // …and therefore nothing can overwrite the reference sample.
    expect(mockMnemo.tts.recordSpeaker).not.toHaveBeenCalled();
  });

  it('closes the stream when the recorder cannot be built', async () => {
    const { stream, stop } = fakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) }, configurable: true,
    });
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = function () {
      throw new Error('mimeType not supported');
    };

    await mount();
    const btn = await cloneButton();
    await act(async () => { fireEvent.click(btn); });

    await waitFor(() => { expect(stop).toHaveBeenCalled(); }, { timeout: 8000 });
    expect(screen.getByText(/mimeType not supported/)).toBeInTheDocument();
  });

  it('still records after React tears the effect down and sets it up again', async () => {
    // 🪤 The other half of the guard above, and the one that bites. A cleanup
    // does not run at unmount alone: React tears effects down and sets them up
    // again when it hides and reveals a subtree, and StrictMode does exactly
    // that on the first mount — which is what this renders. Written one-way
    // (`useEffect(() => () => { mounted.current = false }, [])`), the ref stays
    // `false` for a panel that is on screen, so `toggleRecord` stops the
    // stream it just opened and returns: the Record button does nothing, with
    // no error and no explanation. Re-armed in the same effect, it works.
    const { stream, stop } = fakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) }, configurable: true,
    });
    const built = vi.fn();
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = function () {
      built();
      return { start: vi.fn(), stop: vi.fn(), state: 'recording' };
    };

    await act(async () => { render(<StrictMode><TtsOutputSection t={t} volume={1} /></StrictMode>); });
    const btn = await cloneButton();
    await act(async () => { fireEvent.click(btn); });

    await waitFor(() => { expect(built).toHaveBeenCalled(); }, { timeout: 8000 });
    // And the stream it opened is NOT thrown away as if the panel were gone.
    expect(stop).not.toHaveBeenCalled();
  });
});

describe('TtsOutputSection — a Stop that stopped nothing says so', () => {
  it('clears the "stopping" state when main reports stopped: false', async () => {
    // A download has to be in flight for the Stop button to exist. Hold the
    // install open so the row keeps rendering while we click Stop.
    // Nothing is on disk here, so every row offers Download.
    mockMnemo.tts.localStatus.mockResolvedValue({ success: true, data: { ready: false, speaker: null } });
    let finish!: (v: unknown) => void;
    mockMnemo.tts.localDownload.mockReturnValue(new Promise(res => { finish = res; }));
    mockMnemo.tts.localCancel.mockResolvedValue({ success: true, stopped: false });

    await mount();
    const dl = await waitFor(
      () => screen.getAllByText('voice.download')[0]!.closest('button') as HTMLElement,
      { timeout: 8000 },
    );
    await act(async () => { fireEvent.click(dl); });

    const stopBtn = await waitFor(
      () => screen.getByLabelText('voice.stopDownload'),
      { timeout: 8000 },
    );
    await act(async () => { fireEvent.click(stopBtn); });

    await waitFor(() => {
      expect(screen.getByText(/voice\.stopNothing/)).toBeInTheDocument();
    }, { timeout: 8000 });
    // The button is live again, not frozen on "Stopping…" for the session.
    expect(screen.getByLabelText('voice.stopDownload')).not.toBeDisabled();

    await act(async () => { finish({ success: true }); });
  });
});

// B5: the ElevenLabs key lives in keys.enc, main-side. The panel seals what
// is typed, moves the copy an older build left in localStorage, and says in
// red when the seal refused — never a tick.
describe('TtsOutputSection — the ElevenLabs key is sealed, never kept in localStorage', () => {
  beforeEach(() => {
    localStorage.setItem('mnemo:tts_engine', 'elevenlabs');
  });

  it('moves a legacy localStorage copy into the store on mount, then forgets it', async () => {
    localStorage.setItem('mnemo:tts_eleven_key', 'legacy-key');
    await mount();
    await waitFor(() => expect(mockMnemo.tts.elevenSetKey).toHaveBeenCalledWith('legacy-key'));
    await waitFor(() => expect(localStorage.getItem('mnemo:tts_eleven_key')).toBeNull());
  });

  it('keeps the legacy copy when the store could not take it', async () => {
    localStorage.setItem('mnemo:tts_eleven_key', 'legacy-key');
    mockMnemo.tts.elevenSetKey.mockResolvedValueOnce({ success: true, data: { persisted: false, configured: false, code: 'KEYSTORE_UNAVAILABLE', message: 'no keystore' } });
    await mount();
    await waitFor(() => expect(mockMnemo.tts.elevenSetKey).toHaveBeenCalledWith('legacy-key'));
    expect(localStorage.getItem('mnemo:tts_eleven_key')).toBe('legacy-key');
  });

  it('seals a typed key through main, writes nothing to localStorage, and shows a refusal in red', async () => {
    await mount();
    const input = screen.getByPlaceholderText('voice.elevenKey') as HTMLInputElement;
    mockMnemo.tts.elevenSetKey.mockResolvedValueOnce({ success: true, data: { persisted: false, configured: false, code: 'KEYSTORE_REFUSED', message: 'locked' } });
    // Typed one character at a time, as a human does. Until 2026-09-08 every
    // keystroke sealed: main encrypted and rewrote keys.enc once per character,
    // and the store reported a key "on file" after the first one.
    for (const draft of ['t', 'ty', 'typ', 'typed-key']) {
      await act(async () => { fireEvent.change(input, { target: { value: draft } }); });
    }
    expect(mockMnemo.tts.elevenSetKey).not.toHaveBeenCalled();
    await act(async () => { fireEvent.blur(input); });
    await waitFor(() => expect(mockMnemo.tts.elevenSetKey).toHaveBeenCalledWith('typed-key'));
    expect(mockMnemo.tts.elevenSetKey).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('mnemo:tts_eleven_key')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('eleven-key-verdict').textContent).toBe('api.keyStoreRefused'));
  });

  it('Enter seals the draft as well', async () => {
    await mount();
    const input = screen.getByPlaceholderText('voice.elevenKey') as HTMLInputElement;
    await act(async () => { fireEvent.change(input, { target: { value: 'entered-key' } }); });
    expect(mockMnemo.tts.elevenSetKey).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    await waitFor(() => expect(mockMnemo.tts.elevenSetKey).toHaveBeenCalledWith('entered-key'));
  });

  it('logs, and does not crash, when the mount-time probe of the store rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.tts.elevenKeyState.mockRejectedValueOnce(new Error('no channel'));
    await mount();
    await waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('ElevenLabs key is on file'), expect.any(Error)));
    warn.mockRestore();
  });
});

// ── What the cloning card says about itself ──────────────────────────────────
// Field report, first real use: « le calibrage de la voix crée une voix je ne
// sais pas comment, y a des textes à lire pour calibrer, ça crée je sais pas
// quoi ». Three screens in this app are named after a voice, this one asked for
// "a few sentences read aloud" and handed over none, and what it produced was
// reported as a tick and a date.
describe('TtsOutputSection — the cloning card says what it is doing', () => {
  function recordable() {
    const { stream, stop } = fakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) }, configurable: true,
    });
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = function () {
      return { start: vi.fn(), stop: vi.fn(), state: 'recording' };
    };
    return stop;
  }

  it('hands over something to read, once the microphone is open', async () => {
    recordable();
    await mount();
    // 🚨 Not before: printed on every cloning engine at rest it is four
    // sentences of clutter, and it is needed at exactly one moment.
    expect(screen.queryByTestId('clone-script')).toBeNull();

    const btn = await cloneButton();
    await act(async () => { fireEvent.click(btn); });

    await waitFor(() => expect(screen.getAllByTestId('clone-script').length).toBeGreaterThan(0));
  });

  it('says what the recording makes and where it will be heard, before it is made', async () => {
    await mount();
    await waitFor(() => expect(screen.getAllByText(/voice\.cloneWhat/).length).toBeGreaterThan(0));
    // And it names the two neighbours it gets confused with.
    expect(screen.getAllByText(/voice\.cloneAlsoUsed/).length).toBeGreaterThan(0);
  });

  it('says a four-second sample is four seconds, under the same tick', async () => {
    mockMnemo.tts.localStatus.mockResolvedValue({
      success: true, data: { ready: true, speaker: { at: new Date().toISOString(), seconds: 4 } },
    });
    await mount();
    // 🎭 The tick stays: it IS saved. What was missing is the length it was
    // saved at, which is the difference between a voice and a cough.
    await waitFor(() => expect(screen.getAllByText(/voice\.cloneSaved/).length).toBeGreaterThan(0));
    expect(screen.getAllByTestId('clone-short').length).toBeGreaterThan(0);
  });

  it('says nothing of the sort about a long enough one', async () => {
    mockMnemo.tts.localStatus.mockResolvedValue({
      success: true, data: { ready: true, speaker: { at: new Date().toISOString(), seconds: 30 } },
    });
    await mount();
    await waitFor(() => expect(screen.getAllByText(/voice\.cloneSaved/).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('clone-short')).toBeNull();
  });

  it('says nothing about a length nobody has', async () => {
    // 🎭 No sample on disk is not a short sample.
    await mount();
    await waitFor(() => expect(screen.getAllByText(/voice\.cloneNone/).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('clone-short')).toBeNull();
  });

  // 2026-11-14 (voix-phrase-perimee): the neighbour line said the sample also
  // verified the speaker and that « My voice » lived in the Recorder. Neither
  // is true since 2026-10-23: enrolment is the « My voice » tab of this page.
  it('points at the « My voice » tab with a button named by the tab itself', async () => {
    await mount();
    const open = await waitFor(() => screen.getByRole('button', { name: 'voice.tab.voiceprint' }));
    fireEvent.click(open);
    expect(peekSettingsDeepLink()).toEqual({ page: 'voice', tab: 'voiceprint' });
    consumeSettingsDeepLink();
  });
});

describe('the neighbour line claims no speaker verification any more', () => {
  const LOCALES = { en, fr, es, de, pt, ru, zh };

  it('in any language', () => {
    for (const [name, dict] of Object.entries(LOCALES)) {
      expect(dict.voice.cloneAlsoUsed, name).not.toMatch(/v[ée]rif|prüf|провер|验证|Recorder|Enregistreur|Grabadora|Rekorder|Gravador|Диктофон|录音机/i);
    }
  });
});

// 2026-11-14 (voix-clone-cache): « Clone my voice » only existed under the card
// of an INSTALLED cloning engine, with the « Local neural » tile picked, and
// two installed engines drew two recorders for one shared sample.
describe('TtsOutputSection — one clone block, whatever reads aloud', () => {
  it('reading with the system voice, the recorder is there, once', async () => {
    localStorage.setItem('mnemo:tts_engine', 'system');
    await mount();
    await waitFor(() => expect(screen.getAllByText('voice.clone')).toHaveLength(1));
  });

  it('two cloning engines installed: one recorder for the one sample', async () => {
    await mount();
    await waitFor(() => expect(screen.getAllByText('voice.useEngine').length).toBeGreaterThan(0), { timeout: 8000 });
    expect(screen.getAllByText('voice.clone')).toHaveLength(1);
    expect(screen.queryByTestId('clone-no-engine')).toBeNull();
  });

  it('no cloning engine installed: names the engines that will speak it', async () => {
    mockMnemo.tts.localStatus.mockResolvedValue({ success: true, data: { ready: false, speaker: null } });
    await mount();
    const line = await waitFor(() => screen.getByTestId('clone-no-engine'), { timeout: 8000 });
    expect(line.textContent).toContain('voice.cloneNoEngine');
    expect(screen.getAllByText('voice.clone')).toHaveLength(1);
  });

  it('the engine-routing hints are read at 12 px (voix-texte-10px)', async () => {
    await mount();
    const vram = await waitFor(() => screen.getByText('voice.convEngineVram'), { timeout: 8000 });
    expect(vram.style.fontSize).toBe('12px');
  });
});

describe('the text people are asked to read', () => {
  /** Not cast to a Record: the JSON modules are typed, and a cast here would
   *  hide a key that stopped existing in one of them. */
  const LOCALES = { en, fr, es, de, pt, ru, zh };

  it('exists in every language the app speaks, with the same number of sentences', () => {
    // A locale that fell back to English would ask somebody to read four
    // English sentences into a French voice clone.
    const counts = Object.entries(LOCALES).map(([name, dict]) => {
      const lines = dict.voice.cloneScript.split('\n');
      expect(lines.every(l => l.trim().length > 0), name).toBe(true);
      return lines.length;
    });
    expect(new Set(counts).size).toBe(1);
    expect(counts[0]).toBeGreaterThanOrEqual(3);
  });

  it('is written in each language, not copied from English', () => {
    const scripts = Object.values(LOCALES).map(d => d.voice.cloneScript);
    expect(new Set(scripts).size).toBe(scripts.length);
  });

  it('keeps the placeholder the short-sample line is built from', () => {
    // 🪤 A translation that drops `{s}` prints "Short:  s." — a measurement
    // with the measurement missing.
    for (const [name, dict] of Object.entries(LOCALES)) {
      expect(dict.voice.cloneShort.includes('{s}'), name).toBe(true);
    }
  });
});

describe('TtsOutputSection — the retired-XTTS notice (doc 31 §13.6)', () => {
  it('picking a cloning engine clears the notice; picking Piper keeps it', async () => {
    localStorage.setItem('mnemo:tts_retired_engine', 'xtts');
    localStorage.setItem('mnemo:tts_local_engine', 'qwen3');
    await mount();
    // Qwen3 is active: the first "use" button is Piper's, which cannot clone.
    fireEvent.click((await screen.findAllByText('voice.useEngine'))[0]!);
    expect(localStorage.getItem('mnemo:tts_retired_engine')).toBe('xtts');
    // Piper is active now: the first "use" button is Qwen3's.
    fireEvent.click((await screen.findAllByText('voice.useEngine'))[0]!);
    expect(localStorage.getItem('mnemo:tts_local_engine')).toBe('qwen3');
    expect(localStorage.getItem('mnemo:tts_retired_engine')).toBeNull();
  });
});

/**
 * Review of the UX pass, 2026-11-14 (high): the clone block is drawn from the
 * first frame, and it said « No voice recorded » before any cloning engine had
 * answered, over a speaker.wav on disk, with « Clone my voice » one click from
 * overwriting it. Only a cloning engine's answer may say « none ».
 */
describe('TtsOutputSection — the voice sample is never « none » before it is read', () => {
  it('says « checking » and lets nothing record while no cloning engine has answered', async () => {
    mockMnemo.tts.localStatus.mockReturnValue(new Promise(() => {}));
    await mount();
    expect(screen.getByTestId('clone-sample-line').textContent).toBe('voice.checking');
    expect((screen.getByTestId('clone-record') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('clone-import') as HTMLButtonElement).disabled).toBe(true);
    // Nor « install Qwen3-TTS / Chatterbox to hear it » over engines that may
    // be on disk: that line sends people to download gigabytes again.
    expect(screen.queryByTestId('clone-no-engine')).toBeNull();
  });

  it('says the sample is unreadable when every probe failed, and still records nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.tts.localStatus.mockRejectedValue(new Error('main is not up'));
    await mount();
    await waitFor(() => expect(screen.getByTestId('clone-sample-line').textContent).toBe('voice.statusUnknown'));
    expect((screen.getByTestId('clone-record') as HTMLButtonElement).disabled).toBe(true);
    // A failed probe is not « no engine installed » either.
    expect(screen.queryByTestId('clone-no-engine')).toBeNull();
    warn.mockRestore();
  });

  it('says « none » once a cloning engine answered that there is none, and then records', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('clone-sample-line').textContent).toBe('voice.cloneNone'));
    expect((screen.getByTestId('clone-record') as HTMLButtonElement).disabled).toBe(false);
  });
});

/**
 * Review of the UX pass, 2026-11-14 (medium): « Update voices » on Piper runs
 * the same download as a first install, and its end picked Piper. With
 * Qwen3-TTS reading aloud in the cloned voice, one click to refresh Piper's
 * voice list moved read-aloud and the orb to Piper, and said nothing.
 */
describe('TtsOutputSection — updating an engine keeps the one that speaks', () => {
  it('« Update voices » on Piper while Qwen3-TTS speaks: Qwen3-TTS still speaks', async () => {
    localStorage.setItem('mnemo:tts_local_engine', 'qwen3');
    let finish!: (v: unknown) => void;
    mockMnemo.tts.localDownload.mockReturnValue(new Promise(res => { finish = res; }));
    await mount();
    const update = await waitFor(
      () => screen.getByText('voice.getMoreVoices').closest('button') as HTMLElement,
      { timeout: 8000 },
    );
    await act(async () => { fireEvent.click(update); });
    expect(mockMnemo.tts.localDownload).toHaveBeenCalledWith('piper');
    // In flight: the button shows its percentage instead of its words.
    await waitFor(() => expect(screen.getByText('0%')).toBeInTheDocument());

    await act(async () => { finish({ success: true }); });
    // Settled: its words are back, so the end of the download has run.
    await waitFor(() => expect(screen.getByText('voice.getMoreVoices')).toBeInTheDocument());
    expect(localStorage.getItem('mnemo:tts_local_engine')).toBe('qwen3');
    expect(screen.getByTestId('local-engine-qwen3-chosen')).toBeInTheDocument();
  });

  it('a first install still picks the engine it installed', async () => {
    localStorage.setItem('mnemo:tts_local_engine', 'qwen3');
    mockMnemo.tts.localDownload.mockResolvedValue({ success: true });
    mockMnemo.tts.localStatus.mockImplementation(async (id: string) => ({
      success: true, data: { ready: id !== 'chatterbox', speaker: null },
    }));
    await mount();
    const card = await waitFor(() => screen.getByTestId('local-engine-chatterbox'), { timeout: 8000 });
    const download = await waitFor(() => within(card).getByText('voice.download').closest('button') as HTMLElement);
    await act(async () => { fireEvent.click(download); });

    await waitFor(() => expect(localStorage.getItem('mnemo:tts_local_engine')).toBe('chatterbox'));
  });
});
