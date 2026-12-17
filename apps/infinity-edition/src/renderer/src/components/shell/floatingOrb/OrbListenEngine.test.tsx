// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbListenEngine — the orb's continuous listen (doc 31 §14): one sentence at
 * a time through the orb's own listen, each one added to a note of its own,
 * until it is turned off; never on the cloud; never over a change made elsewhere.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

type OnResult = (text: string, wav: ArrayBuffer | null) => void;
type OnError = (e: string) => void;
const listen = {
  /** The name the engine gave its listen (who it listens as). */
  who: undefined as string | undefined,
  listening: false,
  calls: [] as Array<{ onResult: OnResult; onError: OnError }>,
  start: vi.fn(),
  stop: vi.fn(),
};
const engine = { value: 'stream' as string | null };
vi.mock('../voice/useConversationListen', () => ({
  useConversationListen: (who?: string) => { listen.who = who; return listen; },
  resolveEngine: async () => engine.value,
}));
const root = { value: '/w/notes' as string | null };
vi.mock('../../canvas/builtinApps/notesAgentHandlers', () => ({
  notesRoot: async () => root.value,
  noteFileName: (s: string) => s,
}));
const mics = { value: [] as Array<{ id: number; label: string; since: number }>, subs: new Set<() => void>() };
vi.mock('../../widgets/chat/micDevice', async (orig) => ({
  ...(await orig<typeof import('../../widgets/chat/micDevice')>()),
  openMics: () => mics.value,
  subscribeMics: (cb: () => void) => { mics.subs.add(cb); return () => { mics.subs.delete(cb); }; },
}));

import OrbListenEngine from './OrbListenEngine';
import { LISTEN_SENTENCE_CEILING_MS, listenTitlePrompt } from './orbListenNote';
import { orbListenState, reportOrbListen, requestOrbListen, resetOrbListenForTests, setOrbListenSource, stopOrbListen } from './orbListenStore';
import { MICS_CUT_EVENT } from '../../widgets/chat/micDevice';
import { NOTE_TITLE_ANSWER_EVENT, NOTE_TITLE_OFFER_EVENT, NOTE_TITLE_PROPOSAL_EVENT, NOTE_WRITTEN_EVENT, PREVIEW_NOTE_EVENT } from '../../../lib/noteDeepLink';
import { ROOM_LISTENER } from '../../../lib/userVoice';

/** What is on "disk": the file the engine writes, read back as written. */
let disk: Record<string, string> = {};
const writeFile = () => vi.mocked(window.mnemo.dialog.writeFile);
const readFile = () => vi.mocked(window.mnemo.dialog.readFile);
const last = () => listen.calls[listen.calls.length - 1] as { onResult: OnResult; onError: OnError };
const notePath = () => Object.keys(disk)[0] as string;

beforeEach(() => {
  resetOrbListenForTests();
  disk = {};
  listen.calls = [];
  listen.listening = false;
  listen.start.mockReset().mockImplementation(async (_lang: string, onResult: OnResult, onError: OnError) => { listen.calls.push({ onResult, onError }); });
  listen.stop.mockReset();
  engine.value = 'stream';
  root.value = '/w/notes';
  mics.value = [];
  writeFile().mockReset().mockImplementation(async (p: string, c: string) => { disk[p] = c; return { success: true }; });
  readFile().mockReset().mockImplementation(async (p: string) => (p in disk ? { success: true, content: disk[p] } : { success: false, error: 'File does not exist' }));
});
afterEach(() => { vi.useRealTimers(); });

async function startListening(props: Partial<{ talking: boolean }> = {}) {
  const view = render(<OrbListenEngine talking={false} {...props} />);
  act(() => { requestOrbListen(); });
  await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(1));
  return view;
}

describe('a listen writes a note of its own', () => {
  it('it listens as the room: a meeting heard is someone there, never someone speaking to the avatar (doc 180 §46)', async () => {
    await startListening();
    expect(listen.who).toBe(ROOM_LISTENER);
  });

  it('creates a new note in the notes folder, shows it, then listens', async () => {
    const shown = vi.fn();
    window.addEventListener(PREVIEW_NOTE_EVENT, shown);
    await startListening();
    const path = notePath();
    expect(path).toMatch(/^\/w\/notes\/Listening \d{4}-\d\d-\d\d \d\dh\d\d\.md$/);
    expect(disk[path]).toMatch(/^---\ntitle: Listening .*\ntags: \[\]\n---\n# Listening /);
    expect((shown.mock.calls[0]?.[0] as CustomEvent).detail.path).toBe(path);
    expect(orbListenState().notePath).toBe(path);
    window.removeEventListener(PREVIEW_NOTE_EVENT, shown);
  });

  it('a second listen in the same minute never reuses the first one\'s file', async () => {
    // The first name of this minute is a file already; « … 2 » is free.
    readFile().mockImplementation(async (p: string) => (
      p in disk ? { success: true, content: disk[p] }
        : p.endsWith(' 2.md') ? { success: false, error: 'File does not exist' }
        : { success: true, content: 'taken' }));
    await startListening();
    expect(notePath()).toMatch(/ 2\.md$/);
  });

  it('each sentence is added with its time, the reader is told, and the next sentence is listened to', async () => {
    const written = vi.fn();
    window.addEventListener(NOTE_WRITTEN_EVENT, written);
    await startListening();
    await act(async () => { last().onResult('Bonjour tout le monde', null); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(2));
    expect(disk[notePath()]).toMatch(/\*\*\d\d:\d\d:\d\d\*\* Bonjour tout le monde\n/);
    expect(orbListenState().lines).toBe(1);
    expect((written.mock.calls[0]?.[0] as CustomEvent).detail.path).toBe(notePath());
    await act(async () => { last().onResult('Deuxième phrase', null); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(3));
    const text = disk[notePath()] as string;
    expect(text.indexOf('Bonjour')).toBeLessThan(text.indexOf('Deuxième'));
    window.removeEventListener(NOTE_WRITTEN_EVENT, written);
  });

  it('seven seconds of silence (no-speech) starts the next listen without a word', async () => {
    await startListening();
    await act(async () => { last().onError('no-speech'); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(2));
    expect(orbListenState().phase).not.toBe('failed');
  });
});

describe('it stops, and says why when it was not the person', () => {
  it('turned off: the microphone closes, and a late sentence starts nothing', async () => {
    await startListening();
    const pending = last();
    act(() => { stopOrbListen('person'); });
    expect(listen.stop).toHaveBeenCalled();
    await act(async () => { pending.onResult('trop tard', null); });
    expect(listen.start).toHaveBeenCalledTimes(1);
    expect(disk[notePath()]).not.toContain('trop tard');
  });

  it('⛔ never on the cloud: refused before any file or microphone', async () => {
    engine.value = 'cloud';
    render(<OrbListenEngine talking={false} />);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(orbListenState().phase).toBe('failed'));
    expect(orbListenState().error?.key).toBe('cloudOnly');
    expect(writeFile()).not.toHaveBeenCalled();
    expect(listen.start).not.toHaveBeenCalled();
  });

  it('no engine, no notes folder: refused and said', async () => {
    engine.value = null;
    const { unmount } = render(<OrbListenEngine talking={false} />);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(orbListenState().error?.key).toBe('noEngine'));
    unmount();
    resetOrbListenForTests();
    engine.value = 'local';
    root.value = null;
    render(<OrbListenEngine talking={false} />);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(orbListenState().error?.key).toBe('noNotesFolder'));
  });

  it('a refused microphone stops it, with no restart', async () => {
    await startListening();
    await act(async () => { last().onError('mic-denied'); });
    expect(orbListenState().error?.key).toBe('micDenied');
    expect(listen.start).toHaveBeenCalledTimes(1);
    expect(listen.stop).toHaveBeenCalled();
  });

  it('its stream taken by another window: stopped without an error, like a conversation here (§14.14)', async () => {
    await startListening();
    await act(async () => { last().onError('STREAM_TAKEN_OVER: another window'); });
    expect(orbListenState().phase).toBe('off');
    expect(orbListenState().error).toBeNull();
    expect(listen.start).toHaveBeenCalledTimes(1);
  });

  it('🚨 the note changed elsewhere: stops rather than write over the change', async () => {
    await startListening();
    disk[notePath()] = '# edited by hand\n';
    await act(async () => { last().onResult('ne pas écraser', null); });
    await waitFor(() => expect(orbListenState().error?.key).toBe('editedElsewhere'));
    expect(disk[notePath()]).toBe('# edited by hand\n');
    expect(listen.start).toHaveBeenCalledTimes(1);
  });

  it('a sentence that never comes back is said lost, not left listening over nothing', async () => {
    // Installed before the listen arms its ceiling; real time still flows for waitFor.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await startListening();
    // The microphone went live: past « starting » and its own ceiling (90 s).
    act(() => { reportOrbListen({ live: true }); });
    // A margin under the ceiling: shouldAdvanceTime also lets real milliseconds through.
    act(() => { vi.advanceTimersByTime(LISTEN_SENTENCE_CEILING_MS - 2000); });
    await act(async () => { await Promise.resolve(); });
    expect(orbListenState().phase).not.toBe('failed');
    act(() => { vi.advanceTimersByTime(2000); });
    await waitFor(() => expect(orbListenState().error?.key).toBe('lost'));
    expect(listen.stop).toHaveBeenCalled();
  });

  it('a conversation that opens ends it (its rising edge only)', async () => {
    const view = await startListening();
    view.rerender(<OrbListenEngine talking />);
    expect(orbListenState().phase).toBe('off');
    expect(listen.stop).toHaveBeenCalled();
  });

  it('the title bar\'s cut ends it: it does not reopen the microphone', async () => {
    await startListening();
    act(() => { window.dispatchEvent(new CustomEvent(MICS_CUT_EVENT)); });
    expect(orbListenState().phase).toBe('off');
    await act(async () => { last().onError('no-speech'); });
    expect(listen.start).toHaveBeenCalledTimes(1);
  });

  it('a dictation taking the sidecar\'s stream ends it, and says so', async () => {
    await startListening();
    mics.value = [{ id: 1, label: 'dictation', since: Date.now() }];
    act(() => { for (const cb of mics.subs) cb(); });
    expect(orbListenState().error?.key).toBe('dictation');
    expect(listen.stop).toHaveBeenCalled();
  });

  it('every error key the engine can raise is said in English', () => {
    const keys = ['noEngine', 'cloudOnly', 'noNotesFolder', 'micDenied', 'writeFailed', 'editedElsewhere', 'lost', 'dictation', 'failed'];
    for (const k of keys) expect((en.voice.listenNote.error as Record<string, string>)[k]).toBeTruthy();
  });
});

describe('the background work waits while it listens (doc 31 §14.6)', () => {
  const pause = () => vi.mocked(window.mnemo.model.setEmbedPause);

  it('new vectorisations are held from the start, and let go at the stop', async () => {
    pause().mockClear();
    await startListening();
    expect(pause()).toHaveBeenCalledWith(true);
    act(() => { stopOrbListen('person'); });
    await waitFor(() => expect(pause()).toHaveBeenLastCalledWith(false));
  });

  it('let go when the board unmounts it, too', async () => {
    pause().mockClear();
    const view = await startListening();
    view.unmount();
    await waitFor(() => expect(pause()).toHaveBeenLastCalledWith(false));
  });

  it('said on main\'s word only: paused true reported, then false when main lets go', async () => {
    let push: ((s: { busy: boolean; paused: boolean }) => void) | null = null;
    vi.mocked(window.mnemo.model.onEmbedState).mockImplementation((cb) => { push = cb; return () => { push = null; }; });
    await startListening();
    expect(orbListenState().backgroundPaused).toBe(false);
    act(() => { push?.({ busy: false, paused: true }); });
    expect(orbListenState().backgroundPaused).toBe(true);
    act(() => { push?.({ busy: false, paused: false }); });
    expect(orbListenState().backgroundPaused).toBe(false);
  });

  it('🎭 the person’s own hold (Settings) is not « until the listen stops »: not said', async () => {
    let push: ((s: { busy: boolean; paused: boolean; hold?: unknown }) => void) | null = null;
    vi.mocked(window.mnemo.model.onEmbedState).mockImplementation((cb) => { push = cb as typeof push; return () => { push = null; }; });
    await startListening();
    act(() => { push?.({ busy: false, paused: true, hold: { kind: 'restart' } }); });
    expect(orbListenState().backgroundPaused).toBe(false);
  });
});

describe('what is listened to (doc 31 §14.7)', () => {
  it('the source asked for heads the note: front matter, tag and its line', async () => {
    render(<OrbListenEngine talking={false} />);
    act(() => { requestOrbListen({ name: 'YouTube', icon: 'youtube' }); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(1));
    const text = disk[notePath()] as string;
    expect(text).toContain('source: "YouTube"\nsource_icon: youtube\ntags: [youtube]\n');
    expect(text).toContain('Source: YouTube\n');
  });

  it('another source picked during the listen rewrites the note at once, the sentences kept', async () => {
    await startListening();
    await act(async () => { last().onResult('première phrase', null); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(2));
    await act(async () => { setOrbListenSource({ name: 'Meet', icon: 'video' }); });
    await waitFor(() => expect(disk[notePath()]).toContain('source: "Meet"'));
    expect(disk[notePath()]).toContain('première phrase');
    // The next sentence goes on writing: the rewrite is what this engine last wrote.
    await act(async () => { last().onResult('deuxième phrase', null); });
    await waitFor(() => expect(disk[notePath()]).toContain('deuxième phrase'));
    expect(orbListenState().phase).not.toBe('failed');
  });
});

describe('a proposed title, local only (doc 31 §14.8)', () => {
  const long = 'Enfin toutes les soupapes sont bien mises en place car si la soupape tombe tout casse';
  // A mock of its own: the setup's `infer` is a no-op shared with other bridges.
  let inferMock = vi.fn();
  const infer = () => inferMock;
  const status = () => vi.mocked(window.mnemo.model.getStatus);
  beforeEach(() => {
    inferMock = vi.fn().mockResolvedValue({ success: true, text: '' });
    window.mnemo.model.infer = inferMock;
  });

  it('⛔ no local model loaded: nothing is asked of any model, the PERSON is asked, the provider named (§14.13)', async () => {
    status().mockResolvedValue({ localEngineLoaded: false } as never);
    vi.mocked(window.mnemo.model.getConfig).mockResolvedValue({ cloud: { provider: 'gemini' } } as never);
    const offered = vi.fn();
    window.addEventListener(NOTE_TITLE_OFFER_EVENT, offered);
    await startListening();
    await act(async () => { last().onResult(long, null); });
    await waitFor(() => expect(offered).toHaveBeenCalledTimes(1));
    expect(infer()).not.toHaveBeenCalled();
    expect((offered.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ path: notePath(), provider: 'Google Gemini', request: listenTitlePrompt(long) });
    window.removeEventListener(NOTE_TITLE_OFFER_EVENT, offered);
    vi.mocked(window.mnemo.model.getConfig).mockResolvedValue({} as never);
  });

  it('the local model gives nothing usable: the person is asked, the cloud is never tried on its own', async () => {
    status().mockResolvedValue({ localEngineLoaded: true } as never);
    infer().mockResolvedValue({ success: true, text: 'Enfin toutes les soupapes sont bien mises en place car si la soupape tombe tout casse' });
    const offered = vi.fn();
    const proposed = vi.fn();
    window.addEventListener(NOTE_TITLE_OFFER_EVENT, offered);
    window.addEventListener(NOTE_TITLE_PROPOSAL_EVENT, proposed);
    await startListening();
    await act(async () => { last().onResult(long, null); });
    await waitFor(() => expect(offered).toHaveBeenCalledTimes(1));
    expect(proposed).not.toHaveBeenCalled();
    expect(infer()).toHaveBeenCalledTimes(1);
    expect(infer()).toHaveBeenCalledWith(expect.objectContaining({ forceMode: 'local' }));
    expect((offered.mock.calls[0]?.[0] as CustomEvent).detail.provider).toBeNull();
    window.removeEventListener(NOTE_TITLE_OFFER_EVENT, offered);
    window.removeEventListener(NOTE_TITLE_PROPOSAL_EVENT, proposed);
  });

  it('a local model loaded: asked once, LOCAL, without memory, and proposed to the reader', async () => {
    status().mockResolvedValue({ localEngineLoaded: true } as never);
    infer().mockResolvedValue({ success: true, text: 'Les soupapes du moteur' });
    const proposed = vi.fn();
    window.addEventListener(NOTE_TITLE_PROPOSAL_EVENT, proposed);
    await startListening();
    await act(async () => { last().onResult(long, null); });
    await waitFor(() => expect(proposed).toHaveBeenCalledTimes(1));
    expect(infer()).toHaveBeenCalledWith(expect.objectContaining({ forceMode: 'local', disableRAG: true, disableImageRecall: true }));
    expect((proposed.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ path: notePath(), title: 'Les soupapes du moteur' });
    await act(async () => { last().onResult(long, null); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(3));
    expect(infer()).toHaveBeenCalledTimes(1);
    window.removeEventListener(NOTE_TITLE_PROPOSAL_EVENT, proposed);
  });

  it('the person keeps a title during the listen: this engine writes it (one writer) and goes on', async () => {
    status().mockResolvedValue({ localEngineLoaded: false } as never);
    await startListening();
    const detail: { path: string; title: string; handled?: boolean } = { path: notePath(), title: 'Moteur Ferrari' };
    await act(async () => { window.dispatchEvent(new CustomEvent(NOTE_TITLE_ANSWER_EVENT, { detail })); });
    expect(detail.handled).toBe(true);
    await waitFor(() => expect(disk[notePath()]).toContain('# Moteur Ferrari\n'));
    await act(async () => { last().onResult('la suite', null); });
    await waitFor(() => expect(disk[notePath()]).toContain('la suite'));
    expect(orbListenState().phase).not.toBe('failed');
  });
});

describe('the verifier pass (doc 31 §14.11)', () => {
  it('⛔ the engine is asked again before every sentence: a fall back to the cloud stops the listen', async () => {
    await startListening();
    engine.value = 'cloud';
    await act(async () => { last().onResult('une phrase', null); });
    await waitFor(() => expect(orbListenState().error?.key).toBe('cloudOnly'));
    expect(listen.start).toHaveBeenCalledTimes(1);
  });

  it('🎭 a name probe that cannot answer reads as taken, never as room to write over', async () => {
    readFile().mockImplementation(async (p: string) => (
      p in disk ? { success: true, content: disk[p] }
        : p.endsWith(' 2.md') ? { success: false, error: 'File does not exist' }
        : { success: false, error: 'dialog.readFile timed out' }));
    await startListening();
    expect(notePath()).toMatch(/ 2\.md$/);
  });

  it('unmounted while it listens (the board gone, a chunk that died): said stopped, not left on « listening »', async () => {
    const view = await startListening();
    view.unmount();
    // Said a microtask later, so a StrictMode remount is not taken for an unmount (§14.14).
    await act(async () => { await Promise.resolve(); });
    expect(orbListenState().phase).toBe('failed');
    expect(orbListenState().error?.key).toBe('lost');
  });
});

describe('the logic verifier pass (doc 31 §14.12)', () => {
  it('a notes folder never opened is made before the first write', async () => {
    vi.mocked(window.mnemo.dialog.mkdir).mockClear();
    await startListening();
    expect(window.mnemo.dialog.mkdir).toHaveBeenCalledWith('/w/notes');
  });

  it('the folder cannot be made: said, and nothing is listened to', async () => {
    vi.mocked(window.mnemo.dialog.mkdir).mockResolvedValueOnce({ success: false, error: 'EACCES' });
    render(<OrbListenEngine talking={false} />);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(orbListenState().error).toEqual({ key: 'writeFailed', params: { why: 'EACCES' } }));
    expect(listen.start).not.toHaveBeenCalled();
  });

  it('the first write fails: said, and nothing is listened to', async () => {
    writeFile().mockResolvedValueOnce({ success: false, error: 'EROFS' });
    render(<OrbListenEngine talking={false} />);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(orbListenState().error).toEqual({ key: 'writeFailed', params: { why: 'EROFS' } }));
    expect(listen.start).not.toHaveBeenCalled();
  });

  it('a sentence that cannot be written stops the listen, and says why', async () => {
    await startListening();
    writeFile().mockResolvedValueOnce({ success: false, error: 'ENOSPC' });
    await act(async () => { last().onResult('une phrase', null); });
    await waitFor(() => expect(orbListenState().error).toEqual({ key: 'writeFailed', params: { why: 'ENOSPC' } }));
    expect(listen.start).toHaveBeenCalledTimes(1);
  });

  it('the note cannot be read back before a write: stopped, never written blind', async () => {
    await startListening();
    readFile().mockResolvedValueOnce({ success: false, error: 'EBUSY' });
    await act(async () => { last().onResult('une phrase', null); });
    await waitFor(() => expect(orbListenState().error?.key).toBe('writeFailed'));
    expect(disk[notePath()]).not.toContain('une phrase');
  });

  it('a title answer after the listen stopped is left to the reader (handled stays unset)', async () => {
    await startListening();
    act(() => { stopOrbListen('person'); });
    const detail: { path: string; title: string; handled?: boolean } = { path: notePath(), title: 'Après' };
    act(() => { window.dispatchEvent(new CustomEvent(NOTE_TITLE_ANSWER_EVENT, { detail })); });
    expect(detail.handled).toBeUndefined();
  });
});
